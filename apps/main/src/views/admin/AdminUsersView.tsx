import React from 'react';
import { UserProfile, UserRole } from '@/types/user';
import { useCourse } from '@/context/CourseContext';

const UserManagementTable = React.lazy(() =>
    import('@/components/users/UserManagementTable').then((m) => ({ default: m.UserManagementTable }))
);

export interface AdminUsersViewProps {
    uniqueUsersList: UserProfile[];
    currentRole: UserRole;
    isSuperAdmin?: boolean;
    onSelectStudent: (student: UserProfile) => void;
    onEditUser: (user: UserProfile) => void;
    onDeleteUser: (userId: string) => Promise<void> | void;
    onOpenAddModal: () => void;
    onExportCSV: () => void;
    fileInputRef: React.RefObject<HTMLInputElement | null>;
    handleImportCSV: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
    isLoading?: boolean;
}

export const AdminUsersView: React.FC<AdminUsersViewProps> = ({
    uniqueUsersList,
    currentRole,
    isSuperAdmin = false,
    onSelectStudent,
    onEditUser,
    onDeleteUser,
    onOpenAddModal,
    onExportCSV,
    fileInputRef,
    handleImportCSV,
    isLoading = false,
}) => {
    const { isReadOnlyArchive } = useCourse();

    return (
        <div className="space-y-6">
            {!isReadOnlyArchive && (
                <input type="file" ref={fileInputRef} className="hidden" accept=".csv" onChange={handleImportCSV} />
            )}
            <React.Suspense fallback={<div className="p-8 text-center text-[#5f6368] text-sm animate-pulse">טוען נתוני משתמשים...</div>}>
                <UserManagementTable
                    usersList={uniqueUsersList}
                    currentRole={currentRole}
                    isSuperAdmin={isSuperAdmin}
                    onSelectStudent={onSelectStudent}
                    onEditUser={isReadOnlyArchive ? undefined : onEditUser}
                    onDeleteUser={isReadOnlyArchive ? undefined : onDeleteUser}
                    onOpenAddModal={isReadOnlyArchive ? undefined : onOpenAddModal}
                    onImportCSV={isReadOnlyArchive ? undefined : () => fileInputRef.current?.click()}
                    onExportCSV={onExportCSV}
                    isLoading={isLoading}
                />
            </React.Suspense>
        </div>
    );
};
