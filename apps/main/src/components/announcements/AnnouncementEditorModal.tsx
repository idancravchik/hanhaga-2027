import React, { useEffect, useRef, useState } from 'react';
import { Megaphone, X } from 'lucide-react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db } from '@/config/firebase';
import { courseColRef, courseItemDocRef } from '@/config/paths';
import { useCourse } from '@/context/CourseContext';
import { AnnouncementAudience, CourseAnnouncement } from '@/types/announcement';
import { UserProfile } from '@/types/user';

export interface AnnouncementEditorModalProps {
    announcementToEdit?: CourseAnnouncement | null;
    currentProfile: UserProfile;
    onClose: () => void;
    showToast: (message: string, type?: 'success' | 'error') => void;
}

const AUDIENCE_OPTIONS: Array<{ value: AnnouncementAudience; label: string; description: string }> = [
    {
        value: 'all',
        label: 'כולם (כולל מסך הכניסה)',
        description: 'תוצג למבקרים במסך הכניסה לקורס, לחניכים, לצוות ולמנהלים.',
    },
    {
        value: 'students',
        label: 'חניכים בלבד',
        description: 'תוצג רק לחניכים מחוברים ולמנהלי הקורס.',
    },
    {
        value: 'staff',
        label: 'צוות בלבד',
        description: 'תוצג למדריכים, מנהלנים, מפקחים ומנהלי הקורס.',
    },
];

const TITLE_MAX = 160;
const CONTENT_MAX = 4000;

