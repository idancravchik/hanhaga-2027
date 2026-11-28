import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import { getAuth, Auth } from 'firebase/auth';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, getFirestore, Firestore } from 'firebase/firestore';

export const DEFAULT_APP_ID = 'course-hanhaga';

const firebaseConfig = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyAKFozioyMICXiwX2THY1LojUlVuIMlZTc",
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "course-hanhaga.firebaseapp.com",
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || DEFAULT_APP_ID,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "course-hanhaga.firebasestorage.app",
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "21503534953",
    appId: import.meta.env.VITE_FIREBASE_APP_ID || "1:21503534953:web:ca40f852a6b88600043ff8",
    measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || "G-PWMXFYZ9YJ"
};

const appIdString = import.meta.env.VITE_FIREBASE_PROJECT_ID || DEFAULT_APP_ID;

let app: FirebaseApp;
let db: Firestore;
let auth: Auth;

try {
    app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
    try {
        db = initializeFirestore(app, {
            localCache: persistentLocalCache({
                tabManager: persistentMultipleTabManager()
            })
        });
    } catch {
        db = getFirestore(app);
    }
    auth = getAuth(app);
} catch (e) {
    console.error("Firebase initialization error:", e);
}

export { app, db, auth, appIdString as appId };
