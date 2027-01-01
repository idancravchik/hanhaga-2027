export type AnnouncementAudience = 'all' | 'students' | 'staff';

export interface CourseAnnouncement {
    id: string;
    title: string;
    content: string;
    audience: AnnouncementAudience;
    authorName: string;
    createdAt: string;
    updatedAt: string;
    updatedByName?: string;
}
