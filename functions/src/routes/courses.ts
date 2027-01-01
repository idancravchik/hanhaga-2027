import { Router, Response } from 'express';
import crypto from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { db, DEFAULT_PROJECT, PATHS, getCoursePaths } from '../config.js';
import { AuthenticatedRequest } from '../types/api.js';
import { authenticateSuperAdmin } from './superAdmin.js';
import { hashPasscodeServer, normalizePhoneServer } from './auth.js';
import { COURSE_ID_REGEX, COURSE_SLUG_REGEX } from '../utils/courseContext.js';
import { sendSuccess, sendError } from '../utils/response.js';

const router = Router();
export const templatesRouter = Router();

const RESERVED_SLUGS = new Set(['public', 'import', 'templates', 'control']);
const COURSE_COLLECTIONS = [
  'users',
  'exams',
  'grades',
  'grade_feedback',
  'attendance',
  'events',
  'notes',
  'announcements'
] as const;

const VALID_ROLES = new Set(['student', 'instructor', 'assistant', 'inspector', 'admin']);

function toPublicCourseMeta(id: string, data: Record<string, any>) {
  return {
    id,
    slug: data.slug || id,
    name: data.name || id,
    logoUrl: data.logoUrl || '/logo.png',
    status: (data.status === 'active' ? 'active' : 'inactive') as 'active' | 'inactive',
    createdAt: data.createdAt || null
  };
}

function stripExportMetadata(doc: Record<string, any>): Record<string, any> {
  const { _docId, _createTime, _updateTime, ...clean } = doc;
  return clean;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

function timingSafeEqualHex(aHex: string, bHex: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(aHex) || !/^[a-f0-9]{64}$/i.test(bHex)) {
    return false;
  }
  const bufA = Buffer.from(aHex.toLowerCase(), 'hex');
  const bufB = Buffer.from(bHex.toLowerCase(), 'hex');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

function verifyPackageChecksum(pkgPayload: Record<string, any>, expectedChecksum: string): boolean {
  if (typeof expectedChecksum !== 'string' || !/^[a-f0-9]{64}$/i.test(expectedChecksum.trim())) {
    return false;
  }
  const target = expectedChecksum.trim().toLowerCase();

  // 1. Exact insertion-order serialization (matches backup-firestore.mjs and GET /:courseId/export)
  const directHash = crypto.createHash('sha256').update(JSON.stringify(pkgPayload)).digest('hex');
  if (timingSafeEqualHex(directHash, target)) {
    return true;
  }

  // 2. Standard canonical top-level key order
  const canonicalTop: Record<string, any> = {
    schemaVersion: pkgPayload.schemaVersion,
    exportedAt: pkgPayload.exportedAt
  };
  if (pkgPayload.sourceProjectId !== undefined) {
    canonicalTop.sourceProjectId = pkgPayload.sourceProjectId;
  }
  canonicalTop.course = pkgPayload.course;
  canonicalTop.config = pkgPayload.config;
  canonicalTop.data = pkgPayload.data;

  const canonicalTopHash = crypto
    .createHash('sha256')
    .update(JSON.stringify(canonicalTop))
    .digest('hex');
  if (timingSafeEqualHex(canonicalTopHash, target)) {
    return true;
  }

  // 3. Recursive sorted-key serialization
  const sortedHash = crypto.createHash('sha256').update(stableStringify(pkgPayload)).digest('hex');
  return timingSafeEqualHex(sortedHash, target);
}

async function readTemplateArray(docName: 'exam_templates' | 'event_templates'): Promise<any[]> {
  const docSnap = await db.doc(`${PATHS.TEMPLATES}/${docName}`).get();
  if (docSnap.exists) {
    const data = docSnap.data() || {};
    const list = data.items || data.templates || data.exams || data.events;
    if (Array.isArray(list) && list.length > 0) {
      return list;
    }
  }
  const subSnap = await db.collection(`${PATHS.TEMPLATES}/${docName}/items`).get();
  if (!subSnap.empty) {
    return subSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }
  return [];
}

function createBulkWriterWithTracker(writeErrors: string[]) {
  const writer = db.bulkWriter();
  writer.onWriteError((error) => {
    if (error.failedAttempts < 3) {
      return true;
    }
    writeErrors.push(`${error.documentRef.path}: ${error.message}`);
    return false;
  });
  return writer;
}

// ============================================================================
// PUBLIC ROUTES (No auth required)
// ============================================================================

// GET /api/v1/courses/public
router.get('/public', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const snapshot = await db
      .collection(PATHS.COURSES)
      .where('status', '==', 'active')
      .get();

    const courses = snapshot.docs
      .map((docSnap) => toPublicCourseMeta(docSnap.id, docSnap.data() || {}))
      .sort((a, b) => {
        const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        if (timeB !== timeA) return timeB - timeA;
        return a.name.localeCompare(b.name, 'he');
      });

    sendSuccess(res, courses);
  } catch (err: any) {
    console.error('Error listing public courses:', err);
    sendError(res, 500, 'FETCH_COURSES_ERROR', 'Failed to retrieve active courses', [], req);
  }
});

