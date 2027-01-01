import React, { useState, useMemo, useEffect } from 'react';
import { ChevronLeft, Search, Calendar, UserCircle, BookOpen, AlertCircle, ChevronDown, ChevronUp, Eye, Users, CalendarCheck } from 'lucide-react';
import { getUserAvatar, TAGS_CATALOG, getTagColorClasses } from '../config/constants';
import { setDoc, writeBatch } from 'firebase/firestore';
import { db, auth } from '../config/firebase';
import { courseItemDocRef } from '../config/paths';
import { useCourse } from '../context/CourseContext';
import { MobileBottomNav } from '../components/navigation/MobileBottomNav';
import { AnnouncementBoard } from '../components/announcements/AnnouncementBoard';
import { UserProfile, UserTag } from '../types/user';
import { Exam, GradeRecord } from '../types/exam';
import { CourseEvent, AttendanceMap } from '../types/event';
import { CourseAnnouncement } from '../types/announcement';

const StudentProfileModal = React.lazy(() => import('../components/users/StudentProfileModal').then(m => ({ default: m.StudentProfileModal })));
const AttendanceReportTable = React.lazy(() => import('../components/events/AttendanceReportTable').then(m => ({ default: m.AttendanceReportTable })));

export interface InstructorViewProps {
    profile: UserProfile | null;
    usersList: UserProfile[];
    exams: Exam[];
    grades: Record<string, GradeRecord | any>;
    attendance: AttendanceMap;
    notes: Record<string, any>;
    eventsList: CourseEvent[];
    announcements?: CourseAnnouncement[];
    setView: (view: string) => void;
    showToast: (msg: string, type?: 'success' | 'error') => void;
    isMixedAssessment?: boolean;
}

