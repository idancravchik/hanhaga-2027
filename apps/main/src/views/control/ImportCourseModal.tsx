import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    AlertTriangle,
    CheckCircle2,
    FileJson,
    Loader2,
    ShieldCheck,
    Upload,
    X,
} from 'lucide-react';
import { CourseMeta, CoursePackage, CourseStatus } from '@/types/course';
import {
    DEFAULT_COURSE_LOGO,
    SLUG_REGEX,
    importCoursePackage,
    sanitizeSlugInput,
} from './controlApi';

export interface ImportCourseModalProps {
    isOpen: boolean;
    existingCourses: CourseMeta[];
    onClose: () => void;
    onImported: (course: CourseMeta) => void;
    showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

function resolveNonCollidingSlug(baseSlug: string, existingSlugs: Set<string>): string {
    const clean = sanitizeSlugInput(baseSlug) || 'imported-course';
    if (!existingSlugs.has(clean)) return clean;
    let suffix = 2;
    while (existingSlugs.has(`${clean}-v${suffix}`)) {
        suffix += 1;
    }
    return `${clean}-v${suffix}`;
}

export const ImportCourseModal: React.FC<ImportCourseModalProps> = ({
    isOpen,
    existingCourses,
    onClose,
    onImported,
    showToast,
}) => {
    const [parsedPkg, setParsedPkg] = useState<CoursePackage | null>(null);
    const [fileName, setFileName] = useState<string>('');
    const [parseError, setParseError] = useState<string | null>(null);
    const [isDragging, setIsDragging] = useState(false);

    const [targetSlug, setTargetSlug] = useState('');
    const [targetName, setTargetName] = useState('');
    const [initialStatus, setInitialStatus] = useState<CourseStatus>('inactive');
    const [submitting, setSubmitting] = useState(false);

    const fileInputRef = useRef<HTMLInputElement>(null);

    const existingSlugs = useMemo(
        () => new Set(existingCourses.map((c) => c.slug.toLowerCase())),
        [existingCourses]
    );

    useEffect(() => {
        if (!isOpen) return;
        setParsedPkg(null);
        setFileName('');
        setParseError(null);
        setIsDragging(false);
        setTargetSlug('');
        setTargetName('');
        setInitialStatus('inactive');
    }, [isOpen]);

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

    const slugError = useMemo(() => {
        if (!parsedPkg) return null;
        if (!targetSlug) return 'יש להזין מזהה יעד (Slug).';
        if (!SLUG_REGEX.test(targetSlug)) {
            return 'המזהה יכול להכיל רק אותיות אנגליות קטנות (a-z), ספרות (0-9) ומקפים (-).';
        }
        if (existingSlugs.has(targetSlug.toLowerCase())) {
            return 'מזהה זה כבר קיים במערכת. שנה את המזהה כדי למנוע דריסה.';
        }
        return null;
    }, [parsedPkg, targetSlug, existingSlugs]);

    if (!isOpen) return null;

    const processFile = async (file: File) => {
        setParseError(null);
        setParsedPkg(null);
        setFileName(file.name);

        try {
            const text = await file.text();
            const raw = JSON.parse(text);

            if (!raw || typeof raw !== 'object') {
                throw new Error('מבנה קובץ JSON אינו תקין.');
            }
            if (raw.schemaVersion !== '1.0') {
                throw new Error(
                    `גרסת סכימה לא נתמכת (${String(raw.schemaVersion || 'לא ידועה')}). נדרש schemaVersion === "1.0".`
                );
            }
            if (!raw.course || typeof raw.course !== 'object' || !raw.course.name) {
                throw new Error('חסרים פרטי קורס (course.name) בחבילה.');
            }
            if (!raw.data || typeof raw.data !== 'object') {
                throw new Error('חסרים נתוני קורס (data) בחבילה.');
            }
            if (!raw.checksumSha256 || typeof raw.checksumSha256 !== 'string') {
                throw new Error('חסרה חתימת שלמות (checksumSha256) בקובץ.');
            }

            const pkg = raw as CoursePackage;
            setParsedPkg(pkg);
            setTargetName(pkg.course.name);
            setTargetSlug(resolveNonCollidingSlug(pkg.course.slug || 'course', existingSlugs));
            setInitialStatus(pkg.course.status === 'active' ? 'active' : 'inactive');
        } catch (err) {
            const msg =
                err instanceof Error ? err.message : 'שגיאה בפענוח קובץ החבילה.';
            setParseError(msg);
            showToast(msg, 'error');
        }
    };

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        await processFile(file);
        if (fileInputRef.current) fileInputRef.current.value = '';
    };

