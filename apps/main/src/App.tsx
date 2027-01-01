import React, { useState, useEffect, useCallback } from 'react';
import { onSnapshot, deleteDoc, limit, query, where } from 'firebase/firestore';
import { AlertTriangle, ArrowRight, Lock, Loader2, ShieldAlert } from 'lucide-react';

import { Toast } from './components/ui/Toast';
import { Modal } from './components/ui/Modal';
import { A2HSPrompt } from './components/A2HSPrompt';
import { UpdatePromptToast } from './components/ui/UpdatePromptToast';
import { ProtectedRoute } from './components/ProtectedRoute';
import { CourseProvider, useCourse } from './context/CourseContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { auth, db } from './config/firebase';
import { courseColRef, courseConfigDocRef, courseItemDocRef } from './config/paths';
import { UserProfile, UserRole } from './types/user';
import { ModalState, ToastState, ToastType } from './types/ui';
import { CourseAnnouncement } from './types/announcement';

const LoginView = React.lazy(() => import('./views/LoginView'));
const CourseGatewayView = React.lazy(() => import('./views/CourseGatewayView'));
const ControlPortal = React.lazy(() => import('./views/control/ControlPortal'));
const AdminView = React.lazy(() => import('./views/AdminView'));
const InstructorView = React.lazy(() => import('./views/InstructorView'));
const StudentView = React.lazy(() => import('./views/StudentView'));

const SUPER_ADMIN_PREVIEW_PROFILE: UserProfile = {
    id: 'super_admin_course_manager',
    name: 'מנהל מערכת ראשי',
    fullName: 'מנהל מערכת ראשי',
    phone: '0000000000',
    role: 'admin',
    school: 'מרכז שליטה',
    tags: [],
};

const ViewSkeleton: React.FC = () => (
    <div className="flex flex-col items-center justify-center min-h-[60vh] p-6 text-center" dir="rtl" aria-busy="true" aria-live="polite">
        <Loader2 className="animate-spin text-[#1a73e8] mb-3" size={36} />
        <p className="text-[14px] text-[#5f6368] font-medium animate-pulse">טוען תצוגה...</p>
    </div>
);