// GET /api/v1/courses/public/:slug
router.get('/public/:slug', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const slug = String(req.params.slug || '').trim();
    if (!COURSE_ID_REGEX.test(slug)) {
      sendError(res, 400, 'INVALID_SLUG', 'Invalid course slug format', [], req);
      return;
    }

    let docSnap = await db.doc(`${PATHS.COURSES}/${slug}`).get();
    if (!docSnap.exists) {
      const bySlug = await db
        .collection(PATHS.COURSES)
        .where('slug', '==', slug)
        .limit(1)
        .get();
      if (!bySlug.empty) {
        docSnap = bySlug.docs[0];
      }
    }

    if (!docSnap.exists) {
      sendError(res, 404, 'COURSE_NOT_FOUND', `Course '${slug}' was not found`, [], req);
      return;
    }

    sendSuccess(res, toPublicCourseMeta(docSnap.id, docSnap.data() || {}));
  } catch (err: any) {
    console.error('Error fetching public course metadata:', err);
    sendError(res, 500, 'FETCH_COURSE_ERROR', 'Failed to retrieve course metadata', [], req);
  }
});

// ============================================================================
// SUPER-ADMIN PROTECTED ROUTES
// ============================================================================

const CreateCourseSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(COURSE_SLUG_REGEX, 'Slug must contain lowercase letters, numbers, or hyphens only'),
  name: z.string().trim().min(1, 'Course name is required').max(120),
  logoUrl: z.string().trim().max(2_000_000).optional(),
  status: z.enum(['active', 'inactive']).optional(),
  sourceMode: z.enum(['blank', 'templates', 'clone', 'csv']).default('blank'),
  sourceCourseId: z.string().trim().optional(),
  staffPasscode: z
    .string()
    .trim()
    .max(120)
    .refine((val) => !val || val.length >= 4, 'Faculty passcode must be at least 4 characters')
    .optional(),
  copyOptions: z
    .object({
      exams: z.boolean().optional(),
      events: z.boolean().optional(),
      tagCatalog: z.boolean().optional(),
      crewPhones: z.array(z.string()).optional()
    })
    .optional(),
  csvUsers: z
    .array(
      z.object({
        name: z.string().trim().min(1),
        phone: z.string().trim().min(1),
        role: z.string().trim().optional(),
        group: z.string().trim().optional(),
        school: z.string().trim().optional()
      })
    )
    .optional()
});

const PatchCourseSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    logoUrl: z.string().trim().max(2_000_000).optional(),
    status: z.enum(['active', 'inactive']).optional(),
    staffPasscode: z
      .string()
      .trim()
      .max(120)
      .nullable()
      .refine((val) => val === undefined || val === null || val === '' || val.length >= 4, {
        message: 'Faculty passcode must be at least 4 characters'
      })
      .optional()
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.logoUrl !== undefined ||
      data.status !== undefined ||
      data.staffPasscode !== undefined,
    { message: 'At least one field (name, logoUrl, status, staffPasscode) must be provided' }
  );

// GET /api/v1/courses
router.get('/', authenticateSuperAdmin, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const coursesSnap = await db.collection(PATHS.COURSES).get();

    const coursesWithCounts = await Promise.all(
      coursesSnap.docs.map(async (docSnap) => {
        const courseId = docSnap.id;
        const data = docSnap.data() || {};
        const paths = getCoursePaths(courseId);

        const [usersCountSnap, examsCountSnap, eventsCountSnap, secretsSnap] = await Promise.all([
          db.collection(paths.USERS).count().get(),
          db.collection(paths.EXAMS).count().get(),
          db.collection(paths.EVENTS).count().get(),
          db.doc(paths.CONFIG_SECRETS).get()
        ]);

        const secretsData = secretsSnap.exists ? (secretsSnap.data() || {}) : {};
        const usersCount = usersCountSnap.data().count;
        const examsCount = examsCountSnap.data().count;
        const eventsCount = eventsCountSnap.data().count;

        return {
          ...toPublicCourseMeta(courseId, data),
          updatedAt: data.updatedAt || null,
          clonedFromCourseId: secretsData.clonedFromCourseId || data.clonedFromCourseId || null,
          hasCustomStaffPasscode: Boolean(
            secretsData.staffPasscodeHash ||
              secretsData.hasCustomStaffPasscode ||
              data.hasCustomStaffPasscode
          ),
          usersCount,
          examsCount,
          eventsCount,
          counts: {
            users: usersCount,
            exams: examsCount,
            events: eventsCount
          }
        };
      })
    );

    coursesWithCounts.sort((a, b) => {
      const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return timeB - timeA;
    });

    sendSuccess(res, coursesWithCounts);
  } catch (err: any) {
    console.error('Error listing all courses:', err);
    sendError(res, 500, 'FETCH_COURSES_ERROR', 'Failed to list courses', [], req);
  }
});

