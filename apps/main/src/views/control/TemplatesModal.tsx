import React, { useEffect, useState } from 'react';
import {
    Calendar,
    GraduationCap,
    Loader2,
    Plus,
    Save,
    Trash2,
    X,
} from 'lucide-react';
import { EventTemplate, ExamTemplate, MasterTemplatesData } from '@/types/course';
import { EventType } from '@/types/event';
import { fetchMasterTemplates, saveMasterTemplates } from './controlApi';

export interface TemplatesModalProps {
    isOpen: boolean;
    onClose: () => void;
    showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

type TemplateTab = 'exams' | 'events';

const EVENT_TYPES: EventType[] = ['מפגש', 'מסע', 'יום היערכות', 'יום חשיפה', 'אחר'];

function createClientId(prefix: string): string {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export const TemplatesModal: React.FC<TemplatesModalProps> = ({
    isOpen,
    onClose,
    showToast,
}) => {
    const [tab, setTab] = useState<TemplateTab>('exams');
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [templates, setTemplates] = useState<MasterTemplatesData>({
        metadata: {},
        exam_templates: [],
        event_templates: [],
    });

    useEffect(() => {
        if (!isOpen) return;
        let cancelled = false;
        setLoading(true);
        setLoadError(null);

        fetchMasterTemplates()
            .then((data) => {
                if (!cancelled) setTemplates(data);
            })
            .catch((err) => {
                if (!cancelled) {
                    const msg =
                        err instanceof Error ? err.message : 'שגיאה בטעינת תבניות הבסיס';
                    setLoadError(msg);
                    showToast(msg, 'error');
                }
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });

        return () => {
            cancelled = true;
        };
    }, [isOpen, showToast]);

    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !saving) {
                onClose();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOpen, saving, onClose]);

    if (!isOpen) return null;

    const addExamTemplate = () => {
        const next: ExamTemplate = {
            id: createClientId('exam_tpl'),
            title: 'מבחן חדש',
            categories: [{ name: 'קריטריון 1', maxScore: 100 }],
            isStudentVisible: true,
            showVerbalOnly: false,
        };
        setTemplates((prev) => ({
            ...prev,
            exam_templates: [...prev.exam_templates, next],
        }));
    };

    const updateExamTemplate = (idx: number, patch: Partial<ExamTemplate>) => {
        setTemplates((prev) => ({
            ...prev,
            exam_templates: prev.exam_templates.map((item, i) =>
                i === idx ? { ...item, ...patch } : item
            ),
        }));
    };

    const removeExamTemplate = (idx: number) => {
        setTemplates((prev) => ({
            ...prev,
            exam_templates: prev.exam_templates.filter((_, i) => i !== idx),
        }));
    };

    const addExamCategory = (examIdx: number) => {
        setTemplates((prev) => ({
            ...prev,
            exam_templates: prev.exam_templates.map((exam, i) =>
                i === examIdx
                    ? {
                          ...exam,
                          categories: [
                              ...(exam.categories || []),
                              { name: `קריטריון ${(exam.categories?.length || 0) + 1}`, maxScore: 25 },
                          ],
                      }
                    : exam
            ),
        }));
    };

    const updateExamCategory = (
        examIdx: number,
        catIdx: number,
        field: 'name' | 'maxScore',
        value: string | number
    ) => {
        setTemplates((prev) => ({
            ...prev,
            exam_templates: prev.exam_templates.map((exam, i) => {
                if (i !== examIdx) return exam;
                return {
                    ...exam,
                    categories: (exam.categories || []).map((cat, j) =>
                        j === catIdx ? { ...cat, [field]: value } : cat
                    ),
                };
            }),
        }));
    };

    const removeExamCategory = (examIdx: number, catIdx: number) => {
        setTemplates((prev) => ({
            ...prev,
            exam_templates: prev.exam_templates.map((exam, i) => {
                if (i !== examIdx) return exam;
                return {
                    ...exam,
                    categories: (exam.categories || []).filter((_, j) => j !== catIdx),
                };
            }),
        }));
    };

