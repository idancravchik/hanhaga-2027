import React, { createContext, useCallback, useContext, useState, useEffect, ReactNode } from 'react';
import { onIdTokenChanged, signInAnonymously, signInWithCustomToken, signOut, User } from 'firebase/auth';
import { getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import { auth, db } from '@/config/firebase';
import { courseColRef, courseConfigDocRef, courseItemDocRef } from '@/config/paths';
import { useCourse } from '@/context/CourseContext';
import { UserProfile, UserRole } from '@/types/user';
import { normalizeName, normalizePhone } from '@/utils/normalize';

interface AuthContextType {
    user: User | null;
    profile: UserProfile | null;
    role: UserRole | null;
    isSuperAdmin: boolean;
    loading: boolean;
    loginStudent: (name: string, phone: string, usersList: UserProfile[]) => Promise<{ success: boolean; message?: string }>;
    requestStaffOTP: (phone: string, name: string, usersList: UserProfile[]) => Promise<{ success: boolean; step?: 'otp'; message?: string; roleFound?: UserRole }>;
    verifyStaffOTP: (otp: string, pendingUser?: UserProfile | null) => Promise<{ success: boolean; message?: string }>;
    loginStaffWithStaticPasscode: (name: string, phone: string, passcode: string, usersList: UserProfile[], customPasscodeHash?: string | null) => Promise<{ success: boolean; message?: string }>;
    logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const STORAGE_KEY_PREFIX = 'hanhaga_profile_';
const SESSION_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours
const UNIFORM_AUTH_ERROR = 'פרטי ההתחברות שגויים או שאינם מורשים בכרטיסייה זו.';

// Fallback SHA-256 digest of the authorized staff passcode (used when server endpoint is offline/unavailable)
const AUTHORIZED_PASSCODE_HASH = '2441b25cc6a2a3d9831706510f8de574dd684da6a26bce45d3c7e896543a4608';

const getCourseStorageKey = (courseId: string): string => {
    return courseId ? `${STORAGE_KEY_PREFIX}${courseId}` : '';
};

const computeSHA256 = (str: string): string => {
    function rightRotate(value: number, amount: number) {
        return (value >>> amount) | (value << (32 - amount));
    }
    const mathPow = Math.pow;
    const maxWord = mathPow(2, 32);
    let result = '';
    const words: number[] = [];
    const asciiBitLength = str.length * 8;
    const hash: number[] = [];
    const k: number[] = [];
    let primeCounter = 0;
    const isComposite: Record<number, boolean> = {};

    for (let candidate = 2; primeCounter < 64; candidate++) {
        if (!isComposite[candidate]) {
            for (let i = 0; i < 313; i += candidate) {
                isComposite[i] = true;
            }
            hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
            k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
        }
    }

    str += '\x80';
    while ((str.length % 64) !== 56) str += '\x00';
    for (let i = 0; i < str.length; i++) {
        const j = str.charCodeAt(i);
        if (j >> 8) return '';
        words[i >> 2] |= j << ((3 - i) % 4) * 8;
    }
    words[words.length] = ((asciiBitLength / maxWord) | 0);
    words[words.length] = (asciiBitLength) | 0;

    for (let j = 0; j < words.length;) {
        const w = words.slice(j, (j += 16));
        const oldHash = [...hash];
        hash.length = 8;

        for (let i = 0; i < 64; i++) {
            const w15 = w[i - 15];
            const w2 = w[i - 2];
            const a = hash[0];
            const e = hash[4];
            const temp1 =
                hash[7] +
                (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
                ((e & hash[5]) ^ (~e & hash[6])) +
                k[i] +
                (w[i] =
                    i < 16
                        ? w[i]
                        : (w[i - 16] +
                              (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                              w[i - 7] +
                              (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
                          0);
            const temp2 =
                (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
                ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));

            hash.unshift((temp1 + temp2) | 0);
            hash[4] = (hash[4] + temp1) | 0;
        }

        for (let i = 0; i < 8; i++) {
            hash[i] = (hash[i] + oldHash[i]) | 0;
        }
    }

    for (let i = 0; i < 8; i++) {
        for (let j = 3; j >= 0; j--) {
            const b = (hash[i] >> (8 * j)) & 255;
            result += (b < 16 ? '0' : '') + b.toString(16);
        }
    }
    return result;
};

const isPasscodeValid = (passcode?: string | null, customPasscodeHash?: string | null): boolean => {
    if (!passcode) return false;
    const clean = passcode.trim();
    if (!clean) return false;

    const normalizedCustom = typeof customPasscodeHash === 'string' ? customPasscodeHash.trim().toLowerCase() : '';
    if (normalizedCustom && /^[a-f0-9]{64}$/.test(normalizedCustom)) {
        return computeSHA256(clean) === normalizedCustom;
    }

    if (computeSHA256(clean) === AUTHORIZED_PASSCODE_HASH) {
        return true;
    }
    const envPasscode = (import.meta.env.VITE_STAFF_PASSCODE || '').trim();
    if (envPasscode && clean === envPasscode) {
        return true;
    }
    return false;
};

const getStaffToken = (phone: string = '', passcode?: string, customPasscodeHash?: string | null) => {
    const normPhone = normalizePhone(phone);
    if (!normPhone) return '';
    const cleanCustom = typeof customPasscodeHash === 'string' ? customPasscodeHash.trim().toLowerCase() : '';
    const hash =
        cleanCustom && /^[a-f0-9]{64}$/.test(cleanCustom)
            ? cleanCustom
            : passcode?.trim()
                ? computeSHA256(passcode.trim())
                : AUTHORIZED_PASSCODE_HASH;
    try {
        return btoa(`${normPhone}:${hash.substring(0, 16)}`);
    } catch {
        return '';
    }
};

const isValidStaffToken = (phone: string = '', token?: string, customPasscodeHash?: string | null): boolean => {
    if (!phone || !token) return false;
    const normPhone = normalizePhone(phone);
    const cleanCustom = typeof customPasscodeHash === 'string' ? customPasscodeHash.trim().toLowerCase() : '';

    if (cleanCustom && /^[a-f0-9]{64}$/.test(cleanCustom)) {
        return token === btoa(`${normPhone}:${cleanCustom.substring(0, 16)}`);
    }

    const envPasscode = (import.meta.env.VITE_STAFF_PASSCODE || '').trim();
    const validTokens = [
        btoa(`${normPhone}:${AUTHORIZED_PASSCODE_HASH.substring(0, 16)}`),
        envPasscode ? btoa(`${normPhone}:${computeSHA256(envPasscode).substring(0, 16)}`) : '',
        envPasscode ? btoa(`${normPhone}:${envPasscode}`) : ''
    ].filter(Boolean);

    if (validTokens.includes(token)) {
        return true;
    }

    // Before config/settings resolves on initial mount, allow well-formed 16-hex digest tokens
    // and enforce exact match against config/settings in verifyStaffSession.
    if (customPasscodeHash === undefined) {
        try {
            const decoded = atob(token);
            const [tokenPhone, prefix] = decoded.split(':');
            return tokenPhone === normPhone && /^[a-f0-9]{16}$/i.test(prefix || '');
        } catch {
            return false;
        }
    }

    return false;
};

const readStoredProfile = (courseId: string): UserProfile | null => {
    const storageKey = getCourseStorageKey(courseId);
    if (!storageKey || typeof window === 'undefined') return null;
    try {
        const raw = localStorage.getItem(storageKey);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
            if (parsed.expiresAt && Date.now() > parsed.expiresAt) {
                localStorage.removeItem(storageKey);
                return null;
            }
            const p = parsed.profile || parsed;
            if (!p) return null;

            // SEC-05: Prevent client-side role escalation via localStorage tampering
            if (p.role && p.role !== 'student') {
                const phone = p.phone || p.id;
                if (!phone || !isValidStaffToken(phone, parsed.staffToken)) {
                    console.warn('[SECURITY] Forged or unverified staff session detected in localStorage. Clearing session.');
                    localStorage.removeItem(storageKey);
                    return null;
                }
            }
            return p;
        }
        return null;
    } catch {
        return null;
    }
};

async function findCourseUserDocByPhone(courseId: string, normPhone: string): Promise<{ id: string; data: Record<string, any> } | null> {
    const directSnap = await getDoc(courseItemDocRef(db, courseId, 'users', normPhone));
    if (directSnap.exists()) {
        return { id: directSnap.id, data: directSnap.data() };
    }
    const qSnap = await getDocs(
        query(courseColRef(db, courseId, 'users'), where('phone', '==', normPhone), limit(1))
    );
    if (!qSnap.empty) {
        const first = qSnap.docs[0];
        return { id: first.id, data: first.data() };
    }
    return null;
}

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
    const { courseId, routeMode, isInactiveCourse, loading: courseLoading } = useCourse();

    const [user, setUser] = useState<User | null>(null);
    const [isSuperAdmin, setIsSuperAdmin] = useState<boolean>(false);
    const [authCourseId, setAuthCourseId] = useState<string | null>(null);
    const [profile, setProfile] = useState<UserProfile | null>(() => readStoredProfile(courseId));
    const [loading, setLoading] = useState(true);
    const [pendingStaffUser, setPendingStaffUser] = useState<UserProfile | null>(null);

    // Reload course-scoped localStorage profile whenever active courseId changes
    useEffect(() => {
        setProfile(readStoredProfile(courseId));
        setPendingStaffUser(null);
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

    // Ensure anonymous fallback auth when inside an active course (never overwrite a super_admin or active Firebase session)
    useEffect(() => {
        if (loading || courseLoading) return;
        if (routeMode !== 'course' || isInactiveCourse) return;
        if (!auth.currentUser) {
            signInAnonymously(auth).catch((err) => {
                console.error('Anonymous auth error:', err);
            });
        }
    }, [loading, courseLoading, routeMode, isInactiveCourse, user]);

    const ensureAuth = async () => {
        if (auth.currentUser && !isSuperAdmin && authCourseId && courseId && authCourseId !== courseId) {
            try {
                await signOut(auth);
            } catch (err) {
                console.warn('Sign out before re-auth error:', err);
            }
        }
        if (!auth.currentUser) {
            try {
                await signInAnonymously(auth);
            } catch (err) {
                console.error('Ensure auth error:', err);
            }
        }
    };

    const setSessionProfile = useCallback(
        (p: UserProfile | null, usedPasscode?: string) => {
            setProfile(p);
            const storageKey = getCourseStorageKey(courseId);
            if (!storageKey) return;
            if (p) {
                const expiresAt = Date.now() + SESSION_DURATION_MS;
                const staffToken = (p.role && p.role !== 'student') ? getStaffToken(p.phone || p.id || '', usedPasscode) : undefined;
                localStorage.setItem(storageKey, JSON.stringify({ profile: p, expiresAt, staffToken }));
            } else {
                localStorage.removeItem(storageKey);
            }
        },
        [courseId]
    );

    // Clear stale localStorage session if the active Firebase custom-token claims belong to a different course
    useEffect(() => {
        if (loading || routeMode !== 'course' || !courseId || !profile) return;
        if (isSuperAdmin) return;
        if (authCourseId && authCourseId !== courseId) {
            console.warn(`[AUTH] Active Firebase token is scoped to course "${authCourseId}", not "${courseId}". Clearing stale session.`);
            setSessionProfile(null);
        }
    }, [loading, routeMode, courseId, profile, isSuperAdmin, authCourseId, setSessionProfile]);

    // Security Guard: Verify privileged roles (admin, instructor, assistant, inspector) to prevent client-side role escalation
    useEffect(() => {
        if (loading || !courseId || !profile || profile.role === 'student') return;
        if (!isSuperAdmin && authCourseId && authCourseId !== courseId) return;
        const rawPhone = profile.phone || profile.id;
        if (!rawPhone) return;
        const normPhone = normalizePhone(rawPhone);

        const verifyStaffSession = async () => {
            try {
                await ensureAuth();
                const [foundDoc, configSnap] = await Promise.all([
                    findCourseUserDocByPhone(courseId, normPhone),
                    getDoc(courseConfigDocRef(db, courseId)).catch(() => null),
                ]);

                const storageKey = getCourseStorageKey(courseId);
                const rawStored = storageKey ? localStorage.getItem(storageKey) : null;
                let storedStaffToken: string | undefined;
                if (rawStored) {
                    try {
                        storedStaffToken = JSON.parse(rawStored)?.staffToken;
                    } catch {
                        storedStaffToken = undefined;
                    }
                }
                const isFirebaseVerifiedUser = Boolean(auth.currentUser && !auth.currentUser.isAnonymous);
                const customHash = configSnap && configSnap.exists() ? (configSnap.data()?.staffPasscodeHash || null) : null;
                if (!isFirebaseVerifiedUser && !isValidStaffToken(normPhone, storedStaffToken, customHash)) {
                    console.warn('[SECURITY] Staff session token mismatch for course config. Clearing session.');
                    setSessionProfile(null);
                    return;
                }

                if (foundDoc) {
                    const data = foundDoc.data;
                    if (data.role !== profile.role) {
                        console.warn('[SECURITY] Role mismatch detected! Demoting session.');
                        setSessionProfile({ ...profile, role: (data.role || 'student') });
                    }
                } else {
                    const bootstrapPhone = normalizePhone(import.meta.env.VITE_ADMIN_BOOTSTRAP_PHONE || '');
                    if (!bootstrapPhone || normPhone !== bootstrapPhone) {
                        console.warn('[SECURITY] Forged staff profile detected! Clearing session.');
                        setSessionProfile(null);
                    }
                }
            } catch (err) {
                console.warn('Role verification check failed:', err);
            }
        };
        void verifyStaffSession();
    }, [loading, isSuperAdmin, authCourseId, courseId, profile?.role, profile?.id, profile?.phone, setSessionProfile]);

    const role: UserRole | null = profile?.role ? (profile.role.toLowerCase() as UserRole) : null;

    const signInWithCourseCustomToken = async (customToken?: string | null): Promise<boolean> => {
        if (customToken) {
            try {
                if (auth.currentUser && !isSuperAdmin && authCourseId && courseId && authCourseId !== courseId) {
                    await signOut(auth);
                }
                await signInWithCustomToken(auth, customToken);
                const tokenResult = await auth.currentUser?.getIdTokenResult();
                const claims = tokenResult?.claims || {};
                setIsSuperAdmin(claims.isSuperAdmin === true);
                setAuthCourseId(typeof claims.courseId === 'string' ? claims.courseId : null);
            } catch (tokenErr) {
                console.warn('signInWithCustomToken fallback to ensureAuth:', tokenErr);
                await ensureAuth();
            }
        } else {
            await ensureAuth();
        }
        return Boolean(auth.currentUser);
    };

    // Student Login: Validates against server endpoint first, falling back to user list or direct Firestore lookup
    const loginStudent = async (name: string, phone: string, usersList: UserProfile[]): Promise<{ success: boolean; message?: string }> => {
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

        // 1. Prioritize server-side authenticated login endpoint with custom token
        try {
            const res = await fetch('/api/v1/auth/login', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Course-Id': courseId,
                },
                body: JSON.stringify({ courseId, name: normName, phone: normPhone, mode: 'student' }),
            });
            const contentType = res.headers.get('content-type') || '';
            if (contentType.includes('application/json')) {
                if (res.ok) {
                    const json = await res.json();
                    if (json.success && json.data?.profile) {
                        const serverProfile: UserProfile = json.data.profile;
                        const signedIn = await signInWithCourseCustomToken(json.data.customToken);
                        if (!signedIn) {
                            return { success: false, message: 'שגיאה בחיבור לשירות האימות. נסה שוב או רענן את העמוד.' };
                        }
                        setSessionProfile(serverProfile);
                        return { success: true };
                    }
                } else if (res.status === 400 || res.status === 401 || res.status === 403) {
                    const json = await res.json().catch(() => null);
                    return { success: false, message: json?.error?.message || UNIFORM_AUTH_ERROR };
                }
            }
        } catch (serverErr) {
            console.warn('[AUTH] Server endpoint unreachable, falling back to direct Firestore:', serverErr);
        }

        let found = (usersList || []).find((u) => {
            const uName = normalizeName(u.name || u.fullName);
            const uPhone = normalizePhone(u.phone || u.id);
            return uName === normName && uPhone === normPhone;
        });

        // Cold-load direct document lookup: resolves race conditions when usersList is not yet loaded
        if (!found) {
            try {
                await ensureAuth();
                const foundDoc = await findCourseUserDocByPhone(courseId, normPhone);
                if (foundDoc) {
                    const uName = normalizeName(foundDoc.data.name || foundDoc.data.fullName);
                    if (uName === normName) {
                        found = { id: foundDoc.id, phone: foundDoc.id, ...foundDoc.data } as UserProfile;
                    }
                }
            } catch (err) {
                console.warn('Direct user lookup fallback failed:', err);
            }
        }

        if (!found) {
            return { success: false, message: UNIFORM_AUTH_ERROR };
        }

        const userRole = (found.role || 'student').toLowerCase() as UserRole;
        if (userRole !== 'student') {
            return { success: false, message: UNIFORM_AUTH_ERROR };
        }

        await ensureAuth();
        if (!auth.currentUser) {
            return { success: false, message: 'שגיאה בחיבור לשירות האימות. נסה שוב או רענן את העמוד.' };
        }
        const fullProfile: UserProfile = { ...found, role: 'student' };
        setSessionProfile(fullProfile);
        return { success: true };
    };

    // Request Staff OTP via Firebase Phone Auth (with Cold-Load Firestore Fallback)
    const requestStaffOTP = async (
        phone: string,
        name: string,
        usersList: UserProfile[]
    ): Promise<{ success: boolean; step?: 'otp'; message?: string; roleFound?: UserRole }> => {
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

        let found = (usersList || []).find((u) => {
            const uName = normalizeName(u.name || u.fullName);
            const uPhone = normalizePhone(u.phone || u.id);
            return matchesStaffName(normName, uName) && uPhone === normPhone;
        });

        // Cold-load direct document lookup fallback when usersList is empty on initial LoginView load
        if (!found) {
            try {
                await ensureAuth();
                const foundDoc = await findCourseUserDocByPhone(courseId, normPhone);
                if (foundDoc) {
                    const uName = normalizeName(foundDoc.data.name || foundDoc.data.fullName);
                    if (matchesStaffName(normName, uName)) {
                        found = { id: foundDoc.id, phone: foundDoc.id, ...foundDoc.data } as UserProfile;
                    }
                }
            } catch (err) {
                console.warn('Direct staff OTP lookup error:', err);
            }
        }

        if (!found) {
            return { success: false, message: UNIFORM_AUTH_ERROR };
        }

        const userRole = (found.role || 'student').toLowerCase() as UserRole;
        if (userRole === 'student') {
            return { success: false, message: UNIFORM_AUTH_ERROR };
        }

        setPendingStaffUser(found);

        try {
            const formattedPhone = normPhone.startsWith('0') ? '+972' + normPhone.substring(1) : normPhone;
            const { RecaptchaVerifier, signInWithPhoneNumber } = await import('firebase/auth');

            // @ts-ignore
            if (!window.recaptchaVerifier) {
                // @ts-ignore
                window.recaptchaVerifier = new RecaptchaVerifier(auth, 'recaptcha-container', {
                    size: 'invisible',
                });
            }

            // @ts-ignore
            const confirmationResult = await signInWithPhoneNumber(auth, formattedPhone, window.recaptchaVerifier);
            // @ts-ignore
            window.confirmationResult = confirmationResult;

            return { success: true, step: 'otp', roleFound: userRole };
        } catch (error: any) {
            console.error('Firebase SMS Error:', error);
            // @ts-ignore
            window.recaptchaVerifier = null;
            if (error?.code === 'auth/too-many-requests') {
                return { success: false, message: 'נשלחו יותר מדי בקשות. נסה שוב מאוחר יותר או השתמש בקוד גישה סטטי.' };
            }
            return { success: false, message: `שגיאה בשליחת SMS: ${error?.message || error}` };
        }
    };

    // Verify Staff OTP
    const verifyStaffOTP = async (otp: string, pendingUserOverride?: UserProfile | null): Promise<{ success: boolean; message?: string }> => {
        const cleanOtp = (otp || '').replace(/\D/g, '');
        if (!cleanOtp || cleanOtp.length !== 6) return { success: false, message: 'הזן קוד בן 6 ספרות' };

        const targetUser = pendingUserOverride || pendingStaffUser;

        try {
            // @ts-ignore
            if (!window.confirmationResult) {
                return { success: false, message: 'פג תוקף הבקשה. נסה לשלוח קוד מחדש.' };
            }

            // @ts-ignore
            await window.confirmationResult.confirm(cleanOtp);

            if (targetUser) {
                setSessionProfile(targetUser);
            }
            setPendingStaffUser(null);
            return { success: true };
        } catch {
            return { success: false, message: 'קוד אימות שגוי. נסה שוב.' };
        }
    };

    // Staff Login via Static Passcode (with server-side custom token attempt + strict client fallback)
    const loginStaffWithStaticPasscode = async (
        name: string,
        phone: string,
        passcode: string,
        usersList: UserProfile[],
        customPasscodeHash?: string | null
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

        // 1. Prioritize server-side authenticated login endpoint with custom token
        try {
            const res = await fetch('/api/v1/auth/login', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Course-Id': courseId,
                },
                body: JSON.stringify({ courseId, name: normName, phone: normPhone, passcode, mode: 'staff' }),
            });
            const contentType = res.headers.get('content-type') || '';
            if (contentType.includes('application/json')) {
                if (res.ok) {
                    const json = await res.json();
                    if (json.success && json.data?.profile) {
                        const serverProfile: UserProfile = json.data.profile;
                        const signedIn = await signInWithCourseCustomToken(json.data.customToken);
                        if (!signedIn) {
                            return { success: false, message: 'שגיאה בחיבור לשירות האימות. נסה שוב או רענן את העמוד.' };
                        }
                        setSessionProfile(serverProfile, passcode);
                        return { success: true };
                    }
                } else if (res.status === 400 || res.status === 401 || res.status === 403) {
                    const json = await res.json().catch(() => null);
                    return { success: false, message: json?.error?.message || UNIFORM_AUTH_ERROR };
                }
            }
        } catch (serverErr) {
            console.warn('[AUTH] Server staff login unreachable, falling back to direct client validation:', serverErr);
        }

        // 2. Fallback to client-side validation if offline or server unreachable
        if (!isPasscodeValid(passcode, customPasscodeHash)) {
            return { success: false, message: 'קוד גישה סטטי שגוי' };
        }

        // Strict lookup in usersList requiring BOTH phone and name match
        let found = (usersList || []).find((u) => {
            const uPhone = normalizePhone(u.phone || u.id);
            if (uPhone !== normPhone) return false;
            const uName = normalizeName(u.name || u.fullName);
            return matchesStaffName(normName, uName);
        });

        // Cold-load direct document lookup fallback
        if (!found) {
            try {
                await ensureAuth();
                const foundDoc = await findCourseUserDocByPhone(courseId, normPhone);
                if (foundDoc) {
                    const uName = normalizeName(foundDoc.data.name || foundDoc.data.fullName);
                    if (matchesStaffName(normName, uName)) {
                        found = { id: foundDoc.id, phone: foundDoc.id, ...foundDoc.data } as UserProfile;
                    }
                }
            } catch (err) {
                console.warn('Direct staff lookup error:', err);
            }
        }

        // Bootstrap Admin Fallback
        const bootstrapName = import.meta.env.VITE_ADMIN_BOOTSTRAP_NAME;
        const bootstrapPhone = normalizePhone(import.meta.env.VITE_ADMIN_BOOTSTRAP_PHONE || '');

        if (!found && bootstrapPhone && normPhone === bootstrapPhone && bootstrapName) {
            if (matchesStaffName(normName, bootstrapName)) {
                const masterAdmin: UserProfile = {
                    id: normPhone,
                    name: bootstrapName,
                    fullName: bootstrapName,
                    phone: normPhone,
                    role: 'admin',
                    school: 'מנהלה',
                    tags: []
                };
                await ensureAuth();
                if (!auth.currentUser) {
                    return { success: false, message: 'שגיאה בחיבור לשירות האימות. נסה שוב או רענן את העמוד.' };
                }
                setSessionProfile(masterAdmin, passcode);
                return { success: true };
            }
        }

        if (!found) {
            return { success: false, message: UNIFORM_AUTH_ERROR };
        }

        const userRole = (found.role || 'student').toLowerCase() as UserRole;
        if (userRole === 'student') {
            return { success: false, message: UNIFORM_AUTH_ERROR };
        }

        await ensureAuth();
        if (!auth.currentUser) {
            return { success: false, message: 'שגיאה בחיבור לשירות האימות. נסה שוב או רענן את העמוד.' };
        }
        setSessionProfile(found, passcode);
        return { success: true };
    };

    const logout = async () => {
        setSessionProfile(null);
        setPendingStaffUser(null);
        setAuthCourseId(null);
        setIsSuperAdmin(false);
        try {
            await signOut(auth);
        } catch (err) {
            console.warn('Sign out error:', err);
        }
        if (routeMode === 'course' && !isInactiveCourse) {
            try {
                await signInAnonymously(auth);
            } catch (err) {
                console.error('Sign in anonymously error on logout:', err);
            }
        }
    };

    return (
        <AuthContext.Provider
            value={{
                user,
                profile,
                role,
                isSuperAdmin,
                loading,
                loginStudent,
                requestStaffOTP,
                verifyStaffOTP,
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