// POST /api/v1/courses
router.post('/', authenticateSuperAdmin, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const parsed = CreateCourseSchema.safeParse(req.body);
    if (!parsed.success) {
      const details = parsed.error.issues.map((i) => ({
        field: i.path.join('.'),
        issue: i.message
      }));
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid course creation payload', details, req);
      return;
    }

    const { slug, name, sourceMode, sourceCourseId, staffPasscode, copyOptions, csvUsers } = parsed.data;
    if (RESERVED_SLUGS.has(slug)) {
      sendError(res, 400, 'RESERVED_SLUG', `Slug '${slug}' is reserved`, [], req);
      return;
    }

    const targetPaths = getCoursePaths(slug);
    const existingSnap = await db.doc(targetPaths.META).get();
    if (existingSnap.exists) {
      sendError(res, 409, 'COURSE_ALREADY_EXISTS', `Course '${slug}' already exists`, [], req);
      return;
    }

    const nowIso = new Date().toISOString();
    let logoUrl = parsed.data.logoUrl || '/logo.png';
    const initialStatus = parsed.data.status || 'active';
    const cleanStaffPasscode = (staffPasscode || '').trim();

    const configSettings: Record<string, any> = {
      id: 'settings',
      isSiteClosed: false,
      isMixedAssessment: false,
      tagCatalog: [],
      updatedAt: nowIso
    };
    const secretConfigDoc: Record<string, any> = {
      hasCustomStaffPasscode: Boolean(cleanStaffPasscode),
      updatedAt: nowIso
    };
    if (cleanStaffPasscode) {
      secretConfigDoc.staffPasscodeHash = hashPasscodeServer(cleanStaffPasscode);
    }
    if (sourceMode === 'clone' && sourceCourseId) {
      secretConfigDoc.clonedFromCourseId = sourceCourseId.trim();
    }

    const writeErrors: string[] = [];
    const bulkWriter = createBulkWriterWithTracker(writeErrors);

    let examsCopied = 0;
    let eventsCopied = 0;
    let usersWritten = 0;

    if (sourceMode === 'templates') {
      const [metaSnap, examTemplates, eventTemplates] = await Promise.all([
        db.doc(`${PATHS.TEMPLATES}/metadata`).get(),
        readTemplateArray('exam_templates'),
        readTemplateArray('event_templates')
      ]);

      if (metaSnap.exists) {
        const metaData = metaSnap.data() || {};
        if (Array.isArray(metaData.tagCatalog)) {
          configSettings.tagCatalog = metaData.tagCatalog;
        }
        if (!parsed.data.logoUrl && typeof metaData.defaultLogoUrl === 'string' && metaData.defaultLogoUrl) {
          logoUrl = metaData.defaultLogoUrl;
        }
      }

      for (const tpl of examTemplates) {
        if (!tpl || typeof tpl !== 'object') continue;
        const cleanTpl = stripExportMetadata(tpl);
        const examId = String(cleanTpl.id || db.collection(targetPaths.EXAMS).doc().id);
        bulkWriter.set(db.doc(`${targetPaths.EXAMS}/${examId}`), {
          ...cleanTpl,
          id: examId,
          createdAt: nowIso
        });
        examsCopied++;
      }

      for (const tpl of eventTemplates) {
        if (!tpl || typeof tpl !== 'object') continue;
        const cleanTpl = stripExportMetadata(tpl);
        const eventId = String(cleanTpl.id || db.collection(targetPaths.EVENTS).doc().id);
        bulkWriter.set(db.doc(`${targetPaths.EVENTS}/${eventId}`), {
          ...cleanTpl,
          id: eventId,
          createdAt: nowIso
        });
        eventsCopied++;
      }
    } else if (sourceMode === 'clone') {
      const cleanSourceId = (sourceCourseId || '').trim();
      if (!cleanSourceId || !COURSE_ID_REGEX.test(cleanSourceId)) {
        sendError(res, 400, 'INVALID_SOURCE_COURSE', 'Valid sourceCourseId is required for clone mode', [], req);
        return;
      }

      const sourcePaths = getCoursePaths(cleanSourceId);
      const sourceMeta = await db.doc(sourcePaths.META).get();
      if (!sourceMeta.exists) {
        sendError(res, 404, 'SOURCE_COURSE_NOT_FOUND', `Source course '${cleanSourceId}' not found`, [], req);
        return;
      }

      if (copyOptions?.tagCatalog !== false) {
        let srcConfig = await db.doc(sourcePaths.CONFIG).get();
        if (!srcConfig.exists) {
          srcConfig = await db.doc(`courses/${cleanSourceId}/config/config`).get();
        }
        if (srcConfig.exists) {
          const srcCfgData = srcConfig.data() || {};
          if (Array.isArray(srcCfgData.tagCatalog)) {
            configSettings.tagCatalog = srcCfgData.tagCatalog;
          }
        }
      }

      if (copyOptions?.exams) {
        const srcExamsSnap = await db.collection(sourcePaths.EXAMS).get();
        srcExamsSnap.docs.forEach((d) => {
          const data = d.data() || {};
          bulkWriter.set(db.doc(`${targetPaths.EXAMS}/${d.id}`), {
            ...data,
            id: d.id,
            createdAt: nowIso
          });
          examsCopied++;
        });
      }

      if (copyOptions?.events) {
        const srcEventsSnap = await db.collection(sourcePaths.EVENTS).get();
        srcEventsSnap.docs.forEach((d) => {
          const data = d.data() || {};
          bulkWriter.set(db.doc(`${targetPaths.EVENTS}/${d.id}`), {
            ...data,
            id: d.id,
            createdAt: nowIso
          });
          eventsCopied++;
        });
      }

      if (Array.isArray(copyOptions?.crewPhones) && copyOptions.crewPhones.length > 0) {
        const selectedPhones = new Set(
          copyOptions.crewPhones.map((p) => normalizePhoneServer(p)).filter(Boolean)
        );
        const srcUsersSnap = await db.collection(sourcePaths.USERS).get();
        srcUsersSnap.docs.forEach((d) => {
          const data = d.data() || {};
          const role = String(data.role || 'student').toLowerCase();
          // Strictly clone returning crew ONLY - never cadets
          if (role === 'student') return;

          const docPhone = normalizePhoneServer(d.id);
          const fieldPhone = normalizePhoneServer(data.phone);
          if (!selectedPhones.has(docPhone) && !selectedPhones.has(fieldPhone) && !selectedPhones.has(d.id)) {
            return;
          }

          bulkWriter.set(db.doc(`${targetPaths.USERS}/${d.id}`), {
            ...data,
            id: d.id,
            phone: data.phone || d.id,
            role,
            createdAt: nowIso
          });
          usersWritten++;
        });
      }
    }

    if (Array.isArray(csvUsers) && csvUsers.length > 0) {
      for (const row of csvUsers) {
        const normPhone = normalizePhoneServer(row.phone);
        const cleanName = row.name.trim();
        if (!normPhone || normPhone.length < 9 || normPhone.length > 10 || cleanName.length < 2) {
          continue;
        }
        const rawRole = (row.role || 'student').trim().toLowerCase();
        const role = VALID_ROLES.has(rawRole) ? rawRole : 'student';

        bulkWriter.set(db.doc(`${targetPaths.USERS}/${normPhone}`), {
          id: normPhone,
          phone: normPhone,
          firestoreId: normPhone,
          name: cleanName,
          role,
          group: (row.group || '').trim(),
          school: (row.school || '').trim(),
          tags: [],
          createdAt: nowIso
        });
        usersWritten++;
      }
    }

    const courseMetaDoc: Record<string, any> = {
      id: slug,
      slug,
      name,
      logoUrl,
      status: initialStatus,
      createdAt: nowIso,
      updatedAt: nowIso
    };

    bulkWriter.set(db.doc(targetPaths.META), courseMetaDoc);
    bulkWriter.set(db.doc(targetPaths.CONFIG), configSettings);
    bulkWriter.set(db.doc(targetPaths.CONFIG_SECRETS), secretConfigDoc);

    await bulkWriter.close();

    if (writeErrors.length > 0) {
      sendError(
        res,
        500,
        'BULK_WRITE_PARTIAL_FAILURE',
        `Course creation encountered write errors: ${writeErrors[0]}`,
        [],
        req
      );
      return;
    }

    sendSuccess(
      res,
      {
        ...toPublicCourseMeta(slug, courseMetaDoc),
        updatedAt: nowIso,
        clonedFromCourseId: secretConfigDoc.clonedFromCourseId || null,
        hasCustomStaffPasscode: Boolean(secretConfigDoc.hasCustomStaffPasscode),
        usersCount: usersWritten,
        examsCount: examsCopied,
        eventsCount: eventsCopied,
        counts: {
          users: usersWritten,
          exams: examsCopied,
          events: eventsCopied
        }
      },
      undefined,
      201
    );
  } catch (err: any) {
    console.error('Error creating course:', err);
    sendError(res, 500, 'CREATE_COURSE_ERROR', 'Failed to create course', [], req);
  }
});

