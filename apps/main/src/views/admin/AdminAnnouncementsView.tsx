import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { AnnouncementAudience, CourseAnnouncement } from '@/types/announcement';
import { AnnouncementBoard } from '@/components/announcements/AnnouncementBoard';

export interface AdminAnnouncementsViewProps {
    announcements: CourseAnnouncement[];
    canManage: boolean;
    onOpenAdd: () => void;
    onEdit: (announcement: CourseAnnouncement) => void;
    onDelete: (announcement: CourseAnnouncement) => Promise<void> | void;
}

type AudienceFilter = 'all_items' | AnnouncementAudience;

export const AdminAnnouncementsView: React.FC<AdminAnnouncementsViewProps> = ({
    announcements,
    canManage,
    onOpenAdd,
    onEdit,
    onDelete,
}) => {
    const [filter, setFilter] = useState<AudienceFilter>('all_items');
    const [pendingDelete, setPendingDelete] = useState<CourseAnnouncement | null>(null);
    const [isDeleting, setIsDeleting] = useState(false);
    const confirmDialogRef = useRef<HTMLDialogElement>(null);

    useEffect(() => {
        const dialog = confirmDialogRef.current;
        if (!dialog) return;
        if (pendingDelete && !dialog.open) {
            dialog.showModal();
        } else if (!pendingDelete && dialog.open) {
            dialog.close();
        }
    }, [pendingDelete]);

    const counts = useMemo(() => {
        return {
            all_items: announcements.length,
            all: announcements.filter((a) => a.audience === 'all').length,
            students: announcements.filter((a) => a.audience === 'students').length,
            staff: announcements.filter((a) => a.audience === 'staff').length,
        };
    }, [announcements]);

    const filteredAnnouncements = useMemo(() => {
        if (filter === 'all_items') return announcements;
        return announcements.filter((a) => a.audience === filter);
    }, [announcements, filter]);

    const filterOptions: Array<{ id: AudienceFilter; label: string }> = canManage
        ? [
              { id: 'all_items', label: `הכל (${counts.all_items})` },
              { id: 'all', label: `כולם (${counts.all})` },
              { id: 'students', label: `חניכים בלבד (${counts.students})` },
              { id: 'staff', label: `צוות בלבד (${counts.staff})` },
          ]
        : [
              { id: 'all_items', label: `הכל (${counts.all_items})` },
              { id: 'all', label: `כולם (${counts.all})` },
              { id: 'staff', label: `צוות בלבד (${counts.staff})` },
          ];

    const handleConfirmDelete = async () => {
        if (!pendingDelete || isDeleting) return;
        setIsDeleting(true);
        try {
            await onDelete(pendingDelete);
            setPendingDelete(null);
        } finally {
            setIsDeleting(false);
        }
    };

    return (
        <div className="space-y-4 sm:space-y-6 w-full" dir="rtl">
            {/* Header Card */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 sm:p-6 rounded-[24px] border border-[#dadce0]">
                <div>
                    <h3 className="text-[18px] sm:text-[20px] font-medium text-[#202124]">
                        לוח מודעות הקורס ({announcements.length})
                    </h3>
                    <p className="text-[12px] text-[#5f6368] font-normal mt-0.5">
                        {canManage
                            ? 'פרסום, עריכה ומחיקת הודעות לכלל המשתתפים, לחניכים או לצוות בלבד'
                            : 'צפייה במודעות הקורס המשותפות (מצב קריאה בלבד)'}
                    </p>
                </div>

                {canManage && (
                    <button
                        type="button"
                        onClick={onOpenAdd}
                        className="h-10 px-5 bg-[#1a73e8] hover:bg-[#1967d2] text-white rounded-full font-medium text-[13px] sm:text-[14px] flex items-center justify-center gap-1.5 transition-all w-full sm:w-auto cursor-pointer"
                    >
                        <Plus size={16} aria-hidden="true" />
                        <span>הוסף מודעה חדשה</span>
                    </button>
                )}
            </div>

            {/* Audience Filter Pills */}
            <div
                className="flex flex-wrap items-center gap-2"
                role="group"
                aria-label="סינון מודעות לפי קהל יעד"
            >
                {filterOptions.map((opt) => {
                    const isActive = filter === opt.id;
                    return (
                        <button
                            key={opt.id}
                            type="button"
                            onClick={() => setFilter(opt.id)}
                            aria-pressed={isActive}
                            className={`h-9 px-4 rounded-full text-[13px] font-medium border transition-colors cursor-pointer ${
                                isActive
                                    ? 'bg-[#e8f0fe] text-[#1a73e8] border-[#1a73e8]'
                                    : 'bg-white text-[#3c4043] border-[#dadce0] hover:bg-[#f8f9fa]'
                            }`}
                        >
                            {opt.label}
                        </button>
                    );
                })}
            </div>

            {/* Board */}
            <AnnouncementBoard
                announcements={filteredAnnouncements}
                title={filter === 'all_items' ? 'כל המודעות' : 'מודעות מסוננות'}
                defaultVisibleCount={100}
                showAudienceBadge
                showEmptyState
                collapsible={false}
                canManage={canManage}
                onAdd={canManage ? onOpenAdd : undefined}
                onEdit={canManage ? onEdit : undefined}
                onDelete={canManage ? (item) => setPendingDelete(item) : undefined}
            />

            {/* Accessible Delete Confirmation Dialog */}
            <dialog
                ref={confirmDialogRef}
                onClose={() => {
                    if (confirmDialogRef.current) {
                        confirmDialogRef.current.returnValue = '';
                    }
                    if (!isDeleting) {
                        setPendingDelete(null);
                    }
                }}
                aria-labelledby="delete-announcement-title"
                dir="rtl"
                className="m-auto w-[calc(100%-2rem)] max-w-[420px] rounded-[24px] border border-[#dadce0] bg-white p-6 text-right text-[#202124]"
            >
                <div className="flex items-start gap-3 mb-4">
                    <div className="w-10 h-10 rounded-full bg-[#fce8e6] text-[#d93025] flex items-center justify-center shrink-0">
                        <Trash2 size={18} aria-hidden="true" />
                    </div>
                    <div>
                        <h1 id="delete-announcement-title" className="text-[18px] font-medium text-[#202124]">
                            מחיקת מודעה
                        </h1>
                        <p className="text-[14px] text-[#3c4043] mt-1 leading-relaxed">
                            האם למחוק לצמיתות את המודעה{' '}
                            <span className="font-medium">&quot;{pendingDelete?.title}&quot;</span>?
                        </p>
                    </div>
                </div>
                <div className="flex justify-end gap-3 pt-3 border-t border-[#dadce0]">
                    <button
                        type="button"
                        autoFocus
                        disabled={isDeleting}
                        onClick={() => setPendingDelete(null)}
                        className="h-10 px-5 rounded-full bg-white border border-[#dadce0] hover:bg-[#f8f9fa] text-[#3c4043] text-[14px] font-medium transition-colors cursor-pointer disabled:opacity-50"
                    >
                        ביטול
                    </button>
                    <button
                        type="button"
                        disabled={isDeleting}
                        onClick={() => void handleConfirmDelete()}
                        className="h-10 px-5 rounded-full bg-[#d93025] hover:bg-[#b3261e] text-white text-[14px] font-medium transition-colors cursor-pointer disabled:opacity-50"
                    >
                        {isDeleting ? 'מוחק...' : 'מחק מודעה'}
                    </button>
                </div>
            </dialog>
        </div>
    );
};
