import { CourseEvent } from '@/types/event';
import { Exam, GradeRecord } from '@/types/exam';
import { UserProfile, UserRole } from '@/types/user';
import { calculateExamScore } from '@/utils/exams';
import { normalizeName, normalizePhone } from '@/utils/normalize';

export interface CSVImportResult {
    users: UserProfile[];
    errors: string[];
    count: number;
}

export const parseUsersCSV = (fileText: string): CSVImportResult => {
    const lines = fileText.split(/\r?\n/);
    const users: UserProfile[] = [];
    const errors: string[] = [];
    let count = 0;

    lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return;

        // Skip CSV header line if present
        if (idx === 0 && (trimmed.includes('שם') || trimmed.includes('name') || trimmed.includes('טלפון'))) {
            return;
        }

        // Robust RFC-4180 parsing for quoted commas and escaped quotes
        const parts: string[] = [];
        let current = '';
        let inQuotes = false;
        for (let i = 0; i < trimmed.length; i++) {
            const char = trimmed[i];
            if (char === '"') {
                if (inQuotes && trimmed[i + 1] === '"') {
                    current += '"';
                    i++;
                } else {
                    inQuotes = !inQuotes;
                }
            } else if (char === ',' && !inQuotes) {
                parts.push(current.trim().replace(/^["']|["']$/g, ''));
                current = '';
            } else {
                current += char;
            }
        }
        parts.push(current.trim().replace(/^["']|["']$/g, ''));

        const [name, phone, school, groupStr, roleStr] = parts;

        const normName = normalizeName(name);
        const normPhone = normalizePhone(phone);

        if (!normName || !normPhone) {
            if (parts.length > 1) {
                errors.push(`שורה ${idx + 1}: שם או טלפון חסרים/אינם תקינים (${trimmed})`);
            }
            return;
        }

        const groupNum = parseInt(groupStr, 10);
        const allowedRoles: UserRole[] = ['student', 'instructor', 'assistant', 'inspector', 'admin'];
        const cleanRole = (roleStr ? roleStr.toLowerCase().trim() : 'student') as UserRole;
        const role: UserRole = allowedRoles.includes(cleanRole) ? cleanRole : 'student';

        users.push({
            id: normPhone,
            phone: normPhone,
            firestoreId: normPhone,
            name: normName,
            fullName: normName,
            school: school || 'לא שויך',
            group: isNaN(groupNum) ? 0 : groupNum,
            role,
            tags: [],
        });
        count++;
    });

    return { users, errors, count };
};

export const sanitizeCSVField = (val: any): string => {
    if (val === null || val === undefined) return '""';
    let str = String(val).replace(/"/g, '""');
    // Prevent CSV/Excel formula injection (DDE) if cell starts with =, +, -, @, tab, return, pipe (including after whitespace)
    if (/^[\s]*[=+\-@\t\r\|]/.test(str)) {
        str = `'${str}`;
    }
    return `"${str}"`;
};

export const formatPhoneForExcelCSV = (val: string | number | null | undefined): string => {
    const str = val === null || val === undefined ? '' : String(val).trim();
    if (/^0\d{7,14}$/.test(str)) {
        return `"=""${str}"""`;
    }
    return sanitizeCSVField(str);
};

export const sanitizeFilenamePart = (name: string): string => {
    const cleaned = (name || '')
        .trim()
        .replace(/[\\/:*?"<>|]/g, '')
        .replace(/\s+/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_+|_+$/g, '');
    return cleaned || 'דוח_מנהיגות';
};

const getStudentKeys = (student: UserProfile): string[] => {
    const keys = [student.id, student.phone, student.firestoreId].filter(
        (k): k is string => Boolean(k)
    );
    return [...new Set(keys)];
};

const lookupStudentRecord = <T>(map: Record<string, T> | undefined, keys: string[]): T | undefined => {
    if (!map) return undefined;
    for (const key of keys) {
        if (map[key] !== undefined) return map[key];
    }
    return undefined;
};

export const buildUsersCSVContent = (
    users: UserProfile[],
    attendance: Record<string, any>,
    grades: Record<string, GradeRecord | any>,
    events: CourseEvent[],
    exams: Exam[],
    notes: Record<string, any> = {}
): string => {
    const students = (users || [])
        .filter((u) => (u.role || 'student').toLowerCase() === 'student')
        .sort((a, b) => {
            const ga = parseInt(String(a.group || 0), 10) || 0;
            const gb = parseInt(String(b.group || 0), 10) || 0;
            const normA = ga > 0 ? ga : Number.MAX_SAFE_INTEGER;
            const normB = gb > 0 ? gb : Number.MAX_SAFE_INTEGER;
            if (normA !== normB) return normA - normB;
            const nameA = (a.name || a.fullName || '').trim();
            const nameB = (b.name || b.fullName || '').trim();
            return nameA.localeCompare(nameB, 'he');
        });

    const validEvents = (events || [])
        .filter((e) => e.type !== 'יום חשיפה')
        .sort((a, b) => {
            const ta = new Date(a.date || 0).getTime();
            const tb = new Date(b.date || 0).getTime();
            return (Number.isNaN(ta) ? 0 : ta) - (Number.isNaN(tb) ? 0 : tb);
        });

    const sortedExams = [...(exams || [])].sort((a, b) => {
        const ta = a.date ? new Date(a.date).getTime() : NaN;
        const tb = b.date ? new Date(b.date).getTime() : NaN;
        if (Number.isFinite(ta) && Number.isFinite(tb)) return ta - tb;
        return 0;
    });

    const headers = [
        sanitizeCSVField('טלפון'),
        sanitizeCSVField('שם'),
        sanitizeCSVField('בית ספר'),
        sanitizeCSVField('מחלקה/קבוצה'),
        ...validEvents.map((ev) => sanitizeCSVField(`נוכחות: ${ev.title || ev.id}`)),
        sanitizeCSVField('אחוז נוכחות'),
        ...sortedExams.flatMap((ex) => [
            sanitizeCSVField(`מבחן: ${ex.title || ex.id}`),
            sanitizeCSVField(`הערכה מילולית: ${ex.title || ex.id}`),
        ]),
        sanitizeCSVField('ממוצע ציונים'),
        sanitizeCSVField('הערות אישיות'),
    ];

    const rows = students.map((student) => {
        const keys = getStudentKeys(student);
        const studentId = keys[0] || '';
        const att = lookupStudentRecord(attendance, keys) || {};

        let presentCount = 0;
        const attendanceCells = validEvents.map((ev) => {
            const s = att[ev.id];
            if (s === true) {
                presentCount++;
                return sanitizeCSVField('נכח');
            }
            if (s === 'missing' || s === 'חסר') return sanitizeCSVField('חסר');
            if (s === false) return sanitizeCSVField('נעדר');
            return sanitizeCSVField('לא דווח');
        });

        const attendanceSummary =
            validEvents.length === 0
                ? sanitizeCSVField('אין אירועים')
                : sanitizeCSVField(
                      `${Math.round((presentCount / validEvents.length) * 100)}% (${presentCount}/${validEvents.length})`
                  );

        let gradedSum = 0;
        let gradedCount = 0;
        const examCells = sortedExams.flatMap((exam) => {
            const gradeKeys = keys.map((k) => `${k}_${exam.id}`);
            const g = lookupStudentRecord(grades, gradeKeys);
            const score = calculateExamScore(exam, g);
            let scoreCell: string;
            if (score !== null) {
                gradedSum += score;
                gradedCount++;
                scoreCell = sanitizeCSVField(score);
            } else {
                scoreCell = sanitizeCSVField('חסר ציון');
            }
            const verbalCell = sanitizeCSVField((g?.verbalComment || '').trim());
            return [scoreCell, verbalCell];
        });

        const averageCell =
            gradedCount > 0
                ? sanitizeCSVField(Math.round((gradedSum / gradedCount) * 10) / 10)
                : sanitizeCSVField('אין ציונים');

        const noteData = lookupStudentRecord(notes, keys) || {};
        const noteCell = sanitizeCSVField((noteData.content || noteData.text || '').trim());

        const row = [
            formatPhoneForExcelCSV(student.phone || studentId),
            sanitizeCSVField(student.name || student.fullName || ''),
            sanitizeCSVField(student.school || ''),
            sanitizeCSVField(student.group || 0),
            ...attendanceCells,
            attendanceSummary,
            ...examCells,
            averageCell,
            noteCell,
        ];

        return row.join(',');
    });

    // Add UTF-8 BOM (\uFEFF) for Excel Hebrew support
    return '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
};

export const exportUsersToCSV = (
    students: UserProfile[],
    attendance: Record<string, any>,
    grades: Record<string, any>,
    events: CourseEvent[],
    exams: Exam[],
    filenamePrefix = 'דוח_מנהיגות',
    notes: Record<string, any> = {}
) => {
    const csvContent = buildUsersCSVContent(students, attendance, grades, events, exams, notes);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${sanitizeFilenamePart(filenamePrefix)}_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
};