export const AnnouncementEditorModal: React.FC<AnnouncementEditorModalProps> = ({
    announcementToEdit,
    currentProfile,
    onClose,
    showToast,
}) => {
    const { courseId, isReadOnlyArchive } = useCourse();
    const isEdit = Boolean(announcementToEdit);
    const dialogRef = useRef<HTMLDialogElement>(null);

    const [title, setTitle] = useState(announcementToEdit?.title || '');
    const [content, setContent] = useState(announcementToEdit?.content || '');
    const [audience, setAudience] = useState<AnnouncementAudience>(announcementToEdit?.audience || 'all');
    const [loading, setLoading] = useState(false);

    const [titleTouched, setTitleTouched] = useState(false);
    const [contentTouched, setContentTouched] = useState(false);
    const [submitted, setSubmitted] = useState(false);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;

        if (!dialog.open) {
            dialog.showModal();
        }

        // Light-dismiss fallback for browsers without native closedby support
        let pressedOutside = false;
        const needsFallback = !('closedBy' in HTMLDialogElement.prototype);
        const isOutside = (e: PointerEvent) => {
            const rect = dialog.getBoundingClientRect();
            return (
                e.clientX < rect.left ||
                e.clientX > rect.right ||
                e.clientY < rect.top ||
                e.clientY > rect.bottom
            );
        };
        const handlePointerDown = (e: PointerEvent) => {
            pressedOutside = isOutside(e);
        };
        const handlePointerUp = (e: PointerEvent) => {
            if (pressedOutside && isOutside(e) && dialog.open) {
                dialog.close();
            }
            pressedOutside = false;
        };

        if (needsFallback) {
            dialog.addEventListener('pointerdown', handlePointerDown);
            dialog.addEventListener('pointerup', handlePointerUp);
        }

        return () => {
            if (needsFallback) {
                dialog.removeEventListener('pointerdown', handlePointerDown);
                dialog.removeEventListener('pointerup', handlePointerUp);
            }
        };
    }, []);

    const handleDialogClose = () => {
        if (dialogRef.current) {
            dialogRef.current.returnValue = '';
        }
        onClose();
    };

    const requestClose = () => {
        if (dialogRef.current?.open) {
            dialogRef.current.close();
        } else {
            onClose();
        }
    };

    const trimmedTitle = title.trim();
    const trimmedContent = content.trim();
    const showTitleError = (titleTouched || submitted) && trimmedTitle.length === 0;
    const showContentError = (contentTouched || submitted) && trimmedContent.length === 0;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSubmitted(true);

        if (!courseId || isReadOnlyArchive) {
            showToast('הקורס במצב ארכיון לקריאה בלבד — לא ניתן לשמור מודעה', 'error');
            return;
        }

        if (!trimmedTitle || !trimmedContent) {
            return;
        }

        if (trimmedTitle.length > TITLE_MAX || trimmedContent.length > CONTENT_MAX) {
            showToast('חריגה מאורך התווים המותר במודעה', 'error');
            return;
        }

        const currentUser = auth.currentUser;
        if (!currentUser) {
            showToast('נדרשת התחברות מחדש כדי לפרסם מודעה', 'error');
            return;
        }

        const actorName = (currentProfile.name || currentProfile.fullName || '').trim().slice(0, 120) || 'מנהל קורס';

        setLoading(true);
        try {
            if (isEdit && announcementToEdit) {
                await updateDoc(courseItemDocRef(db, courseId, 'announcements', announcementToEdit.id), {
                    title: trimmedTitle,
                    content: trimmedContent,
                    audience,
                    updatedAt: serverTimestamp(),
                    updatedByName: actorName,
                });
                showToast('המודעה עודכנה בהצלחה!');
            } else {
                const newDocRef = doc(courseColRef(db, courseId, 'announcements'));
                await setDoc(newDocRef, {
                    id: newDocRef.id,
                    title: trimmedTitle,
                    content: trimmedContent,
                    audience,
                    authorName: actorName,
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp(),
                });
                showToast('המודעה פורסמה בלוח!');
            }
            setLoading(false);
            requestClose();
        } catch (err: any) {
            setLoading(false);
            console.error('Error saving announcement:', err);
            showToast(`שגיאה בשמירת המודעה: ${err?.message || err}`, 'error');
        }
    };

    const selectedAudienceDescription = AUDIENCE_OPTIONS.find((opt) => opt.value === audience)?.description;

    return (
        <dialog
            ref={dialogRef}
            onClose={handleDialogClose}
            aria-labelledby="announcement-editor-title"
            dir="rtl"
            className="m-auto w-[calc(100%-2rem)] max-w-[520px] rounded-[24px] border border-[#dadce0] bg-white p-0 text-right text-[#202124] max-h-[90vh] overflow-y-auto"
            {...({ closedby: 'any' } as Record<string, string>)}
        >
            <div className="p-5 sm:p-6 relative">
                <button
                    type="button"
                    onClick={requestClose}
                    aria-label="סגור חלון"
                    className="absolute top-5 left-5 p-2 rounded-full text-[#5f6368] hover:text-[#202124] hover:bg-[#f8f9fa] transition-colors cursor-pointer"
                >
                    <X size={20} aria-hidden="true" />
                </button>

                <div className="flex items-center gap-3 mb-5">
                    <div className="w-10 h-10 rounded-full bg-[#e8f0fe] text-[#1a73e8] flex items-center justify-center border border-[#dadce0] shrink-0">
                        <Megaphone size={18} aria-hidden="true" />
                    </div>
                    <div>
                        <h1 id="announcement-editor-title" className="text-[18px] font-medium text-[#202124] leading-tight">
                            {isEdit ? 'עריכת מודעה' : 'פרסום מודעה חדשה'}
                        </h1>
                        <p className="text-[12px] text-[#5f6368] font-normal mt-0.5">
                            לוח המודעות השיתופי של הקורס
                        </p>
                    </div>
                </div>

                <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                    {/* Title */}
                    <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                            <label htmlFor="announcement-title" className="text-[13px] font-medium text-[#3c4043]">
                                כותרת המודעה
                            </label>
                            <span className="text-[11px] text-[#5f6368] tabular-nums">
                                {title.length}/{TITLE_MAX}
                            </span>
                        </div>
                        <input
                            id="announcement-title"
                            type="text"
                            autoFocus
                            required
                            maxLength={TITLE_MAX}
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            onBlur={() => setTitleTouched(true)}
                            aria-invalid={showTitleError ? 'true' : 'false'}
                            aria-describedby={showTitleError ? 'announcement-title-error' : undefined}
                            placeholder="למשל: שינוי שעת מפגש יום שלישי"
                            className={`announcement-field w-full h-10 px-3 border rounded text-[14px] font-normal bg-white text-[#202124] outline-none transition-all ${
                                showTitleError
                                    ? 'border-[#d93025] bg-[#fce8e6]'
                                    : 'border-[#dadce0] focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8]'
                            }`}
                        />
                        {showTitleError && (
                            <p id="announcement-title-error" className="text-[12px] text-[#d93025]">
                                שגיאה: יש להזין כותרת למודעה.
                            </p>
                        )}
                    </div>

                    {/* Audience Radio Group */}
                    <fieldset className="space-y-1.5">
                        <legend className="text-[13px] font-medium text-[#3c4043]">קהל יעד</legend>
                        <div className="flex flex-wrap gap-2 pt-0.5">
                            {AUDIENCE_OPTIONS.map((opt) => {
                                const isSelected = audience === opt.value;
                                return (
                                    <label
                                        key={opt.value}
                                        className={`px-3 py-1.5 rounded-full text-[13px] font-medium border transition-all cursor-pointer select-none ${
                                            isSelected
                                                ? 'bg-[#e8f0fe] text-[#1a73e8] border-[#1a73e8]'
                                                : 'bg-white text-[#3c4043] border-[#dadce0] hover:bg-[#f8f9fa]'
                                        }`}
                                    >
                                        <input
                                            type="radio"
                                            name="announcement-audience"
                                            value={opt.value}
                                            checked={isSelected}
                                            onChange={() => setAudience(opt.value)}
                                            className="sr-only"
                                        />
                                        {opt.label}
                                    </label>
                                );
                            })}
                        </div>
                        {selectedAudienceDescription && (
                            <p className="text-[12px] text-[#5f6368]">{selectedAudienceDescription}</p>
                        )}
                    </fieldset>

                    {/* Body */}
                    <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                            <label htmlFor="announcement-content" className="text-[13px] font-medium text-[#3c4043]">
                                תוכן המודעה
                            </label>
                            <span className="text-[11px] text-[#5f6368] tabular-nums">
                                {content.length}/{CONTENT_MAX}
                            </span>
                        </div>
                        <textarea
                            id="announcement-content"
                            rows={5}
                            required
                            maxLength={CONTENT_MAX}
                            value={content}
                            onChange={(e) => setContent(e.target.value)}
                            onBlur={() => setContentTouched(true)}
                            aria-invalid={showContentError ? 'true' : 'false'}
                            aria-describedby={showContentError ? 'announcement-content-error' : undefined}
                            placeholder="כתוב כאן את פרטי המודעה..."
                            className={`announcement-field w-full p-3 border rounded text-[14px] font-normal bg-white text-[#202124] outline-none transition-all resize-y leading-relaxed ${
                                showContentError
                                    ? 'border-[#d93025] bg-[#fce8e6]'
                                    : 'border-[#dadce0] focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8]'
                            }`}
                        />
                        {showContentError && (
                            <p id="announcement-content-error" className="text-[12px] text-[#d93025]">
                                שגיאה: יש להזין את תוכן המודעה.
                            </p>
                        )}
                    </div>

                    <div className="flex justify-end gap-3 pt-4 border-t border-[#dadce0]">
                        <button
                            type="button"
                            onClick={requestClose}
                            className="h-10 px-5 text-[#3c4043] font-medium bg-white border border-[#dadce0] hover:bg-[#f8f9fa] rounded-full transition-all text-[14px] cursor-pointer"
                        >
                            ביטול
                        </button>
                        <button
                            type="submit"
                            disabled={loading}
                            className="h-10 px-6 bg-[#1a73e8] hover:bg-[#1967d2] text-white rounded-full font-medium text-[14px] transition-all disabled:opacity-50 cursor-pointer"
                        >
                            {loading ? 'שומר...' : isEdit ? 'עדכן מודעה' : 'פרסם מודעה'}
                        </button>
                    </div>
                </form>
            </div>
        </dialog>
    );
};
