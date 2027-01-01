import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Edit2, Megaphone, Plus, Settings, Trash2, User } from 'lucide-react';
import { AnnouncementAudience, CourseAnnouncement } from '@/types/announcement';

export interface AnnouncementBoardProps {
    announcements: CourseAnnouncement[];
    title?: string;
    compact?: boolean;
    defaultVisibleCount?: number;
    showAudienceBadge?: boolean;
    showEmptyState?: boolean;
    collapsible?: boolean;
    canManage?: boolean;
    onAdd?: () => void;
    onEdit?: (announcement: CourseAnnouncement) => void;
    onDelete?: (announcement: CourseAnnouncement) => void;
    onOpenManager?: () => void;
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

function formatHebrewDateTime(iso?: string): string {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleString('he-IL', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

export const AnnouncementBoard: React.FC<AnnouncementBoardProps> = ({
    announcements,
    title = 'לוח מודעות',
    compact = false,
    defaultVisibleCount,
    showAudienceBadge = false,
    showEmptyState = false,
    collapsible = true,
    canManage = false,
    onAdd,
    onEdit,
    onDelete,
    onOpenManager,
}) => {
    const [isBoardCollapsed, setIsBoardCollapsed] = useState(false);
    const [showAll, setShowAll] = useState(false);

    const visibleLimit = defaultVisibleCount ?? (compact ? 2 : 3);

    const sortedAnnouncements = useMemo(() => {
        return [...(announcements || [])].sort(
            (a, b) => getTimestampValue(b.createdAt) - getTimestampValue(a.createdAt)
        );
    }, [announcements]);

    if (!showEmptyState && sortedAnnouncements.length === 0) {
        return null;
    }

    const canCollapseBoard = collapsible && sortedAnnouncements.length > 0;
    const hasMoreItems = sortedAnnouncements.length > visibleLimit;
    const displayedItems = showAll ? sortedAnnouncements : sortedAnnouncements.slice(0, visibleLimit);
    const remainingCount = sortedAnnouncements.length - visibleLimit;
    const boardId = compact ? 'announcement-board-compact' : 'announcement-board-main';

    return (
        <section
            aria-labelledby={`${boardId}-heading`}
            className="bg-white rounded-[24px] border border-[#dadce0] overflow-hidden text-right w-full"
            dir="rtl"
        >
            {/* Header Bar */}
            <div
                className={`flex flex-wrap items-center justify-between gap-2 bg-[#f8f9fa] border-b border-[#dadce0] ${
                    compact ? 'px-4 py-3' : 'px-4 sm:px-6 py-3.5 sm:py-4'
                } ${isBoardCollapsed ? 'border-b-0' : ''}`}
            >
                <div className="flex items-center gap-2.5 min-w-0">
                    <div
                        className={`rounded-full bg-[#e8f0fe] text-[#1a73e8] flex items-center justify-center shrink-0 ${
                            compact ? 'w-8 h-8' : 'w-9 h-9'
                        }`}
                    >
                        <Megaphone size={compact ? 16 : 18} aria-hidden="true" />
                    </div>
                    <div className="flex items-center gap-2 min-w-0">
                        <h2
                            id={`${boardId}-heading`}
                            className={`font-medium text-[#202124] truncate ${
                                compact ? 'text-[15px]' : 'text-[16px] sm:text-[18px]'
                            }`}
                        >
                            {title}
                        </h2>
                        {sortedAnnouncements.length > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-white border border-[#dadce0] text-[#5f6368] text-[12px] font-medium tabular-nums shrink-0">
                                {sortedAnnouncements.length}
                            </span>
                        )}
                    </div>
                </div>

                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 flex-wrap">
                    {onAdd && canManage && (
                        <button
                            type="button"
                            onClick={onAdd}
                            className="h-8 px-3 rounded-full bg-[#1a73e8] hover:bg-[#1967d2] text-white text-[12px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer"
                        >
                            <Plus size={14} aria-hidden="true" />
                            <span>מודעה חדשה</span>
                        </button>
                    )}

                    {onOpenManager && (
                        <button
                            type="button"
                            onClick={onOpenManager}
                            className="h-8 px-3 rounded-full bg-white hover:bg-[#f1f3f4] text-[#1a73e8] border border-[#dadce0] text-[12px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer"
                        >
                            <Settings size={13} aria-hidden="true" />
                            <span>ניהול הלוח</span>
                        </button>
                    )}

                    {canCollapseBoard && (
                        <button
                            type="button"
                            onClick={() => setIsBoardCollapsed((prev) => !prev)}
                            aria-expanded={!isBoardCollapsed}
                            aria-controls={`${boardId}-body`}
                            className="h-8 px-2.5 rounded-full text-[#5f6368] hover:text-[#202124] hover:bg-[#e8eaed] text-[12px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer"
                        >
                            <span>{isBoardCollapsed ? 'הצג' : 'הסתר'}</span>
                            {isBoardCollapsed ? (
                                <ChevronDown size={15} aria-hidden="true" />
                            ) : (
                                <ChevronUp size={15} aria-hidden="true" />
                            )}
                        </button>
                    )}
                </div>
            </div>

            {/* Body */}
            {!isBoardCollapsed && (
                <div id={`${boardId}-body`}>
                    {sortedAnnouncements.length === 0 ? (
                        <div className="p-8 text-center">
                            <div className="w-12 h-12 rounded-full bg-[#f8f9fa] border border-[#dadce0] text-[#5f6368] flex items-center justify-center mx-auto mb-3">
                                <Megaphone size={22} aria-hidden="true" />
                            </div>
                            <p className="text-[14px] font-medium text-[#3c4043]">אין מודעות בלוח כרגע</p>
                            {canManage && onAdd && (
                                <p className="text-[12px] text-[#5f6368] mt-1">
                                    לחץ על &quot;הוסף מודעה חדשה&quot; כדי לפרסם עדכון למשתתפי הקורס.
                                </p>
                            )}
                        </div>
                    ) : (
                        <ul className="divide-y divide-[#dadce0]" role="list">
                            {displayedItems.map((item) => {
                                const audienceMeta = AUDIENCE_META[item.audience] || AUDIENCE_META.all;
                                const shouldShowBadge = showAudienceBadge || item.audience !== 'all';
                                const formattedCreated = formatHebrewDateTime(item.createdAt);
                                const wasEdited = Boolean(
                                    item.updatedByName &&
                                        item.updatedAt &&
                                        item.createdAt &&
                                        item.updatedAt !== item.createdAt
                                );

                                return (
                                    <li
                                        key={item.id}
                                        className={`${compact ? 'px-4 py-3' : 'px-4 sm:px-6 py-4'} hover:bg-[#f8f9fa]/70 transition-colors`}
                                    >
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="min-w-0 flex-1 space-y-1.5">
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

                                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[12px] text-[#5f6368]">
                                                    <span className="inline-flex items-center gap-1">
                                                        <User size={12} aria-hidden="true" />
                                                        <span>{item.authorName}</span>
                                                    </span>
                                                    {formattedCreated && (
                                                        <span dir="ltr" className="tabular-nums">
                                                            {formattedCreated}
                                                        </span>
                                                    )}
                                                    {wasEdited && (
                                                        <span className="text-[#5f6368]">
                                                            (עודכן ע&quot;י {item.updatedByName})
                                                        </span>
                                                    )}
                                                </div>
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
                </div>
            )}
        </section>
    );
};
