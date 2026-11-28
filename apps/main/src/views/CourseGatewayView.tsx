import React, { useEffect, useState } from 'react';
import { ArrowLeft, BookOpen, Loader2, RefreshCw } from 'lucide-react';
import { useCourse } from '@/context/CourseContext';

export const CourseGatewayView: React.FC = () => {
    const { activeCourses, loading, error, goToCourse, goToControl, refreshCourses } = useCourse();
    const [selectedSlug, setSelectedSlug] = useState<string>('');

    useEffect(() => {
        if (activeCourses.length === 0) {
            setSelectedSlug('');
            return;
        }
        setSelectedSlug((prev) => {
            if (prev && activeCourses.some((c) => c.slug === prev)) {
                return prev;
            }
            return activeCourses[0].slug;
        });
    }, [activeCourses]);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedSlug) return;
        goToCourse(selectedSlug);
    };

    const selectedCourse = activeCourses.find((c) => c.slug === selectedSlug);

    return (
        <div className="flex flex-col items-center justify-center min-h-screen p-3 sm:p-6 bg-transparent" dir="rtl">
            <div className="bg-white p-5 sm:p-10 rounded-[24px] border border-[#dadce0] w-full max-w-md text-right relative transition-all shadow-sm">
                <div className="flex justify-center mb-4">
                    <img
                        src={selectedCourse?.logoUrl || '/logo.png'}
                        className="w-16 h-16 sm:w-20 sm:h-20 object-contain rounded-xl"
                        alt="לוגו פורטל הנהגה"
                    />
                </div>

                <h1 className="text-[28px] font-medium text-center text-[#202124] tracking-tight mb-1 font-sans">
                    פורטל הנהגה
                </h1>
                <p className="text-center text-[#5f6368] text-[14px] mb-6 font-normal">
                    בחר קורס לכניסה
                </p>

                {loading ? (
                    <div
                        className="py-10 flex flex-col items-center justify-center gap-3 text-center"
                        aria-busy="true"
                        aria-live="polite"
                    >
                        <Loader2 className="animate-spin text-[#1a73e8]" size={30} />
                        <p className="text-[14px] text-[#5f6368]">טוען קורסים זמינים...</p>
                    </div>
                ) : error ? (
                    <div className="py-6 text-center space-y-4">
                        <p className="text-[14px] text-[#d93025] bg-[#fce8e6] px-4 py-3 rounded-xl border border-[#fad2cf]">
                            {error}
                        </p>
                        <button
                            type="button"
                            onClick={() => void refreshCourses()}
                            className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-full bg-[#f1f3f4] hover:bg-[#e8eaed] text-[#3c4043] text-[14px] font-medium transition-colors cursor-pointer"
                        >
                            <RefreshCw size={15} />
                            <span>נסה שוב</span>
                        </button>
                    </div>
                ) : activeCourses.length === 0 ? (
                    <div className="py-8 text-center space-y-3 bg-[#f8f9fa] rounded-2xl border border-[#dadce0] px-4">
                        <BookOpen size={28} className="mx-auto text-[#5f6368]" aria-hidden="true" />
                        <p className="text-[15px] font-medium text-[#202124]">אין קורסים פעילים כרגע</p>
                        <p className="text-[13px] text-[#5f6368]">
                            כאשר ייפתחו קורסים פעילים במערכת, הם יופיעו כאן לבחירה.
                        </p>
                    </div>
                ) : (
                    <form onSubmit={handleSubmit} className="space-y-4">
                        <div className="space-y-1.5">
                            <label
                                htmlFor="course-gateway-select"
                                className="text-[14px] font-medium text-[#3c4043] block mr-0.5"
                            >
                                בחר קורס
                            </label>
                            <select
                                id="course-gateway-select"
                                value={selectedSlug}
                                onChange={(e) => setSelectedSlug(e.target.value)}
                                className="w-full h-11 px-3 border border-[#dadce0] rounded text-[14px] bg-white focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] outline-none transition-all text-[#202124]"
                                required
                            >
                                {activeCourses.map((course) => (
                                    <option key={course.id} value={course.slug}>
                                        {course.name}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <button
                            type="submit"
                            disabled={!selectedSlug}
                            className="w-full h-10 bg-[#1a73e8] hover:bg-[#1967d2] text-white rounded-full font-medium text-[14px] transition-all mt-2 disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-[#1a73e8] focus:ring-offset-2"
                        >
                            <span>המשך לעמוד הקורס</span>
                            <ArrowLeft size={16} aria-hidden="true" />
                        </button>
                    </form>
                )}

                <div className="mt-6 pt-4 border-t border-[#f1f3f4] flex items-center justify-between text-[12px] text-[#5f6368]">
                    <span>פורטל הנהגה • גרסה {__APP_VERSION__}</span>
                    <a
                        href="/control"
                        onClick={(e) => {
                            e.preventDefault();
                            goToControl();
                        }}
                        className="text-[#5f6368] hover:text-[#1a73e8] transition-colors underline-offset-2 hover:underline focus:outline-hidden focus:ring-2 focus:ring-[#1a73e8] rounded px-1"
                    >
                        מרכז שליטה
                    </a>
                </div>
            </div>
        </div>
    );
};

export default CourseGatewayView;