// POST /api/v1/courses/import
router.post('/import', authenticateSuperAdmin, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const body = req.body || {};
    const rawPkg = body.package && typeof body.package === 'object' ? body.package : body;

    const {
      checksumSha256,
      targetSlug: _ignoredSlug,
      targetName: _ignoredName,
      initialStatus: _ignoredStatus,
      package: _ignoredWrapper,
      ...pkgPayload
    } = rawPkg;

    if (pkgPayload.schemaVersion !== '1.0') {
      sendError(res, 400, 'INVALID_SCHEMA_VERSION', 'Unsupported or missing package schemaVersion (expected 1.0)', [], req);
      return;
    }

    if (!pkgPayload.course || typeof pkgPayload.course !== 'object' || !pkgPayload.data || typeof pkgPayload.data !== 'object') {
      sendError(res, 400, 'INVALID_PACKAGE_STRUCTURE', 'Package must include course and data objects', [], req);
      return;
    }

    if (!verifyPackageChecksum(pkgPayload, checksumSha256)) {
      sendError(res, 400, 'INVALID_CHECKSUM', 'Package checksumSha256 verification failed', [], req);
      return;
    }

    const rawSlug = String(body.targetSlug || pkgPayload.course.slug || '').trim().toLowerCase();
    if (!COURSE_SLUG_REGEX.test(rawSlug) || RESERVED_SLUGS.has(rawSlug)) {
      sendError(res, 400, 'INVALID_SLUG', 'Target course slug must be lowercase alphanumeric with hyphens', [], req);
      return;
    }

    const targetPaths = getCoursePaths(rawSlug);
    const existingSnap = await db.doc(targetPaths.META).get();
    if (existingSnap.exists) {
      sendError(res, 409, 'COURSE_ALREADY_EXISTS', `Course '${rawSlug}' already exists`, [], req);
      return;
    }

    const nowIso = new Date().toISOString();
    const targetName = String(body.targetName || pkgPayload.course.name || rawSlug).trim();
    const initialStatus =
      body.initialStatus === 'active' || body.initialStatus === 'inactive'
        ? body.initialStatus
        : pkgPayload.course.status === 'active'
          ? 'active'
          : 'inactive';
    const logoUrl = String(
      pkgPayload.course.logoUrl || pkgPayload.course.logoBase64OrUrl || '/logo.png'
    ).trim();

    const writeErrors: string[] = [];
    const bulkWriter = createBulkWriterWithTracker(writeErrors);

    const rawCleanConfig = pkgPayload.config && typeof pkgPayload.config === 'object'
      ? stripExportMetadata(pkgPayload.config)
      : { isSiteClosed: false, tagCatalog: [] };
    const {
      staffLoginMethod: _legacyStaffLoginMethod,
      isOtpDisabled: _legacyIsOtpDisabled,
      staffPasscodeHash: importedPasscodeHash,
      ...publicConfigRest
    } = rawCleanConfig;

    const hasImportedCustomPasscode =
      typeof importedPasscodeHash === 'string' && importedPasscodeHash.trim().length === 64;

    const courseMetaDoc = {
      id: rawSlug,
      slug: rawSlug,
      name: targetName,
      logoUrl,
      status: initialStatus,
      createdAt: pkgPayload.course.createdAt || nowIso,
      updatedAt: nowIso
    };

    bulkWriter.set(db.doc(targetPaths.META), courseMetaDoc);

    const publicConfigDoc: Record<string, any> = {
      id: 'settings',
      isSiteClosed: Boolean(publicConfigRest.isSiteClosed),
      isMixedAssessment: Boolean(publicConfigRest.isMixedAssessment),
      tagCatalog: Array.isArray(publicConfigRest.tagCatalog) ? publicConfigRest.tagCatalog : [],
      updatedAt: nowIso
    };
    bulkWriter.set(db.doc(targetPaths.CONFIG), publicConfigDoc);

    const secretConfigDoc: Record<string, any> = {
      hasCustomStaffPasscode: hasImportedCustomPasscode,
      updatedAt: nowIso
    };
    if (hasImportedCustomPasscode) {
      secretConfigDoc.staffPasscodeHash = importedPasscodeHash.trim().toLowerCase();
    }
    bulkWriter.set(db.doc(targetPaths.CONFIG_SECRETS), secretConfigDoc);

    const importedCounts: Record<string, number> = {};
    for (const colName of COURSE_COLLECTIONS) {
      const rows = Array.isArray(pkgPayload.data[colName]) ? pkgPayload.data[colName] : [];
      let count = 0;

      for (const item of rows) {
        if (!item || typeof item !== 'object') continue;
        const docId = String(item._docId || item.id || '').trim();
        if (!docId || docId.includes('/')) continue;

        const cleanDoc = stripExportMetadata(item);
        bulkWriter.set(db.doc(`courses/${rawSlug}/${colName}/${docId}`), cleanDoc);
        count++;
      }
      importedCounts[colName] = count;
    }

    if (
      (importedCounts.grade_feedback || 0) === 0 &&
      Array.isArray(pkgPayload.data.grades) &&
      pkgPayload.data.grades.length > 0
    ) {
      let synthesizedCount = 0;
      for (const item of pkgPayload.data.grades) {
        if (!item || typeof item !== 'object') continue;
        const docId = String(item._docId || item.id || '').trim();
        const studentId = typeof item.studentId === 'string' ? item.studentId.trim() : '';
        const examId = typeof item.examId === 'string' ? item.examId.trim() : '';
        if (!docId || docId.includes('/') || !studentId || !examId) continue;

        const feedbackDoc: Record<string, any> = {
          id: docId,
          studentId,
          examId,
          updatedAt: item.updatedAt || nowIso
        };
        if (typeof item.verbalComment === 'string') {
          feedbackDoc.verbalComment = item.verbalComment;
        }
        if (typeof item.verbalGrade === 'string') {
          feedbackDoc.verbalGrade = item.verbalGrade;
        }
        bulkWriter.set(db.doc(`courses/${rawSlug}/grade_feedback/${docId}`), feedbackDoc);
        synthesizedCount++;
      }
      importedCounts.grade_feedback = synthesizedCount;
    }

    await bulkWriter.close();

    if (writeErrors.length > 0) {
      sendError(
        res,
        500,
        'IMPORT_WRITE_ERROR',
        `Course import failed on some writes: ${writeErrors[0]}`,
        [],
        req
      );
      return;
    }

    sendSuccess(
      res,
      {
        course: toPublicCourseMeta(rawSlug, courseMetaDoc),
        importedCounts
      },
      undefined,
      201
    );
  } catch (err: any) {
    console.error('Error importing course package:', err);
    sendError(res, 500, 'IMPORT_COURSE_ERROR', 'Failed to import course package', [], req);
  }
});

