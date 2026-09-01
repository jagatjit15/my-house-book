import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";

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
