import React, { useState } from 'react';
import { signInWithCustomToken } from 'firebase/auth';
import { Eye, EyeOff, Loader2, LockKeyhole, ShieldCheck, User } from 'lucide-react';
import { auth } from '@/config/firebase';
import { DEFAULT_COURSE_LOGO } from './controlApi';

export interface ControlLoginViewProps {
    showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
    onAuthenticated?: () => Promise<void> | void;
}

export const ControlLoginView: React.FC<ControlLoginViewProps> = ({
    showToast,
    onAuthenticated,
}) => {
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (submitting) return;

        const cleanUser = username.trim();
        if (!cleanUser || !password) {
            setErrorMessage('יש להזין שם משתמש וסיסמה.');
            return;
        }

        setSubmitting(true);
        setErrorMessage(null);

        try {
            const response = await fetch('/api/v1/super-admin/login', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    username: cleanUser,
                    password,
                }),
            });

            const json = await response.json().catch(() => null);

            if (!response.ok || json?.success === false) {
                const msg =
                    json?.error?.message ||
                    json?.message ||
                    'שם משתמש או סיסמה שגויים.';
                setErrorMessage(msg);
                showToast(msg, 'error');
                return;
            }

            const customToken: string | undefined =
                json?.data?.customToken || json?.customToken;

            if (!customToken) {
                throw new Error('לא התקבל אסימון אימות מהשרת.');
            }

            await signInWithCustomToken(auth, customToken);
            if (onAuthenticated) {
                await onAuthenticated();
            }
            showToast('התחברת בהצלחה למרכז השליטה!', 'success');
        } catch (err) {
            const msg =
                err instanceof Error && err.message
                    ? err.message
                    : 'שגיאה בהתחברות למרכז השליטה.';
            setErrorMessage(msg);
            showToast(msg, 'error');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div
            className="min-h-screen flex flex-col items-center justify-center p-4 sm:p-6 bg-transparent"
            dir="rtl"
        >
            <div className="w-full max-w-md bg-white rounded-[24px] border border-[#dadce0] p-6 sm:p-10 shadow-sm text-right">
                <div className="flex flex-col items-center text-center mb-8">
                    <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-[#f8f9fa] border border-[#dadce0] flex items-center justify-center mb-4 p-2">
                        <img
                            src={DEFAULT_COURSE_LOGO}
                            alt="סמל המערכת"
                            className="w-full h-full object-contain"
                        />
                    </div>
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#e8f0fe] text-[#1a73e8] text-[12px] font-medium mb-3">
                        <ShieldCheck size={14} aria-hidden="true" />
                        <span>גישת מנהל ראשי</span>
                    </div>
                    <h1 className="text-[26px] sm:text-[28px] font-medium text-[#202124] tracking-tight leading-tight">
                        מרכז שליטה בקורסים
                    </h1>
                    <p className="text-[14px] text-[#5f6368] mt-1.5">
                        ניהול מחזורים, יבוא ויצוא
                    </p>
                </div>

                {errorMessage && (
                    <div
                        role="alert"
                        className="mb-5 px-4 py-3 rounded-xl bg-[#fce8e6] border border-[#f6aea9] text-[#c5221f] text-[13px] font-medium"
                    >
                        {errorMessage}
                    </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                    <div className="space-y-1.5">
                        <label
                            htmlFor="super-admin-username"
                            className="block text-[14px] font-medium text-[#3c4043]"
                        >
                            שם משתמש
                        </label>
                        <div className="relative">
                            <User
                                size={16}
                                aria-hidden="true"
                                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#5f6368] pointer-events-none"
                            />
                            <input
                                id="super-admin-username"
                                name="username"
                                type="text"
                                dir="ltr"
                                autoComplete="username"
                                value={username}
                                onChange={(e) => setUsername(e.target.value)}
                                placeholder="course-manager"
                                className="w-full h-11 pr-10 pl-3 border border-[#dadce0] rounded text-[14px] text-[#202124] bg-white focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] outline-none transition-colors text-left"
                                required
                                disabled={submitting}
                            />
                        </div>
                    </div>

                    <div className="space-y-1.5">
                        <label
                            htmlFor="super-admin-password"
                            className="block text-[14px] font-medium text-[#3c4043]"
                        >
                            סיסמה
                        </label>
                        <div className="relative">
                            <LockKeyhole
                                size={16}
                                aria-hidden="true"
                                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#5f6368] pointer-events-none"
                            />
                            <input
                                id="super-admin-password"
                                name="password"
                                type={showPassword ? 'text' : 'password'}
                                dir="ltr"
                                autoComplete="current-password"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="••••••••"
                                className="w-full h-11 pr-10 pl-10 border border-[#dadce0] rounded text-[14px] text-[#202124] bg-white focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] outline-none transition-colors text-left"
                                required
                                disabled={submitting}
                            />
                            <button
                                type="button"
                                onClick={() => setShowPassword((prev) => !prev)}
                                aria-label={showPassword ? 'הסתר סיסמה' : 'הצג סיסמה'}
                                className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 text-[#5f6368] hover:text-[#202124] rounded-full transition-colors"
                                disabled={submitting}
                            >
                                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                        </div>
                    </div>

                    <button
                        type="submit"
                        disabled={submitting}
                        className="w-full h-11 mt-2 rounded-full bg-[#1a73e8] hover:bg-[#1967d2] disabled:opacity-60 text-white font-medium text-[15px] transition-colors flex items-center justify-center gap-2 cursor-pointer"
                    >
                        {submitting ? (
                            <>
                                <Loader2 size={18} className="animate-spin" aria-hidden="true" />
                                <span>מאמת פרטים...</span>
                            </>
                        ) : (
                            <span>כניסה למרכז השליטה</span>
                        )}
                    </button>
                </form>
            </div>
        </div>
    );
};
