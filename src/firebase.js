import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  sendPasswordResetEmail,
  updateProfile,
  setPersistence,
  browserLocalPersistence
} from "firebase/auth";

const firebaseConfig = {
  apiKey: "AIzaSyBDfVppItX1o049r_kuTFMim2hHeisNcAk",
  authDomain: "household-ledger-6556b.firebaseapp.com",
  projectId: "household-ledger-6556b",
  storageBucket: "household-ledger-6556b.firebasestorage.app",
  messagingSenderId: "1023519891544",
  appId: "1:1023519891544:web:ef29e8c4d24cfd236e2a2d"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

// Explicitly lock authentication to local persistent storage (IndexedDB/localStorage)
setPersistence(auth, browserLocalPersistence).catch((err) => {
  console.warn("Auth persistence note:", err);
});

export {
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  sendPasswordResetEmail,
  updateProfile
};