// PATCH /api/v1/courses/:courseId
router.patch('/:courseId', authenticateSuperAdmin, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const courseId = String(req.params.courseId || '').trim();
    if (!COURSE_ID_REGEX.test(courseId)) {
      sendError(res, 400, 'INVALID_COURSE_ID', 'Invalid courseId format', [], req);
      return;
    }

    const parsed = PatchCourseSchema.safeParse(req.body);
    if (!parsed.success) {
      const details = parsed.error.issues.map((i) => ({
        field: i.path.join('.'),
        issue: i.message
      }));
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid course update payload', details, req);
      return;
    }

    const courseRef = db.doc(getCoursePaths(courseId).META);
    const courseSnap = await courseRef.get();
    if (!courseSnap.exists) {
      sendError(res, 404, 'COURSE_NOT_FOUND', `Course '${courseId}' not found`, [], req);
      return;
    }

    const nowIso = new Date().toISOString();
    const updates: Record<string, any> = { updatedAt: nowIso };
    if (parsed.data.name !== undefined) updates.name = parsed.data.name;
    if (parsed.data.logoUrl !== undefined) updates.logoUrl = parsed.data.logoUrl || '/logo.png';
    if (parsed.data.status !== undefined) updates.status = parsed.data.status;

    let nextHasCustomPasscode: boolean | undefined;
    if (parsed.data.staffPasscode !== undefined) {
      const secretsRef = db.doc(getCoursePaths(courseId).CONFIG_SECRETS);
      const configRef = db.doc(getCoursePaths(courseId).CONFIG);
      const nextPasscode = typeof parsed.data.staffPasscode === 'string' ? parsed.data.staffPasscode.trim() : '';
      if (!nextPasscode) {
        await Promise.all([
          secretsRef.set(
            {
              staffPasscodeHash: FieldValue.delete(),
              hasCustomStaffPasscode: false,
              updatedAt: nowIso
            },
            { merge: true }
          ),
          configRef.set(
            {
              staffPasscodeHash: FieldValue.delete(),
              updatedAt: nowIso
            },
            { merge: true }
          )
        ]);
        updates.hasCustomStaffPasscode = FieldValue.delete();
        nextHasCustomPasscode = false;
      } else {
        await Promise.all([
          secretsRef.set(
            {
              staffPasscodeHash: hashPasscodeServer(nextPasscode),
              hasCustomStaffPasscode: true,
              updatedAt: nowIso
            },
            { merge: true }
          ),
          configRef.set(
            {
              staffPasscodeHash: FieldValue.delete(),
              updatedAt: nowIso
            },
            { merge: true }
          )
        ]);
        updates.hasCustomStaffPasscode = FieldValue.delete();
        nextHasCustomPasscode = true;
      }
    }

    await courseRef.set(updates, { merge: true });
    const [updatedSnap, secretsSnap] = await Promise.all([
      courseRef.get(),
      db.doc(getCoursePaths(courseId).CONFIG_SECRETS).get()
    ]);
    const updatedData = updatedSnap.data() || {};
    const secretsData = secretsSnap.exists ? (secretsSnap.data() || {}) : {};
    const hasCustomStaffPasscode =
      nextHasCustomPasscode !== undefined
        ? nextHasCustomPasscode
        : Boolean(
            secretsData.staffPasscodeHash ||
              secretsData.hasCustomStaffPasscode ||
              updatedData.hasCustomStaffPasscode
          );

    sendSuccess(res, {
      ...toPublicCourseMeta(courseId, updatedData),
      updatedAt: updatedData.updatedAt || nowIso,
      hasCustomStaffPasscode
    });
  } catch (err: any) {
    console.error('Error updating course:', err);
    sendError(res, 500, 'UPDATE_COURSE_ERROR', 'Failed to update course', [], req);
  }
});

