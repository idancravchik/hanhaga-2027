import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    AlertTriangle,
    Calendar,
    Copy,
    Download,
    Eye,
    EyeOff,
    ExternalLink,
    FileSpreadsheet,
    GraduationCap,
    KeyRound,
    Layers,
    Loader2,
    LogOut,
    Plus,
    Power,
    RefreshCw,
    Search,
    Trash2,
    Upload,
    Users,
    X,
} from 'lucide-react';
import { CourseMeta, CourseStatus } from '@/types/course';
import {
    DEFAULT_COURSE_LOGO,
    deleteInactiveCourse,
    exportCoursePackage,
    exportCourseRosterCSV,
    fetchAllCourses,
    triggerFileDownload,
    updateCourse,
} from './controlApi';
import { CreateCourseModal } from './CreateCourseModal';
import { ImportCourseModal } from './ImportCourseModal';
import { TemplatesModal } from './TemplatesModal';

export interface CourseManagerDashboardProps {
    showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
    onEnterCourse?: (slug: string) => void;
    onLogout: () => Promise<void> | void;
}

type StatusFilter = 'all' | CourseStatus;

export const CourseManagerDashboard: React.FC<CourseManagerDashboardProps> = ({
    showToast,
    onEnterCourse,
    onLogout,
}) => {
    const [courses, setCourses] = useState<CourseMeta[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);

    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

    const [busyCourseAction, setBusyCourseAction] = useState<Record<string, string>>({});

    // Modals
    const [isCreateOpen, setIsCreateOpen] = useState(false);
    const [isImportOpen, setIsImportOpen] = useState(false);
    const [isTemplatesOpen, setIsTemplatesOpen] = useState(false);

    // Delete Confirmation Modal
    const [courseToDelete, setCourseToDelete] = useState<CourseMeta | null>(null);
    const [deleteConfirmSlug, setDeleteConfirmSlug] = useState('');
    const [deleting, setDeleting] = useState(false);

    // Per-Course Faculty Passcode Modal
    const [courseForPasscode, setCourseForPasscode] = useState<CourseMeta | null>(null);
    const [newStaffPasscode, setNewStaffPasscode] = useState('');
    const [showPasscodeInput, setShowPasscodeInput] = useState(false);
    const [savingPasscode, setSavingPasscode] = useState(false);

    const loadCourses = useCallback(
        async (isManualRefresh = false) => {
            if (isManualRefresh) {
                setRefreshing(true);
            } else {
                setLoading(true);
            }
            setLoadError(null);
            try {
                const list = await fetchAllCourses();
                setCourses(list);
            } catch (err) {
                const msg =
                    err instanceof Error ? err.message : 'שגיאה בטעינת רשימת הקורסים';
                setLoadError(msg);
                showToast(msg, 'error');
            } finally {
                setLoading(false);
                setRefreshing(false);
            }
        },
        [showToast]
    );

    useEffect(() => {
        loadCourses(false);
    }, [loadCourses]);

    useEffect(() => {
        if (!courseToDelete) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !deleting) {
                setCourseToDelete(null);
                setDeleteConfirmSlug('');
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [courseToDelete, deleting]);

    const filteredCourses = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return courses.filter((c) => {
            if (statusFilter !== 'all' && c.status !== statusFilter) {
                return false;
            }
            if (!q) return true;
            return (
                c.name.toLowerCase().includes(q) ||
                c.slug.toLowerCase().includes(q)
            );
        });
    }, [courses, searchQuery, statusFilter]);

    const stats = useMemo(() => {
        const activeCount = courses.filter((c) => c.status === 'active').length;
        return {
            total: courses.length,
            active: activeCount,
            inactive: courses.length - activeCount,
        };
    }, [courses]);

    const setCourseBusy = (courseId: string, action: string | null) => {
        setBusyCourseAction((prev) => {
            if (!action) {
                const next = { ...prev };
                delete next[courseId];
                return next;
            }
            return { ...prev, [courseId]: action };
        });
    };

    const handleToggleStatus = async (course: CourseMeta) => {
        if (busyCourseAction[course.id]) return;
        const nextStatus: CourseStatus = course.status === 'active' ? 'inactive' : 'active';
        setCourseBusy(course.id, 'status');
        try {
            const updated = await updateCourse(course.id, { status: nextStatus });
            setCourses((prev) =>
                prev.map((item) =>
                    item.id === course.id ? { ...item, ...updated, status: nextStatus } : item
                )
            );
            showToast(
                nextStatus === 'active'
                    ? `הקורס "${course.name}" הופעל בהצלחה.`
                    : `הקורס "${course.name}" הועבר למצב לא פעיל (ארכיון).`,
                'success'
            );
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'שגיאה בעדכון סטטוס הקורס', 'error');
        } finally {
            setCourseBusy(course.id, null);
        }
    };

    const handleCopyDirectLink = async (course: CourseMeta) => {
        const url = `${window.location.origin}/c/${course.slug}`;
        try {
            await navigator.clipboard.writeText(url);
            showToast(`הקישור הישיר הועתק: /c/${course.slug}`, 'success');
        } catch {
            showToast(`קישור ישיר: ${url}`, 'info');
        }
    };

    const handleOpenCourse = (course: CourseMeta) => {
        if (onEnterCourse) {
            onEnterCourse(course.slug);
            return;
        }
        window.location.assign(`/c/${course.slug}`);
    };

    const handleExportPackage = async (course: CourseMeta) => {
        if (busyCourseAction[course.id]) return;
        setCourseBusy(course.id, 'export-json');
        try {
            const pkg = await exportCoursePackage(course.id);
            const jsonText = JSON.stringify(pkg, null, 2);
            triggerFileDownload(jsonText, `${course.slug}.hanhaga.json`, 'application/json');
            showToast(`חבילת הגיבוי ${course.slug}.hanhaga.json הורדה בהצלחה.`, 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'שגיאה ביצוא חבילת הקורס', 'error');
        } finally {
            setCourseBusy(course.id, null);
        }
    };

    const handleExportRosterCsv = async (course: CourseMeta) => {
        if (busyCourseAction[course.id]) return;
        setCourseBusy(course.id, 'export-csv');
        try {
            const pkg = await exportCoursePackage(course.id);
            const count = exportCourseRosterCSV(course, pkg);
            showToast(`יוצאה רשימת ${count} משתמשים לקובץ CSV.`, 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'שגיאה ביצוא רשימת CSV', 'error');
        } finally {
            setCourseBusy(course.id, null);
        }
    };

    const handleSavePasscode = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!courseForPasscode || savingPasscode) return;
        const cleanPasscode = newStaffPasscode.trim();
        if (cleanPasscode.length < 4) {
            showToast('סיסמת הסגל חייבת להכיל לפחות 4 תווים.', 'error');
            return;
        }

        setSavingPasscode(true);
        try {
            const updated = await updateCourse(courseForPasscode.id, { staffPasscode: cleanPasscode });
            setCourses((prev) =>
                prev.map((item) =>
                    item.id === courseForPasscode.id
                        ? { ...item, hasCustomStaffPasscode: Boolean(updated.hasCustomStaffPasscode ?? true) }
                        : item
                )
            );
            showToast(`סיסמת הסגל לקורס "${courseForPasscode.name}" עודכנה בהצלחה.`, 'success');
            setCourseForPasscode(null);
            setNewStaffPasscode('');
            setShowPasscodeInput(false);
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'שגיאה בעדכון סיסמת הסגל', 'error');
        } finally {
            setSavingPasscode(false);
        }
    };

    const handleResetPasscodeToDefault = async () => {
        if (!courseForPasscode || savingPasscode) return;
        setSavingPasscode(true);
        try {
            const updated = await updateCourse(courseForPasscode.id, { staffPasscode: null });
            setCourses((prev) =>
                prev.map((item) =>
                    item.id === courseForPasscode.id
                        ? { ...item, hasCustomStaffPasscode: Boolean(updated.hasCustomStaffPasscode) }
                        : item
                )
            );
            showToast(`סיסמת הסגל של "${courseForPasscode.name}" אופסה לברירת המחדל.`, 'success');
            setCourseForPasscode(null);
            setNewStaffPasscode('');
            setShowPasscodeInput(false);
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'שגיאה באיפוס סיסמת הסגל', 'error');
        } finally {
            setSavingPasscode(false);
        }
    };

    const handleConfirmDelete = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!courseToDelete || deleting) return;
        if (courseToDelete.status !== 'inactive') {
            showToast('ניתן למחוק רק קורס במצב לא פעיל.', 'error');
            return;
        }
        if (deleteConfirmSlug.trim() !== courseToDelete.slug) {
            showToast('המזהה שהוזן אינו תואם למזהה הקורס.', 'error');
            return;
        }

        setDeleting(true);
        try {
            await deleteInactiveCourse(courseToDelete.id);
            setCourses((prev) => prev.filter((c) => c.id !== courseToDelete.id));
            showToast(`הקורס "${courseToDelete.name}" נמחק לצמיתות.`, 'success');
            setCourseToDelete(null);
            setDeleteConfirmSlug('');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'שגיאה במחיקת הקורס', 'error');
        } finally {
            setDeleting(false);
        }
    };

    return (
        <div className="min-h-screen bg-[#f8f9fa]/90 py-6 px-3 sm:px-6 lg:px-8" dir="rtl">
            <div className="max-w-6xl mx-auto space-y-6">
                {/* Top Control Header */}
                <header className="bg-white rounded-[24px] border border-[#dadce0] p-5 sm:p-6 shadow-sm">
                    <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                        <div className="flex items-center gap-3.5">
                            <div className="w-12 h-12 rounded-2xl bg-[#f8f9fa] border border-[#dadce0] flex items-center justify-center p-1.5 shrink-0">
                                <img
                                    src={DEFAULT_COURSE_LOGO}
                                    alt="לוגו מרכז השליטה"
                                    className="w-full h-full object-contain"
                                />
                            </div>
                            <div>
                                <h1 className="text-[22px] sm:text-[26px] font-medium text-[#202124] leading-tight">
                                    מרכז שליטה בקורסים
                                </h1>
                                <p className="text-[13px] text-[#5f6368] mt-0.5">
                                    סה&quot;כ {stats.total} קורסים • {stats.active} פעילים • {stats.inactive} בארכיון
                                </p>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                onClick={() => setIsCreateOpen(true)}
                                className="h-10 px-4 sm:px-5 rounded-full bg-[#1a73e8] hover:bg-[#1967d2] text-white text-[13px] sm:text-[14px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                            >
                                <Plus size={16} />
                                <span>+ צור קורס חדש</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => setIsImportOpen(true)}
                                className="h-10 px-4 rounded-full bg-white border border-[#dadce0] hover:bg-[#f1f3f4] text-[#202124] text-[13px] sm:text-[14px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                            >
                                <Upload size={15} className="text-[#1a73e8]" />
                                <span>יבא קורס מקובץ</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => setIsTemplatesOpen(true)}
                                className="h-10 px-4 rounded-full bg-white border border-[#dadce0] hover:bg-[#f1f3f4] text-[#202124] text-[13px] sm:text-[14px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                            >
                                <Layers size={15} className="text-[#188038]" />
                                <span>תבניות בסיס (Approach D)</span>
                            </button>

                            <button
                                type="button"
                                onClick={onLogout}
                                className="h-10 px-4 rounded-full bg-[#fce8e6]/60 hover:bg-[#fce8e6] text-[#c5221f] text-[13px] sm:text-[14px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                            >
                                <LogOut size={15} />
                                <span>התנתק</span>
                            </button>
                        </div>
                    </div>

                    {/* Filter & Search Bar */}
                    <div className="mt-5 pt-4 border-t border-[#dadce0]/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                            {(
                                [
                                    { id: 'all', label: `הכל (${stats.total})` },
                                    { id: 'active', label: `פעילים (${stats.active})` },
                                    { id: 'inactive', label: `לא פעילים (${stats.inactive})` },
                                ] as const
                            ).map((tab) => (
                                <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => setStatusFilter(tab.id)}
                                    className={`px-3.5 py-1.5 rounded-full text-[13px] font-medium transition-colors cursor-pointer ${
                                        statusFilter === tab.id
                                            ? 'bg-[#e8f0fe] text-[#1a73e8]'
                                            : 'bg-[#f1f3f4] text-[#5f6368] hover:text-[#202124]'
                                    }`}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>

                        <div className="flex items-center gap-2">
                            <div className="relative flex-1 sm:w-64">
                                <Search
                                    size={15}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5f6368] pointer-events-none"
                                />
                                <input
                                    type="search"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    placeholder="חיפוש לפי שם או slug..."
                                    aria-label="חיפוש קורסים"
                                    className="w-full h-9 pr-9 pl-3 rounded-full border border-[#dadce0] bg-[#f8f9fa] focus:bg-white focus:border-[#1a73e8] text-[13px] text-[#202124] outline-none transition-colors"
                                />
                            </div>
                            <button
                                type="button"
                                onClick={() => loadCourses(true)}
                                disabled={refreshing || loading}
                                aria-label="רענן רשימת קורסים"
                                title="רענן רשימת קורסים"
                                className="w-9 h-9 rounded-full border border-[#dadce0] bg-white hover:bg-[#f1f3f4] flex items-center justify-center text-[#5f6368] transition-colors cursor-pointer"
                            >
                                <RefreshCw
                                    size={15}
                                    className={refreshing ? 'animate-spin text-[#1a73e8]' : ''}
                                />
                            </button>
                        </div>
                    </div>
                </header>

                {/* Courses List */}
                {loading ? (
                    <div className="bg-white rounded-[24px] border border-[#dadce0] p-12 flex flex-col items-center justify-center gap-3 text-[#5f6368]">
                        <Loader2 size={28} className="animate-spin text-[#1a73e8]" />
                        <span className="text-[15px]">טוען את רשימת הקורסים...</span>
                    </div>
                ) : loadError ? (
                    <div className="bg-white rounded-[24px] border border-[#f6aea9] p-8 text-center space-y-3">
                        <AlertTriangle size={28} className="mx-auto text-[#d93025]" />
                        <p className="text-[15px] font-medium text-[#202124]">{loadError}</p>
                        <button
                            type="button"
                            onClick={() => loadCourses(false)}
                            className="h-9 px-5 rounded-full bg-[#1a73e8] text-white text-[13px] font-medium hover:bg-[#1967d2]"
                        >
                            נסה שוב
                        </button>
                    </div>
                ) : filteredCourses.length === 0 ? (
                    <div className="bg-white rounded-[24px] border border-[#dadce0] p-12 text-center space-y-3">
                        <p className="text-[16px] font-medium text-[#202124]">
                            {courses.length === 0
                                ? 'עדיין לא הוקמו קורסים במערכת.'
                                : 'לא נמצאו קורסים התואמים את הסינון.'}
                        </p>
                        {courses.length === 0 && (
                            <p className="text-[13px] text-[#5f6368]">
                                לחץ על &quot;+ צור קורס חדש&quot; או &quot;יבא קורס מקובץ&quot; כדי להתחיל.
                            </p>
                        )}
                    </div>
                ) : (
                    <div className="grid grid-cols-1 gap-4">
                        {filteredCourses.map((course) => {
                            const busy = busyCourseAction[course.id];
                            const isActive = course.status === 'active';
                            return (
                                <article
                                    key={course.id}
                                    className="bg-white rounded-[24px] border border-[#dadce0] p-4 sm:p-5 transition-colors hover:border-[#c4c6c7]"
                                >
                                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                                        {/* Course Identity */}
                                        <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                                            <div className="w-14 h-14 rounded-2xl bg-[#f8f9fa] border border-[#dadce0] flex items-center justify-center overflow-hidden p-1.5 shrink-0">
                                                <img
                                                    src={course.logoUrl || DEFAULT_COURSE_LOGO}
                                                    alt={`לוגו ${course.name}`}
                                                    onError={(e) => {
                                                        const img = e.currentTarget;
                                                        if (!img.src.endsWith(DEFAULT_COURSE_LOGO)) {
                                                            img.src = DEFAULT_COURSE_LOGO;
                                                        }
                                                    }}
                                                    className="w-full h-full object-contain"
                                                />
                                            </div>

                                            <div className="min-w-0 space-y-1.5">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <h2 className="text-[18px] font-medium text-[#202124] truncate">
                                                        {course.name}
                                                    </h2>
                                                    <span
                                                        dir="ltr"
                                                        className="px-2.5 py-0.5 rounded-full bg-[#f1f3f4] text-[#3c4043] text-[12px] font-mono border border-[#dadce0]/80"
                                                    >
                                                        /c/{course.slug}
                                                    </span>
                                                    <span
                                                        className={`px-2.5 py-0.5 rounded-full text-[12px] font-medium ${
                                                            isActive
                                                                ? 'bg-[#e6f4ea] text-[#137333]'
                                                                : 'bg-[#f1f3f4] text-[#5f6368]'
                                                        }`}
                                                    >
                                                        {isActive ? 'פעיל' : 'לא פעיל'}
                                                    </span>
                                                    {course.hasCustomStaffPasscode && (
                                                        <span className="px-2.5 py-0.5 rounded-full text-[12px] font-medium bg-[#e8f0fe] text-[#1967d2] inline-flex items-center gap-1">
                                                            <KeyRound size={11} />
                                                            <span>סיסמת סגל ייחודית</span>
                                                        </span>
                                                    )}
                                                </div>

                                                <div className="flex flex-wrap items-center gap-3 text-[12px] text-[#5f6368]">
                                                    <span className="inline-flex items-center gap-1">
                                                        <Users size={13} />
                                                        <span>{course.counts?.users ?? 0} משתמשים</span>
                                                    </span>
                                                    <span className="inline-flex items-center gap-1">
                                                        <GraduationCap size={13} />
                                                        <span>{course.counts?.exams ?? 0} מבחנים</span>
                                                    </span>
                                                    <span className="inline-flex items-center gap-1">
                                                        <Calendar size={13} />
                                                        <span>{course.counts?.events ?? 0} אירועים</span>
                                                    </span>
                                                    {course.createdAt && (
                                                        <span>
                                                            נוצר:{' '}
                                                            {new Date(course.createdAt).toLocaleDateString('he-IL')}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>

                                        {/* Quick Actions */}
                                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                                            {/* Status Toggle */}
                                            <button
                                                type="button"
                                                onClick={() => handleToggleStatus(course)}
                                                disabled={Boolean(busy)}
                                                aria-pressed={isActive}
                                                className={`h-9 px-3.5 rounded-full text-[12px] font-medium border inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 ${
                                                    isActive
                                                        ? 'border-[#ceead6] bg-[#e6f4ea]/60 text-[#137333] hover:bg-[#e6f4ea]'
                                                        : 'border-[#dadce0] bg-[#f8f9fa] text-[#3c4043] hover:bg-[#e8eaed]'
                                                }`}
                                                title={isActive ? 'העבר ללא פעיל' : 'הפעל קורס'}
                                            >
                                                {busy === 'status' ? (
                                                    <Loader2 size={13} className="animate-spin" />
                                                ) : (
                                                    <Power size={13} />
                                                )}
                                                <span>{isActive ? 'פעיל' : 'לא פעיל'}</span>
                                            </button>

                                            {/* Copy Direct Link */}
                                            <button
                                                type="button"
                                                onClick={() => handleCopyDirectLink(course)}
                                                className="h-9 px-3.5 rounded-full text-[12px] font-medium border border-[#dadce0] bg-white hover:bg-[#f1f3f4] text-[#3c4043] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                                                title="העתק קישור ישיר"
                                            >
                                                <Copy size={13} />
                                                <span>העתק קישור</span>
                                            </button>

                                            {/* Open Course */}
                                            <button
                                                type="button"
                                                onClick={() => handleOpenCourse(course)}
                                                className="h-9 px-3.5 rounded-full text-[12px] font-medium bg-[#e8f0fe] hover:bg-[#d2e3fc] text-[#1a73e8] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                                            >
                                                <ExternalLink size={13} />
                                                <span>{isActive ? 'פתח קורס' : 'צפייה בארכיון'}</span>
                                            </button>

                                            {/* Per-Course Faculty Passcode */}
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setCourseForPasscode(course);
                                                    setNewStaffPasscode('');
                                                    setShowPasscodeInput(false);
                                                }}
                                                disabled={Boolean(busy)}
                                                className="h-9 px-3.5 rounded-full text-[12px] font-medium border border-[#dadce0] bg-white hover:bg-[#f1f3f4] text-[#3c4043] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                                                title="הגדר או עדכן סיסמת סגל לקורס זה"
                                            >
                                                <KeyRound size={13} />
                                                <span>סיסמת סגל</span>
                                            </button>

                                            {/* Export .hanhaga.json */}
                                            <button
                                                type="button"
                                                onClick={() => handleExportPackage(course)}
                                                disabled={Boolean(busy)}
                                                className="h-9 px-3.5 rounded-full text-[12px] font-medium border border-[#dadce0] bg-white hover:bg-[#f1f3f4] text-[#3c4043] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                                                title="ייצא חבילת גיבוי ניידת (.hanhaga.json)"
                                            >
                                                {busy === 'export-json' ? (
                                                    <Loader2 size={13} className="animate-spin" />
                                                ) : (
                                                    <Download size={13} />
                                                )}
                                                <span>יצוא .hanhaga.json</span>
                                            </button>

                                            {/* Export CSV Roster */}
                                            <button
                                                type="button"
                                                onClick={() => handleExportRosterCsv(course)}
                                                disabled={Boolean(busy)}
                                                className="h-9 px-3.5 rounded-full text-[12px] font-medium border border-[#dadce0] bg-white hover:bg-[#f1f3f4] text-[#3c4043] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                                                title="ייצא רשימת משתמשים ל-CSV"
                                            >
                                                {busy === 'export-csv' ? (
                                                    <Loader2 size={13} className="animate-spin" />
                                                ) : (
                                                    <FileSpreadsheet size={13} />
                                                )}
                                                <span>יצוא CSV</span>
                                            </button>

                                            {/* Delete (strictly enabled ONLY when inactive) */}
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setCourseToDelete(course);
                                                    setDeleteConfirmSlug('');
                                                }}
                                                disabled={isActive || Boolean(busy)}
                                                title={
                                                    isActive
                                                        ? 'יש להעביר את הקורס למצב "לא פעיל" לפני מחיקה'
                                                        : 'מחק קורס לצמיתות'
                                                }
                                                className={`h-9 px-3.5 rounded-full text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors ${
                                                    isActive
                                                        ? 'border border-[#dadce0] bg-[#f8f9fa] text-[#9aa0a6] cursor-not-allowed'
                                                        : 'border border-[#f6aea9] bg-[#fce8e6]/60 hover:bg-[#fce8e6] text-[#c5221f] cursor-pointer'
                                                }`}
                                            >
                                                <Trash2 size={13} />
                                                <span>מחק</span>
                                            </button>
                                        </div>
                                    </div>
                                </article>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Modals */}
            <CreateCourseModal
                isOpen={isCreateOpen}
                existingCourses={courses}
                onClose={() => setIsCreateOpen(false)}
                onCreated={(created) => {
                    setCourses((prev) => [created, ...prev.filter((c) => c.id !== created.id)]);
                }}
                showToast={showToast}
            />

            <ImportCourseModal
                isOpen={isImportOpen}
                existingCourses={courses}
                onClose={() => setIsImportOpen(false)}
                onImported={(imported) => {
                    setCourses((prev) => [imported, ...prev.filter((c) => c.id !== imported.id)]);
                }}
                showToast={showToast}
            />

            <TemplatesModal
                isOpen={isTemplatesOpen}
                onClose={() => setIsTemplatesOpen(false)}
                showToast={showToast}
            />

            {/* Per-Course Faculty Passcode Modal */}
            {courseForPasscode && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="course-passcode-title"
                    className="fixed inset-0 z-[120] flex items-center justify-center p-4"
                    dir="rtl"
                >
                    <div
                        className="absolute inset-0 bg-[#202124]/50"
                        onClick={() => {
                            if (!savingPasscode) {
                                setCourseForPasscode(null);
                                setNewStaffPasscode('');
                                setShowPasscodeInput(false);
                            }
                        }}
                    />
                    <form
                        onSubmit={handleSavePasscode}
                        className="relative z-10 w-full max-w-md bg-white rounded-[24px] border border-[#dadce0] p-6 text-right shadow-lg space-y-4"
                    >
                        <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-full bg-[#e8f0fe] text-[#1a73e8] flex items-center justify-center shrink-0">
                                    <KeyRound size={20} />
                                </div>
                                <div>
                                    <h3
                                        id="course-passcode-title"
                                        className="text-[18px] font-medium text-[#202124]"
                                    >
                                        סיסמת סגל לקורס
                                    </h3>
                                    <p className="text-[13px] text-[#5f6368]">
                                        {courseForPasscode.name} (<span dir="ltr" className="font-mono">/c/{courseForPasscode.slug}</span>)
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                disabled={savingPasscode}
                                onClick={() => {
                                    setCourseForPasscode(null);
                                    setNewStaffPasscode('');
                                    setShowPasscodeInput(false);
                                }}
                                aria-label="סגור חלון"
                                className="p-1.5 rounded-full text-[#5f6368] hover:bg-[#f1f3f4]"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <div className="p-3 rounded-xl bg-[#f8f9fa] border border-[#dadce0] text-[13px] text-[#3c4043]">
                            מצב נוכחי:{' '}
                            <span className="font-medium text-[#202124]">
                                {courseForPasscode.hasCustomStaffPasscode
                                    ? 'סיסמת סגל ייחודית מוגדרת לקורס זה'
                                    : 'סיסמת הסגל הקיימת של המערכת (ברירת מחדל)'}
                            </span>
                        </div>

                        <div className="space-y-1.5">
                            <label
                                htmlFor="edit-course-staff-passcode"
                                className="block text-[13px] font-medium text-[#3c4043]"
                            >
                                הגדר סיסמת סגל חדשה (מינימום 4 תווים)
                            </label>
                            <div className="relative">
                                <input
                                    id="edit-course-staff-passcode"
                                    type={showPasscodeInput ? 'text' : 'password'}
                                    dir="ltr"
                                    value={newStaffPasscode}
                                    onChange={(e) => setNewStaffPasscode(e.target.value)}
                                    placeholder="הקלד סיסמה חדשה לצוות הקורס"
                                    maxLength={120}
                                    autoComplete="new-password"
                                    className="w-full h-10 pl-10 pr-3 border border-[#dadce0] rounded text-[14px] text-left focus:border-[#1a73e8] outline-none"
                                    autoFocus
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPasscodeInput((v) => !v)}
                                    aria-label={showPasscodeInput ? 'הסתר סיסמה' : 'הצג סיסמה'}
                                    className="absolute left-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-[#5f6368] hover:bg-[#f1f3f4]"
                                >
                                    {showPasscodeInput ? <EyeOff size={15} /> : <Eye size={15} />}
                                </button>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[#dadce0]/70">
                            {courseForPasscode.hasCustomStaffPasscode ? (
                                <button
                                    type="button"
                                    disabled={savingPasscode}
                                    onClick={handleResetPasscodeToDefault}
                                    className="h-10 px-4 rounded-full text-[13px] font-medium text-[#b06000] bg-[#fef7e0] hover:bg-[#feefc3] border border-[#f6d688] cursor-pointer disabled:opacity-50"
                                >
                                    אפס לברירת מחדל
                                </button>
                            ) : (
                                <span />
                            )}

                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    disabled={savingPasscode}
                                    onClick={() => {
                                        setCourseForPasscode(null);
                                        setNewStaffPasscode('');
                                        setShowPasscodeInput(false);
                                    }}
                                    className="h-10 px-5 rounded-full text-[14px] font-medium text-[#3c4043] bg-[#f1f3f4] hover:bg-[#e8eaed]"
                                >
                                    ביטול
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingPasscode || newStaffPasscode.trim().length < 4}
                                    className="h-10 px-5 rounded-full text-[14px] font-medium text-white bg-[#1a73e8] hover:bg-[#1967d2] disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                    {savingPasscode ? (
                                        <>
                                            <Loader2 size={15} className="animate-spin" />
                                            <span>שומר...</span>
                                        </>
                                    ) : (
                                        <span>שמור סיסמה</span>
                                    )}
                                </button>
                            </div>
                        </div>
                    </form>
                </div>
            )}

            {/* Delete Confirmation Modal */}
            {courseToDelete && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="delete-course-title"
                    className="fixed inset-0 z-[120] flex items-center justify-center p-4"
                    dir="rtl"
                >
                    <div
                        className="absolute inset-0 bg-[#202124]/50"
                        onClick={() => {
                            if (!deleting) {
                                setCourseToDelete(null);
                                setDeleteConfirmSlug('');
                            }
                        }}
                    />
                    <form
                        onSubmit={handleConfirmDelete}
                        className="relative z-10 w-full max-w-md bg-white rounded-[24px] border border-[#dadce0] p-6 text-right shadow-lg space-y-4"
                    >
                        <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-full bg-[#fce8e6] text-[#d93025] flex items-center justify-center shrink-0">
                                    <AlertTriangle size={20} />
                                </div>
                                <div>
                                    <h3
                                        id="delete-course-title"
                                        className="text-[18px] font-medium text-[#202124]"
                                    >
                                        מחיקת קורס לצמיתות
                                    </h3>
                                    <p className="text-[13px] text-[#5f6368]">
                                        {courseToDelete.name}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                disabled={deleting}
                                onClick={() => {
                                    setCourseToDelete(null);
                                    setDeleteConfirmSlug('');
                                }}
                                aria-label="סגור חלון"
                                className="p-1.5 rounded-full text-[#5f6368] hover:bg-[#f1f3f4]"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <p className="text-[14px] text-[#3c4043] leading-relaxed">
                            פעולה זו תמחק לצמיתות את כל נתוני הקורס (משתמשים, ציונים, נוכחות, מבחנים ואירועים). מומלץ לייצא קודם קובץ{' '}
                            <span dir="ltr" className="font-mono text-[12px]">
                                .hanhaga.json
                            </span>
                            .
                        </p>

                        <div className="space-y-1.5">
                            <label
                                htmlFor="confirm-delete-slug"
                                className="block text-[13px] font-medium text-[#3c4043]"
                            >
                                לאישור, הקלד את מזהה הקורס:{' '}
                                <span
                                    dir="ltr"
                                    className="font-mono px-1.5 py-0.5 rounded bg-[#f1f3f4] text-[#202124]"
                                >
                                    {courseToDelete.slug}
                                </span>
                            </label>
                            <input
                                id="confirm-delete-slug"
                                type="text"
                                dir="ltr"
                                value={deleteConfirmSlug}
                                onChange={(e) => setDeleteConfirmSlug(e.target.value)}
                                placeholder={courseToDelete.slug}
                                className="w-full h-10 px-3 border border-[#dadce0] rounded text-[14px] font-mono text-left focus:border-[#d93025] outline-none"
                                autoFocus
                            />
                        </div>

                        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#dadce0]/70">
                            <button
                                type="button"
                                disabled={deleting}
                                onClick={() => {
                                    setCourseToDelete(null);
                                    setDeleteConfirmSlug('');
                                }}
                                className="h-10 px-5 rounded-full text-[14px] font-medium text-[#3c4043] bg-[#f1f3f4] hover:bg-[#e8eaed]"
                            >
                                ביטול
                            </button>
                            <button
                                type="submit"
                                disabled={
                                    deleting ||
                                    deleteConfirmSlug.trim() !== courseToDelete.slug
                                }
                                className="h-10 px-5 rounded-full text-[14px] font-medium text-white bg-[#d93025] hover:bg-[#b31412] disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                            >
                                {deleting ? (
                                    <>
                                        <Loader2 size={15} className="animate-spin" />
                                        <span>מוחק...</span>
                                    </>
                                ) : (
                                    <span>מחק לצמיתות</span>
                                )}
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
};
