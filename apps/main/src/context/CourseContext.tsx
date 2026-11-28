import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, ReactNode } from 'react';
import { collection, getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { courseDocRef } from '@/config/paths';
import { CourseMeta, CourseStatus } from '@/types/course';

export type RouteMode = 'gateway' | 'course' | 'control';

interface ParsedRoute {
    routeMode: RouteMode;
    courseSlug: string | null;
}

interface CourseContextType {
    routeMode: RouteMode;
    courseSlug: string | null;
    courseId: string;
    currentCourse: CourseMeta | null;
    activeCourses: CourseMeta[];
    loading: boolean;
    error: string | null;
    isInactiveCourse: boolean;
    isReadOnlyArchive: boolean;
    goToCourse: (slug: string) => void;
    goToGateway: () => void;
    goToControl: () => void;
    refreshCourses: () => Promise<void>;
}

const CourseContext = createContext<CourseContextType | undefined>(undefined);

const DEFAULT_TITLE = 'פורטל הנהגה';
const DEFAULT_LOGO = '/logo.png';

function parseLocation(): ParsedRoute {
    if (typeof window === 'undefined') {
        return { routeMode: 'gateway', courseSlug: null };
    }

    const rawPath = window.location.pathname || '/';
    const lowerPath = rawPath.toLowerCase();

    // /control or /control/...
    if (lowerPath === '/control' || lowerPath.startsWith('/control/')) {
        return { routeMode: 'control', courseSlug: null };
    }

    // /c/:slug
    const segments = rawPath.replace(/\/+$/, '').split('/').filter(Boolean);
    if (segments[0]?.toLowerCase() === 'c' && segments[1]) {
        const slug = decodeURIComponent(segments[1]).trim().toLowerCase();
        return {
            routeMode: 'course',
            courseSlug: slug,
        };
    }

    return {
        routeMode: 'gateway',
        courseSlug: null,
    };
}

function mapCourseMeta(id: string, data: Record<string, unknown>): CourseMeta {
    const rawStatus = data.status;
    const status: CourseStatus = rawStatus === 'active' ? 'active' : 'inactive';
    const rawSlug = typeof data.slug === 'string' && data.slug.trim() ? data.slug.trim() : id;
    const rawName = typeof data.name === 'string' && data.name.trim() ? data.name.trim() : rawSlug;
    const rawLogo =
        typeof data.logoUrl === 'string' && data.logoUrl.trim() ? data.logoUrl.trim() : DEFAULT_LOGO;

    return {
        id,
        slug: rawSlug,
        name: rawName,
        logoUrl: rawLogo,
        status,
        createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
        updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
        clonedFromCourseId:
            typeof data.clonedFromCourseId === 'string' ? data.clonedFromCourseId : undefined,
    };
}

function isSameCourseMeta(a: CourseMeta, b: CourseMeta): boolean {
    return (
        a.id === b.id &&
        a.slug === b.slug &&
        a.name === b.name &&
        a.logoUrl === b.logoUrl &&
        a.status === b.status &&
        a.createdAt === b.createdAt &&
        a.updatedAt === b.updatedAt
    );
}

function sortCourses(list: CourseMeta[]): CourseMeta[] {
    return [...list].sort((a, b) => {
        const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        if (timeB !== timeA) return timeB - timeA;
        return a.name.localeCompare(b.name, 'he');
    });
}

export const CourseProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
    const [route, setRoute] = useState<ParsedRoute>(() => parseLocation());
    const [activeCourses, setActiveCourses] = useState<CourseMeta[]>([]);
    const [currentCourse, setCurrentCourse] = useState<CourseMeta | null>(null);
    const [loading, setLoading] = useState<boolean>(() => {
        const initial = parseLocation();
        return initial.routeMode === 'gateway' || initial.routeMode === 'course';
    });
    const [error, setError] = useState<string | null>(null);
    const courseCacheRef = useRef<Map<string, CourseMeta>>(new Map());

    // Sync route state on browser Back/Forward
    useEffect(() => {
        const handlePopState = () => {
            setRoute(parseLocation());
        };
        window.addEventListener('popstate', handlePopState);
        return () => window.removeEventListener('popstate', handlePopState);
    }, []);

    const navigateTo = useCallback((targetPath: string) => {
        if (typeof window !== 'undefined') {
            if (window.location.pathname !== targetPath || window.location.search || window.location.hash) {
                window.history.pushState({}, '', targetPath);
            }
            window.scrollTo({ top: 0, behavior: 'auto' });
        }
        setRoute(parseLocation());
    }, []);

    const goToCourse = useCallback(
        (slug: string) => {
            const cleanSlug = slug.trim().toLowerCase();
            if (!cleanSlug) return;
            navigateTo(`/c/${encodeURIComponent(cleanSlug)}`);
        },
        [navigateTo]
    );

    const goToGateway = useCallback(() => {
        navigateTo('/');
    }, [navigateTo]);

    const goToControl = useCallback(() => {
        navigateTo('/control');
    }, [navigateTo]);

    const loadGatewayCourses = useCallback(async (signal?: { cancelled: boolean }) => {
        setLoading(true);
        setError(null);
        try {
            let loaded: CourseMeta[] | null = null;
            try {
                const snap = await getDocs(
                    query(collection(db, 'courses'), where('status', '==', 'active'))
                );
                loaded = snap.docs.map((d) => mapCourseMeta(d.id, d.data() as Record<string, unknown>));
            } catch {
                // Fall back to public API endpoint below
            }

            if (loaded === null) {
                const res = await fetch('/api/v1/courses/public');
                const contentType = res.headers.get('content-type') || '';
                if (res.ok && contentType.includes('application/json')) {
                    const json = await res.json();
                    if (json?.success && Array.isArray(json.data)) {
                        loaded = json.data.map((item: Record<string, unknown>) =>
                            mapCourseMeta(String(item.id || item.slug || ''), item)
                        );
                    }
                }
            }

            if (loaded === null) {
                throw new Error('Failed to load courses');
            }

            loaded.forEach((course) => {
                courseCacheRef.current.set(course.slug, course);
                if (course.id !== course.slug) {
                    courseCacheRef.current.set(course.id, course);
                }
            });

            if (!signal?.cancelled) {
                setActiveCourses(sortCourses(loaded));
            }
        } catch (err) {
            console.error('Failed to load active courses:', err);
            if (!signal?.cancelled) {
                setActiveCourses([]);
                setError('לא ניתן לטעון את רשימת הקורסים כרגע.');
            }
        } finally {
            if (!signal?.cancelled) {
                setLoading(false);
            }
        }
    }, []);

    const loadSingleCourse = useCallback(async (slug: string, signal?: { cancelled: boolean }) => {
        const cached = courseCacheRef.current.get(slug);
        if (cached) {
            setCurrentCourse(cached);
            setLoading(false);
        } else {
            setLoading(true);
            setCurrentCourse(null);
        }
        setError(null);

        try {
            let loaded: CourseMeta | null = null;
            let confirmedNotFound = false;

            try {
                const directSnap = await getDoc(courseDocRef(db, slug));
                if (directSnap.exists()) {
                    loaded = mapCourseMeta(directSnap.id, directSnap.data() as Record<string, unknown>);
                } else {
                    const bySlug = await getDocs(
                        query(collection(db, 'courses'), where('slug', '==', slug), limit(1))
                    );
                    if (!bySlug.empty) {
                        const first = bySlug.docs[0];
                        loaded = mapCourseMeta(first.id, first.data() as Record<string, unknown>);
                    } else {
                        confirmedNotFound = true;
                    }
                }
            } catch {
                // Fall back to public API endpoint below
            }

            if (!loaded && !confirmedNotFound) {
                try {
                    const res = await fetch(`/api/v1/courses/public/${encodeURIComponent(slug)}`);
                    const contentType = res.headers.get('content-type') || '';
                    if (contentType.includes('application/json')) {
                        if (res.status === 404) {
                            confirmedNotFound = true;
                        } else if (res.ok) {
                            const json = await res.json();
                            if (json?.success && json.data) {
                                const data = json.data as Record<string, unknown>;
                                loaded = mapCourseMeta(String(data.id || slug), data);
                            }
                        }
                    }
                } catch {
                    // Handled below
                }
            }

            if (!signal?.cancelled) {
                if (loaded) {
                    courseCacheRef.current.set(slug, loaded);
                    if (loaded.id !== slug) {
                        courseCacheRef.current.set(loaded.id, loaded);
                    }
                    if (!cached || !isSameCourseMeta(cached, loaded)) {
                        setCurrentCourse(loaded);
                    }
                } else if (confirmedNotFound) {
                    courseCacheRef.current.delete(slug);
                    setCurrentCourse(null);
                    setError('הקורס המבוקש לא נמצא.');
                } else if (!cached) {
                    setError('שגיאה בטעינת נתוני הקורס.');
                }
            }
        } catch (err) {
            console.error(`Failed to load course [${slug}]:`, err);
            if (!signal?.cancelled && !cached) {
                setError('שגיאה בטעינת נתוני הקורס.');
            }
        } finally {
            if (!signal?.cancelled) {
                setLoading(false);
            }
        }
    }, []);

    // Fetch course(s) when route changes
    useEffect(() => {
        const signal = { cancelled: false };

        if (route.routeMode === 'gateway') {
            setCurrentCourse(null);
            void loadGatewayCourses(signal);
        } else if (route.routeMode === 'course' && route.courseSlug) {
            void loadSingleCourse(route.courseSlug, signal);
        } else {
            // Control route
            setCurrentCourse(null);
            setError(null);
            setLoading(false);
        }

        return () => {
            signal.cancelled = true;
        };
    }, [route.routeMode, route.courseSlug, loadGatewayCourses, loadSingleCourse]);

    // Update document.title dynamically
    useEffect(() => {
        if (typeof document === 'undefined') return;
        if (route.routeMode === 'course' && currentCourse?.name) {
            document.title = `${currentCourse.name} - פורטל חניכים ומדריכים`;
        } else if (route.routeMode === 'gateway') {
            document.title = DEFAULT_TITLE;
        } else if (route.routeMode === 'course') {
            document.title = DEFAULT_TITLE;
        }
    }, [route.routeMode, currentCourse?.name]);

    const refreshCourses = useCallback(async () => {
        courseCacheRef.current.clear();
        if (route.routeMode === 'gateway') {
            await loadGatewayCourses();
        } else if (route.routeMode === 'course' && route.courseSlug) {
            await loadSingleCourse(route.courseSlug);
        }
    }, [route.routeMode, route.courseSlug, loadGatewayCourses, loadSingleCourse]);

    const courseId = route.routeMode === 'course' ? (currentCourse?.id || route.courseSlug || '') : '';
    const isInactiveCourse = Boolean(
        route.routeMode === 'course' && currentCourse && currentCourse.status !== 'active'
    );
    const isReadOnlyArchive = isInactiveCourse;

    const value = useMemo<CourseContextType>(
        () => ({
            routeMode: route.routeMode,
            courseSlug: route.courseSlug,
            courseId,
            currentCourse,
            activeCourses,
            loading,
            error,
            isInactiveCourse,
            isReadOnlyArchive,
            goToCourse,
            goToGateway,
            goToControl,
            refreshCourses,
        }),
        [
            route.routeMode,
            route.courseSlug,
            courseId,
            currentCourse,
            activeCourses,
            loading,
            error,
            isInactiveCourse,
            isReadOnlyArchive,
            goToCourse,
            goToGateway,
            goToControl,
            refreshCourses,
        ]
    );

    return <CourseContext.Provider value={value}>{children}</CourseContext.Provider>;
};

export const useCourse = (): CourseContextType => {
    const context = useContext(CourseContext);
    if (!context) {
        throw new Error('useCourse must be used within a CourseProvider');
    }
    return context;
};
