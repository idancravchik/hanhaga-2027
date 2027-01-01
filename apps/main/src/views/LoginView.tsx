import React, { useMemo, useState } from 'react';
import { Loader2, KeyRound, UserCheck, Shield } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useCourse } from '@/context/CourseContext';
import { UserProfile } from '@/types/user';
import { CourseAnnouncement } from '@/types/announcement';
import { AnnouncementBoard } from '@/components/announcements/AnnouncementBoard';

interface LoginViewProps {
    usersList?: UserProfile[];
    siteSettings?: {
        isSiteClosed?: boolean;
    };
    announcements?: CourseAnnouncement[];
    showToast: (message: string, type?: 'success' | 'error') => void;
    onLoginSuccess?: () => void;
}

type LoginTab = 'student' | 'staff';

export const LoginView: React.FC<LoginViewProps> = ({ announcements = [], showToast, onLoginSuccess }) => {
    const { loginStudent, loginStaffWithStaticPasscode } = useAuth();
    const { currentCourse } = useCourse();

    const courseName = currentCourse?.name || 'קורס הנהגה';
    const courseLogo = currentCourse?.logoUrl || '/logo.png';

    const publicAnnouncements = useMemo(
        () => (announcements || []).filter((a) => a.audience === 'all'),
        [announcements]
    );

    const [tab, setTab] = useState<LoginTab>('student');

    // Form inputs
    const [name, setName] = useState('');
    const [phone, setPhone] = useState('');
    const [passcode, setPasscode] = useState('');

    const [loading, setLoading] = useState(false);

    // Handle Student Login
    const handleStudentSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (loading) return;
        setLoading(true);
        const res = await loginStudent(name, phone);
        setLoading(false);
        if (res.success) {
            showToast('התחברת בהצלחה!', 'success');
            if (onLoginSuccess) onLoginSuccess();
        } else {
            showToast(res.message || 'שגיאה בהתחברות', 'error');
        }
    };

    // Handle Staff Login via Static Passcode
    const handleStaffSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (loading) return;

        setLoading(true);
        const res = await loginStaffWithStaticPasscode(name.trim(), phone.trim(), passcode.trim());
        setLoading(false);
        if (res.success) {
            showToast('התחברת בהצלחה כאיש צוות!', 'success');
            if (onLoginSuccess) onLoginSuccess();
        } else {
            showToast(res.message || 'שגיאה בהתחברות', 'error');
        }
    };

    return (
        <div className="flex flex-col items-center justify-center min-h-screen p-3 sm:p-6 bg-transparent" dir="rtl">
            <div className="w-full max-w-md space-y-4">
                <div className="bg-white p-5 sm:p-10 rounded-[24px] border border-[#dadce0] w-full text-right relative transition-all shadow-sm">
                    {/* Logo & Title */}
                    <div className="flex justify-center mb-4">
                        <img src={courseLogo} className="w-16 h-16 sm:w-20 sm:h-20 object-contain rounded-xl" alt={courseName} />
                    </div>

                    <h1 className="text-[28px] font-medium text-center text-[#202124] tracking-tight mb-1 font-sans">{courseName}</h1>
                    <p className="text-center text-[#5f6368] text-[14px] mb-6 font-normal">פורטל חניכים ומדריכים</p>

                    {/* Tab Switcher */}
                    <div className="flex bg-white p-1 rounded-full mb-6 border border-[#dadce0]">
                        <button
                            type="button"
                            onClick={() => setTab('student')}
                            className={`flex-1 py-2 rounded-full font-medium text-[14px] transition-all flex items-center justify-center gap-2 ${tab === 'student' ? 'bg-[#1a73e8] text-white' : 'text-[#5f6368] hover:text-[#202124]'}`}
                        >
                            <UserCheck size={16} />
                            כניסת חניכים
                        </button>
                        <button
                            type="button"
                            onClick={() => setTab('staff')}
                            className={`flex-1 py-2 rounded-full font-medium text-[14px] transition-all flex items-center justify-center gap-2 ${tab === 'staff' ? 'bg-[#1a73e8] text-white' : 'text-[#5f6368] hover:text-[#202124]'}`}
                        >
                            <Shield size={16} />
                            כניסת צוות
                        </button>
                    </div>

                    {/* Student Login Form */}
                    {tab === 'student' && (
                        <form onSubmit={handleStudentSubmit} className="space-y-4">
                            <div className="space-y-1">
                                <label htmlFor="student-name" className="text-[14px] font-medium text-[#3c4043] block mr-0.5">שם מלא</label>
                                <input
                                    id="student-name"
                                    maxLength={100}
                                    autoComplete="name"
                                    className="w-full h-11 px-3 border border-[#dadce0] rounded text-[14px] bg-white focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] outline-none transition-all text-[#202124]"
                                    placeholder="שם מלא כפי שנרשמת"
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                    required
                                />
                            </div>
                            <div className="space-y-1">
                                <label htmlFor="student-phone" className="text-[14px] font-medium text-[#3c4043] block mr-0.5">מספר טלפון נייד</label>
                                <input
                                    id="student-phone"
                                    type="tel"
                                    maxLength={15}
                                    autoComplete="tel"
                                    className="w-full h-11 px-3 border border-[#dadce0] rounded text-[14px] bg-white focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] outline-none transition-all text-[#202124]"
                                    placeholder="050-0000000"
                                    value={phone}
                                    onChange={(e) => setPhone(e.target.value)}
                                    dir="ltr"
                                    required
                                />
                            </div>
                            <button
                                type="submit"
                                disabled={loading}
                                className="w-full h-10 bg-[#1a73e8] hover:bg-[#1967d2] text-white rounded-full font-medium text-[14px] transition-all mt-4 disabled:opacity-50 flex items-center justify-center"
                            >
                                {loading ? <Loader2 className="animate-spin mx-auto" /> : 'התחבר למערכת'}
                            </button>
                        </form>
                    )}

                    {/* Staff Login Form */}
                    {tab === 'staff' && (
                        <form onSubmit={handleStaffSubmit} className="space-y-4">
                            <div className="space-y-1">
                                <label htmlFor="staff-name" className="text-[14px] font-medium text-[#3c4043] block mr-0.5">שם איש הצוות</label>
                                <input
                                    id="staff-name"
                                    maxLength={100}
                                    autoComplete="name"
                                    className="w-full h-11 px-3 border border-[#dadce0] rounded text-[14px] bg-white focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] outline-none transition-all text-[#202124]"
                                    placeholder="שם מלא"
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                    required
                                />
                            </div>
                            <div className="space-y-1">
                                <label htmlFor="staff-phone" className="text-[14px] font-medium text-[#3c4043] block mr-0.5">מספר טלפון נייד</label>
                                <input
                                    id="staff-phone"
                                    type="tel"
                                    maxLength={15}
                                    autoComplete="tel"
                                    className="w-full h-11 px-3 border border-[#dadce0] rounded text-[14px] bg-white focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] outline-none transition-all text-[#202124]"
                                    placeholder="050-0000000"
                                    value={phone}
                                    onChange={(e) => setPhone(e.target.value)}
                                    dir="ltr"
                                    required
                                />
                            </div>

                            <div className="space-y-1">
                                <label htmlFor="staff-passcode" className="text-[14px] font-medium text-[#3c4043] block mr-0.5">קוד גישה</label>
                                <div className="relative">
                                    <input
                                        id="staff-passcode"
                                        type="password"
                                        maxLength={32}
                                        autoComplete="current-password"
                                        className="w-full h-11 px-3 border border-[#dadce0] rounded text-[14px] bg-white focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] outline-none transition-all text-[#202124] pl-10"
                                        placeholder="קוד גישה"
                                        value={passcode}
                                        onChange={(e) => setPasscode(e.target.value)}
                                        required
                                    />
                                    <KeyRound className="absolute left-3 top-3 text-[#5f6368]" size={18} />
                                </div>
                            </div>

                            <button
                                type="submit"
                                disabled={loading}
                                className="w-full h-10 bg-[#1a73e8] hover:bg-[#1967d2] text-white rounded-full font-medium text-[14px] transition-all mt-4 disabled:opacity-50 flex items-center justify-center"
                            >
                                {loading ? <Loader2 className="animate-spin" /> : 'התחבר כאיש צוות'}
                            </button>
                        </form>
                    )}

                    {/* Application Version Tag */}
                    <div className="mt-6 pt-4 border-t border-[#f1f3f4] text-center" aria-label="פרטי גרסה">
                        <span className="text-[12px] text-[#5f6368] font-normal tracking-wide">
                            גרסה {__APP_VERSION__} • {currentCourse?.name || 'קורס הנהגה'}
                        </span>
                    </div>
                </div>

                <AnnouncementBoard
                    announcements={publicAnnouncements}
                    compact
                    showEmptyState={false}
                />
            </div>
        </div>
    );
};

export default LoginView;
