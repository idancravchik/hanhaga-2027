import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import { auth } from '@/config/firebase';
import { ControlLoginView } from './ControlLoginView';
import { CourseManagerDashboard } from './CourseManagerDashboard';

export interface ControlPortalProps {
    showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
    onEnterCourse?: (slug: string) => void;
}

export const ControlPortal: React.FC<ControlPortalProps> = ({
    showToast,
    onEnterCourse,
}) => {
    const [checkingAuth, setCheckingAuth] = useState(true);
    const [isSuperAdmin, setIsSuperAdmin] = useState(false);

    const evaluateUserClaims = useCallback(
        async (firebaseUser: User | null, forceRefresh = false) => {
            if (!firebaseUser) {
                setIsSuperAdmin(false);
                setCheckingAuth(false);
                return;
            }
            try {
                const tokenResult = await firebaseUser.getIdTokenResult(forceRefresh);
                setIsSuperAdmin(tokenResult.claims?.isSuperAdmin === true);
            } catch {
                setIsSuperAdmin(false);
            } finally {
                setCheckingAuth(false);
            }
        },
        []
    );

    useEffect(() => {
        document.title = 'מרכז שליטה בקורסים';
    }, []);

    useEffect(() => {
        const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
            void evaluateUserClaims(firebaseUser, false);
        });
        return () => unsubscribe();
    }, [evaluateUserClaims]);

    const handleAuthenticated = useCallback(async () => {
        await evaluateUserClaims(auth.currentUser, true);
    }, [evaluateUserClaims]);

    const handleLogout = useCallback(async () => {
        try {
            await signOut(auth);
            setIsSuperAdmin(false);
            showToast('התנתקת ממרכז השליטה.', 'info');
        } catch {
            showToast('שגיאה בהתנתקות.', 'error');
        }
    }, [showToast]);

    if (checkingAuth) {
        return (
            <div
                className="min-h-screen flex flex-col items-center justify-center gap-3 p-6 bg-[#f8f9fa]"
                dir="rtl"
            >
                <Loader2 size={28} className="animate-spin text-[#1a73e8]" />
                <p className="text-[14px] text-[#5f6368]">מאמת הרשאות מרכז שליטה...</p>
            </div>
        );
    }

    if (!isSuperAdmin) {
        return (
            <ControlLoginView
                showToast={showToast}
                onAuthenticated={handleAuthenticated}
            />
        );
    }

    return (
        <CourseManagerDashboard
            showToast={showToast}
            onEnterCourse={onEnterCourse}
            onLogout={handleLogout}
        />
    );
};

export default ControlPortal;
