import { auth } from '@/config/firebase';
import {
    CourseMeta,
    CoursePackage,
    CreateCoursePayload,
    CsvRosterUser,
    MasterTemplatesData,
} from '@/types/course';
import { UserRole } from '@/types/user';
import { sanitizeCSVField } from '@/utils/csv';
import { normalizeName, normalizePhone } from '@/utils/normalize';

export const DEFAULT_COURSE_LOGO = '/logo.png';
export const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const MAX_LOGO_DATA_URL_BYTES = 150 * 1024;

interface ApiEnvelope<T> {
    success?: boolean;
    data?: T;
    error?: {
        code?: string;
        message?: string;
    };
    message?: string;
}

export async function getSuperAdminIdToken(forceRefresh = false): Promise<string> {
    const currentUser = auth.currentUser;
    if (!currentUser) {
        throw new Error('נדרשת התחברות כמנהל מערכת ראשי');
    }
    return currentUser.getIdToken(forceRefresh);
}

export async function superAdminFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
    const token = await getSuperAdminIdToken();
    const headers = new Headers(options.headers || {});
    headers.set('Authorization', `Bearer ${token}`);
    if (options.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(path, {
        ...options,
        headers,
    });

    const contentType = res.headers.get('content-type') || '';
    const json: ApiEnvelope<T> | null = contentType.includes('application/json')
        ? await res.json().catch(() => null)
        : null;

    if (!res.ok || (json && json.success === false)) {
        const errMsg =
            json?.error?.message ||
            json?.message ||
            `שגיאת שרת (${res.status})`;
        throw new Error(errMsg);
    }

    if (json && 'data' in json && json.data !== undefined) {
        return json.data;
    }
    return (json as unknown) as T;
}

export function normalizeCourseMeta(raw: Record<string, any>): CourseMeta {
    const countsObj = raw.counts && typeof raw.counts === 'object' ? raw.counts : null;
    const users = Number(countsObj?.users ?? raw.usersCount ?? 0) || 0;
    const exams = Number(countsObj?.exams ?? raw.examsCount ?? 0) || 0;
    const events = Number(countsObj?.events ?? raw.eventsCount ?? 0) || 0;

    return {
        id: String(raw.id || raw.slug || ''),
        slug: String(raw.slug || raw.id || ''),
        name: String(raw.name || raw.slug || 'קורס ללא שם'),
        logoUrl: typeof raw.logoUrl === 'string' && raw.logoUrl.trim() ? raw.logoUrl : undefined,
        status: raw.status === 'inactive' ? 'inactive' : 'active',
        createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : undefined,
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
        clonedFromCourseId: typeof raw.clonedFromCourseId === 'string' ? raw.clonedFromCourseId : undefined,
        hasCustomStaffPasscode: Boolean(raw.hasCustomStaffPasscode),
        counts: { users, exams, events },
    };
}

export async function fetchAllCourses(): Promise<CourseMeta[]> {
    const data = await superAdminFetch<any>('/api/v1/courses');
    const list = Array.isArray(data) ? data : Array.isArray(data?.courses) ? data.courses : [];
    return list.map((item: Record<string, any>) => normalizeCourseMeta(item));
}