    const addEventTemplate = () => {
        const next: EventTemplate = {
            id: createClientId('event_tpl'),
            title: 'אירוע חדש',
            type: 'מפגש',
            location: '',
            description: '',
        };
        setTemplates((prev) => ({
            ...prev,
            event_templates: [...prev.event_templates, next],
        }));
    };

    const updateEventTemplate = (idx: number, patch: Partial<EventTemplate>) => {
        setTemplates((prev) => ({
            ...prev,
            event_templates: prev.event_templates.map((item, i) =>
                i === idx ? { ...item, ...patch } : item
            ),
        }));
    };

    const removeEventTemplate = (idx: number) => {
        setTemplates((prev) => ({
            ...prev,
            event_templates: prev.event_templates.filter((_, i) => i !== idx),
        }));
    };

    const handleSave = async () => {
        if (saving) return;

        // Basic validation
        for (const ex of templates.exam_templates) {
            if (!ex.title.trim()) {
                showToast('לכל תבנית מבחן חייבת להיות כותרת.', 'error');
                setTab('exams');
                return;
            }
        }
        for (const ev of templates.event_templates) {
            if (!ev.title.trim()) {
                showToast('לכל תבנית אירוע חייבת להיות כותרת.', 'error');
                setTab('events');
                return;
            }
        }

        setSaving(true);
        try {
            const saved = await saveMasterTemplates(templates);
            setTemplates(saved);
            showToast('תבניות הבסיס נשמרו בהצלחה!', 'success');
            onClose();
        } catch (err) {
            showToast(
                err instanceof Error ? err.message : 'שגיאה בשמירת תבניות הבסיס',
                'error'
            );
        } finally {
            setSaving(false);
        }
    };

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="templates-modal-title"
            className="fixed inset-0 z-[110] flex items-center justify-center p-3 sm:p-6"
            dir="rtl"
        >
            <div
                className="absolute inset-0 bg-[#202124]/50"
                onClick={() => !saving && onClose()}
            />
            <div className="relative z-10 w-full max-w-3xl max-h-[92vh] flex flex-col bg-white rounded-[24px] border border-[#dadce0] text-right shadow-lg overflow-hidden">
                {/* Header */}
                <div className="flex items-center justify-between gap-3 px-5 sm:px-8 pt-5 pb-4 border-b border-[#dadce0]/70 shrink-0">
                    <div>
                        <h2
                            id="templates-modal-title"
                            className="text-[20px] sm:text-[22px] font-medium text-[#202124]"
                        >
                            ניהול תבניות בסיס (Approach D)
                        </h2>
                        <p className="text-[13px] text-[#5f6368] mt-0.5">
                            הגדרות מבחנים ושלדי אירועים שנטענים אוטומטית בעת הקמת קורסים מתבניות
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={saving}
                        aria-label="סגור חלון"
                        className="p-2 rounded-full text-[#5f6368] hover:bg-[#f1f3f4] transition-colors"
                    >
                        <X size={20} />
                    </button>
                </div>

