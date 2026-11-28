import { Router, Request, Response } from 'express';
import crypto from 'node:crypto';
import { db, adminAuth, getCoursePaths } from '../config.js';
import { COURSE_ID_REGEX } from '../utils/courseContext.js';
import { sendSuccess, sendError } from '../utils/response.js';

const router = Router();

const AUTHORIZED_PASSCODE_HASH = '2441b25cc6a2a3d9831706510f8de574dd684da6a26bce45d3c7e896543a4608';

export function normalizePhoneServer(p?: string | number | null): string {
  if (!p) return '';
  let clean = p.toString().replace(/\D/g, '');
  if (clean.startsWith('972')) {
    clean = '0' + clean.substring(3);
  }
  if (clean.length === 9 && !clean.startsWith('0')) {
    clean = '0' + clean;
  }
  return clean;
}

export function normalizeNameServer(name?: string | null): string {
  if (!name) return '';
  return name
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/["׳`׳’']/g, '');
}

export function matchesStaffNameServer(inputName: string, registeredName: string): boolean {
  const a = normalizeNameServer(inputName);
  const b = normalizeNameServer(registeredName);
  if (!a || !b || a.length < 2 || b.length < 2) return false;
  if (a === b) return true;
  const aFirst = a.split(' ')[0];
  const bFirst = b.split(' ')[0];
  if (aFirst.length >= 2 && aFirst === bFirst) return true;
  return false;
}

export function hashPasscodeServer(passcode: string): string {
  return crypto.createHash('sha256').update(passcode.trim(), 'utf8').digest('hex');
}

export function isPasscodeValidServer(passcode?: string | null, customPasscodeHash?: string | null): boolean {
  if (!passcode) return false;
  const clean = passcode.trim();
  if (!clean) return false;

  const normalizedCustomHash =
    typeof customPasscodeHash === 'string' ? customPasscodeHash.trim().toLowerCase() : '';
  if (normalizedCustomHash && /^[a-f0-9]{64}$/.test(normalizedCustomHash)) {
    const digestBuf = Buffer.from(hashPasscodeServer(clean), 'hex');
    const targetBuf = Buffer.from(normalizedCustomHash, 'hex');
    return digestBuf.length === targetBuf.length && crypto.timingSafeEqual(digestBuf, targetBuf);
  }

  const envPasscode = (process.env.STAFF_PASSCODE || '').trim();
  if (envPasscode && clean === envPasscode) {
    return true;
  }
  return hashPasscodeServer(clean) === AUTHORIZED_PASSCODE_HASH;
}

// POST /api/v1/auth/login
router.post('/login', async (req: Request, res: Response): Promise<void> => {
  try {
    const { courseId, courseSlug, name, phone, passcode, mode } = req.body || {};
    const rawCourseId = String(courseId || courseSlug || req.header('x-course-id') || '').trim();

    if (!rawCourseId || !COURSE_ID_REGEX.test(rawCourseId)) {
      sendError(res, 400, 'INVALID_COURSE_ID', 'מזהה קורס חסר או לא תקין');
      return;
    }

    const coursePaths = getCoursePaths(rawCourseId);
    const courseSnap = await db.doc(coursePaths.META).get();
    if (!courseSnap.exists) {
      sendError(res, 400, 'COURSE_NOT_FOUND', 'הקורס המבוקש לא נמצא');
      return;
    }

    const courseData = courseSnap.data() || {};
    if (courseData.status !== 'active') {
      sendError(res, 403, 'COURSE_INACTIVE', 'קורס זה אינו פעיל כרגע');
      return;
    }

    const normName = normalizeNameServer(name);
    const normPhone = normalizePhoneServer(phone);

    if (!normName || normName.length < 2 || normName.length > 100) {
      sendError(res, 400, 'INVALID_INPUT', 'הכנס שם מלא תקין');
      return;
    }

    if (!normPhone || normPhone.length < 9 || normPhone.length > 10) {
      sendError(res, 400, 'INVALID_INPUT', 'הכנס מספר טלפון תקין (9-10 ספרות)');
      return;
    }

    if (mode === 'staff') {
      const configSnap = await db.doc(coursePaths.CONFIG).get();
      const customPasscodeHash = configSnap.exists
        ? (configSnap.data()?.staffPasscodeHash as string | undefined)
        : undefined;
      if (!isPasscodeValidServer(passcode, customPasscodeHash)) {
        sendError(res, 401, 'UNAUTHORIZED', 'פרטי ההתחברות שגויים או שאינם מורשים בכרטיסייה זו');
        return;
      }
    }

    let userDoc = await db.doc(`${coursePaths.USERS}/${normPhone}`).get();
    let data: Record<string, any> | null = userDoc.exists ? (userDoc.data() || {}) : null;

    if (!userDoc.exists) {
      const snap = await db.collection(coursePaths.USERS).where('phone', '==', normPhone).limit(1).get();
      if (!snap.empty) {
        userDoc = snap.docs[0] as any;
        data = userDoc.data() || {};
      }
    }

    // Bootstrap Admin Fallback
    const bootstrapPhone = normalizePhoneServer(process.env.ADMIN_BOOTSTRAP_PHONE);
    const bootstrapName = process.env.ADMIN_BOOTSTRAP_NAME;
    if (!data && mode === 'staff' && bootstrapPhone && normPhone === bootstrapPhone && bootstrapName) {
      if (matchesStaffNameServer(normName, bootstrapName)) {
        data = {
          id: normPhone,
          phone: normPhone,
          name: bootstrapName,
          fullName: bootstrapName,
          role: 'admin',
          school: 'מנהלה',
          tags: []
        };
      }
    }

    if (!data) {
      sendError(res, 401, 'UNAUTHORIZED', 'פרטי ההתחברות שגויים או שאינם מורשים בכרטיסייה זו');
      return;
    }

    const regName = normalizeNameServer(data.name || data.fullName);
    const isNameMatch = mode === 'staff'
      ? matchesStaffNameServer(normName, regName)
      : regName === normName;

    if (!isNameMatch) {
      sendError(res, 401, 'UNAUTHORIZED', 'פרטי ההתחברות שגויים או שאינם מורשים בכרטיסייה זו');
      return;
    }

    const userRole = (data.role || 'student').toLowerCase();
    if (mode === 'student' && userRole !== 'student') {
      sendError(res, 401, 'UNAUTHORIZED', 'פרטי ההתחברות שגויים או שאינם מורשים בכרטיסייה זו');
      return;
    }
    if (mode === 'staff' && userRole === 'student') {
      sendError(res, 401, 'UNAUTHORIZED', 'פרטי ההתחברות שגויים או שאינם מורשים בכרטיסייה זו');
      return;
    }

    let customToken: string | null = null;
    try {
      customToken = await adminAuth.createCustomToken(normPhone, {
        role: userRole,
        courseId: rawCourseId,
        phone: normPhone
      });
    } catch (tokenErr) {
      console.warn('Custom token generation skipped or failed in current environment:', tokenErr);
    }

    const profileId = userDoc.exists ? userDoc.id : normPhone;
    sendSuccess(res, {
      profile: {
        id: profileId,
        phone: profileId,
        courseId: rawCourseId,
        ...data,
        role: userRole
      },
      customToken
    });
  } catch (err: any) {
    console.error('Auth login error:', err);
    sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'שגיאה בשרת האימות');
  }
});

export default router;
