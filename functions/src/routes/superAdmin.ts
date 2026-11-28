import { Router, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import { adminAuth } from '../config.js';
import { AuthenticatedRequest } from '../types/api.js';
import { sendSuccess, sendError } from '../utils/response.js';

const router = Router();

const FIXED_SUPER_ADMIN_USERNAME = 'course-manager';
const SUPER_ADMIN_UID = 'super_admin_course_manager';
// Precomputed SHA-256 hex digest of the fixed manager password (overridable via SUPER_ADMIN_PASS_HASH)
const DEFAULT_SUPER_ADMIN_PASS_HASH =
  '9bf39d47f9cee21d404faad2734bc3b9441a7ad3b8093a098b063e1bdbf63c2f';

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function timingSafeEqualHex(aHex: string, bHex: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(aHex) || !/^[a-f0-9]{64}$/i.test(bHex)) {
    return false;
  }
  const bufA = Buffer.from(aHex.toLowerCase(), 'hex');
  const bufB = Buffer.from(bHex.toLowerCase(), 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Express middleware verifying a Firebase ID Token with `isSuperAdmin === true`.
 */
export async function authenticateSuperAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = (req.header('authorization') || req.header('Authorization') || '').trim();
  const match = authHeader.match(/^Bearer\s+(.+)$/i);

  if (!match || !match[1]) {
    sendError(
      res,
      401,
      'MISSING_AUTH_TOKEN',
      'Authorization Bearer token is required',
      [],
      req
    );
    return;
  }

  const idToken = match[1].trim();
  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    if (decoded.isSuperAdmin !== true) {
      sendError(
        res,
        403,
        'FORBIDDEN_SUPER_ADMIN',
        'Super admin privileges are required for this action',
        [],
        req
      );
      return;
    }

    req.superAdmin = decoded;
    next();
  } catch (err: any) {
    console.warn('Super admin token verification failed:', err?.message || err);
    sendError(
      res,
      401,
      'INVALID_AUTH_TOKEN',
      'Invalid or expired authorization token',
      [],
      req
    );
  }
}

// POST /api/v1/super-admin/login
router.post('/login', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { username, password } = req.body || {};

    if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
      sendError(res, 400, 'INVALID_INPUT', 'יש להזין שם משתמש וסיסמה', [], req);
      return;
    }

    const cleanUsername = username.trim();
    const expectedPassHash = (
      process.env.SUPER_ADMIN_PASS_HASH || DEFAULT_SUPER_ADMIN_PASS_HASH
    )
      .trim()
      .toLowerCase();

    const isUsernameValid = timingSafeEqualHex(
      sha256Hex(cleanUsername),
      sha256Hex(FIXED_SUPER_ADMIN_USERNAME)
    );
    const isPasswordValid = timingSafeEqualHex(sha256Hex(password), expectedPassHash);

    if (!isUsernameValid || !isPasswordValid) {
      sendError(res, 401, 'UNAUTHORIZED', 'שם משתמש או סיסמה שגויים', [], req);
      return;
    }

    const customToken = await adminAuth.createCustomToken(SUPER_ADMIN_UID, {
      role: 'admin',
      isSuperAdmin: true,
      username: FIXED_SUPER_ADMIN_USERNAME
    });

    sendSuccess(res, {
      customToken,
      user: {
        uid: SUPER_ADMIN_UID,
        username: FIXED_SUPER_ADMIN_USERNAME,
        role: 'admin',
        isSuperAdmin: true
      }
    });
  } catch (err: any) {
    console.error('Super admin login error:', err);
    sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'שגיאה בשרת האימות', [], req);
  }
});

// GET /api/v1/super-admin/me (verify active super-admin token)
router.get('/me', authenticateSuperAdmin, (req: AuthenticatedRequest, res: Response): void => {
  sendSuccess(res, {
    uid: req.superAdmin?.uid || SUPER_ADMIN_UID,
    username: req.superAdmin?.username || FIXED_SUPER_ADMIN_USERNAME,
    role: 'admin',
    isSuperAdmin: true
  });
});

export default router;