                {/* Tabs */}
                <div className="px-5 sm:px-8 pt-4 shrink-0">
                    <div className="inline-flex p-1 rounded-full border border-[#dadce0] bg-[#f8f9fa]">
                        <button
                            type="button"
                            onClick={() => setTab('exams')}
                            className={`px-4 py-1.5 rounded-full text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                                tab === 'exams'
                                    ? 'bg-[#1a73e8] text-white'
                                    : 'text-[#5f6368] hover:text-[#202124]'
                            }`}
                        >
                            <GraduationCap size={15} />
                            <span>תבניות מבחנים ({templates.exam_templates.length})</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setTab('events')}
                            className={`px-4 py-1.5 rounded-full text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                                tab === 'events'
                                    ? 'bg-[#1a73e8] text-white'
                                    : 'text-[#5f6368] hover:text-[#202124]'
                            }`}
                        >
                            <Calendar size={15} />
                            <span>תבניות אירועים ({templates.event_templates.length})</span>
                        </button>
                    </div>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-4 space-y-4">
                    {loading ? (
                        <div className="py-12 flex flex-col items-center justify-center gap-2 text-[#5f6368]">
                            <Loader2 size={24} className="animate-spin text-[#1a73e8]" />
                            <span className="text-[14px]">טוען תבניות בסיס...</span>
                        </div>
                    ) : loadError ? (
                        <div className="p-4 rounded-xl bg-[#fce8e6] border border-[#f6aea9] text-[#c5221f] text-[13px]">
                            {loadError}
                        </div>
                    ) : tab === 'exams' ? (
                        <div className="space-y-4">
                            <div className="flex items-center justify-between">
                                <p className="text-[13px] text-[#5f6368]">
                                    תבניות מבחנים נשמרות ללא ציונים ומשמשות כבסיס לכל מחזור חדש.
                                </p>
                                <button
                                    type="button"
                                    onClick={addExamTemplate}
                                    className="inline-flex items-center gap-1.5 px-4 h-9 rounded-full bg-[#e8f0fe] text-[#1a73e8] hover:bg-[#d2e3fc] text-[13px] font-medium transition-colors shrink-0 cursor-pointer"
                                >
                                    <Plus size={15} />
                                    <span>הוסף תבנית מבחן</span>
                                </button>
                            </div>

                            {templates.exam_templates.length === 0 ? (
                                <div className="p-8 rounded-2xl border border-dashed border-[#dadce0] text-center text-[14px] text-[#5f6368]">
                                    אין עדיין תבניות מבחנים. לחץ על &quot;הוסף תבנית מבחן&quot; כדי ליצור ראשונה.
                                </div>
                            ) : (
                                templates.exam_templates.map((exam, examIdx) => (
                                    <div
                                        key={exam.id}
                                        className="p-4 rounded-2xl border border-[#dadce0] bg-[#f8f9fa] space-y-3"
                                    >
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="flex-1 space-y-1">
                                                <label
                                                    htmlFor={`exam-tpl-title-${exam.id}`}
                                                    className="block text-[12px] font-medium text-[#5f6368]"
                                                >
                                                    שם המבחן
                                                </label>
                                                <input
                                                    id={`exam-tpl-title-${exam.id}`}
                                                    type="text"
                                                    value={exam.title}
                                                    onChange={(e) =>
                                                        updateExamTemplate(examIdx, {
                                                            title: e.target.value,
                                                        })
                                                    }
                                                    className="w-full h-10 px-3 rounded border border-[#dadce0] bg-white text-[14px] font-medium text-[#202124] focus:border-[#1a73e8] outline-none"
                                                />
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => removeExamTemplate(examIdx)}
                                                aria-label={`מחק תבנית ${exam.title}`}
                                                className="mt-5 p-2 rounded-full text-[#d93025] hover:bg-[#fce8e6] transition-colors"
                                            >
                                                <Trash2 size={16} />
                                            </button>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-4 text-[13px] text-[#3c4043]">
                                            <label className="inline-flex items-center gap-2 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={exam.isStudentVisible !== false}
                                                    onChange={(e) =>
                                                        updateExamTemplate(examIdx, {
                                                            isStudentVisible: e.target.checked,
                                                        })
                                                    }
                                                    className="accent-[#1a73e8] w-4 h-4"
                                                />
                                                <span>חשוף לחניכים</span>
                                            </label>
                                            <label className="inline-flex items-center gap-2 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={Boolean(exam.showVerbalOnly)}
                                                    onChange={(e) =>
                                                        updateExamTemplate(examIdx, {
                                                            showVerbalOnly: e.target.checked,
                                                        })
                                                    }
                                                    className="accent-[#1a73e8] w-4 h-4"
                                                />
                                                <span>הערכה מילולית בלבד</span>
                                            </label>
                                        </div>

                                        {/* Categories */}
                                        <div className="space-y-2 pt-1">
                                            <div className="flex items-center justify-between">
                                                <span className="text-[12px] font-medium text-[#5f6368]">
                                                    קריטריונים / קטגוריות ({exam.categories?.length || 0})
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => addExamCategory(examIdx)}
                                                    className="text-[12px] text-[#1a73e8] hover:underline inline-flex items-center gap-1"
                                                >
                                                    <Plus size={13} />
                                                    <span>הוסף קטגוריה</span>
                                                </button>
                                            </div>
                                            <div className="space-y-1.5">
                                                {(exam.categories || []).map((cat, catIdx) => (
                                                    <div
                                                        key={`${exam.id}-cat-${catIdx}`}
                                                        className="flex items-center gap-2"
                                                    >
                                                        <input
                                                            type="text"
                                                            value={cat.name}
                                                            onChange={(e) =>
                                                                updateExamCategory(
                                                                    examIdx,
                                                                    catIdx,
                                                                    'name',
                                                                    e.target.value
                                                                )
                                                            }
                                                            placeholder="שם קטגוריה"
                                                            aria-label="שם קטגוריה"
                                                            className="flex-1 h-9 px-2.5 rounded border border-[#dadce0] bg-white text-[13px] text-[#202124] focus:border-[#1a73e8] outline-none"
                                                        />
                                                        <input
                                                            type="number"
                                                            min={0}
                                                            max={1000}
                                                            value={cat.maxScore ?? cat.max ?? 100}
                                                            onChange={(e) =>
                                                                updateExamCategory(
                                                                    examIdx,
                                                                    catIdx,
                                                                    'maxScore',
                                                                    Number(e.target.value) || 0
                                                                )
                                                            }
                                                            aria-label="ניקוד מקסימלי"
                                                            className="w-24 h-9 px-2.5 rounded border border-[#dadce0] bg-white text-[13px] text-[#202124] focus:border-[#1a73e8] outline-none text-center"
                                                        />
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                removeExamCategory(examIdx, catIdx)
                                                            }
                                                            aria-label="הסר קטגוריה"
                                                            className="p-1.5 rounded-full text-[#5f6368] hover:text-[#d93025] hover:bg-[#fce8e6]"
                                                        >
                                                            <X size={14} />
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    ) : (
                        <div className="space-y-4">
                            <div className="flex items-center justify-between">
                                <p className="text-[13px] text-[#5f6368]">
                                    שלדי אירועים ולו&quot;ז המוכנים להקמה בכל קורס חדש.
                                </p>
                                <button
                                    type="button"
                                    onClick={addEventTemplate}
                                    className="inline-flex items-center gap-1.5 px-4 h-9 rounded-full bg-[#e8f0fe] text-[#1a73e8] hover:bg-[#d2e3fc] text-[13px] font-medium transition-colors shrink-0 cursor-pointer"
                                >
                                    <Plus size={15} />
                                    <span>הוסף תבנית אירוע</span>
                                </button>
                            </div>

                            {templates.event_templates.length === 0 ? (
                                <div className="p-8 rounded-2xl border border-dashed border-[#dadce0] text-center text-[14px] text-[#5f6368]">
                                    אין עדיין תבניות אירועים. לחץ על &quot;הוסף תבנית אירוע&quot; כדי ליצור ראשונה.
                                </div>
                            ) : (
                                templates.event_templates.map((ev, evIdx) => (
                                    <div
                                        key={ev.id}
                                        className="p-4 rounded-2xl border border-[#dadce0] bg-[#f8f9fa] space-y-3"
                                    >
                                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                                            <div className="sm:col-span-5 space-y-1">
                                                <label
                                                    htmlFor={`ev-tpl-title-${ev.id}`}
                                                    className="block text-[12px] font-medium text-[#5f6368]"
                                                >
                                                    כותרת האירוע
                                                </label>
                                                <input
                                                    id={`ev-tpl-title-${ev.id}`}
                                                    type="text"
                                                    value={ev.title}
                                                    onChange={(e) =>
                                                        updateEventTemplate(evIdx, {
                                                            title: e.target.value,
                                                        })
                                                    }
                                                    className="w-full h-10 px-3 rounded border border-[#dadce0] bg-white text-[14px] text-[#202124] focus:border-[#1a73e8] outline-none"
                                                />
                                            </div>
                                            <div className="sm:col-span-3 space-y-1">
                                                <label
                                                    htmlFor={`ev-tpl-type-${ev.id}`}
                                                    className="block text-[12px] font-medium text-[#5f6368]"
                                                >
                                                    סוג אירוע
                                                </label>
                                                <select
                                                    id={`ev-tpl-type-${ev.id}`}
                                                    value={ev.type}
                                                    onChange={(e) =>
                                                        updateEventTemplate(evIdx, {
                                                            type: e.target.value as EventType,
                                                        })
                                                    }
                                                    className="w-full h-10 px-2.5 rounded border border-[#dadce0] bg-white text-[13px] text-[#202124] focus:border-[#1a73e8] outline-none"
                                                >
                                                    {EVENT_TYPES.map((t) => (
                                                        <option key={t} value={t}>
                                                            {t}
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>
                                            <div className="sm:col-span-3 space-y-1">
                                                <label
                                                    htmlFor={`ev-tpl-loc-${ev.id}`}
                                                    className="block text-[12px] font-medium text-[#5f6368]"
                                                >
                                                    מיקום (אופציונלי)
                                                </label>
                                                <input
                                                    id={`ev-tpl-loc-${ev.id}`}
                                                    type="text"
                                                    value={ev.location || ''}
                                                    onChange={(e) =>
                                                        updateEventTemplate(evIdx, {
                                                            location: e.target.value,
                                                        })
                                                    }
                                                    className="w-full h-10 px-3 rounded border border-[#dadce0] bg-white text-[13px] text-[#202124] focus:border-[#1a73e8] outline-none"
                                                />
                                            </div>
                                            <div className="sm:col-span-1 flex justify-end pt-5">
                                                <button
                                                    type="button"
                                                    onClick={() => removeEventTemplate(evIdx)}
                                                    aria-label={`מחק תבנית ${ev.title}`}
                                                    className="p-2 rounded-full text-[#d93025] hover:bg-[#fce8e6] transition-colors"
                                                >
                                                    <Trash2 size={16} />
                                                </button>
                                            </div>
                                        </div>

                                        <div className="space-y-1">
                                            <label
                                                htmlFor={`ev-tpl-desc-${ev.id}`}
                                                className="block text-[12px] font-medium text-[#5f6368]"
                                            >
                                                תיאור קצר
                                            </label>
                                            <input
                                                id={`ev-tpl-desc-${ev.id}`}
                                                type="text"
                                                value={ev.description || ''}
                                                onChange={(e) =>
                                                    updateEventTemplate(evIdx, {
                                                        description: e.target.value,
                                                    })
                                                }
                                                className="w-full h-9 px-3 rounded border border-[#dadce0] bg-white text-[13px] text-[#202124] focus:border-[#1a73e8] outline-none"
                                            />
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="flex items-center justify-end gap-3 px-5 sm:px-8 py-4 border-t border-[#dadce0]/70 bg-[#f8f9fa] shrink-0">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={saving}
                        className="h-10 px-5 rounded-full text-[14px] font-medium text-[#3c4043] bg-white border border-[#dadce0] hover:bg-[#f1f3f4] transition-colors"
                    >
                        סגור
                    </button>
                    <button
                        type="button"
                        onClick={handleSave}
                        disabled={loading || saving}
                        className="h-10 px-6 rounded-full text-[14px] font-medium text-white bg-[#1a73e8] hover:bg-[#1967d2] disabled:opacity-60 transition-colors inline-flex items-center gap-2 cursor-pointer"
                    >
                        {saving ? (
                            <>
                                <Loader2 size={16} className="animate-spin" />
                                <span>שומר תבניות...</span>
                            </>
                        ) : (
                            <>
                                <Save size={16} />
                                <span>שמור תבניות</span>
                            </>
                        )}
                    </button>
                </div>
            </div>
        </div>
    );
};