const AppContent: React.FC = () => {
    const {
        routeMode,
        courseId,
        currentCourse,
        loading: courseLoading,
        error: courseError,
        isInactiveCourse,
        isReadOnlyArchive,
        goToCourse,
        goToGateway,
        goToControl,
    } = useCourse();
    const { user, profile, isSuperAdmin, authCourseId, loading: authLoading, logout } = useAuth();
    const hasVerifiedCourseToken =
        !authLoading &&
        Boolean(user && !user.isAnonymous) &&
        (isSuperAdmin || Boolean(courseId && authCourseId === courseId));

    const effectiveProfile: UserProfile | null =
        profile || (isSuperAdmin && routeMode === 'course' ? SUPER_ADMIN_PREVIEW_PROFILE : null);

    const [view, setViewInternal] = useState<string>(() => {
        return effectiveProfile ? (effectiveProfile.role || 'student').toLowerCase() : 'login';
    });

    useEffect(() => {
        if (routeMode !== 'course') return;
        if (effectiveProfile) {
            setViewInternal((effectiveProfile.role || 'student').toLowerCase());
        } else {
            setViewInternal('login');
        }
    }, [effectiveProfile, routeMode]);

    const setView = useCallback(
        (newView: string, push = true) => {
            if (newView === 'login') {
                if (!profile && isSuperAdmin) {
                    goToControl();
                    return;
                }
                void logout();
            }
            setViewInternal(newView);
            if (push) {
                window.history.pushState({ view: newView }, '', '');
            }
        },
        [profile, isSuperAdmin, goToControl, logout]
    );

    const [usersList, setUsersList] = useState<UserProfile[]>([]);
    const [usersLoaded, setUsersLoaded] = useState(false);
    const [exams, setExams] = useState<any[]>([]);
    const [grades, setGrades] = useState<Record<string, any>>({});
    const [attendance, setAttendance] = useState<Record<string, any>>({});
    const [notes, setNotes] = useState<Record<string, any>>({});
    const [siteSettings, setSiteSettings] = useState<any>(null);
    const [eventsList, setEventsList] = useState<any[]>([]);
    const [announcements, setAnnouncements] = useState<CourseAnnouncement[]>([]);

    const [toast, setToast] = useState<ToastState>({ show: false, message: '', type: 'success' });
    const [modal, setModal] = useState<ModalState>({ show: false, title: '', message: '', isConfirm: false });

    const showToast = useCallback((message: string, type: ToastType = 'success') => {
        setToast({ show: true, message, type });
        setTimeout(() => setToast((prev) => ({ ...prev, show: false })), 3000);
    }, []);

    const showAlert = useCallback((title: string, message: string) => {
        setModal({
            show: true,
            title,
            message,
            isConfirm: false,
            onConfirm: () => setModal((m) => ({ ...m, show: false })),
        });
    }, []);

    const canAccessCourseData = Boolean(
        routeMode === 'course' &&
            !courseLoading &&
            currentCourse &&
            courseId &&
            (!isInactiveCourse || isSuperAdmin)
    );

    // Clear all course-scoped state when switching courses or leaving a course
    useEffect(() => {
        setSiteSettings(null);
        setUsersList([]);
        setUsersLoaded(false);
        setExams([]);
        setGrades({});
        setAttendance({});
        setNotes({});
        setEventsList([]);
        setAnnouncements([]);
    }, [courseId, routeMode]);

    // Public course configuration subscription (needed on LoginView for isSiteClosed and passcode hash)
    useEffect(() => {
        if (!canAccessCourseData) return;
        const unsubSettings = onSnapshot(
            courseConfigDocRef(db, courseId),
            (d) => {
                if (d.exists()) {
                    setSiteSettings(d.data());
                } else {
                    setSiteSettings(null);
                }
            },
            (err) => {
                console.warn('Failed to subscribe to course config:', err);
            }
        );
        return () => unsubSettings();
    }, [canAccessCourseData, courseId]);

    // Role-scoped real-time announcements subscription (public 'all' visible on LoginView before login)
    useEffect(() => {
        if (!canAccessCourseData || !courseId || authLoading) {
            if (!canAccessCourseData || !courseId) {
                setAnnouncements([]);
            }
            return;
        }

        const normalizeTimestamp = (value: unknown): string => {
            if (!value) return new Date().toISOString();
            if (typeof value === 'string') return value;
            if (
                typeof value === 'object' &&
                value !== null &&
                'toDate' in value &&
                typeof (value as { toDate: () => Date }).toDate === 'function'
            ) {
                return (value as { toDate: () => Date }).toDate().toISOString();
            }
            return '';
        };

        const role = effectiveProfile?.role;
        const announcementsCol = courseColRef(db, courseId, 'announcements');
        let announcementsQuery;

        if (isSuperAdmin || (hasVerifiedCourseToken && role === 'admin')) {
            announcementsQuery = query(announcementsCol, limit(50));
        } else if (hasVerifiedCourseToken && role && ['instructor', 'assistant', 'inspector'].includes(role)) {
            announcementsQuery = query(announcementsCol, where('audience', 'in', ['all', 'staff']), limit(50));
        } else if (hasVerifiedCourseToken && role === 'student') {
            announcementsQuery = query(announcementsCol, where('audience', 'in', ['all', 'students']), limit(50));
        } else {
            announcementsQuery = query(announcementsCol, where('audience', '==', 'all'), limit(50));
        }

        const unsubAnnouncements = onSnapshot(
            announcementsQuery,
            (snapshot) => {
                const list = snapshot.docs
                    .map((d) => {
                        const raw = d.data() as Record<string, unknown>;
                        return {
                            ...raw,
                            id: d.id,
                            createdAt: normalizeTimestamp(raw.createdAt),
                            updatedAt: normalizeTimestamp(raw.updatedAt),
                        } as CourseAnnouncement;
                    })
                    .sort((a, b) => {
                        const timeA = a.createdAt ? Date.parse(a.createdAt) : 0;
                        const timeB = b.createdAt ? Date.parse(b.createdAt) : 0;
                        return (Number.isNaN(timeB) ? 0 : timeB) - (Number.isNaN(timeA) ? 0 : timeA);
                    });
                setAnnouncements(list);
            },
            (err) => {
                console.warn('Announcements subscription error:', err);
            }
        );

        return () => unsubAnnouncements();
    }, [canAccessCourseData, courseId, authLoading, isSuperAdmin, hasVerifiedCourseToken, effectiveProfile]);

    // SEC-HIGH-02: Gate authenticated Firestore subscriptions (exams, users, events) until a verified profile is active
    useEffect(() => {
        if (!canAccessCourseData || !hasVerifiedCourseToken || !effectiveProfile) {
            setUsersList([]);
            setUsersLoaded(false);
            setExams([]);
            setEventsList([]);
            return;
        }

        const examsCol = courseColRef(db, courseId, 'exams');
        const examsQuery =
            effectiveProfile.role === 'student'
                ? query(examsCol, where('isStudentVisible', '==', true))
                : examsCol;

        const unsubExams = onSnapshot(
            examsQuery,
            (s) => setExams(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
            (err) => console.warn('Exams subscription error:', err)
        );

        // SEC-02: Isolate user list to staff only. Students never receive the full roster.
        let unsubUsers = () => {};
        if (effectiveProfile.role !== 'student') {
            unsubUsers = onSnapshot(
                courseColRef(db, courseId, 'users'),
                (s) => {
                    setUsersList(
                        s.docs.map(
                            (d) => ({ id: d.id, phone: d.id, firestoreId: d.id, ...d.data() } as unknown as UserProfile)
                        )
                    );
                    setUsersLoaded(true);
                },
                (err) => {
                    console.warn('Users subscription error:', err);
                    setUsersLoaded(true);
                    if ((err as { code?: string })?.code === 'permission-denied') {
                        showToast('אין הרשאה לטעון את נתוני הקורס — אנא התחבר מחדש', 'error');
                    }
                }
            );
        } else if (effectiveProfile.role === 'student' && effectiveProfile.id) {
            unsubUsers = onSnapshot(
                courseItemDocRef(db, courseId, 'users', effectiveProfile.id),
                (d) => {
                    if (d.exists()) {
                        setUsersList([
                            { id: d.id, phone: d.id, firestoreId: d.id, ...d.data() } as unknown as UserProfile,
                        ]);
                    }
                    setUsersLoaded(true);
                },
                (err) => {
                    console.warn('Student user subscription error:', err);
                    setUsersLoaded(true);
                    if ((err as { code?: string })?.code === 'permission-denied') {
                        showToast('אין הרשאה לטעון את נתוני הקורס — אנא התחבר מחדש', 'error');
                    }
                }
            );
        } else {
            setUsersLoaded(true);
        }

        const unsubEvents = onSnapshot(
            courseColRef(db, courseId, 'events'),
            (s) => {
                const docs = s.docs.map((d) => ({ id: d.id, ...d.data() }));
                setEventsList(docs);
            },
            (err) => console.warn('Events subscription error:', err)
        );

        return () => {
            unsubExams();
            unsubUsers();
            unsubEvents();
        };
    }, [canAccessCourseData, courseId, hasVerifiedCourseToken, effectiveProfile, showToast]);

    // Scoped Data Fetching for Student vs Staff
    useEffect(() => {
        if (!canAccessCourseData || !hasVerifiedCourseToken || !effectiveProfile) {
            setGrades({});
            setAttendance({});
            setNotes({});
            return;
        }

        if (effectiveProfile.role === 'student') {
            const studentId = effectiveProfile.id || '';
            const unsubAtt = onSnapshot(
                courseItemDocRef(db, courseId, 'attendance', studentId),
                (d) => {
                    const m: Record<string, any> = {};
                    if (d.exists()) m[d.id] = { id: d.id, ...d.data() };
                    setAttendance(m);
                },
                (err) => console.warn('Attendance subscription error:', err)
            );
            return () => {
                unsubAtt();
            };
        } else {
            // Staff global sync within the active course
            const unsubGrades = onSnapshot(
                courseColRef(db, courseId, 'grades'),
                (s) => {
                    const m: Record<string, any> = {};
                    s.docs.forEach((d) => (m[d.id] = { id: d.id, ...d.data() }));
                    setGrades(m);
                },
                (err) => console.warn('Grades subscription error:', err)
            );
            const unsubAtt = onSnapshot(
                courseColRef(db, courseId, 'attendance'),
                (s) => {
                    const m: Record<string, any> = {};
                    s.docs.forEach((d) => (m[d.id] = { id: d.id, ...d.data() }));
                    setAttendance(m);
                },
                (err) => console.warn('Attendance subscription error:', err)
            );
            const unsubNotes = onSnapshot(
                courseColRef(db, courseId, 'notes'),
                (s) => {
                    const m: Record<string, any> = {};
                    s.docs.forEach((d) => (m[d.id] = { id: d.id, ...d.data() }));
                    setNotes(m);
                },
                (err) => console.warn('Notes subscription error:', err)
            );
            return () => {
                unsubGrades();
                unsubAtt();
                unsubNotes();
            };
        }
    }, [canAccessCourseData, courseId, hasVerifiedCourseToken, effectiveProfile]);

    // Student grades: subscribe strictly by deterministic doc ID; route verbal-only exams to grade_feedback
    useEffect(() => {
        if (!canAccessCourseData || !hasVerifiedCourseToken || !effectiveProfile || effectiveProfile.role !== 'student') {
            return;
        }
        const studentId = effectiveProfile.id || '';
        if (!studentId) {
            setGrades({});
            return;
        }
        const visibleExams = exams.filter((e) => e.isStudentVisible && e.id);
        setGrades({});
        if (visibleExams.length === 0) {
            return;
        }

        const unsubs = visibleExams.map((exam) => {
            const gradeId = `${studentId}_${exam.id}`;
            const targetCollection = exam.showVerbalOnly === true ? 'grade_feedback' : 'grades';
            return onSnapshot(
                courseItemDocRef(db, courseId, targetCollection, gradeId),
                (d) => {
                    setGrades((prev) => {
                        const next = { ...prev };
                        if (d.exists()) {
                            next[d.id] = { id: d.id, ...d.data() };
                        } else {
                            delete next[gradeId];
                        }
                        return next;
                    });
                },
                (err) => console.warn(`Student ${targetCollection} subscription error:`, err)
            );
        });

        return () => {
            unsubs.forEach((u) => u());
        };
    }, [canAccessCourseData, courseId, hasVerifiedCourseToken, effectiveProfile, exams]);

    // Check Site Closed status (strictly role-based, no hardcoded name bypass; never kicks super_admin)
    useEffect(() => {
        if (
            canAccessCourseData &&
            siteSettings?.isSiteClosed &&
            effectiveProfile &&
            effectiveProfile.role !== 'admin' &&
            !isSuperAdmin
        ) {
            setTimeout(() => {
                void logout();
                showAlert('המערכת סגורה', 'הי! האתר סגור כרגע לכניסה, ניפגש בהמשך!');
            }, 0);
        }
    }, [canAccessCourseData, siteSettings?.isSiteClosed, effectiveProfile, isSuperAdmin, logout, showAlert]);

    // Handle Browser Back / Forward for subviews within a course
    useEffect(() => {
        const handlePopState = (event: PopStateEvent) => {
            if (event.state && event.state.view) {
                setViewInternal(event.state.view);
            }
        };
        window.addEventListener('popstate', handlePopState);
        return () => window.removeEventListener('popstate', handlePopState);
    }, []);

    const deleteUser = async (userId: string) => {
        if (isReadOnlyArchive) {
            showToast('הקורס במצב ארכיון לקריאה בלבד — לא ניתן למחוק משתמשים', 'error');
            return;
        }
        if (!courseId || !userId) {
            showToast('מזהה משתמש או קורס לא תקין', 'error');
            return;
        }

        try {
            if (!auth.currentUser) {
                showToast('נדרשת התחברות מחדש כדי למחוק משתמש', 'error');
                return;
            }
            await deleteDoc(courseItemDocRef(db, courseId, 'users', userId));
            setUsersList((prev) => prev.filter((u) => u.id !== userId && u.phone !== userId));
            showToast('המשתמש נמחק בהצלחה');
        } catch (err: any) {
            console.error('Delete user error:', err);
            showToast(`שגיאה במחיקת המשתמש: ${err?.message || err}`, 'error');
        }
    };

    // 1. Super-Admin Control Portal (/control)
    if (routeMode === 'control') {
        return (
            <div className="min-h-screen bg-transparent font-sans text-[#202124]">
                <a
                    href="#main-content"
                    className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:right-3 focus:z-100 focus:px-4 focus:py-2.5 focus:bg-[#1a73e8] focus:text-white focus:font-medium focus:text-[14px] focus:rounded-lg focus:shadow-lg focus:outline-hidden focus:ring-2 focus:ring-white"
                >
                    דלג לתוכן המרכזי
                </a>
                <Toast toast={toast} />
                <Modal modal={modal} setModal={setModal} />
                <main id="main-content" tabIndex={-1} className="outline-hidden">
                    <React.Suspense fallback={<ViewSkeleton />}>
                        <ControlPortal showToast={showToast} onEnterCourse={(slug) => goToCourse(slug)} />
                    </React.Suspense>
                </main>
            </div>
        );
    }

    // 3. Root Course Selector Gateway (/)
    if (routeMode === 'gateway') {
        return (
            <div className="min-h-screen bg-transparent font-sans text-[#202124]">
                <a
                    href="#main-content"
                    className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:right-3 focus:z-100 focus:px-4 focus:py-2.5 focus:bg-[#1a73e8] focus:text-white focus:font-medium focus:text-[14px] focus:rounded-lg focus:shadow-lg focus:outline-hidden focus:ring-2 focus:ring-white"
                >
                    דלג לתוכן המרכזי
                </a>
                <Toast toast={toast} />
                <Modal modal={modal} setModal={setModal} />
                <A2HSPrompt />
                <UpdatePromptToast />
                <main id="main-content" tabIndex={-1} className="outline-hidden">
                    <React.Suspense fallback={<ViewSkeleton />}>
                        <CourseGatewayView />
                    </React.Suspense>
                </main>
            </div>
        );
    }

    // 4. Course Route (/c/:slug) Loading State
    if (courseLoading || authLoading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-screen bg-[#f8f9fa]" dir="rtl">
                <Loader2 className="animate-spin text-[#1a73e8] mb-3" size={40} />
                <p className="text-[14px] text-[#5f6368] font-medium">טוען נתוני קורס...</p>
            </div>
        );
    }

    // 5. Course Not Found / Error State (zero Firestore subscriptions)
    if (courseError || !currentCourse) {
        return (
            <div className="flex flex-col items-center justify-center min-h-screen p-4 bg-transparent" dir="rtl">
                <main id="main-content" tabIndex={-1} className="w-full max-w-md outline-hidden">
                    <div className="bg-white p-6 sm:p-8 rounded-[24px] border border-[#dadce0] text-center shadow-sm space-y-4">
                        <div className="w-14 h-14 mx-auto rounded-full bg-[#fce8e6] text-[#d93025] flex items-center justify-center">
                            <ShieldAlert size={28} aria-hidden="true" />
                        </div>
                        <h1 className="text-[22px] font-medium text-[#202124]">הקורס לא נמצא</h1>
                        <p className="text-[14px] text-[#5f6368]">
                            {courseError || 'הכתובת שהוזנה אינה משויכת לקורס פעיל במערכת.'}
                        </p>
                        <button
                            type="button"
                            onClick={goToGateway}
                            className="inline-flex items-center justify-center gap-2 h-10 px-6 bg-[#1a73e8] hover:bg-[#1967d2] text-white rounded-full font-medium text-[14px] transition-colors cursor-pointer"
                        >
                            <ArrowRight size={16} aria-hidden="true" />
                            <span>חזרה לבחירת קורס</span>
                        </button>
                    </div>
                </main>
            </div>
        );
    }

    // 6. Inactive Course Locked Screen for non-super-admins (zero Firestore subscriptions or leaks)
    if (isInactiveCourse && !isSuperAdmin) {
        return (
            <div className="flex flex-col items-center justify-center min-h-screen p-4 bg-transparent" dir="rtl">
                <main id="main-content" tabIndex={-1} className="w-full max-w-md outline-hidden">
                    <div className="bg-white p-6 sm:p-8 rounded-[24px] border border-[#dadce0] text-center shadow-sm space-y-4">
                        <div className="w-14 h-14 mx-auto rounded-full bg-[#fef7e0] text-[#b06000] border border-[#feefc3] flex items-center justify-center">
                            <Lock size={26} aria-hidden="true" />
                        </div>
                        <h1 className="text-[22px] font-medium text-[#202124]">קורס זה אינו פעיל כרגע</h1>
                        <p className="text-[14px] text-[#5f6368] leading-relaxed">
                            הגישה לקורס זה הושבתה או הועברה לארכיון. לפרטים נוספים ניתן לפנות לצוות ההנהלה.
                        </p>
                        <button
                            type="button"
                            onClick={goToGateway}
                            className="inline-flex items-center justify-center gap-2 h-10 px-6 bg-[#1a73e8] hover:bg-[#1967d2] text-white rounded-full font-medium text-[14px] transition-colors cursor-pointer"
                        >
                            <ArrowRight size={16} aria-hidden="true" />
                            <span>חזרה לבחירת קורס</span>
                        </button>
                    </div>
                </main>
            </div>
        );
    }

    // 7. Active Course Portal (or Super-Admin Archive Preview)
    return (
        <div className="min-h-screen bg-transparent font-sans text-[#202124]">
            {/* A11Y-01: Accessible Skip to Content Link */}
            <a
                href="#main-content"
                className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:right-3 focus:z-100 focus:px-4 focus:py-2.5 focus:bg-[#1a73e8] focus:text-white focus:font-medium focus:text-[14px] focus:rounded-lg focus:shadow-lg focus:outline-hidden focus:ring-2 focus:ring-white"
            >
                דלג לתוכן המרכזי
            </a>

            {isReadOnlyArchive && isSuperAdmin && (
                <div
                    role="status"
                    dir="rtl"
                    className="bg-amber-50 border-b border-amber-300 text-amber-900 px-4 py-2.5 text-[13px] font-medium flex flex-wrap items-center justify-between gap-2 sticky top-0 z-40"
                >
                    <div className="flex items-center gap-2">
                        <AlertTriangle size={16} className="text-amber-700 shrink-0" aria-hidden="true" />
                        <span>
                            מצב צפייה בארכיון (קריאה בלבד) • הקורס &quot;{currentCourse.name}&quot; אינו פעיל — שינויים ועריכות חסומים.
                        </span>
                    </div>
                    <button
                        type="button"
                        onClick={goToControl}
                        className="px-3 py-1 rounded-full bg-amber-900/10 hover:bg-amber-900/20 text-amber-950 text-[12px] font-medium transition-colors cursor-pointer"
                    >
                        חזרה למרכז השליטה
                    </button>
                </div>
            )}

            <Toast toast={toast} />
            <Modal modal={modal} setModal={setModal} />
            <A2HSPrompt />
            <UpdatePromptToast />

            <main id="main-content" tabIndex={-1} className="outline-hidden">
                <React.Suspense fallback={<ViewSkeleton />}>
                    {!effectiveProfile || view === 'login' ? (
                        <LoginView
                            usersList={usersList}
                            siteSettings={siteSettings}
                            announcements={announcements.filter((a) => a.audience === 'all')}
                            showToast={showToast}
                            onLoginSuccess={() => {
                                const targetView = effectiveProfile
                                    ? (effectiveProfile.role || 'student').toLowerCase()
                                    : 'student';
                                setView(targetView);
                            }}
                        />
                    ) : (
                        <>
                            {view === 'student' && (
                                <ProtectedRoute allowedRoles={['student', 'instructor', 'assistant', 'admin', 'inspector'] as UserRole[]}>
                                    <StudentView
                                        profile={effectiveProfile}
                                        exams={exams}
                                        grades={grades}
                                        attendance={attendance}
                                        eventsList={eventsList}
                                        announcements={announcements.filter((a) => a.audience === 'all' || a.audience === 'students')}
                                        setView={setView}
                                    />
                                </ProtectedRoute>
                            )}

                            {(view === 'instructor' || view === 'assistant') && (
                                <ProtectedRoute allowedRoles={['instructor', 'assistant', 'admin', 'inspector'] as UserRole[]}>
                                    <InstructorView
                                        profile={effectiveProfile}
                                        usersList={usersList}
                                        exams={exams}
                                        grades={grades}
                                        attendance={attendance}
                                        notes={notes}
                                        eventsList={eventsList}
                                        announcements={announcements.filter((a) => a.audience === 'all' || a.audience === 'staff')}
                                        setView={setView}
                                        showToast={showToast}
                                    />
                                </ProtectedRoute>
                            )}

                            {(view === 'admin' || view === 'inspector') && (
                                <ProtectedRoute allowedRoles={['admin', 'inspector'] as UserRole[]}>
                                    <AdminView
                                        profile={effectiveProfile}
                                        usersList={usersList}
                                        exams={exams}
                                        grades={grades}
                                        attendance={attendance}
                                        notes={notes}
                                        eventsList={eventsList}
                                        announcements={
                                            isSuperAdmin || effectiveProfile?.role === 'admin'
                                                ? announcements
                                                : announcements.filter((a) => a.audience === 'all' || a.audience === 'staff')
                                        }
                                        isSuperAdmin={isSuperAdmin}
                                        deleteUser={deleteUser}
                                        setView={setView}
                                        showToast={showToast}
                                        showAlert={showAlert}
                                        siteSettings={siteSettings}
                                        usersLoading={!usersLoaded}
                                    />
                                </ProtectedRoute>
                            )}
                        </>
                    )}
                </React.Suspense>
            </main>
        </div>
    );
};

export default function App() {
    return (
        <CourseProvider>
            <AuthProvider>
                <AppContent />
            </AuthProvider>
        </CourseProvider>
    );
}
