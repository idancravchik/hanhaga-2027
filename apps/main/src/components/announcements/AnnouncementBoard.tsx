import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Edit2, Megaphone, Trash2 } from 'lucide-react';
import { AnnouncementAudience, CourseAnnouncement } from '@/types/announcement';

export interface AnnouncementBoardProps {
    announcements: CourseAnnouncement[];
    compact?: boolean;
    defaultVisibleCount?: number;
    showAudienceBadge?: boolean;
    showStaffOnlyBadge?: boolean;
    showEmptyState?: boolean;
    canManage?: boolean;
    onEdit?: (announcement: CourseAnnouncement) => void;
    onDelete?: (announcement: CourseAnnouncement) => void;
}

const AUDIENCE_META: Record<AnnouncementAudience, { label: string; className: string }> = {
    all: {
        label: 'לכולם',
        className: 'bg-[#e8f0fe] text-[#1967d2] border-[#d2e3fc]',
    },
    students: {
        label: 'לחניכים בלבד',
        className: 'bg-[#e6f4ea] text-[#137333] border-[#ceead6]',
    },
    staff: {
        label: 'לצוות בלבד',
        className: 'bg-[#fef7e0] text-[#b06000] border-[#feefc3]',
    },
};

function getTimestampValue(iso?: string): number {
    if (!iso) return 0;
    const ms = Date.parse(iso);
    return Number.isNaN(ms) ? 0 : ms;
}

export const AnnouncementBoard: React.FC<AnnouncementBoardProps> = ({
    announcements,
    compact = false,
    defaultVisibleCount = 5,
    showAudienceBadge = false,
    showStaffOnlyBadge = false,
    showEmptyState = false,
    canManage = false,
    onEdit,
    onDelete,
}) => {
    const [showAll, setShowAll] = useState(false);

    const sortedAnnouncements = useMemo(() => {
        return [...(announcements || [])].sort(
            (a, b) => getTimestampValue(b.createdAt) - getTimestampValue(a.createdAt)
        );
    }, [announcements]);

    if (!showEmptyState && sortedAnnouncements.length === 0) {
        return null;
    }

    const hasMoreItems = sortedAnnouncements.length > defaultVisibleCount;
    const displayedItems = showAll ? sortedAnnouncements : sortedAnnouncements.slice(0, defaultVisibleCount);
    const remainingCount = sortedAnnouncements.length - defaultVisibleCount;

    return (
        <section
            aria-label="מודעות"
            className="bg-white rounded-[24px] border border-[#dadce0] overflow-hidden text-right w-full"
            dir="rtl"
        >
            {sortedAnnouncements.length === 0 ? (
                <div className="p-8 text-center">
                    <div className="w-12 h-12 rounded-full bg-[#f8f9fa] border border-[#dadce0] text-[#5f6368] flex items-center justify-center mx-auto mb-3">
                        <Megaphone size={22} aria-hidden="true" />
                    </div>
                    <p className="text-[14px] font-medium text-[#3c4043]">אין מודעות כרגע</p>
                </div>
            ) : (
                <ul className="divide-y divide-[#dadce0]" role="list">
                    {displayedItems.map((item) => {
                        const audienceMeta = AUDIENCE_META[item.audience] || AUDIENCE_META.all;
                        const shouldShowBadge =
                            showAudienceBadge || (showStaffOnlyBadge && item.audience === 'staff');

                        return (
                            <li
                                key={item.id}
                                className={compact ? 'px-4 py-3.5' : 'px-4 sm:px-6 py-4'}
                            >
                                <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0 flex-1 space-y-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <h3
                                                className={`font-medium text-[#202124] leading-snug ${
                                                    compact ? 'text-[14px]' : 'text-[15px] sm:text-[16px]'
                                                }`}
                                            >
                                                {item.title}
                                            </h3>
                                            {shouldShowBadge && (
                                                <span
                                                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium border shrink-0 ${audienceMeta.className}`}
                                                >
                                                    {audienceMeta.label}
                                                </span>
                                            )}
                                        </div>

                                        <p
                                            className={`text-[#3c4043] font-normal whitespace-pre-line break-words leading-relaxed ${
                                                compact ? 'text-[13px]' : 'text-[14px]'
                                            }`}
                                        >
                                            {item.content}
                                        </p>
                                    </div>

                                    {canManage && (onEdit || onDelete) && (
                                        <div className="flex items-center gap-1 shrink-0">
                                            {onEdit && (
                                                <button
                                                    type="button"
                                                    onClick={() => onEdit(item)}
                                                    aria-label={`ערוך מודעה: ${item.title}`}
                                                    title="ערוך מודעה"
                                                    className="p-2 rounded-full text-[#5f6368] hover:text-[#202124] hover:bg-[#e8eaed] transition-colors cursor-pointer"
                                                >
                                                    <Edit2 size={15} aria-hidden="true" />
                                                </button>
                                            )}
                                            {onDelete && (
                                                <button
                                                    type="button"
                                                    onClick={() => onDelete(item)}
                                                    aria-label={`מחק מודעה: ${item.title}`}
                                                    title="מחק מודעה"
                                                    className="p-2 rounded-full text-[#d93025] hover:bg-[#fce8e6] transition-colors cursor-pointer"
                                                >
                                                    <Trash2 size={15} aria-hidden="true" />
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </li>
                        );
                    })}
                </ul>
            )}

            {hasMoreItems && (
                <div className="border-t border-[#dadce0] bg-[#f8f9fa]/50">
                    <button
                        type="button"
                        onClick={() => setShowAll((prev) => !prev)}
                        aria-expanded={showAll}
                        className="w-full py-2.5 px-4 text-[13px] font-medium text-[#1a73e8] hover:bg-[#e8f0fe]/60 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                        {showAll ? (
                            <>
                                <span>הצג פחות</span>
                                <ChevronUp size={15} aria-hidden="true" />
                            </>
                        ) : (
                            <>
                                <span>הצג עוד {remainingCount} מודעות</span>
                                <ChevronDown size={15} aria-hidden="true" />
                            </>
                        )}
                    </button>
                </div>
            )}
        </section>
    );
};