export default function InstructorView({
    profile,
    usersList,
    exams,
    grades,
    attendance,
    notes,
    eventsList,
    announcements = [],
    setView,
    showToast,
    isMixedAssessment = false
}: InstructorViewProps) {
    const { courseId, currentCourse, isReadOnlyArchive } = useCourse();
    const courseName = currentCourse?.name || 'קורס הנהגה';
    const courseLogo = currentCourse?.logoUrl || '/logo.png';

    const staffAnnouncements = useMemo(
        () => (announcements || []).filter((a) => a.audience === 'all' || a.audience === 'staff'),
        [announcements]
    );

    const [instructorSubView, setInstructorSubViewInternal] = useState<'students' | 'meetings'>('students');
    const [selectedExam, setSelectedExamInternal] = useState<Exam | null>(null);
    const [selectedStudent, setSelectedStudentInternal] = useState<(UserProfile & { isNoteMode?: boolean }) | null>(null);
    const [selectedMeeting, setSelectedMeetingInternal] = useState<string | null>(null);
    const [scores, setScores] = useState<Record<string, number>>({});
    const [comment, setComment] = useState<string>('');
    const [searchQuery, setSearchQuery] = useState<string>('');
    const [expandedStudentId, setExpandedStudentId] = useState<string | null>(null);
    const [selectedStudentForModal, setSelectedStudentForModal] = useState<UserProfile | null>(null);

    const handlePushState = (newSubView: 'students' | 'meetings', examId: string | null, studentId: string | null, meeting: string | null) => {
        const newState = {
            view: 'instructor',
            instructorSubView: newSubView,
            selectedExam: examId,
            selectedStudent: studentId,
            selectedMeeting: meeting
        };
        window.history.pushState(newState, '', '');
    };

    const setInstructorSubView = (v: 'students' | 'meetings', push = true) => {
        setInstructorSubViewInternal(v);
        if (push) handlePushState(v, null, null, null);
    };
    const setSelectedExam = (e: Exam | null, push = true) => {
        setSelectedExamInternal(e);
        if (push) handlePushState(instructorSubView, e?.id || null, selectedStudent?.id || null, selectedMeeting);
    };
    const setSelectedStudent = (s: (UserProfile & { isNoteMode?: boolean }) | null, push = true) => {
        setSelectedStudentInternal(s);
        if (push) handlePushState(instructorSubView, selectedExam?.id || null, s?.id || null, selectedMeeting);
    };
    const setSelectedMeeting = (m: string | null, push = true) => {
        setSelectedMeetingInternal(m);
        if (push) handlePushState(instructorSubView, null, null, m);
    };

    useEffect(() => {
        const handlePopState = (event: PopStateEvent) => {
            if (event.state && event.state.view === 'instructor') {
                setInstructorSubViewInternal(event.state.instructorSubView || 'students');
                const exam = exams.find(e => e.id === event.state.selectedExam);
                setSelectedExamInternal(exam || null);
                const student = usersList.find(u => u.id === event.state.selectedStudent);
                setSelectedStudentInternal(student || null);
                setSelectedMeetingInternal(event.state.selectedMeeting || null);
            }
        };
        window.addEventListener('popstate', handlePopState);
        return () => window.removeEventListener('popstate', handlePopState);
    }, [exams, usersList]);

    const groupStudents = useMemo(() => {
        return usersList.filter(u => (profile?.group?.toString() === '0' || isMixedAssessment || u.group?.toString() === profile?.group?.toString()) && u.role === 'student');
    }, [usersList, profile?.group, isMixedAssessment]);

    const filteredGroupStudents = useMemo(() => {
        if (!searchQuery) return groupStudents;
        const q = searchQuery.toLowerCase();
        return groupStudents.filter(u => (u.name || u.fullName || '').toLowerCase().includes(q));
    }, [groupStudents, searchQuery]);

    const attendanceEvents = useMemo(() => {
        return (eventsList || [])
            .filter((e: CourseEvent) => e.type !== 'יום חשיפה')
            .sort((a: CourseEvent, b: CourseEvent) => new Date(a.date).getTime() - new Date(b.date).getTime());
    }, [eventsList]);

    const handleUpdateGrade = async () => {
        if (isReadOnlyArchive || !courseId) {
            showToast('הקורס במצב ארכיון לקריאה בלבד — לא ניתן לעדכן ציון', 'error');
            return;
        }
        if (!selectedStudent || !selectedExam) return;
        const studentId = selectedStudent.id || selectedStudent.phone || selectedStudent.firestoreId;
        if (!studentId) return;

        const cleanedScores: Record<string, number> = {};
        (selectedExam.categories || []).forEach((cat) => {
            const raw = scores[cat.name];
            const maxVal = Number(cat.maxScore ?? cat.max ?? 100);
            const parsed = typeof raw === 'number' ? raw : parseInt(String(raw || 0), 10);
            cleanedScores[cat.name] = isNaN(parsed) ? 0 : Math.min(Math.max(0, parsed), maxVal);
        });

        const updatedAt = new Date().toISOString();
        const payload = {
            id: `${studentId}_${selectedExam.id}`,
            studentId,
            examId: selectedExam.id,
            scores: cleanedScores,
            comment: comment || '',
            verbalComment: comment || '',
            updatedAt
        };
        const feedbackPayload = {
            id: `${studentId}_${selectedExam.id}`,
            studentId,
            examId: selectedExam.id,
            verbalComment: comment || '',
            updatedAt
        };
        const key = `${studentId}_${selectedExam.id}`;
        try {
            if (!auth.currentUser) {
                showToast("נדרשת התחברות מחדש כדי לעדכן ציון", "error");
                return;
            }
            const batch = writeBatch(db);
            batch.set(courseItemDocRef(db, courseId, 'grades', key), payload, { merge: true });
            batch.set(courseItemDocRef(db, courseId, 'grade_feedback', key), feedbackPayload, { merge: true });
            await batch.commit();
            showToast("עודכן בענן!");
            setSelectedStudent(null);
        } catch (err) {
            console.error("Error updating grade:", err);
            showToast("שגיאה בשמירת הציון בענן", "error");
        }
    };

    const handleSaveNote = async () => {
        if (isReadOnlyArchive || !courseId) {
            showToast('הקורס במצב ארכיון לקריאה בלבד — לא ניתן לשמור הערה', 'error');
            return;
        }
        if (!selectedStudent?.id) return;
        const payload = { studentId: selectedStudent.id, content: comment, updatedAt: new Date().toISOString() };
        try {
            if (!auth.currentUser) {
                showToast("נדרשת התחברות מחדש כדי לשמור הערה", "error");
                return;
            }
            await setDoc(courseItemDocRef(db, courseId, 'notes', selectedStudent.id), payload, { merge: true });
            showToast("נשמר בתיק האישי!");
            setSelectedStudent(null);
        } catch (err) {
            console.error("Error saving note:", err);
            showToast("שגיאה בשמירת ההערה", "error");
        }
    };

    // Grade Entry or Notes Edit Modal/Form
    if (selectedStudent) {
        return (
            <div className="p-4 sm:p-6 max-w-3xl mx-auto font-sans pb-20 text-right text-[#202124]" dir="rtl">
                <button onClick={() => setSelectedStudent(null)} className="mb-6 flex items-center text-[#1a73e8] font-medium text-[14px] gap-1 hover:underline"><ChevronLeft size={18} /> חזרה לרשימה</button>
                <div className="bg-white p-6 rounded-[24px] border border-[#dadce0] relative">
                    <div className="flex items-center gap-3 mb-4 mt-2">
                        <img src={getUserAvatar(selectedStudent.role)} alt={selectedStudent.role} className="w-12 h-12 rounded-full border border-[#dadce0] object-cover" />
                        <div>
                            <h3 className="text-[20px] font-medium text-[#202124] leading-tight">{selectedStudent.name || selectedStudent.fullName}</h3>
                            <p className="text-[#5f6368] text-[12px] font-normal mt-1">מחלקה {selectedStudent.group} | {selectedStudent.school}</p>
                        </div>
                    </div>

                    {selectedStudent.isNoteMode ? (
                        <div className="space-y-5 mt-6">
                            <div className="flex items-center gap-2 mb-2">
                                <BookOpen className="text-[#1a73e8]" size={20} />
                                <h4 className="font-medium text-[#202124] text-[18px]">תיק אישי - מעקב מדריך</h4>
                            </div>
                            <p className="text-[14px] font-normal text-[#5f6368] leading-relaxed">
                                כאן תוכל לכתוב הערות, נקודות לשימור ולשיפור, ומעקב כללי על החניך לאורך הקורס.
                            </p>
                            <textarea
                                className="w-full p-4 border border-[#dadce0] rounded bg-white min-h-[220px] focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] outline-none transition-all font-normal text-[#202124] text-right leading-relaxed resize-y text-[14px]"
                                placeholder="כתוב כאן על ההתקדמות של החניך..."
                                value={comment}
                                onChange={(e) => setComment(e.target.value)}
                                readOnly={isReadOnlyArchive}
                            />
                            <button
                                onClick={handleSaveNote}
                                disabled={isReadOnlyArchive}
                                className="w-full h-10 bg-[#1a73e8] hover:bg-[#1967d2] text-white font-medium rounded-full transition-all text-[14px] flex items-center justify-center gap-2 mt-4 disabled:opacity-50"
                            >
                                <BookOpen size={16} />
                                {isReadOnlyArchive ? 'מצב ארכיון (קריאה בלבד)' : 'שמור תיק אישי'}
                            </button>
                        </div>
                    ) : selectedExam ? (
                        <>
                            <p className="text-[#5f6368] text-[12px] mb-4 font-medium uppercase tracking-wider">{selectedExam.title}</p>
                            <div className="space-y-4">
                                {selectedExam.categories.map((cat, i) => {
                                    const maxVal = Number(cat.maxScore ?? cat.max ?? 100);
                                    return (
                                        <div key={i}>
                                            <div className="flex justify-between mb-1.5 leading-none">
                                                 <label className="font-medium text-[#202124] text-[14px]">{cat.name}</label>
                                                 <span className="text-[#5f6368] text-[12px] font-normal">מקס' {maxVal}</span>
                                            </div>
                                            <input
                                                type="number"
                                                min="0"
                                                max={maxVal}
                                                readOnly={isReadOnlyArchive}
                                                className="w-full h-11 px-3 border border-[#dadce0] rounded text-[16px] bg-white font-medium focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] outline-none transition-all tabular-nums text-center text-[#202124]"
                                                value={scores[cat.name] !== undefined ? scores[cat.name] : ''}
                                                onChange={(e) => {
                                                    if (isReadOnlyArchive) return;
                                                    const rawVal = e.target.value;
                                                    if (rawVal === '') {
                                                        const updated = { ...scores };
                                                        delete updated[cat.name];
                                                        setScores(updated);
                                                    } else {
                                                        const parsed = parseInt(rawVal, 10);
                                                        const num = isNaN(parsed) ? 0 : Math.min(Math.max(0, parsed), maxVal);
                                                        setScores({ ...scores, [cat.name]: num });
                                                    }
                                                }}
                                            />
                                        </div>
                                    );
                                })}
                                <div className="space-y-1.5">
                                    <label className="block font-medium text-[#3c4043] text-[14px] mr-1">הערכה מילולית</label>
                                    <textarea
                                        className="w-full p-3 border border-[#dadce0] rounded bg-white h-28 focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] outline-none transition-all font-normal text-[#202124] text-right text-[14px]"
                                        placeholder="דגשים ושיפורים..."
                                        value={comment}
                                        onChange={(e) => setComment(e.target.value)}
                                        readOnly={isReadOnlyArchive}
                                    />
                                </div>
                                <button
                                    onClick={handleUpdateGrade}
                                    disabled={isReadOnlyArchive}
                                    className="w-full h-10 bg-[#1a73e8] hover:bg-[#1967d2] text-white font-medium rounded-full transition-all text-[14px] disabled:opacity-50"
                                >
                                    {isReadOnlyArchive ? 'מצב ארכיון (קריאה בלבד)' : 'עדכן נתונים'}
                                </button>
                            </div>
                        </>
                    ) : null}
                </div>
            </div>
        );
    }

    if (selectedMeeting) {
        const currentEvent = eventsList.find(e => e.id === selectedMeeting) || { id: selectedMeeting, title: selectedMeeting, type: 'מפגש' as const, date: '' };
        return (
            <div className="p-4 sm:p-6 max-w-7xl mx-auto w-full font-sans pb-20 text-right text-[#202124]" dir="rtl">
                <button onClick={() => setSelectedMeetingInternal(null)} className="mb-4 flex items-center text-[#1a73e8] font-medium text-[14px] gap-1 hover:underline"><ChevronLeft size={16} /> חזרה למפגשים</button>
                <React.Suspense fallback={<div className="p-8 text-center text-[#5f6368] text-sm animate-pulse">טוען לוח נוכחות...</div>}>
                    <AttendanceReportTable
                        event={currentEvent}
                        students={filteredGroupStudents}
                        attendance={attendance}
                        onClose={() => setSelectedMeetingInternal(null)}
                        showToast={showToast}
                    />
                </React.Suspense>
            </div>
        );
    }

    return (
        <div className="p-3 sm:p-6 lg:p-8 max-w-[1600px] mx-auto w-full font-sans pb-20 text-right text-[#202124]" dir="rtl">
            <header className="flex justify-between items-center bg-white p-4 sm:p-6 rounded-[24px] border border-[#dadce0] mb-4 sm:mb-6">
                <div className="flex items-center gap-3">
                    <img src={courseLogo} className="w-9 h-9 sm:w-10 sm:h-10 object-contain rounded-lg" alt={courseName} />
                    <div className="w-px h-6 bg-[#dadce0]" />
                    <img src={getUserAvatar(profile?.role || 'instructor')} alt={profile?.role || 'instructor'} className="w-9 h-9 sm:w-10 sm:h-10 rounded-full border border-[#dadce0] object-cover" />
                    <div>
                        <h2 className="text-[17px] sm:text-[20px] font-medium text-[#202124] leading-tight">{profile?.name || profile?.fullName}</h2>
                        <p className="text-[#1a73e8] font-medium text-[12px] mt-1 leading-none">
                            {courseName} • {profile?.role === 'assistant' ? 'מנהלן' : (profile?.group?.toString() === '0' ? 'מדריך כללי' : `מחלקה ${profile?.group}`)}
                        </p>
                    </div>
                </div>
                <button onClick={() => setView('login')} title="התנתקות" className="bg-[#fce8e6] hover:bg-[#fad2cf] p-2.5 rounded-full text-[#d93025] transition-all"><UserCircle size={22} /></button>
            </header>

            {staffAnnouncements.length > 0 && (
                <div className="mb-4 sm:mb-6">
                    <AnnouncementBoard announcements={staffAnnouncements} showStaffOnlyBadge />
                </div>
            )}

            {profile?.role !== 'assistant' && (
                <div className="hidden sm:flex bg-white rounded-full p-1 border border-[#dadce0] mb-4 sm:mb-6 gap-1 overflow-x-auto no-scrollbar shrink-0">
                    <button onClick={() => setInstructorSubView('students')} className={`flex-1 min-w-[110px] py-2 rounded-full font-medium text-[13px] sm:text-[14px] transition-all ${instructorSubView === 'students' ? 'bg-[#1a73e8] text-white' : 'text-[#5f6368] hover:text-[#202124]'}`}>כרטיסי חניכים</button>
                    <button onClick={() => setInstructorSubView('meetings')} className={`flex-1 min-w-[110px] py-2 rounded-full font-medium text-[13px] sm:text-[14px] transition-all ${instructorSubView === 'meetings' ? 'bg-[#1a73e8] text-white' : 'text-[#5f6368] hover:text-[#202124]'}`}>נוכחות במפגשים</button>
                </div>
            )}

            {instructorSubView === 'students' ? (
                <div className="space-y-4">
                    <div className="relative mb-6">
                        <Search size={18} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#5f6368]" />
                        <input
                            type="text"
                            placeholder="חיפוש חניך..."
                            className="w-full h-11 pr-10 pl-4 rounded border border-[#dadce0] bg-white font-normal text-[14px] focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] transition-colors text-[#202124] outline-none"
                            value={searchQuery}
                            onChange={e => setSearchQuery(e.target.value)}
                        />
                    </div>

                    <div className="space-y-3">
                        {filteredGroupStudents.map(student => {
                            const studentKey = student.id || student.phone || student.firestoreId || '';
                            const isExpanded = expandedStudentId === studentKey;
                            const studentTags = student.tags || [];
                            const studentNote = notes[student.id || '']?.content || notes[student.phone || '']?.content || notes[student.firestoreId || '']?.content || '';

                            return (
                                <div key={studentKey} className="bg-white rounded-[24px] border border-[#dadce0] text-right overflow-hidden transition-all">
                                    {/* Collapsed Header Bar */}
                                    <div className="p-4 flex items-center justify-between hover:bg-[#f8f9fa] transition-colors">
                                        <button
                                            type="button"
                                            id={`student-accordion-${studentKey}`}
                                            aria-expanded={isExpanded}
                                            aria-controls={`student-panel-${studentKey}`}
                                            onClick={() => setExpandedStudentId(isExpanded ? null : studentKey)}
                                            className="flex-1 flex items-center justify-between text-right cursor-pointer bg-transparent border-0 p-0 m-0 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#1a73e8] rounded-lg"
                                        >
                                            <div className="flex items-center gap-3">
                                                <img src={getUserAvatar(student.role)} alt={student.name || student.fullName || ''} className="w-10 h-10 rounded-full border border-[#dadce0] object-cover" />
                                                <div>
                                                    <h3 className="text-[16px] font-medium text-[#202124] leading-tight">{student.name || student.fullName}</h3>
                                                    <p className="text-[#5f6368] text-[12px] font-normal mt-0.5">מחלקה {student.group || 0} | {student.school || 'לא שויך'}</p>
                                                </div>
                                            </div>
                                            <div className="ml-3">
                                                {isExpanded ? <ChevronUp size={20} className="text-[#5f6368]" /> : <ChevronDown size={20} className="text-[#5f6368]" />}
                                            </div>
                                        </button>
                                        <div className="flex items-center gap-2 mr-3 shrink-0">
                                            <button
                                                type="button"
                                                onClick={() => setSelectedStudentForModal(student)}
                                                className="h-8 px-3 rounded-full bg-[#e8f0fe] hover:bg-[#d2e3fc] text-[#1a73e8] font-medium text-[12px] flex items-center gap-1 transition-colors"
                                            >
                                                <Eye size={14} /> תיק חניך
                                            </button>
                                        </div>
                                    </div>

                                    {/* Expanded Body */}
                                    {isExpanded && (
                                        <div
                                            id={`student-panel-${studentKey}`}
                                            role="region"
                                            aria-labelledby={`student-accordion-${studentKey}`}
                                            className="p-4 border-t border-[#dadce0] space-y-4 bg-[#f8f9fa]"
                                        >
                                            {studentTags.length > 0 && (
                                                <div className="flex flex-wrap gap-1.5">
                                                    {studentTags.map((tag: UserTag, idx: number) => {
                                                        const tagDef = TAGS_CATALOG.find((t: any) => t.id === tag.id);
                                                        const badgeClass = getTagColorClasses(tagDef?.color);
                                                        return (
                                                            <span key={idx} className={`px-2.5 py-0.5 rounded-full text-[12px] font-normal border border-[#dadce0] bg-white text-[#3c4043] ${badgeClass}`}>
                                                                {tag.label}{tag.detail ? `: ${tag.detail}` : ''}
                                                            </span>
                                                        );
                                                    })}
                                                </div>
                                            )}

                                            <div className="grid grid-cols-2 gap-2.5">
                                                {exams
                                                    .filter(e => profile?.role === 'assistant' ? e.isAssistantVisible : e.isVisible)
                                                    .map(exam => {
                                                        const gradeKey = student.id || student.phone || student.firestoreId || '';
                                                        const g = grades[`${gradeKey}_${exam.id}`];
                                                        const total: number | null = (g && g.scores)
                                                            ? Object.values(g.scores as Record<string, unknown>).reduce((acc: number, val: unknown) => acc + (Number(val) || 0), 0)
                                                            : null;
                                                        const isGraded = typeof total === 'number' && total > 0;

                                                        return (
                                                            <button
                                                                key={exam.id}
                                                                onClick={() => {
                                                                    setSelectedExam(exam);
                                                                    setSelectedStudent(student);
                                                                    setScores(g?.scores || {});
                                                                    setComment(g?.comment || g?.verbalComment || '');
                                                                }}
                                                                className={`p-3 rounded-lg border text-right transition-all flex flex-col justify-between h-20 ${isGraded ? 'bg-[#e8f0fe] border-[#1a73e8]/30 text-[#202124]' : 'bg-white border-[#dadce0] text-[#3c4043]'}`}
                                                            >
                                                                <span className="text-[12px] font-medium block truncate w-full">{exam.title}</span>
                                                                {isGraded ? (
                                                                    <div className="flex justify-between items-center w-full mt-2">
                                                                        <span className="text-[10px] bg-white text-[#188038] border border-[#188038]/30 px-1.5 py-0.5 rounded font-medium">מעודכן</span>
                                                                        <span className="text-[14px] font-medium tabular-nums text-[#1a73e8]">{total} נק'</span>
                                                                    </div>
                                                                ) : (
                                                                    <div className="flex justify-between items-center w-full mt-2 text-[#d93025]">
                                                                        <span className="text-[10px] bg-white text-[#d93025] border border-[#d93025]/30 px-1.5 py-0.5 rounded font-medium flex items-center gap-1"><AlertCircle size={10} /> הזן ציון</span>
                                                                        <span className="text-[14px] font-medium">-</span>
                                                                    </div>
                                                                )}
                                                            </button>
                                                        );
                                                    })
                                                }
                                            </div>

                                            <div>
                                                <button
                                                    onClick={() => setSelectedStudentForModal(student)}
                                                    className={`w-full p-3 rounded-lg border text-right transition-all flex items-center justify-between bg-white ${studentNote ? 'border-[#1a73e8] text-[#202124]' : 'border-[#dadce0] text-[#5f6368]'}`}
                                                >
                                                    <div className="flex items-center gap-2">
                                                        <BookOpen size={16} className={studentNote ? 'text-[#1a73e8]' : 'text-[#5f6368]'} />
                                                        <span className="text-[12px] font-medium">תיק מעקב אישי</span>
                                                    </div>
                                                    {studentNote ? (
                                                        <span className="text-[12px] text-[#1a73e8] font-normal max-w-[150px] truncate">{studentNote}</span>
                                                    ) : (
                                                        <span className="text-[12px] text-[#5f6368] italic">לא נרשמו הערות</span>
                                                    )}
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                        {filteredGroupStudents.length === 0 && <div className="text-center py-10 italic text-[#5f6368]">לא נמצאו חניכים</div>}
                    </div>
                </div>
            ) : (
                <div className="space-y-3">
                    {attendanceEvents.map(ev => (
                        <button key={ev.id} onClick={() => setSelectedMeeting(ev.id)} className="w-full bg-white p-5 rounded-[24px] border border-[#dadce0] flex items-center justify-between group transition-all text-right hover:border-[#1a73e8]">
                            <div className="flex items-center gap-4">
                                <div className="bg-[#f8f9fa] text-[#1a73e8] w-11 h-11 rounded-full flex items-center justify-center border border-[#dadce0]">
                                    <Calendar size={20} />
                                </div>
                                <div>
                                    <span className="font-medium text-[#202124] text-[16px] block">{ev.title}</span>
                                    <span className="text-[12px] font-normal text-[#5f6368] block mt-0.5" dir="ltr">
                                        {ev.date ? new Date(ev.date).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' }) : ''}
                                    </span>
                                </div>
                            </div>
                            <span className="text-[14px] font-medium text-[#1a73e8] group-hover:underline">
                                {isReadOnlyArchive ? 'צפה בנוכחות' : 'הזן נוכחות'}
                            </span>
                        </button>
                    ))}
                    {attendanceEvents.length === 0 && <div className="text-center py-10 italic text-[#5f6368]">אין מפגשים רשומים</div>}
                </div>
            )}

            <React.Suspense fallback={null}>
                {(selectedStudent || selectedStudentForModal) && (
                    <StudentProfileModal
                        student={selectedStudent || selectedStudentForModal}
                        onClose={() => { setSelectedStudentInternal(null); setSelectedStudentForModal(null); }}
                        currentProfile={profile}
                        exams={exams}
                        grades={grades}
                        attendance={attendance}
                        notes={notes}
                        eventsList={eventsList}
                        showToast={showToast}
                    />
                )}
            </React.Suspense>

            {profile?.role !== 'assistant' && (
                <MobileBottomNav
                    ariaLabel="ניווט מדריך למובייל"
                    items={[
                        { id: 'students', label: 'חניכים', icon: Users, onClick: () => setInstructorSubView('students'), active: instructorSubView === 'students' },
                        { id: 'meetings', label: 'מפגשים', icon: CalendarCheck, onClick: () => setInstructorSubView('meetings'), active: instructorSubView === 'meetings' },
                    ]}
                />
            )}
        </div>
    );
}
