import React, { createContext, useCallback, useContext, useState, useEffect, ReactNode } from 'react';
import { onIdTokenChanged, signInWithCustomToken, signOut, User } from 'firebase/auth';
import { auth } from '@/config/firebase';
import { useCourse } from '@/context/CourseContext';
import { UserProfile, UserRole } from '@/types/user';
import { normalizeName, normalizePhone } from '@/utils/normalize';

interface AuthContextType {
    user: User | null;
    profile: UserProfile | null;
    role: UserRole | null;
    isSuperAdmin: boolean;
    authCourseId: string | null;
    loading: boolean;
    loginStudent: (name: string, phone: string, usersList?: UserProfile[]) => Promise<{ success: boolean; message?: string }>;
    loginStaffWithStaticPasscode: (name: string, phone: string, passcode: string, usersList?: UserProfile[]) => Promise<{ success: boolean; message?: string }>;
    logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const STORAGE_KEY_PREFIX = 'hanhaga_profile_';
const SESSION_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours
const UNIFORM_AUTH_ERROR = 'פרטי ההתחברות שגויים או שאינם מורשים בכרטיסייה זו.';

const getCourseStorageKey = (courseId: string): string => {
    return courseId ? `${STORAGE_KEY_PREFIX}${courseId}` : '';
};

const readStoredProfile = (courseId: string): UserProfile | null => {
    const storageKey = getCourseStorageKey(courseId);
    if (!storageKey || typeof window === 'undefined') return null;
    try {
        const raw = localStorage.getItem(storageKey);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') {
            localStorage.removeItem(storageKey);
            return null;
        }
        if (parsed.expiresAt && Date.now() > parsed.expiresAt) {
            localStorage.removeItem(storageKey);
            return null;
        }
        if (parsed.authVerified !== true || !parsed.profile) {
            console.warn('[SECURITY] Unverified session detected in localStorage. Clearing session.');
            localStorage.removeItem(storageKey);
            return null;
        }
        return parsed.profile as UserProfile;
    } catch {
        return null;
    }
};

