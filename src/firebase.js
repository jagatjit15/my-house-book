import { initializeApp } from "firebase/app";
import { getFirestore, connectFirestoreEmulator } from "firebase/firestore";
import {
  connectAuthEmulator, initializeAuth, browserPopupRedirectResolver,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  sendPasswordResetEmail,
  updateProfile,
  browserSessionPersistence
} from "firebase/auth";

const firebaseConfig = {
  apiKey: "AIzaSyBDfVppItX1o049r_kuTFMim2hHeisNcAk",
  authDomain: "household-ledger-6556b.firebaseapp.com",
  projectId: "household-ledger-6556b",
  storageBucket: "household-ledger-6556b.firebasestorage.app",
  messagingSenderId: "1023519891544",
  appId: "1:1023519891544:web:ef29e8c4d24cfd236e2a2d"
};

const local = import.meta.env.DEV && import.meta.env.MODE === 'emulator';
const app = initializeApp(local ? {
  apiKey: 'demo-only', projectId: 'demo-hk', authDomain: 'localhost'
} : firebaseConfig);
export const db = getFirestore(app);
export const auth = initializeAuth(app, {
  persistence: browserSessionPersistence,
  popupRedirectResolver: browserPopupRedirectResolver
});
if (local) {
  connectFirestoreEmulator(db, '127.0.0.1', 8198);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
}
export const googleProvider = new GoogleAuthProvider();



export {
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  sendPasswordResetEmail,
  updateProfile
};

