import { connectAuthEmulator, getAuth } from "firebase/auth";
import { initializeApp } from "firebase/app";
import { getFirestore, connectFirestoreEmulator } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyBDfVppItX1o049r_kuTFMim2hHeisNcAk",
  authDomain: "household-ledger-6556b.firebaseapp.com",
  projectId: "household-ledger-6556b",
  storageBucket: "household-ledger-6556b.firebasestorage.app",
  messagingSenderId: "1023519891544",
  appId: "1:1023519891544:web:ef29e8c4d24cfd236e2a2d"
};

const local = import.meta.env.DEV && import.meta.env.MODE === "emulator";
if (local && location.hostname !== "127.0.0.1") throw Error("Loopback required");
const app = initializeApp(local ? {projectId:"demo-ledger",apiKey:"demo-key",authDomain:"demo-ledger.firebaseapp.com"} : firebaseConfig);
export const db = getFirestore(app);

// The test client can only run on a local development server.
if (local) {
  connectFirestoreEmulator(db, "127.0.0.1", 8182);
  connectAuthEmulator(getAuth(app), "http://127.0.0.1:9099", {disableWarnings:true});
}