// GET /api/v1/courses/:courseId/export
router.get('/:courseId/export', authenticateSuperAdmin, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const courseId = String(req.params.courseId || '').trim();
    if (!COURSE_ID_REGEX.test(courseId)) {
      sendError(res, 400, 'INVALID_COURSE_ID', 'Invalid courseId format', [], req);
      return;
    }

    const paths = getCoursePaths(courseId);
    const courseSnap = await db.doc(paths.META).get();
    if (!courseSnap.exists) {
      sendError(res, 404, 'COURSE_NOT_FOUND', `Course '${courseId}' not found`, [], req);
      return;
    }

    const courseData = courseSnap.data() || {};
    const [initialConfigSnap, secretsSnap] = await Promise.all([
      db.doc(paths.CONFIG).get(),
      db.doc(paths.CONFIG_SECRETS).get()
    ]);
    let configSnap = initialConfigSnap;
    if (!configSnap.exists) {
      configSnap = await db.doc(`courses/${courseId}/config/config`).get();
    }

    const exportedConfig: Record<string, any> = configSnap.exists
      ? { id: configSnap.id, _docId: configSnap.id, ...configSnap.data() }
      : { isSiteClosed: false, tagCatalog: [] };
    if (secretsSnap.exists && typeof secretsSnap.data()?.staffPasscodeHash === 'string') {
      exportedConfig.staffPasscodeHash = secretsSnap.data()?.staffPasscodeHash;
    }

    const collectionSnaps = await Promise.all(
      COURSE_COLLECTIONS.map((col) => db.collection(`courses/${courseId}/${col}`).get())
    );

    const data: Record<string, any[]> = {};
    COURSE_COLLECTIONS.forEach((col, idx) => {
      data[col] = collectionSnaps[idx].docs.map((docSnap) => ({
        id: docSnap.id,
        _docId: docSnap.id,
        ...(docSnap.createTime ? { _createTime: docSnap.createTime.toDate().toISOString() } : {}),
        ...(docSnap.updateTime ? { _updateTime: docSnap.updateTime.toDate().toISOString() } : {}),
        ...docSnap.data()
      }));
    });

    const nowIso = new Date().toISOString();
    const payload = {
      schemaVersion: '1.0' as const,
      exportedAt: nowIso,
      sourceProjectId: DEFAULT_PROJECT,
      course: {
        id: courseId,
        slug: courseData.slug || courseId,
        name: courseData.name || courseId,
        logoUrl: courseData.logoUrl || '/logo.png',
        status: courseData.status || 'inactive',
        createdAt: courseData.createdAt || nowIso
      },
      config: exportedConfig,
      data: data as {
        users: any[];
        exams: any[];
        grades: any[];
        grade_feedback: any[];
        attendance: any[];
        events: any[];
        notes: any[];
        announcements: any[];
      }
    };

    const checksumSha256 = crypto
      .createHash('sha256')
      .update(JSON.stringify(payload))
      .digest('hex');

    sendSuccess(res, { checksumSha256, ...payload });
  } catch (err: any) {
    console.error('Error exporting course package:', err);
    sendError(res, 500, 'EXPORT_COURSE_ERROR', 'Failed to export course package', [], req);
  }
});