// SEC-HIGH-01: Require exact normalized full-name match or exact first-word match (minimum 2 chars), blocking 1-char substrings
export const matchesStaffName = (inputName: string, registeredName: string): boolean => {
    const a = normalizeName(inputName);
    const b = normalizeName(registeredName);
    if (!a || !b || a.length < 2 || b.length < 2) return false;
    if (a === b) return true;
    const aParts = a.split(/\s+/).filter(Boolean);
    const bParts = b.split(/\s+/).filter(Boolean);
    if (aParts.length === 1 && aParts[0].length >= 2 && bParts.length > 0 && aParts[0] === bParts[0]) {
        return true;
    }
    return false;
};

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
    const { courseId, routeMode } = useCourse();

    const [user, setUser] = useState<User | null>(null);
    const [isSuperAdmin, setIsSuperAdmin] = useState<boolean>(false);
    const [authCourseId, setAuthCourseId] = useState<string | null>(null);
    const [profile, setProfile] = useState<UserProfile | null>(() => readStoredProfile(courseId));
    const [loading, setLoading] = useState(true);

    // Reload course-scoped localStorage profile whenever active courseId changes
    useEffect(() => {
        setProfile(readStoredProfile(courseId));
    }, [courseId]);

    useEffect(() => {
        let active = true;
        const unsub = onIdTokenChanged(auth, async (u) => {
            if (!active) return;
            setUser(u);
            if (u) {
                try {
                    const tokenResult = await u.getIdTokenResult();
                    if (active) {
                        const claims = tokenResult.claims || {};
                        setIsSuperAdmin(claims.isSuperAdmin === true);
                        setAuthCourseId(typeof claims.courseId === 'string' ? claims.courseId : null);
                    }
                } catch {
                    if (active) {
                        setIsSuperAdmin(false);
                        setAuthCourseId(null);
                    }
                }
            } else {
                setIsSuperAdmin(false);
                setAuthCourseId(null);
            }
            if (active) setLoading(false);
        });

        return () => {
            active = false;
            unsub();
        };
    }, []);

    const setSessionProfile = useCallback(
        (p: UserProfile | null) => {
            setProfile(p);
            const storageKey = getCourseStorageKey(courseId);
            if (!storageKey) return;
            if (p) {
                const expiresAt = Date.now() + SESSION_DURATION_MS;
                localStorage.setItem(storageKey, JSON.stringify({ profile: p, expiresAt, authVerified: true }));
            } else {
                localStorage.removeItem(storageKey);
            }
        },
        [courseId]
    );

    // Clear stale or forged localStorage session unless backed by a verified non-anonymous Firebase custom token for this course
    useEffect(() => {
        if (loading || routeMode !== 'course' || !courseId || !profile) return;
        if (isSuperAdmin) return;
        if (!user || user.isAnonymous) {
            console.warn('[SECURITY] Stored session lacks a verified Firebase custom token. Clearing session.');
            setSessionProfile(null);
            return;
        }
        if (!authCourseId || authCourseId !== courseId) {
            console.warn(`[AUTH] Active Firebase token is scoped to course "${authCourseId || 'none'}", not "${courseId}". Clearing stale session.`);
            setSessionProfile(null);
        }
    }, [loading, routeMode, courseId, profile, user, isSuperAdmin, authCourseId, setSessionProfile]);

    const role: UserRole | null = profile?.role ? (profile.role.toLowerCase() as UserRole) : null;

    const signInWithCourseCustomToken = async (customToken?: string | null): Promise<boolean> => {
        if (!customToken) return false;
        try {
            if (auth.currentUser && !isSuperAdmin && authCourseId && courseId && authCourseId !== courseId) {
                await signOut(auth);
            }
            await signInWithCustomToken(auth, customToken);
            const tokenResult = await auth.currentUser?.getIdTokenResult();
            const claims = tokenResult?.claims || {};
            setIsSuperAdmin(claims.isSuperAdmin === true);
            setAuthCourseId(typeof claims.courseId === 'string' ? claims.courseId : null);
            return Boolean(auth.currentUser && !auth.currentUser.isAnonymous);
        } catch (tokenErr) {
            console.error('signInWithCustomToken failed:', tokenErr);
            return false;
        }
    };

    const performServerLogin = async (
        mode: 'student' | 'staff',
        name: string,
        phone: string,
        passcode?: string
    ): Promise<{ success: boolean; message?: string }> => {
        if (!courseId) {
            return { success: false, message: 'לא נבחר קורס פעיל' };
        }

        const normName = normalizeName(name);
        const normPhone = normalizePhone(phone);

        if (!normName || normName.length < 2 || normName.length > 100) {
            return { success: false, message: 'הכנס שם מלא תקין' };
        }
        if (!normPhone || normPhone.length < 9 || normPhone.length > 10) {
            return { success: false, message: 'הכנס מספר טלפון תקין (9-10 ספרות)' };
        }
        if (mode === 'staff' && (!passcode || !passcode.trim())) {
            return { success: false, message: 'יש להזין קוד גישה' };
        }

        try {
            const payload =
                mode === 'staff'
                    ? { courseId, name: normName, phone: normPhone, passcode: passcode?.trim(), mode: 'staff' }
                    : { courseId, name: normName, phone: normPhone, mode: 'student' };

            const res = await fetch('/api/v1/auth/login', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Course-Id': courseId,
                },
                body: JSON.stringify(payload),
            });
            const contentType = res.headers.get('content-type') || '';
            if (!contentType.includes('application/json')) {
                return { success: false, message: 'שגיאה בחיבור לשרת האימות. נסה שוב בעוד רגע.' };
            }
            const json = await res.json().catch(() => null);
            if (!res.ok) {
                return { success: false, message: json?.error?.message || UNIFORM_AUTH_ERROR };
            }
            if (json?.success && json?.data?.profile && json?.data?.customToken) {
                const serverProfile: UserProfile = json.data.profile;
                const signedIn = await signInWithCourseCustomToken(json.data.customToken);
                if (!signedIn) {
                    return { success: false, message: 'שגיאה בחיבור לשירות האימות. נסה שוב או רענן את העמוד.' };
                }
                setSessionProfile(serverProfile);
                return { success: true };
            }
            return { success: false, message: UNIFORM_AUTH_ERROR };
        } catch (serverErr) {
            console.error('[AUTH] Server login request failed:', serverErr);
            return { success: false, message: 'שרת האימות אינו זמין כרגע. נסה שוב בעוד רגע.' };
        }
    };

    const loginStudent = async (name: string, phone: string): Promise<{ success: boolean; message?: string }> => {
        return performServerLogin('student', name, phone);
    };

    const loginStaffWithStaticPasscode = async (
        name: string,
        phone: string,
        passcode: string
    ): Promise<{ success: boolean; message?: string }> => {
        return performServerLogin('staff', name, phone, passcode);
    };

    const logout = async () => {
        setSessionProfile(null);
        setAuthCourseId(null);
        setIsSuperAdmin(false);
        try {
            await signOut(auth);
        } catch (err) {
            console.warn('Sign out error:', err);
        }
    };

    return (
        <AuthContext.Provider
            value={{
                user,
                profile,
                role,
                isSuperAdmin,
                authCourseId,
                loading,
                loginStudent,
                loginStaffWithStaticPasscode,
                logout,
            }}
        >
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = (): AuthContextType => {
    const context = useContext(AuthContext);
    if (!context) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
};
