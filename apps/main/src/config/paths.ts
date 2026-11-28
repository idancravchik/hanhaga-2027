import {
    collection,
    CollectionReference,
    doc,
    DocumentData,
    DocumentReference,
    Firestore
} from 'firebase/firestore';

export const courseDocRef = (
    db: Firestore,
    courseId: string
): DocumentReference<DocumentData> => doc(db, 'courses', courseId);

export const courseConfigDocRef = (
    db: Firestore,
    courseId: string
): DocumentReference<DocumentData> => doc(db, 'courses', courseId, 'config', 'settings');

export const courseColRef = (
    db: Firestore,
    courseId: string,
    colName: string
): CollectionReference<DocumentData> => collection(db, 'courses', courseId, colName);

export const courseItemDocRef = (
    db: Firestore,
    courseId: string,
    colName: string,
    id: string
): DocumentReference<DocumentData> => doc(db, 'courses', courseId, colName, id);