// DELETE /api/v1/courses/:courseId
router.delete('/:courseId', authenticateSuperAdmin, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const courseId = String(req.params.courseId || '').trim();
    if (!COURSE_ID_REGEX.test(courseId)) {
      sendError(res, 400, 'INVALID_COURSE_ID', 'Invalid courseId format', [], req);
      return;
    }

    const courseRef = db.doc(getCoursePaths(courseId).META);
    const courseSnap = await courseRef.get();
    if (!courseSnap.exists) {
      sendError(res, 404, 'COURSE_NOT_FOUND', `Course '${courseId}' not found`, [], req);
      return;
    }

    const status = courseSnap.data()?.status;
    if (status !== 'inactive') {
      sendError(
        res,
        400,
        'COURSE_MUST_BE_INACTIVE',
        'ניתן למחוק קורס רק לאחר העברתו לסטטוס לא פעיל',
        [],
        req
      );
      return;
    }

    await db.recursiveDelete(courseRef);
    sendSuccess(res, { deleted: true, courseId });
  } catch (err: any) {
    console.error('Error deleting course:', err);
    sendError(res, 500, 'DELETE_COURSE_ERROR', 'Failed to delete course', [], req);
  }
});

// ============================================================================
// APPROACH D MASTER TEMPLATES ROUTER (Super-admin protected)
// ============================================================================

