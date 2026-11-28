import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    AlertTriangle,
    CheckSquare,
    Copy,
    Eye,
    EyeOff,
    FileSpreadsheet,
    Image as ImageIcon,
    KeyRound,
    Layers,
    Loader2,
    RotateCcw,
    Sparkles,
    Square,
    Upload,
    Users,
    X,
} from 'lucide-react';
import {
    CourseCreationSourceMode,
    CourseMeta,
    CsvRosterUser,
} from '@/types/course';
import { UserRole } from '@/types/user';
import {
    DEFAULT_COURSE_LOGO,
    ParsedCourseCsvResult,
    SLUG_REGEX,
    compressLogoFileToDataUrl,
    createCourse,
    exportCoursePackage,
    parseCourseUsersCSV,
    sanitizeSlugInput,
    slugifyCourseName,
} from './controlApi';

export interface CreateCourseModalProps {
    isOpen: boolean;
    existingCourses: CourseMeta[];
    onClose: () => void;
    onCreated: (course: CourseMeta) => void;
    showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

interface ReturningCrewCandidate {
    phone: string;
    name: string;
    role: UserRole;
    school?: string;
}

const ROLE_LABELS: Record<string, string> = {
    admin: 'מנהל',
    inspector: 'מפקח',
    instructor: 'מדריך',
    assistant: 'עוזר מדריך',
    student: 'חניך',
};

export const CreateCourseModal: React.FC<CreateCourseModalProps> = ({
    isOpen,
    existingCourses,
    onClose,
    onCreated,
    showToast,
}) => {
    const [name, setName] = useState('');
    const [slug, setSlug] = useState('');
    const [slugEdited, setSlugEdited] = useState(false);
    const [staffPasscode, setStaffPasscode] = useState('');
    const [showPasscode, setShowPasscode] = useState(false);

    const [logoUrl, setLogoUrl] = useState<string>(DEFAULT_COURSE_LOGO);
    const [logoProcessing, setLogoProcessing] = useState(false);
    const [logoSizeKb, setLogoSizeKb] = useState<number | null>(null);

    const [sourceMode, setSourceMode] = useState<CourseCreationSourceMode>('blank');

    // Clone mode state
    const [sourceCourseId, setSourceCourseId] = useState<string>('');
    const [copyExams, setCopyExams] = useState(true);
    const [copyEvents, setCopyEvents] = useState(true);
    const [copyTagCatalog, setCopyTagCatalog] = useState(true);
    const [crewCandidates, setCrewCandidates] = useState<ReturningCrewCandidate[]>([]);
    const [selectedCrewPhones, setSelectedCrewPhones] = useState<string[]>([]);
    const [loadingCrew, setLoadingCrew] = useState(false);
    const [crewError, setCrewError] = useState<string | null>(null);

    // CSV mode state
    const [csvFileName, setCsvFileName] = useState<string>('');
    const [csvResult, setCsvResult] = useState<ParsedCourseCsvResult | null>(null);

    const [submitting, setSubmitting] = useState(false);
    const logoInputRef = useRef<HTMLInputElement>(null);
    const csvInputRef = useRef<HTMLInputElement>(null);

    // Reset form when modal opens
    useEffect(() => {
        if (!isOpen) return;
        setName('');
        setSlug('');
        setSlugEdited(false);
        setStaffPasscode('');
        setShowPasscode(false);
        setLogoUrl(DEFAULT_COURSE_LOGO);
        setLogoSizeKb(null);
        setSourceMode('blank');
        setSourceCourseId(existingCourses[0]?.id || '');
        setCopyExams(true);
        setCopyEvents(true);
        setCopyTagCatalog(true);
        setCrewCandidates([]);
        setSelectedCrewPhones([]);
        setCrewError(null);
        setCsvFileName('');
        setCsvResult(null);
    }, [isOpen, existingCourses]);

    // Escape closes modal when idle
    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !submitting) {
                onClose();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOpen, submitting, onClose]);

    // Load returning crew list whenever clone source course changes
    useEffect(() => {
        if (!isOpen || sourceMode !== 'clone' || !sourceCourseId) {
            return;
        }
        let cancelled = false;
        setLoadingCrew(true);
        setCrewError(null);

        exportCoursePackage(sourceCourseId)
            .then((pkg) => {
                if (cancelled) return;
                const rawUsers = Array.isArray(pkg.data?.users) ? pkg.data.users : [];
                const crew: ReturningCrewCandidate[] = rawUsers
                    .filter((u) => {
                        const role = String(u.role || 'student').toLowerCase();
                        return role !== 'student';
                    })
                    .map((u) => ({
                        phone: String(u.phone || u.id || '').trim(),
                        name: String(u.name || u.fullName || 'ללא שם').trim(),
                        role: (String(u.role || 'instructor').toLowerCase() as UserRole),
                        school: typeof u.school === 'string' ? u.school : undefined,
                    }))
                    .filter((u) => Boolean(u.phone));

                setCrewCandidates(crew);
                setSelectedCrewPhones(crew.map((c) => c.phone));
            })
            .catch((err) => {
                if (cancelled) return;
                setCrewCandidates([]);
                setSelectedCrewPhones([]);
                setCrewError(err instanceof Error ? err.message : 'שגיאה בטעינת רשימת צוות');
            })
            .finally(() => {
                if (!cancelled) setLoadingCrew(false);
            });

        return () => {
            cancelled = true;
        };
    }, [isOpen, sourceMode, sourceCourseId]);

    const existingSlugs = useMemo(
        () => new Set(existingCourses.map((c) => c.slug.toLowerCase())),
        [existingCourses]
    );

    const slugError = useMemo(() => {
        if (!slug) return 'יש להזין מזהה כתובת (Slug).';
        if (!SLUG_REGEX.test(slug)) {
            return 'המזהה יכול להכיל רק אותיות אנגליות קטנות (a-z), ספרות (0-9) ומקפים (-).';
        }
        if (existingSlugs.has(slug.toLowerCase())) {
            return 'מזהה זה כבר קיים במערכת. בחר מזהה ייחודי אחר.';
        }
        return null;
    }, [slug, existingSlugs]);

    if (!isOpen) return null;

    const handleNameChange = (val: string) => {
        setName(val);
        if (!slugEdited) {
            const generated = slugifyCourseName(val);
            setSlug(generated);
        }
    };

    const handleSlugChange = (val: string) => {
        setSlugEdited(true);
        setSlug(sanitizeSlugInput(val));
    };

    const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setLogoProcessing(true);
        try {
            const dataUrl = await compressLogoFileToDataUrl(file);
            setLogoUrl(dataUrl);
            setLogoSizeKb(Math.round((dataUrl.length / 1024) * 10) / 10);
            showToast('הלוגו נדחס והוטען בהצלחה.', 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'שגיאה בעיבוד הלוגו', 'error');
        } finally {
            setLogoProcessing(false);
            if (logoInputRef.current) logoInputRef.current.value = '';
        }
    };

    const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const text = await file.text();
            const parsed = parseCourseUsersCSV(text);
            setCsvFileName(file.name);
            setCsvResult(parsed);
            if (parsed.validUsers.length === 0) {
                showToast('לא נמצאו משתמשים תקינים בקובץ CSV.', 'error');
            } else {
                showToast(`נקלטו ${parsed.validUsers.length} משתמשים לתצוגה מקדימה.`, 'success');
            }
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'שגיאה בקריאת קובץ CSV', 'error');
        } finally {
            if (csvInputRef.current) csvInputRef.current.value = '';
        }
    };

    const toggleCrewPhone = (phone: string) => {
        setSelectedCrewPhones((prev) =>
            prev.includes(phone) ? prev.filter((p) => p !== phone) : [...prev, phone]
        );
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (submitting || logoProcessing) return;

        const cleanName = name.trim();
        if (cleanName.length < 2) {
            showToast('יש להזין שם קורס תקין (לפחות 2 תווים).', 'error');
            return;
        }
        if (slugError) {
            showToast(slugError, 'error');
            return;
        }
        if (sourceMode === 'clone' && !sourceCourseId) {
            showToast('יש לבחור קורס מקור לשכפול.', 'error');
            return;
        }
        if (sourceMode === 'csv' && (!csvResult || csvResult.validUsers.length === 0)) {
            showToast('יש להעלות קובץ CSV עם משתמשים תקינים.', 'error');
            return;
        }
        const cleanPasscode = staffPasscode.trim();
        if (cleanPasscode && cleanPasscode.length < 4) {
            showToast('סיסמת הסגל חייבת להכיל לפחות 4 תווים (או להישאר ריקה לברירת המחדל).', 'error');
            return;
        }

        setSubmitting(true);
        try {
            const csvUsers: CsvRosterUser[] | undefined =
                sourceMode === 'csv' && csvResult ? csvResult.validUsers : undefined;

            const created = await createCourse({
                name: cleanName,
                slug,
                logoUrl: logoUrl || DEFAULT_COURSE_LOGO,
                sourceMode,
                ...(cleanPasscode ? { staffPasscode: cleanPasscode } : {}),
                ...(sourceMode === 'clone'
                    ? {
                          sourceCourseId,
                          copyOptions: {
                              exams: copyExams,
                              events: copyEvents,
                              tagCatalog: copyTagCatalog,
                              crewPhones: selectedCrewPhones,
                          },
                      }
                    : {}),
                ...(csvUsers ? { csvUsers } : {}),
            });

            showToast(`הקורס "${created.name}" נוצר בהצלחה!`, 'success');
            onCreated(created);
            onClose();
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'שגיאה ביצירת הקורס', 'error');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-course-title"
            className="fixed inset-0 z-[110] flex items-center justify-center p-3 sm:p-6"
            dir="rtl"
        >
            <div
                className="absolute inset-0 bg-[#202124]/50"
                onClick={() => !submitting && onClose()}
            />
            <div className="relative z-10 w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-white rounded-[24px] border border-[#dadce0] p-5 sm:p-8 text-right shadow-lg">
                <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#dadce0]/70 mb-5">
                    <div>
                        <h2
                            id="create-course-title"
                            className="text-[20px] sm:text-[22px] font-medium text-[#202124]"
                        >
                            יצירת קורס חדש
                        </h2>
                        <p className="text-[13px] text-[#5f6368] mt-0.5">
                            הגדר פרטים בסיסיים, לוגו ומקור הקמה (ריק, תבניות בסיס, שכפול או CSV)
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={submitting}
                        aria-label="סגור חלון"
                        className="p-2 rounded-full text-[#5f6368] hover:bg-[#f1f3f4] transition-colors"
                    >
                        <X size={20} />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="space-y-6">
                    {/* Basic Info */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                            <label
                                htmlFor="course-name-input"
                                className="block text-[14px] font-medium text-[#3c4043]"
                            >
                                שם הקורס *
                            </label>
                            <input
                                id="course-name-input"
                                type="text"
                                value={name}
                                onChange={(e) => handleNameChange(e.target.value)}
                                placeholder="למשל: קורס הנהגה - מחזור חורף"
                                maxLength={100}
                                required
                                className="w-full h-11 px-3 border border-[#dadce0] rounded text-[14px] text-[#202124] focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] outline-none"
                            />
                        </div>

                        <div className="space-y-1.5">
                            <label
                                htmlFor="course-slug-input"
                                className="block text-[14px] font-medium text-[#3c4043]"
                            >
                                כתובת URL (Slug) *
                            </label>
                            <div className="relative">
                                <input
                                    id="course-slug-input"
                                    type="text"
                                    dir="ltr"
                                    value={slug}
                                    onChange={(e) => handleSlugChange(e.target.value)}
                                    placeholder="winter-cohort"
                                    maxLength={48}
                                    required
                                    className="w-full h-11 px-3 border border-[#dadce0] rounded text-[14px] text-[#202124] text-left font-mono focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] outline-none"
                                />
                            </div>
                            <p className="text-[12px] text-[#5f6368]" dir="ltr">
                                /c/{slug || '<slug>'}
                            </p>
                            {slug && slugError && (
                                <p className="text-[12px] text-[#d93025]">{slugError}</p>
                            )}
                        </div>
                    </div>

                    {/* Optional Per-Course Faculty Passcode */}
                    <div className="space-y-1.5">
                        <label
                            htmlFor="course-staff-passcode-input"
                            className="flex items-center gap-1.5 text-[14px] font-medium text-[#3c4043]"
                        >
                            <KeyRound size={15} className="text-[#5f6368]" />
                            <span>סיסמת סגל לקורס (אופציונלי)</span>
                        </label>
                        <div className="relative">
                            <input
                                id="course-staff-passcode-input"
                                type={showPasscode ? 'text' : 'password'}
                                dir="ltr"
                                value={staffPasscode}
                                onChange={(e) => setStaffPasscode(e.target.value)}
                                placeholder="ברירת המחדל של המערכת (השאר ריק לשמירת הסיסמה הקיימת)"
                                maxLength={120}
                                autoComplete="new-password"
                                className="w-full h-11 pl-10 pr-3 border border-[#dadce0] rounded text-[14px] text-[#202124] text-left focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] outline-none"
                            />
                            <button
                                type="button"
                                onClick={() => setShowPasscode((v) => !v)}
                                aria-label={showPasscode ? 'הסתר סיסמת סגל' : 'הצג סיסמת סגל'}
                                className="absolute left-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full text-[#5f6368] hover:bg-[#f1f3f4] transition-colors"
                            >
                                {showPasscode ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                        </div>
                        <p className="text-[12px] text-[#5f6368]">
                            מגדיר סיסמת כניסה ייעודית לצוות הסגל בקורס זה בלבד (מינימום 4 תווים). אם יושאר ריק, הקורס ישתמש בסיסמת הסגל הקיימת.
                        </p>
                    </div>

                    {/* Logo Uploader */}
                    <div className="p-4 rounded-2xl bg-[#f8f9fa] border border-[#dadce0] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="flex items-center gap-3.5">
                            <div className="w-14 h-14 rounded-xl bg-white border border-[#dadce0] flex items-center justify-center overflow-hidden shrink-0 p-1">
                                <img
                                    src={logoUrl}
                                    alt="תצוגה מקדימה של לוגו הקורס"
                                    className="w-full h-full object-contain"
                                />
                            </div>
                            <div>
                                <div className="text-[14px] font-medium text-[#202124] flex items-center gap-1.5">
                                    <ImageIcon size={15} className="text-[#5f6368]" />
                                    <span>לוגו הקורס</span>
                                </div>
                                <p className="text-[12px] text-[#5f6368] mt-0.5">
                                    {logoUrl === DEFAULT_COURSE_LOGO
                                        ? 'לוגו ברירת מחדל (/logo.png)'
                                        : `תמונה מותאמת אישית (${logoSizeKb ?? '?'} KB · מקסימום 150KB)`}
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                            <input
                                ref={logoInputRef}
                                id="course-logo-upload"
                                type="file"
                                accept="image/*"
                                onChange={handleLogoUpload}
                                className="sr-only"
                            />
                            <label
                                htmlFor="course-logo-upload"
                                className="inline-flex items-center gap-1.5 px-4 h-9 rounded-full border border-[#dadce0] bg-white hover:bg-[#f1f3f4] text-[13px] font-medium text-[#3c4043] cursor-pointer transition-colors"
                            >
                                {logoProcessing ? (
                                    <Loader2 size={14} className="animate-spin" />
                                ) : (
                                    <Upload size={14} />
                                )}
                                <span>העלה תמונה</span>
                            </label>
                            {logoUrl !== DEFAULT_COURSE_LOGO && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setLogoUrl(DEFAULT_COURSE_LOGO);
                                        setLogoSizeKb(null);
                                    }}
                                    className="inline-flex items-center gap-1 px-3 h-9 rounded-full text-[12px] font-medium text-[#5f6368] hover:bg-[#e8eaed] transition-colors"
                                >
                                    <RotateCcw size={13} />
                                    <span>אפס</span>
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Source Mode Selector */}
                    <div className="space-y-2.5">
                        <span className="block text-[14px] font-medium text-[#3c4043]">
                            מקור הקמת הקורס
                        </span>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                            {[
                                {
                                    id: 'blank' as const,
                                    label: 'קורס ריק',
                                    desc: 'התחלה נקייה',
                                    icon: Sparkles,
                                },
                                {
                                    id: 'templates' as const,
                                    label: 'תבניות בסיס',
                                    desc: 'Approach D',
                                    icon: Layers,
                                },
                                {
                                    id: 'clone' as const,
                                    label: 'שכפול קורס',
                                    desc: 'מקורס קיים',
                                    icon: Copy,
                                },
                                {
                                    id: 'csv' as const,
                                    label: 'יבוא מ-CSV',
                                    desc: 'רשימת משתמשים',
                                    icon: FileSpreadsheet,
                                },
                            ].map((opt) => {
                                const Icon = opt.icon;
                                const active = sourceMode === opt.id;
                                const disabled = opt.id === 'clone' && existingCourses.length === 0;
                                return (
                                    <button
                                        key={opt.id}
                                        type="button"
                                        disabled={disabled}
                                        onClick={() => setSourceMode(opt.id)}
                                        className={`p-3 rounded-2xl border text-right transition-all flex flex-col gap-1 ${
                                            active
                                                ? 'border-[#1a73e8] bg-[#e8f0fe]/60 text-[#1a73e8]'
                                                : 'border-[#dadce0] bg-white text-[#3c4043] hover:bg-[#f8f9fa]'
                                        } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                                    >
                                        <Icon size={18} aria-hidden="true" />
                                        <span className="text-[13px] font-medium mt-1">
                                            {opt.label}
                                        </span>
                                        <span className="text-[11px] text-[#5f6368]">{opt.desc}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Templates Info */}
                    {sourceMode === 'templates' && (
                        <div className="p-4 rounded-2xl bg-[#e8f0fe]/50 border border-[#d2e3fc] text-[13px] text-[#174ea6]">
                            הקורס יוקם אוטומטית עם תבניות המבחנים (ללא ציונים), שלד האירועים וקטלוג התגיות שהוגדרו בתבניות הבסיס (Approach D).
                        </div>
                    )}

                    {/* Clone Options + Returning Crew Checklist */}
                    {sourceMode === 'clone' && (
                        <div className="p-4 rounded-2xl bg-[#f8f9fa] border border-[#dadce0] space-y-4">
                            <div className="space-y-1.5">
                                <label
                                    htmlFor="clone-source-course"
                                    className="block text-[13px] font-medium text-[#3c4043]"
                                >
                                    בחר קורס מקור לשכפול
                                </label>
                                <select
                                    id="clone-source-course"
                                    value={sourceCourseId}
                                    onChange={(e) => setSourceCourseId(e.target.value)}
                                    className="w-full h-10 px-3 rounded border border-[#dadce0] bg-white text-[14px] text-[#202124] focus:border-[#1a73e8] outline-none"
                                >
                                    {existingCourses.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.name} (/c/{c.slug})
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-white border border-[#dadce0] text-[13px] text-[#202124] cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={copyExams}
                                        onChange={(e) => setCopyExams(e.target.checked)}
                                        className="accent-[#1a73e8] w-4 h-4"
                                    />
                                    <span>הגדרות מבחנים (ללא ציונים)</span>
                                </label>
                                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-white border border-[#dadce0] text-[13px] text-[#202124] cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={copyEvents}
                                        onChange={(e) => setCopyEvents(e.target.checked)}
                                        className="accent-[#1a73e8] w-4 h-4"
                                    />
                                    <span>שלד אירועים</span>
                                </label>
                                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-white border border-[#dadce0] text-[13px] text-[#202124] cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={copyTagCatalog}
                                        onChange={(e) => setCopyTagCatalog(e.target.checked)}
                                        className="accent-[#1a73e8] w-4 h-4"
                                    />
                                    <span>קטלוג תגיות</span>
                                </label>
                            </div>

                            {/* Returning Crew Checklist */}
                            <div className="space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-1.5 text-[13px] font-medium text-[#3c4043]">
                                        <Users size={15} />
                                        <span>
                                            צוות חוזר להעתקה ({selectedCrewPhones.length}/
                                            {crewCandidates.length})
                                        </span>
                                    </div>
                                    {crewCandidates.length > 0 && (
                                        <div className="flex items-center gap-2 text-[12px]">
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setSelectedCrewPhones(
                                                        crewCandidates.map((c) => c.phone)
                                                    )
                                                }
                                                className="text-[#1a73e8] hover:underline inline-flex items-center gap-1"
                                            >
                                                <CheckSquare size={13} />
                                                <span>בחר הכל</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setSelectedCrewPhones([])}
                                                className="text-[#5f6368] hover:underline inline-flex items-center gap-1"
                                            >
                                                <Square size={13} />
                                                <span>נקה</span>
                                            </button>
                                        </div>
                                    )}
                                </div>

                                {loadingCrew ? (
                                    <div className="flex items-center gap-2 text-[13px] text-[#5f6368] py-3">
                                        <Loader2 size={15} className="animate-spin" />
                                        <span>טוען אנשי צוות מקורס המקור...</span>
                                    </div>
                                ) : crewError ? (
                                    <p className="text-[12px] text-[#d93025]">{crewError}</p>
                                ) : crewCandidates.length === 0 ? (
                                    <p className="text-[12px] text-[#5f6368]">
                                        לא נמצאו אנשי צוות בקורס המקור.
                                    </p>
                                ) : (
                                    <div className="max-h-40 overflow-y-auto rounded-xl border border-[#dadce0] bg-white divide-y divide-[#dadce0]/60">
                                        {crewCandidates.map((member) => {
                                            const checked = selectedCrewPhones.includes(
                                                member.phone
                                            );
                                            return (
                                                <label
                                                    key={member.phone}
                                                    className="flex items-center justify-between gap-3 px-3 py-2 text-[13px] hover:bg-[#f8f9fa] cursor-pointer"
                                                >
                                                    <div className="flex items-center gap-2.5 min-w-0">
                                                        <input
                                                            type="checkbox"
                                                            checked={checked}
                                                            onChange={() =>
                                                                toggleCrewPhone(member.phone)
                                                            }
                                                            className="accent-[#1a73e8] w-4 h-4 shrink-0"
                                                        />
                                                        <span className="font-medium text-[#202124] truncate">
                                                            {member.name}
                                                        </span>
                                                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#f1f3f4] text-[#3c4043] shrink-0">
                                                            {ROLE_LABELS[member.role] || member.role}
                                                        </span>
                                                    </div>
                                                    <span
                                                        dir="ltr"
                                                        className="text-[12px] text-[#5f6368] font-mono shrink-0"
                                                    >
                                                        {member.phone}
                                                    </span>
                                                </label>
                                            );
                                        })}
                                    </div>
                                )}
                                <p className="text-[11px] text-[#5f6368]">
                                    חניכים וציונים אינם מועתקים לעולם בשכפול קורס.
                                </p>
                            </div>
                        </div>
                    )}

                    {/* CSV Import Mode */}
                    {sourceMode === 'csv' && (
                        <div className="p-4 rounded-2xl bg-[#f8f9fa] border border-[#dadce0] space-y-3">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div>
                                    <div className="text-[14px] font-medium text-[#202124]">
                                        העלאת קובץ CSV (UTF-8)
                                    </div>
                                    <p className="text-[12px] text-[#5f6368]">
                                        עמודות נתמכות: שם, טלפון, תפקיד, קבוצה, בית ספר
                                    </p>
                                </div>
                                <div>
                                    <input
                                        ref={csvInputRef}
                                        id="course-csv-upload"
                                        type="file"
                                        accept=".csv,text/csv"
                                        onChange={handleCsvUpload}
                                        className="sr-only"
                                    />
                                    <label
                                        htmlFor="course-csv-upload"
                                        className="inline-flex items-center gap-1.5 px-4 h-9 rounded-full bg-white border border-[#dadce0] hover:bg-[#f1f3f4] text-[13px] font-medium text-[#1a73e8] cursor-pointer transition-colors"
                                    >
                                        <Upload size={14} />
                                        <span>{csvFileName ? 'החלף קובץ CSV' : 'בחר קובץ CSV'}</span>
                                    </label>
                                </div>
                            </div>

                            {csvResult && (
                                <div className="space-y-2.5">
                                    <div className="flex flex-wrap items-center gap-2 text-[12px]">
                                        <span className="px-2.5 py-1 rounded-full bg-[#e6f4ea] text-[#137333] font-medium">
                                            תקינים ליבוא: {csvResult.validUsers.length}
                                        </span>
                                        {csvResult.duplicatePhones.length > 0 && (
                                            <span className="px-2.5 py-1 rounded-full bg-[#fef7e0] text-[#b06000] font-medium inline-flex items-center gap-1">
                                                <AlertTriangle size={12} />
                                                כפילויות טלפון שדולגו:{' '}
                                                {csvResult.duplicatePhones.length}
                                            </span>
                                        )}
                                        {csvResult.errors.length > 0 && (
                                            <span className="px-2.5 py-1 rounded-full bg-[#fce8e6] text-[#c5221f] font-medium">
                                                שורות שגויות: {csvResult.errors.length}
                                            </span>
                                        )}
                                    </div>

                                    {csvResult.rows.length > 0 && (
                                        <div className="max-h-48 overflow-auto rounded-xl border border-[#dadce0] bg-white">
                                            <table className="w-full text-[12px] text-right">
                                                <thead className="bg-[#f1f3f4] text-[#3c4043] sticky top-0">
                                                    <tr>
                                                        <th className="py-2 px-3 font-medium">שם</th>
                                                        <th className="py-2 px-3 font-medium">טלפון</th>
                                                        <th className="py-2 px-3 font-medium">תפקיד</th>
                                                        <th className="py-2 px-3 font-medium">קבוצה</th>
                                                        <th className="py-2 px-3 font-medium">בית ספר</th>
                                                        <th className="py-2 px-3 font-medium">סטטוס</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-[#dadce0]/60">
                                                    {csvResult.rows.slice(0, 50).map((row) => (
                                                        <tr
                                                            key={`${row.rowNumber}-${row.user.phone}`}
                                                            className={
                                                                row.isDuplicate
                                                                    ? 'bg-[#fef7e0]/50 text-[#5f6368]'
                                                                    : ''
                                                            }
                                                        >
                                                            <td className="py-1.5 px-3 font-medium text-[#202124]">
                                                                {row.user.name}
                                                            </td>
                                                            <td
                                                                dir="ltr"
                                                                className="py-1.5 px-3 font-mono text-right"
                                                            >
                                                                {row.user.phone}
                                                            </td>
                                                            <td className="py-1.5 px-3">
                                                                {ROLE_LABELS[row.user.role] ||
                                                                    row.user.role}
                                                            </td>
                                                            <td className="py-1.5 px-3">
                                                                {row.user.group ?? '-'}
                                                            </td>
                                                            <td className="py-1.5 px-3">
                                                                {row.user.school || '-'}
                                                            </td>
                                                            <td className="py-1.5 px-3">
                                                                {row.isDuplicate ? (
                                                                    <span className="text-[#b06000]">
                                                                        כפול
                                                                    </span>
                                                                ) : (
                                                                    <span className="text-[#188038]">
                                                                        תקין
                                                                    </span>
                                                                )}
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                            {csvResult.rows.length > 50 && (
                                                <div className="px-3 py-1.5 text-[11px] text-[#5f6368] bg-[#f8f9fa] border-t border-[#dadce0]">
                                                    מוצגות 50 שורות ראשונות מתוך {csvResult.rows.length}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                    {/* Footer Buttons */}
                    <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#dadce0]/70">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={submitting}
                            className="h-10 px-5 rounded-full text-[14px] font-medium text-[#3c4043] bg-[#f1f3f4] hover:bg-[#e8eaed] transition-colors"
                        >
                            ביטול
                        </button>
                        <button
                            type="submit"
                            disabled={submitting || logoProcessing || Boolean(slugError)}
                            className="h-10 px-6 rounded-full text-[14px] font-medium text-white bg-[#1a73e8] hover:bg-[#1967d2] disabled:opacity-60 transition-colors inline-flex items-center gap-2 cursor-pointer"
                        >
                            {submitting ? (
                                <>
                                    <Loader2 size={16} className="animate-spin" />
                                    <span>מקים קורס...</span>
                                </>
                            ) : (
                                <span>צור קורס</span>
                            )}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};