    const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setIsDragging(false);
        const file = e.dataTransfer.files?.[0];
        if (file) {
            await processFile(file);
        }
    };

    const handleImport = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!parsedPkg || submitting || slugError) return;

        const cleanName = targetName.trim();
        if (cleanName.length < 2) {
            showToast('יש להזין שם קורס תקין.', 'error');
            return;
        }

        setSubmitting(true);
        try {
            const imported = await importCoursePackage(parsedPkg, {
                targetSlug,
                targetName: cleanName,
                initialStatus,
            });
            showToast(`הקורס "${imported.name}" יובא בהצלחה!`, 'success');
            onImported(imported);
            onClose();
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'שגיאה ביבוא הקורס', 'error');
        } finally {
            setSubmitting(false);
        }
    };

    const previewLogo =
        parsedPkg?.course.logoBase64OrUrl ||
        parsedPkg?.course.logoUrl ||
        DEFAULT_COURSE_LOGO;

    const counts = parsedPkg
        ? {
              users: Array.isArray(parsedPkg.data.users) ? parsedPkg.data.users.length : 0,
              exams: Array.isArray(parsedPkg.data.exams) ? parsedPkg.data.exams.length : 0,
              grades: Array.isArray(parsedPkg.data.grades) ? parsedPkg.data.grades.length : 0,
              attendance: Array.isArray(parsedPkg.data.attendance)
                  ? parsedPkg.data.attendance.length
                  : 0,
              events: Array.isArray(parsedPkg.data.events) ? parsedPkg.data.events.length : 0,
              notes: Array.isArray(parsedPkg.data.notes) ? parsedPkg.data.notes.length : 0,
          }
        : null;

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="import-course-title"
            className="fixed inset-0 z-[110] flex items-center justify-center p-3 sm:p-6"
            dir="rtl"
        >
            <div
                className="absolute inset-0 bg-[#202124]/50"
                onClick={() => !submitting && onClose()}
            />
            <div className="relative z-10 w-full max-w-xl max-h-[92vh] overflow-y-auto bg-white rounded-[24px] border border-[#dadce0] p-5 sm:p-8 text-right shadow-lg">
                <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#dadce0]/70 mb-5">
                    <div>
                        <h2
                            id="import-course-title"
                            className="text-[20px] sm:text-[22px] font-medium text-[#202124]"
                        >
                            יבוא קורס מקובץ (.hanhaga.json)
                        </h2>
                        <p className="text-[13px] text-[#5f6368] mt-0.5">
                            שחזור מלא של קורס מגיבוי נייד עם אימות שלמות SHA-256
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

                <form onSubmit={handleImport} className="space-y-5">
                    {/* Dropzone */}
                    <div
                        onDragOver={(e) => {
                            e.preventDefault();
                            setIsDragging(true);
                        }}
                        onDragLeave={() => setIsDragging(false)}
                        onDrop={handleDrop}
                        className={`rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
                            isDragging
                                ? 'border-[#1a73e8] bg-[#e8f0fe]/60'
                                : 'border-[#dadce0] bg-[#f8f9fa]'
                        }`}
                    >
                        <input
                            ref={fileInputRef}
                            id="import-package-file"
                            type="file"
                            accept=".json,.hanhaga.json,application/json"
                            onChange={handleFileChange}
                            className="sr-only"
                        />
                        <FileJson
                            size={32}
                            className="mx-auto text-[#1a73e8] mb-2"
                            aria-hidden="true"
                        />
                        <p className="text-[14px] font-medium text-[#202124]">
                            {fileName ? `קובץ נבחר: ${fileName}` : 'גרור לכאן קובץ .hanhaga.json'}
                        </p>
                        <p className="text-[12px] text-[#5f6368] mt-1 mb-3">
                            או בחר קובץ מהמחשב (schemaVersion 1.0)
                        </p>
                        <label
                            htmlFor="import-package-file"
                            className="inline-flex items-center gap-1.5 px-5 h-9 rounded-full bg-white border border-[#dadce0] hover:bg-[#f1f3f4] text-[13px] font-medium text-[#1a73e8] cursor-pointer transition-colors"
                        >
                            <Upload size={14} />
                            <span>{parsedPkg ? 'בחר קובץ אחר' : 'בחר קובץ חבילה'}</span>
                        </label>
                    </div>

                    {parseError && (
                        <div
                            role="alert"
                            className="p-3.5 rounded-xl bg-[#fce8e6] border border-[#f6aea9] text-[#c5221f] text-[13px] flex items-start gap-2"
                        >
                            <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                            <span>{parseError}</span>
                        </div>
                    )}

                    {/* Package Preview */}
                    {parsedPkg && counts && (
                        <div className="space-y-4">
                            <div className="p-4 rounded-2xl bg-[#f8f9fa] border border-[#dadce0] space-y-3">
                                <div className="flex items-center gap-3.5">
                                    <div className="w-12 h-12 rounded-xl bg-white border border-[#dadce0] flex items-center justify-center overflow-hidden shrink-0 p-1">
                                        <img
                                            src={previewLogo}
                                            alt={parsedPkg.course.name}
                                            className="w-full h-full object-contain"
                                        />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className="text-[15px] font-medium text-[#202124]">
                                                {parsedPkg.course.name}
                                            </span>
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#e6f4ea] text-[#137333] text-[11px] font-medium">
                                                <CheckCircle2 size={12} />
                                                <span>סכימה 1.0 תקינה</span>
                                            </span>
                                        </div>
                                        <div className="text-[12px] text-[#5f6368] mt-0.5 flex flex-wrap items-center gap-2">
                                            <span>מקור: /c/{parsedPkg.course.slug}</span>
                                            <span>•</span>
                                            <span>
                                                יוצא:{' '}
                                                {parsedPkg.exportedAt
                                                    ? new Date(parsedPkg.exportedAt).toLocaleDateString('he-IL')
                                                    : 'לא ידוע'}
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                <div className="flex items-center gap-1.5 text-[11px] text-[#5f6368] bg-white px-3 py-1.5 rounded-lg border border-[#dadce0]/70">
                                    <ShieldCheck size={13} className="text-[#188038] shrink-0" />
                                    <span className="truncate font-mono" dir="ltr">
                                        SHA-256: {parsedPkg.checksumSha256}
                                    </span>
                                </div>

                                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-center">
                                    {[
                                        { label: 'משתמשים', val: counts.users },
                                        { label: 'מבחנים', val: counts.exams },
                                        { label: 'ציונים', val: counts.grades },
                                        { label: 'נוכחות', val: counts.attendance },
                                        { label: 'אירועים', val: counts.events },
                                        { label: 'הערות', val: counts.notes },
                                    ].map((stat) => (
                                        <div
                                            key={stat.label}
                                            className="bg-white rounded-xl border border-[#dadce0]/80 py-2 px-1"
                                        >
                                            <div className="text-[14px] font-medium text-[#202124]">
                                                {stat.val}
                                            </div>
                                            <div className="text-[10px] text-[#5f6368]">
                                                {stat.label}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Target Settings */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div className="space-y-1.5">
                                    <label
                                        htmlFor="import-target-name"
                                        className="block text-[13px] font-medium text-[#3c4043]"
                                    >
                                        שם הקורס המיובא *
                                    </label>
                                    <input
                                        id="import-target-name"
                                        type="text"
                                        value={targetName}
                                        onChange={(e) => setTargetName(e.target.value)}
                                        required
                                        className="w-full h-10 px-3 border border-[#dadce0] rounded text-[14px] text-[#202124] focus:border-[#1a73e8] outline-none"
                                    />
                                </div>

                                <div className="space-y-1.5">
                                    <label
                                        htmlFor="import-target-slug"
                                        className="block text-[13px] font-medium text-[#3c4043]"
                                    >
                                        מזהה כתובת יעד (Slug) *
                                    </label>
                                    <input
                                        id="import-target-slug"
                                        type="text"
                                        dir="ltr"
                                        value={targetSlug}
                                        onChange={(e) =>
                                            setTargetSlug(sanitizeSlugInput(e.target.value))
                                        }
                                        required
                                        className="w-full h-10 px-3 border border-[#dadce0] rounded text-[14px] text-[#202124] text-left font-mono focus:border-[#1a73e8] outline-none"
                                    />
                                    {slugError && (
                                        <p className="text-[12px] text-[#d93025]">{slugError}</p>
                                    )}
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <span className="block text-[13px] font-medium text-[#3c4043]">
                                    סטטוס התחלתי לאחר היבוא
                                </span>
                                <div className="grid grid-cols-2 gap-2.5">
                                    <button
                                        type="button"
                                        onClick={() => setInitialStatus('inactive')}
                                        className={`h-10 rounded-xl border text-[13px] font-medium transition-colors cursor-pointer ${
                                            initialStatus === 'inactive'
                                                ? 'border-[#1a73e8] bg-[#e8f0fe] text-[#1a73e8]'
                                                : 'border-[#dadce0] bg-white text-[#3c4043] hover:bg-[#f8f9fa]'
                                        }`}
                                    >
                                        לא פעיל (מצב ארכיון קריאה בלבד)
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setInitialStatus('active')}
                                        className={`h-10 rounded-xl border text-[13px] font-medium transition-colors cursor-pointer ${
                                            initialStatus === 'active'
                                                ? 'border-[#188038] bg-[#e6f4ea] text-[#137333]'
                                                : 'border-[#dadce0] bg-white text-[#3c4043] hover:bg-[#f8f9fa]'
                                        }`}
                                    >
                                        פעיל (זמין מיידית למשתמשים)
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}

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
                            disabled={!parsedPkg || submitting || Boolean(slugError)}
                            className="h-10 px-6 rounded-full text-[14px] font-medium text-white bg-[#1a73e8] hover:bg-[#1967d2] disabled:opacity-60 transition-colors inline-flex items-center gap-2 cursor-pointer"
                        >
                            {submitting ? (
                                <>
                                    <Loader2 size={16} className="animate-spin" />
                                    <span>מייבא קורס...</span>
                                </>
                            ) : (
                                <span>שחזר ויבא קורס</span>
                            )}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};
