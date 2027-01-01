import { initializeApp, getApps, App } from 'firebase-admin/app';
import { getFirestore, Firestore } from 'firebase-admin/firestore';
import { getAuth, Auth } from 'firebase-admin/auth';

export const DEFAULT_PROJECT = 'course-hanhaga';
export const DEFAULT_COURSE_ID = process.env.DEFAULT_COURSE_ID || 'hanhaga-2026';

export const PATHS = {
  COURSES: 'courses',
  TEMPLATES: 'templates'
} as const;

export interface CoursePaths {
  META: string;
  CONFIG: string;
  CONFIG_SECRETS: string;
  USERS: string;
  EVENTS: string;
  ATTENDANCE: string;
  EXAMS: string;
  GRADES: string;
  NOTES: string;
  ANNOUNCEMENTS: string;
}

export function getCoursePaths(courseId: string): CoursePaths {
  return {
    META: `courses/${courseId}`,
    CONFIG: `courses/${courseId}/config/settings`,
    CONFIG_SECRETS: `courses/${courseId}/config/secrets`,
    USERS: `courses/${courseId}/users`,
    EVENTS: `courses/${courseId}/events`,
    ATTENDANCE: `courses/${courseId}/attendance`,
    EXAMS: `courses/${courseId}/exams`,
    GRADES: `courses/${courseId}/grades`,
    NOTES: `courses/${courseId}/notes`,
    ANNOUNCEMENTS: `courses/${courseId}/announcements`
  };
}

export const RATE_LIMIT = {
  MAX_REQUESTS: 60,
  WINDOW_MS: 60 * 1000 // 1 minute
};

let _app: App | null = null;
function getApp(): App {
  if (!_app) {
    _app = getApps().length === 0 ? initializeApp() : getApps()[0];
  }
  return _app;
}

let _db: Firestore | null = null;
function getDb(): Firestore {
  if (!_db) {
    _db = getFirestore(getApp());
  }
  return _db;
}

// Lazy-loaded Firestore instance to prevent timeout during Firebase CLI analysis
export const db: Firestore = new Proxy({} as Firestore, {
  get(_target, prop) {
    const firestoreInstance = getDb() as any;
    const value = firestoreInstance[prop];
    if (typeof value === 'function') {
      return value.bind(firestoreInstance);
    }
    return value;
  }
});

let _auth: Auth | null = null;
function getAdminAuth(): Auth {
  if (!_auth) {
    _auth = getAuth(getApp());
  }
  return _auth;
}

export const adminAuth: Auth = new Proxy({} as Auth, {
  get(_target, prop) {
    const authInstance = getAdminAuth() as any;
    const value = authInstance[prop];
    if (typeof value === 'function') {
      return value.bind(authInstance);
    }
    return value;
  }
});
