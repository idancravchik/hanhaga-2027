import { EventType } from './event';
import { ExamCategory } from './exam';
import { TagCatalogItem, UserRole } from './user';

export type CourseStatus = 'active' | 'inactive';

export interface CourseCounts {
    users: number;
    exams: number;
    events: number;
}

export interface CourseMeta {
    id: string;
    slug: string;
    name: string;
    logoUrl?: string;
    status: CourseStatus;
    createdAt?: string;
    updatedAt?: string;
    clonedFromCourseId?: string;
    hasCustomStaffPasscode?: boolean;
    counts?: CourseCounts;
}

export interface CoursePackageCourse {
    slug: string;
    name: string;
    logoUrl?: string;
    logoBase64OrUrl?: string;
    status: CourseStatus;
    createdAt?: string;
    updatedAt?: string;
    clonedFromCourseId?: string;
}

export interface CoursePackageConfig {
    id?: string;
    staffLoginMethod?: 'otp' | 'passcode';
    isSiteClosed?: boolean;
    isOtpDisabled?: boolean;
    isMixedAssessment?: boolean;
    tagCatalog?: TagCatalogItem[];
    [key: string]: unknown;
}

export interface CoursePackageData {
    users: Array<Record<string, unknown>>;
    exams: Array<Record<string, unknown>>;
    grades: Array<Record<string, unknown>>;
    attendance: Array<Record<string, unknown>>;
    events: Array<Record<string, unknown>>;
    notes: Array<Record<string, unknown>>;
    bulletin_boards?: Array<Record<string, unknown>>;
}

export interface CoursePackage {
    schemaVersion: '1.0';
    exportedAt: string;
    checksumSha256: string;
    sourceProjectId?: string;
    course: CoursePackageCourse;
    config: CoursePackageConfig;
    data: CoursePackageData;
}

export interface ExamTemplate {
    id: string;
    title: string;
    categories: ExamCategory[];
    showVerbalOnly?: boolean;
    isStudentVisible?: boolean;
    isVisible?: boolean;
    isAssistantVisible?: boolean;
    order?: number;
}

export interface EventTemplate {
    id: string;
    title: string;
    type: EventType;
    location?: string;
    description?: string;
    order?: number;
}

export interface MasterTemplatesMetadata {
    tagCatalog?: TagCatalogItem[];
    defaultLogoUrl?: string;
    staffLoginMethod?: 'otp' | 'passcode';
    [key: string]: unknown;
}

export interface MasterTemplatesData {
    metadata: MasterTemplatesMetadata;
    exam_templates: ExamTemplate[];
    event_templates: EventTemplate[];
}

export type CourseCreationSourceMode = 'blank' | 'templates' | 'clone' | 'csv';

export interface CsvRosterUser {
    name: string;
    phone: string;
    role: UserRole;
    group?: string;
    school?: string;
}

export interface CreateCourseCopyOptions {
    exams?: boolean;
    events?: boolean;
    tagCatalog?: boolean;
    crewPhones?: string[];
}

export interface CreateCoursePayload {
    slug: string;
    name: string;
    logoUrl?: string;
    sourceMode: CourseCreationSourceMode;
    sourceCourseId?: string;
    staffPasscode?: string;
    copyOptions?: CreateCourseCopyOptions;
    csvUsers?: CsvRosterUser[];
}