export async function createCourse(payload: CreateCoursePayload): Promise<CourseMeta> {
    const data = await superAdminFetch<Record<string, any>>('/api/v1/courses', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
    return normalizeCourseMeta(data?.course || data);
}

export async function updateCourse(
    courseId: string,
    patch: Partial<Pick<CourseMeta, 'name' | 'logoUrl' | 'status'>> & { staffPasscode?: string | null }
): Promise<CourseMeta> {
    const data = await superAdminFetch<Record<string, any>>(`/api/v1/courses/${encodeURIComponent(courseId)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
    });
    return normalizeCourseMeta(data?.course || data);
}

export async function exportCoursePackage(courseId: string): Promise<CoursePackage> {
    return superAdminFetch<CoursePackage>(`/api/v1/courses/${encodeURIComponent(courseId)}/export`);
}

export async function importCoursePackage(
    pkg: CoursePackage,
    options: { targetSlug: string; targetName: string; initialStatus: 'active' | 'inactive' }
): Promise<CourseMeta> {
    const data = await superAdminFetch<Record<string, any>>('/api/v1/courses/import', {
        method: 'POST',
        body: JSON.stringify({
            package: pkg,
            targetSlug: options.targetSlug,
            targetName: options.targetName,
            initialStatus: options.initialStatus,
        }),
    });
    const courseBase = data?.course || data;
    const importedCounts = data?.importedCounts;
    return normalizeCourseMeta({
        ...courseBase,
        ...(importedCounts
            ? {
                  counts: {
                      users: Number(importedCounts.users ?? 0) || 0,
                      exams: Number(importedCounts.exams ?? 0) || 0,
                      events: Number(importedCounts.events ?? 0) || 0,
                  },
              }
            : {}),
    });
}

export async function deleteInactiveCourse(courseId: string): Promise<void> {
    await superAdminFetch<unknown>(`/api/v1/courses/${encodeURIComponent(courseId)}`, {
        method: 'DELETE',
    });
}

export async function fetchMasterTemplates(): Promise<MasterTemplatesData> {
    const data = await superAdminFetch<any>('/api/v1/templates');
    const rawExams = data?.exam_templates;
    const rawEvents = data?.event_templates;
    return {
        metadata: data?.metadata || {},
        exam_templates: Array.isArray(rawExams)
            ? rawExams
            : Array.isArray(rawExams?.items)
              ? rawExams.items
              : [],
        event_templates: Array.isArray(rawEvents)
            ? rawEvents
            : Array.isArray(rawEvents?.items)
              ? rawEvents.items
              : [],
    };
}

export async function saveMasterTemplates(payload: MasterTemplatesData): Promise<MasterTemplatesData> {
    const data = await superAdminFetch<any>('/api/v1/templates', {
        method: 'PUT',
        body: JSON.stringify(payload),
    });
    return {
        metadata: data?.metadata || payload.metadata,
        exam_templates: Array.isArray(data?.exam_templates) ? data.exam_templates : payload.exam_templates,
        event_templates: Array.isArray(data?.event_templates) ? data.event_templates : payload.event_templates,
    };
}

const HEBREW_TRANSLIT: Record<string, string> = {
    א: 'a', ב: 'b', ג: 'g', ד: 'd', ה: 'h', ו: 'v', ז: 'z', ח: 'h',
    ט: 't', י: 'y', כ: 'k', ך: 'k', ל: 'l', מ: 'm', ם: 'm', נ: 'n',
    ן: 'n', ס: 's', ע: 'a', פ: 'p', ף: 'p', צ: 'ts', ץ: 'ts', ק: 'k',
    ר: 'r', ש: 'sh', ת: 't',
};

export function sanitizeSlugInput(value: string): string {
    return value
        .toLowerCase()
        .replace(/[\s_]+/g, '-')
        .replace(/[^a-z0-9-]/g, '')
        .replace(/-{2,}/g, '-')
        .replace(/^-+/, '');
}

export function slugifyCourseName(name: string): string {
    const transliterated = Array.from(name.trim())
        .map((ch) => HEBREW_TRANSLIT[ch] ?? ch)
        .join('');
    return transliterated
        .toLowerCase()
        .replace(/[\s_]+/g, '-')
        .replace(/[^a-z0-9-]/g, '')
        .replace(/-{2,}/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48);
}

export function triggerFileDownload(content: string | Blob, filename: string, mimeType = 'application/json') {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

export function exportCourseRosterCSV(course: CourseMeta, pkg: CoursePackage): number {
    const users = Array.isArray(pkg.data?.users) ? pkg.data.users : [];
    const headers = [
        sanitizeCSVField('שם'),
        sanitizeCSVField('טלפון'),
        sanitizeCSVField('תפקיד'),
        sanitizeCSVField('קבוצה'),
        sanitizeCSVField('בית ספר'),
        sanitizeCSVField('תגיות'),
    ];

    const rows = users.map((u) => {
        const tags = Array.isArray(u.tags)
            ? u.tags
                .map((t: any) => (t?.detail ? `${t.label} (${t.detail})` : t?.label || ''))
                .filter(Boolean)
                .join('; ')
            : '';
        return [
            sanitizeCSVField(u.name || u.fullName || ''),
            sanitizeCSVField(u.phone || u.id || ''),
            sanitizeCSVField(u.role || 'student'),
            sanitizeCSVField(u.group ?? ''),
            sanitizeCSVField(u.school || ''),
            sanitizeCSVField(tags),
        ].join(',');
    });

    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\n');
    const dateStamp = new Date().toISOString().split('T')[0];
    triggerFileDownload(csvContent, `${course.slug}_roster_${dateStamp}.csv`, 'text/csv;charset=utf-8;');
    return users.length;
}

export async function compressLogoFileToDataUrl(
    file: File,
    maxBytes: number = MAX_LOGO_DATA_URL_BYTES
): Promise<string> {
    const imageUrl = URL.createObjectURL(file);
    try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('לא ניתן לקרוא את קובץ התמונה'));
            el.src = imageUrl;
        });

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            throw new Error('דפדפן זה אינו תומך בעיבוד תמונה');
        }

        const dimensions = [256, 192, 144, 112];
        for (const maxSide of dimensions) {
            const scale = Math.min(1, maxSide / Math.max(img.width || maxSide, img.height || maxSide));
            const width = Math.max(1, Math.round((img.width || maxSide) * scale));
            const height = Math.max(1, Math.round((img.height || maxSide) * scale));
            canvas.width = width;
            canvas.height = height;
            ctx.clearRect(0, 0, width, height);
            ctx.drawImage(img, 0, 0, width, height);

            // Try PNG first if transparent/small, then WebP/JPEG quality steps
            const pngUrl = canvas.toDataURL('image/png');
            if (pngUrl.length <= maxBytes) {
                return pngUrl;
            }

            for (const mime of ['image/webp', 'image/jpeg'] as const) {
                for (const quality of [0.86, 0.72, 0.56, 0.42]) {
                    if (mime === 'image/jpeg') {
                        ctx.fillStyle = '#ffffff';
                        ctx.fillRect(0, 0, width, height);
                        ctx.drawImage(img, 0, 0, width, height);
                    }
                    const candidate = canvas.toDataURL(mime, quality);
                    if (candidate.length <= maxBytes) {
                        return candidate;
                    }
                }
            }
        }

        throw new Error('התמונה גדולה מדי גם לאחר דחיסה (מעל 150KB). בחר תמונה קטנה יותר.');
    } finally {
        URL.revokeObjectURL(imageUrl);
    }
}

export interface ParsedCsvRow {
    rowNumber: number;
    user: CsvRosterUser;
    isDuplicate: boolean;
}

export interface ParsedCourseCsvResult {
    rows: ParsedCsvRow[];
    validUsers: CsvRosterUser[];
    errors: string[];
    duplicatePhones: string[];
}

const ROLE_ALIASES: Record<string, UserRole> = {
    student: 'student',
    cadet: 'student',
    'חניך': 'student',
    'חניכה': 'student',
    instructor: 'instructor',
    'מדריך': 'instructor',
    'מדריכה': 'instructor',
    assistant: 'assistant',
    'עוזר': 'assistant',
    'עוזר מדריך': 'assistant',
    'עוזרת מדריך': 'assistant',
    inspector: 'inspector',
    'מפקח': 'inspector',
    'מפקחת': 'inspector',
    admin: 'admin',
    'מנהל': 'admin',
    'מנהלת': 'admin',
};

function parseCsvLine(line: string): string[] {
    const parts: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
            if (inQuotes && line[i + 1] === '"') {
                current += '"';
                i++;
            } else {
                inQuotes = !inQuotes;
            }
        } else if (ch === ',' && !inQuotes) {
            parts.push(current.trim().replace(/^["']|["']$/g, ''));
            current = '';
        } else {
            current += ch;
        }
    }
    parts.push(current.trim().replace(/^["']|["']$/g, ''));
    return parts;
}

function resolveRole(raw?: string): UserRole | null {
    if (!raw) return null;
    const key = raw.trim().toLowerCase();
    return ROLE_ALIASES[key] ?? null;
}

export function parseCourseUsersCSV(fileText: string): ParsedCourseCsvResult {
    const cleaned = fileText.replace(/^\uFEFF/, '');
    const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const rows: ParsedCsvRow[] = [];
    const errors: string[] = [];
    const seenPhones = new Set<string>();
    const duplicateSet = new Set<string>();

    if (lines.length === 0) {
        return { rows: [], validUsers: [], errors: ['הקובץ ריק'], duplicatePhones: [] };
    }

    const firstParts = parseCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
    const hasHeader = firstParts.some((h) =>
        ['name', 'שם', 'שם מלא', 'phone', 'טלפון', 'role', 'תפקיד', 'school', 'בית ספר', 'group', 'קבוצה'].includes(h)
    );

    const findCol = (candidates: string[], fallbackIdx: number): number => {
        if (!hasHeader) return fallbackIdx;
        const idx = firstParts.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));
        return idx;
    };

    const nameIdx = findCol(['name', 'שם מלא', 'שם'], 0);
    const phoneIdx = findCol(['phone', 'טלפון', 'נייד'], 1);
    const roleIdx = findCol(['role', 'תפקיד'], -1);
    const groupIdx = findCol(['group', 'קבוצה', 'מחלקה'], -1);
    const schoolIdx = findCol(['school', 'בית ספר', 'בי"ס', 'מוסד'], -1);

    const startLine = hasHeader ? 1 : 0;

    for (let i = startLine; i < lines.length; i++) {
        const parts = parseCsvLine(lines[i]);
        const rowNumber = i + 1;

        const rawName = nameIdx >= 0 ? parts[nameIdx] : parts[0];
        const rawPhone = phoneIdx >= 0 ? parts[phoneIdx] : parts[1];

        let rawRole = roleIdx >= 0 ? parts[roleIdx] : undefined;
        let rawGroup = groupIdx >= 0 ? parts[groupIdx] : undefined;
        let rawSchool = schoolIdx >= 0 ? parts[schoolIdx] : undefined;

        if (!hasHeader) {
            // Support both (name, phone, role, group, school) and (name, phone, school, group, role)
            const col2Role = resolveRole(parts[2]);
            const col4Role = resolveRole(parts[4]);
            if (col2Role) {
                rawRole = parts[2];
                rawGroup = parts[3];
                rawSchool = parts[4];
            } else {
                rawSchool = parts[2];
                rawGroup = parts[3];
                rawRole = col4Role ? parts[4] : parts[4];
            }
        }

        const normName = normalizeName(rawName);
        const normPhone = normalizePhone(rawPhone);

        if (!normName || !normPhone || normPhone.length < 9) {
            errors.push(`שורה ${rowNumber}: שם או טלפון אינם תקינים (${lines[i]})`);
            continue;
        }

        const role = resolveRole(rawRole) || 'student';
        const isDuplicate = seenPhones.has(normPhone);
        if (isDuplicate) {
            duplicateSet.add(normPhone);
        } else {
            seenPhones.add(normPhone);
        }

        const groupTrimmed = (rawGroup || '').trim();

        rows.push({
            rowNumber,
            isDuplicate,
            user: {
                name: normName,
                phone: normPhone,
                role,
                group: groupTrimmed || undefined,
                school: (rawSchool || '').trim() || undefined,
            },
        });
    }

    const validUsers = rows.filter((r) => !r.isDuplicate).map((r) => r.user);
    return {
        rows,
        validUsers,
        errors,
        duplicatePhones: Array.from(duplicateSet),
    };
}