templatesRouter.use(authenticateSuperAdmin);

// GET /api/v1/templates
templatesRouter.get('/', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const [metaSnap, examTemplates, eventTemplates] = await Promise.all([
      db.doc(`${PATHS.TEMPLATES}/metadata`).get(),
      readTemplateArray('exam_templates'),
      readTemplateArray('event_templates')
    ]);

    sendSuccess(res, {
      metadata: metaSnap.exists ? metaSnap.data() : { tagCatalog: [] },
      exam_templates: examTemplates,
      event_templates: eventTemplates
    });
  } catch (err: any) {
    console.error('Error fetching master templates:', err);
    sendError(res, 500, 'FETCH_TEMPLATES_ERROR', 'Failed to load templates', [], req);
  }
});

// PUT /api/v1/templates
templatesRouter.put('/', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { metadata, exam_templates, event_templates } = req.body || {};
    const nowIso = new Date().toISOString();
    const batch = db.batch();

    if (metadata && typeof metadata === 'object') {
      batch.set(
        db.doc(`${PATHS.TEMPLATES}/metadata`),
        { ...metadata, updatedAt: nowIso },
        { merge: true }
      );
    }
    if (Array.isArray(exam_templates)) {
      batch.set(db.doc(`${PATHS.TEMPLATES}/exam_templates`), {
        items: exam_templates,
        updatedAt: nowIso
      });
    }
    if (Array.isArray(event_templates)) {
      batch.set(db.doc(`${PATHS.TEMPLATES}/event_templates`), {
        items: event_templates,
        updatedAt: nowIso
      });
    }

    await batch.commit();

    const [metaSnap, updatedExams, updatedEvents] = await Promise.all([
      db.doc(`${PATHS.TEMPLATES}/metadata`).get(),
      readTemplateArray('exam_templates'),
      readTemplateArray('event_templates')
    ]);

    sendSuccess(res, {
      metadata: metaSnap.exists ? metaSnap.data() : { tagCatalog: [] },
      exam_templates: updatedExams,
      event_templates: updatedEvents
    });
  } catch (err: any) {
    console.error('Error updating master templates:', err);
    sendError(res, 500, 'UPDATE_TEMPLATES_ERROR', 'Failed to update templates', [], req);
  }
});

// Individual template doc routes: /metadata, /exam_templates, /event_templates
templatesRouter.get('/metadata', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const snap = await db.doc(`${PATHS.TEMPLATES}/metadata`).get();
    sendSuccess(res, snap.exists ? snap.data() : { tagCatalog: [] });
  } catch (err: any) {
    console.error('Error fetching templates metadata:', err);
    sendError(res, 500, 'FETCH_TEMPLATE_ERROR', 'Failed to fetch template metadata', [], req);
  }
});

templatesRouter.put('/metadata', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Metadata payload must be an object', [], req);
      return;
    }
    const payload = { ...req.body, updatedAt: new Date().toISOString() };
    await db.doc(`${PATHS.TEMPLATES}/metadata`).set(payload, { merge: true });
    const updated = await db.doc(`${PATHS.TEMPLATES}/metadata`).get();
    sendSuccess(res, updated.data() || payload);
  } catch (err: any) {
    console.error('Error updating templates metadata:', err);
    sendError(res, 500, 'UPDATE_TEMPLATE_ERROR', 'Failed to update template metadata', [], req);
  }
});

for (const templateDocName of ['exam_templates', 'event_templates'] as const) {
  templatesRouter.get(`/${templateDocName}`, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const items = await readTemplateArray(templateDocName);
      sendSuccess(res, { items });
    } catch (err: any) {
      console.error(`Error fetching ${templateDocName}:`, err);
      sendError(res, 500, 'FETCH_TEMPLATE_ERROR', `Failed to fetch ${templateDocName}`, [], req);
    }
  });

  templatesRouter.put(`/${templateDocName}`, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const items = Array.isArray(req.body) ? req.body : req.body?.items;
      if (!Array.isArray(items)) {
        sendError(
          res,
          400,
          'VALIDATION_ERROR',
          `Payload must be an array or { items: [] } for ${templateDocName}`,
          [],
          req
        );
        return;
      }
      const payload = { items, updatedAt: new Date().toISOString() };
      await db.doc(`${PATHS.TEMPLATES}/${templateDocName}`).set(payload);
      sendSuccess(res, payload);
    } catch (err: any) {
      console.error(`Error updating ${templateDocName}:`, err);
      sendError(res, 500, 'UPDATE_TEMPLATE_ERROR', `Failed to update ${templateDocName}`, [], req);
    }
  });
}

export default router;
