import React, { useState, useEffect } from "react";
import {
  BookOpen, KeyRound, PlusCircle, Mail, Lock, User,
  LogOut, ArrowRight, Check, AlertCircle
} from "lucide-react";
import { doc, setDoc, getDoc, getDocs, collection } from "firebase/firestore";
import {
  db, auth, googleProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
  signOut
} from "../firebase";
import { uid, C, MEMBER_COLORS } from "../utils";
import { secureStorage, encryptMember, decryptMember } from "../crypto";

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
      />
    </svg>
  );
}

export function JoinTab({ onLogin, authUser }) {
  // Auth Form State
  const [authMode, setAuthMode] = useState("signin"); // "signin" | "signup"
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [authError, setAuthError] = useState("");
  const [authSuccess, setAuthSuccess] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [showForgot, setShowForgot] = useState(false);
  const [forgotEmail, setForgotEmail] = useState("");

  // Household Joining State
  const [inviteCode, setInviteCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [savedProfiles, setSavedProfiles] = useState([]);
  const [foundMembers, setFoundMembers] = useState(null); // array of members if code looked up
  const [lookedUpHouseholdId, setLookedUpHouseholdId] = useState("");
  const [newMemberName, setNewMemberName] = useState("");

  // Load invite parameter & saved profiles on mount or auth change
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const invite = params.get("invite");
    if (invite) {
      setInviteCode(invite);
    }
    try {
      const profiles = JSON.parse(localStorage.getItem("ll_profiles") || "{}");
      setSavedProfiles(Object.values(profiles).sort((a, b) => b.lastLogin - a.lastLogin));
    } catch (error) {
      console.error("Failed to load profiles:", error);
    }
  }, [authUser]);

  const formatAuthError = (err) => {
    const code = err?.code || "";
    if (code === "auth/invalid-credential" || code === "auth/wrong-password") {
      return "Incorrect email or password.";
    }
    if (code === "auth/user-not-found") {
      return "No account found with this email. Please sign up.";
    }
    if (code === "auth/email-already-in-use") {
      return "An account with this email already exists. Try signing in.";
    }
    if (code === "auth/weak-password") {
      return "Password should be at least 6 characters.";
    }
    if (code === "auth/invalid-email") {
      return "Please enter a valid email address.";
    }
    if (code === "auth/popup-closed-by-user") {
      return "Sign-in popup was closed before completing.";
    }
    if (code === "auth/unauthorized-domain") {
      return "This domain/IP is not authorized in Firebase. Please add it under Firebase Console > Authentication > Settings > Authorized domains.";
    }
    if (code === "auth/operation-not-allowed") {
      return "This login method is not enabled in Firebase Console. Please try another method.";
    }
    return err.message || "An authentication error occurred.";
  };

  // Google Sign-In
  const handleGoogleSignIn = async () => {
    setAuthError("");
    setAuthSuccess("");
    setAuthLoading(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const user = result.user;

      // 1. Check if user has an existing linked household in Firestore
      try {
        const userDocRef = doc(db, "users", user.uid);
        const userSnap = await getDoc(userDocRef);
        if (userSnap.exists()) {
          const uData = userSnap.data();
          if (uData.householdId && uData.memberId) {
            onLogin(uData.householdId, uData.memberId);
            return;
          }
        }
      } catch (checkErr) {
        console.warn("Could not read user profile from Firestore:", checkErr);
      }

      // 2. Check local persistent mapping for this user
      try {
        const localAcc = secureStorage.getItem("ll_account_" + user.uid) ||
          (user.email && secureStorage.getItem("ll_account_" + user.email.toLowerCase())) ||
          secureStorage.getItem("ll_last_linked_account");
        if (localAcc) {
          const parsed = JSON.parse(localAcc);
          if (parsed.householdId && parsed.memberId) {
            onLogin(parsed.householdId, parsed.memberId);
            return;
          }
        }
      } catch (locErr) {
        console.warn("Local mapping check error:", locErr);
      }

      // 3. Auto-connect to active local session or single saved profile
      const activeHId = localStorage.getItem("ll_householdId");
      const activeMId = localStorage.getItem("ll_memberId");
      if (activeHId && activeMId) {
        onLogin(activeHId, activeMId);
        return;
      }

      try {
        const saved = JSON.parse(localStorage.getItem("ll_profiles") || "{}");
        const pList = Object.values(saved);
        if (pList.length === 1 && pList[0].householdId && pList[0].memberId) {
          onLogin(pList[0].householdId, pList[0].memberId);
          return;
        }
      } catch (e) {
        console.warn("Profile check note:", e);
      }

      setAuthSuccess(`Welcome, ${user.displayName || user.email}!`);
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  };

  // Email/Password Submit
  const handleEmailAuth = async (e) => {
    e.preventDefault();
    setAuthError("");
    setAuthSuccess("");
    if (!email.trim() || !password) {
      setAuthError("Please provide both email and password.");
      return;
    }

    setAuthLoading(true);
    try {
      if (authMode === "signup") {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        if (displayName.trim()) {
          await updateProfile(cred.user, { displayName: displayName.trim() }).catch(() => { });
        }
        setAuthSuccess("Account created successfully!");
      } else {
        const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
        const user = cred.user;

        // 1. Check linked household in Firestore
        try {
          const userDocRef = doc(db, "users", user.uid);
          const userSnap = await getDoc(userDocRef);
          if (userSnap.exists()) {
            const uData = userSnap.data();
            if (uData.householdId && uData.memberId) {
              onLogin(uData.householdId, uData.memberId);
              return;
            }
          }
        } catch (checkErr) {
          console.warn("Could not read user profile:", checkErr);
        }

        // 2. Check local persistent mapping
        try {
          const localAcc = secureStorage.getItem("ll_account_" + user.uid) ||
            (user.email && secureStorage.getItem("ll_account_" + user.email.toLowerCase())) ||
            secureStorage.getItem("ll_last_linked_account");
          if (localAcc) {
            const parsed = JSON.parse(localAcc);
            if (parsed.householdId && parsed.memberId) {
              onLogin(parsed.householdId, parsed.memberId);
              return;
            }
          }
        } catch (locErr) {
          console.warn("Local mapping check error:", locErr);
        }

        // 3. Auto-connect to active local session or single saved profile
        const activeHId = localStorage.getItem("ll_householdId");
        const activeMId = localStorage.getItem("ll_memberId");
        if (activeHId && activeMId) {
          onLogin(activeHId, activeMId);
          return;
        }

        try {
          const saved = JSON.parse(localStorage.getItem("ll_profiles") || "{}");
          const pList = Object.values(saved);
          if (pList.length === 1 && pList[0].householdId && pList[0].memberId) {
            onLogin(pList[0].householdId, pList[0].memberId);
            return;
          }
        } catch (e) {
          console.warn("Profile check note:", e);
        }

        setAuthSuccess(`Welcome back!`);
      }
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  };

  // Password Reset
  const handlePasswordReset = async (e) => {
    e.preventDefault();
    if (!forgotEmail.trim()) {
      setAuthError("Please enter your email to receive a password reset link.");
      return;
    }
    setAuthLoading(true);
    try {
      await sendPasswordResetEmail(auth, forgotEmail.trim());
      setAuthSuccess("Password reset email sent! Check your inbox.");
      setShowForgot(false);
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  };

  // Handle Sign Out
  const handleSignOutAuth = async () => {
    try {
      await signOut(auth);
      setAuthSuccess("");
      setAuthError("");
      setFoundMembers(null);
    } catch (err) {
      setAuthError("Failed to sign out: " + err.message);
    }
  };

  // Handle Join by Code (supports both 6-char household ID and ABCD-1234 invite code)
  const handleJoin = async (e) => {
    if (e) e.preventDefault();
    const code = inviteCode.trim();
    if (!code) return;

    setLoading(true);
    setAuthError("");

    // Case 1: Full Invite Code (e.g. ABCD-1234)
    if (code.includes("-")) {
      const [hId, mId] = code.split("-");
      if (hId && mId) {
        try {
          const docSnap = await getDoc(doc(db, "households", hId, "members", mId));
          if (docSnap.exists()) {
            onLogin(hId, mId);
          } else {
            setAuthError("Invalid code. No such family or member found.");
            setLoading(false);
          }
        } catch (err) {
          setAuthError("Error verifying code: " + err.message);
          setLoading(false);
        }
      }
      return;
    }

    // Case 2: Household Code only (e.g. 6-character code)
    try {
      const hSnap = await getDoc(doc(db, "households", code));
      if (hSnap.exists() && hSnap.data()?.deleted) {
        setAuthError("This family ledger has been deleted.");
        setLoading(false);
        return;
      }

      const membersSnap = await getDocs(collection(db, "households", code, "members"));
      if (membersSnap.empty) {
        setAuthError("No family ledger found for code: " + code);
        setLoading(false);
        return;
      }

      const mList = await Promise.all(membersSnap.docs.map(d => decryptMember(d.data(), code)));
      setFoundMembers(mList);
      setLookedUpHouseholdId(code);
      setLoading(false);
    } catch (err) {
      setAuthError("Error looking up family: " + err.message);
      setLoading(false);
    }
  };

  // Select existing member from lookup
  const handleSelectMember = (memberId) => {
    if (lookedUpHouseholdId && memberId) {
      onLogin(lookedUpHouseholdId, memberId);
    }
  };

  // Add new member to looked-up household
  const handleAddNewMember = async (e) => {
    e.preventDefault();
    const name = newMemberName.trim() || (authUser?.displayName || "Family Member");
    if (!lookedUpHouseholdId) return;

    setLoading(true);
    const memberId = uid().slice(0, 6).toUpperCase();
    const newMember = {
      id: memberId,
      name,
      color: MEMBER_COLORS[Math.floor(Math.random() * MEMBER_COLORS.length)],
      isContributor: true,
      isAdmin: false,
      authUid: authUser?.uid || null,
      email: authUser?.email || null,
    };

    try {
      const encMember = await encryptMember(newMember, lookedUpHouseholdId);
      await setDoc(doc(db, "households", lookedUpHouseholdId, "members", memberId), encMember);
      onLogin(lookedUpHouseholdId, memberId);
    } catch (err) {
      setAuthError("Error adding member: " + err.message);
      setLoading(false);
    }
  };

  // Recent profile fast login
  const handleRecentLogin = async (hId, mId) => {
    setLoading(true);
    setAuthError("");
    try {
      const hSnap = await getDoc(doc(db, "households", hId)).catch(() => null);
      if (hSnap && hSnap.exists() && hSnap.data()?.deleted) {
        alert("This family ledger has been deleted.");
        try {
          const profiles = JSON.parse(localStorage.getItem("ll_profiles") || "{}");
          delete profiles[`${hId}-${mId}`];
          localStorage.setItem("ll_profiles", JSON.stringify(profiles));
          setSavedProfiles(Object.values(profiles).sort((a, b) => b.lastLogin - a.lastLogin));
        } catch (error) {
          console.error("Failed to update profiles:", error);
        }
        setLoading(false);
        return;
      }

      // Check if this member is secured with an email
      const mSnap = await getDoc(doc(db, "households", hId, "members", mId)).catch(() => null);
      if (mSnap && mSnap.exists()) {
        const mData = mSnap.data();
        if ((mData.authUid || mData.email) && !authUser) {
          // Profile is secured by email! Remove from unauthenticated profiles and prompt to sign in
          try {
            const profiles = JSON.parse(localStorage.getItem("ll_profiles") || "{}");
            delete profiles[`${hId}-${mId}`];
            localStorage.setItem("ll_profiles", JSON.stringify(profiles));
            setSavedProfiles(Object.values(profiles).sort((a, b) => b.lastLogin - a.lastLogin));
          } catch {}
          setAuthError(`This profile is secured with ${mData.email || "email"}. Please sign in with your email or Google account to access it.`);
          setLoading(false);
          return;
        }
      }

      onLogin(hId, mId);
    } catch (err) {
      console.warn("Fast login note:", err);
      onLogin(hId, mId);
    } finally {
      setLoading(false);
    }
  };

  // Create new household
  const handleCreate = async () => {
    setLoading(true);
    const householdId = uid().slice(0, 6).toUpperCase();
    const adminMemberId = uid().slice(0, 6).toUpperCase();
    const adminName = authUser?.displayName || authUser?.email?.split("@")[0] || "Admin";

    const admin = {
      id: adminMemberId,
      name: adminName,
      color: MEMBER_COLORS[0],
      isContributor: true,
      isAdmin: true,
      authUid: authUser?.uid || null,
      email: authUser?.email || null,
    };

    try {
      await setDoc(doc(db, "households", householdId), {
        id: householdId,
        name: "Family Ledger",
        createdAt: Date.now()
      }, { merge: true });
      const encAdmin = await encryptMember(admin, householdId);
      await setDoc(doc(db, "households", householdId, "members", adminMemberId), encAdmin);
      onLogin(householdId, adminMemberId);
    } catch (err) {
      setAuthError("Error creating household: " + err.message);
      setLoading(false);
    }
  };

  return (
    <div style={{ padding: "30px 16px 60px", display: "flex", flexDirection: "column", alignItems: "center", minHeight: "100%" }}>
      {/* Brand Header */}
      <div style={{ textAlign: "center", marginBottom: 24 }}>
        <div style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 56, height: 56, background: C.card, borderRadius: 16, border: `1px solid ${C.rule}`, marginBottom: 16, boxShadow: "0 4px 12px rgba(0,0,0,0.03)" }}>
          <BookOpen size={28} color={C.gold} />
        </div>
        <h1 style={{ fontFamily: "'Outfit'", fontSize: 28, fontWeight: 700, margin: "0 0 8px", color: C.ink }}>MyHouseBook</h1>
        <p style={{ fontSize: 14, color: C.inkSoft, margin: 0, maxWidth: 320, lineHeight: 1.5 }}>
          A private, shared space for your family to track expenses and settle up seamlessly.
        </p>
      </div>

      {/* Notifications / Alerts */}
      {authError && (
        <div style={{ width: "100%", maxWidth: 400, background: "#FEF2F2", border: "1px solid #FECACA", color: C.clay, padding: "12px 14px", borderRadius: 8, fontSize: 13, display: "flex", alignItems: "flex-start", gap: 10, marginBottom: 16 }}>
          <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>{authError}</div>
        </div>
      )}

      {authSuccess && (
        <div style={{ width: "100%", maxWidth: 400, background: "#ECFDF5", border: "1px solid #A7F3D0", color: C.sage, padding: "12px 14px", borderRadius: 8, fontSize: 13, display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
          <Check size={16} style={{ flexShrink: 0 }} />
          <div>{authSuccess}</div>
        </div>
      )}

      {/* Recent Profiles (if any exist and not signed in) */}
      {savedProfiles.length > 0 && !foundMembers && !authUser && (
        <div style={{ marginBottom: 24, width: "100%", maxWidth: 400 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: C.inkSoft, marginBottom: 10, textAlign: "center" }}>
            Recent Profiles on this Device
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "center" }}>
            {savedProfiles.map(p => (
              <button
                key={`${p.householdId}-${p.memberId}`}
                onClick={() => handleRecentLogin(p.householdId, p.memberId)}
                disabled={loading || authLoading}
                style={{ display: "flex", alignItems: "center", gap: 8, background: C.card, border: `1px solid ${C.rule}`, padding: "8px 14px", borderRadius: 20, cursor: (loading || authLoading) ? "wait" : "pointer", opacity: (loading || authLoading) ? 0.6 : 1, transition: "all 0.2s" }}
              >
                <div style={{ width: 22, height: 22, borderRadius: "50%", background: p.color, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 600 }}>
                  {p.name.charAt(0).toUpperCase()}
                </div>
                <span style={{ fontWeight: 600, color: C.ink, fontSize: 13 }}>{p.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* SECTION 1: AUTHENTICATION CARD */}
      <div style={{ background: C.card, border: `1px solid ${C.rule}`, borderRadius: 12, padding: 24, width: "100%", maxWidth: 400, marginBottom: 20, boxShadow: "0 4px 16px rgba(0,0,0,0.03)" }}>
        {authUser ? (
          /* User is already signed in with Firebase Auth */
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
              <div>
                <div style={{ fontSize: 12, fontWeight: 600, color: C.inkSoft }}>Signed in as</div>
                <div style={{ fontSize: 15, fontWeight: 700, color: C.ink }}>
                  {authUser.displayName || authUser.email}
                </div>
                {authUser.displayName && (
                  <div style={{ fontSize: 12, color: C.inkSoft }}>{authUser.email}</div>
                )}
              </div>
              <button
                onClick={handleSignOutAuth}
                style={{ display: "flex", alignItems: "center", gap: 6, background: "transparent", border: `1px solid ${C.rule}`, color: C.inkSoft, padding: "6px 12px", borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: "pointer" }}
              >
                <LogOut size={14} />
                Sign Out
              </button>
            </div>

            <div style={{ fontSize: 13, color: C.sage, fontWeight: 500, background: "#ECFDF5", padding: "8px 12px", borderRadius: 6, marginBottom: savedProfiles.length > 0 ? 16 : 0 }}>
              Your account is active. Connect to an existing ledger or create one below.
            </div>

            {savedProfiles.length > 0 && (
              <div style={{ marginTop: 16, borderTop: `1px solid ${C.rule}`, paddingTop: 16 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: C.ink, marginBottom: 4 }}>
                  Connect a Local Profile to {authUser.email}
                </div>
                <div style={{ fontSize: 12, color: C.inkSoft, marginBottom: 12 }}>
                  Click your profile below to permanently link this email address to your ledger:
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {savedProfiles.map(p => (
                    <button
                      key={`${p.householdId}-${p.memberId}`}
                      onClick={() => handleRecentLogin(p.householdId, p.memberId)}
                      disabled={loading}
                      style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: C.page, border: `1px solid ${C.rule}`, padding: "10px 14px", borderRadius: 8, cursor: loading ? "wait" : "pointer", textAlign: "left" }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <div style={{ width: 28, height: 28, borderRadius: "50%", background: p.color, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700 }}>
                          {p.name.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 13, color: C.ink }}>{p.name}</div>
                          <div style={{ fontSize: 11, color: C.inkSoft }}>Household: <strong style={{ fontFamily: "'IBM Plex Mono'", color: C.ink }}>{p.householdId}</strong></div>
                        </div>
                      </div>
                      <span style={{ fontSize: 12, fontWeight: 700, color: C.gold, display: "flex", alignItems: "center", gap: 4 }}>
                        Link & Open →
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          /* User is NOT signed in with Firebase Auth */
          <div>
            <h2 style={{ fontFamily: "'Outfit'", fontSize: 18, fontWeight: 700, marginTop: 0, marginBottom: 16, color: C.ink }}>
              Sign In to Your Account
            </h2>

            {/* Google Sign In */}
            <button
              onClick={handleGoogleSignIn}
              disabled={authLoading}
              style={{ width: "100%", background: "#fff", border: `1px solid ${C.rule}`, padding: "12px 16px", borderRadius: 8, fontSize: 14, fontWeight: 600, color: C.ink, cursor: authLoading ? "wait" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 10, marginBottom: 18, transition: "background 0.2s" }}
            >
              <GoogleIcon />
              Continue with Google
            </button>

            {/* Divider */}
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 18 }}>
              <div style={{ flex: 1, height: 1, background: C.rule }} />
              <div style={{ fontSize: 11, color: C.inkSoft, fontWeight: 600, textTransform: "uppercase" }}>or email</div>
              <div style={{ flex: 1, height: 1, background: C.rule }} />
            </div>

            {/* Auth Mode Toggle */}
            <div style={{ display: "flex", background: C.page, borderRadius: 8, padding: 3, marginBottom: 16 }}>
              <button
                type="button"
                onClick={() => setAuthMode("signin")}
                style={{ flex: 1, padding: "8px", border: "none", borderRadius: 6, background: authMode === "signin" ? C.card : "transparent", color: authMode === "signin" ? C.ink : C.inkSoft, fontWeight: 600, fontSize: 13, cursor: "pointer", boxShadow: authMode === "signin" ? "0 1px 3px rgba(0,0,0,0.1)" : "none" }}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => setAuthMode("signup")}
                style={{ flex: 1, padding: "8px", border: "none", borderRadius: 6, background: authMode === "signup" ? C.card : "transparent", color: authMode === "signup" ? C.ink : C.inkSoft, fontWeight: 600, fontSize: 13, cursor: "pointer", boxShadow: authMode === "signup" ? "0 1px 3px rgba(0,0,0,0.1)" : "none" }}
              >
                Create Account
              </button>
            </div>

            {/* Email Form */}
            <form onSubmit={handleEmailAuth} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {authMode === "signup" && (
                <div>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: C.inkSoft, marginBottom: 6 }}>
                    Full Name
                  </label>
                  <div style={{ position: "relative" }}>
                    <User size={16} style={{ position: "absolute", left: 12, top: 13, color: C.inkSoft }} />
                    <input
                      type="text"
                      placeholder="e.g. Rahul Sharma"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      style={{ width: "100%", border: `1px solid ${C.rule}`, background: C.page, borderRadius: 8, padding: "10px 14px 10px 38px", fontSize: 14, color: C.ink, boxSizing: "border-box", outline: "none" }}
                    />
                  </div>
                </div>
              )}

              <div>
                <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: C.inkSoft, marginBottom: 6 }}>
                  Email Address
                </label>
                <div style={{ position: "relative" }}>
                  <Mail size={16} style={{ position: "absolute", left: 12, top: 13, color: C.inkSoft }} />
                  <input
                    type="email"
                    required
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    style={{ width: "100%", border: `1px solid ${C.rule}`, background: C.page, borderRadius: 8, padding: "10px 14px 10px 38px", fontSize: 14, color: C.ink, boxSizing: "border-box", outline: "none" }}
                  />
                </div>
              </div>

              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                  <label style={{ fontSize: 12, fontWeight: 600, color: C.inkSoft }}>
                    Password
                  </label>
                  {authMode === "signin" && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowForgot(true);
                        setForgotEmail(email);
                      }}
                      style={{ background: "transparent", border: "none", color: C.gold, fontSize: 11, fontWeight: 600, cursor: "pointer", padding: 0 }}
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div style={{ position: "relative" }}>
                  <Lock size={16} style={{ position: "absolute", left: 12, top: 13, color: C.inkSoft }} />
                  <input
                    type="password"
                    required
                    placeholder="At least 6 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    style={{ width: "100%", border: `1px solid ${C.rule}`, background: C.page, borderRadius: 8, padding: "10px 14px 10px 38px", fontSize: 14, color: C.ink, boxSizing: "border-box", outline: "none" }}
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={authLoading}
                style={{ background: C.gold, color: "#fff", border: "none", padding: "12px", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: authLoading ? "wait" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 4, transition: "opacity 0.2s" }}
              >
                {authLoading ? "Please wait..." : authMode === "signin" ? "Sign In" : "Create Account"}
                <ArrowRight size={16} />
              </button>
            </form>
          </div>
        )}
      </div>

      {/* Forgot Password Modal */}
      {showForgot && (
        <div style={{ position: "fixed", inset: 0, zIndex: 3000, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.5)", padding: 20 }}>
          <div style={{ background: C.card, borderRadius: 12, padding: 24, width: "100%", maxWidth: 360, boxShadow: "0 20px 40px rgba(0,0,0,0.2)" }}>
            <h3 style={{ fontFamily: "'Outfit'", fontSize: 18, marginTop: 0, marginBottom: 8, color: C.ink }}>
              Reset Password
            </h3>
            <p style={{ fontSize: 13, color: C.inkSoft, margin: "0 0 16px", lineHeight: 1.5 }}>
              Enter your account email and we will send a password reset link.
            </p>
            <form onSubmit={handlePasswordReset}>
              <div style={{ marginBottom: 16 }}>
                <input
                  type="email"
                  required
                  placeholder="you@example.com"
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  style={{ width: "100%", border: `1px solid ${C.rule}`, background: C.page, borderRadius: 8, padding: "10px 12px", fontSize: 14, color: C.ink, boxSizing: "border-box", outline: "none" }}
                />
              </div>
              <div style={{ display: "flex", gap: 10 }}>
                <button
                  type="submit"
                  disabled={authLoading}
                  style={{ flex: 1, background: C.gold, color: "#fff", border: "none", padding: "10px", borderRadius: 8, fontWeight: 600, fontSize: 13, cursor: "pointer" }}
                >
                  Send Link
                </button>
                <button
                  type="button"
                  onClick={() => setShowForgot(false)}
                  style={{ flex: 1, background: "transparent", border: `1px solid ${C.rule}`, color: C.inkSoft, padding: "10px", borderRadius: 8, fontWeight: 600, fontSize: 13, cursor: "pointer" }}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SECTION 2: HOUSEHOLD CONNECTION (JOIN OR CREATE) */}
      {/* If members were looked up by code, show member selector */}
      {foundMembers ? (
        <div style={{ background: C.card, border: `1px solid ${C.rule}`, borderRadius: 12, padding: 24, width: "100%", maxWidth: 400, marginBottom: 20, boxShadow: "0 4px 16px rgba(0,0,0,0.03)" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
            <h3 style={{ fontFamily: "'Outfit'", fontSize: 16, fontWeight: 700, margin: 0, color: C.ink }}>
              Select Your Profile
            </h3>
            <button
              onClick={() => {
                setFoundMembers(null);
                setLookedUpHouseholdId("");
              }}
              style={{ background: "transparent", border: "none", color: C.inkSoft, fontSize: 12, cursor: "pointer" }}
            >
              Change Code
            </button>
          </div>
          <div style={{ fontSize: 13, color: C.inkSoft, marginBottom: 16 }}>
            Family Ledger: <strong style={{ color: C.ink, fontFamily: "'IBM Plex Mono'" }}>{lookedUpHouseholdId}</strong>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 20 }}>
            {foundMembers.map((m) => (
              <button
                key={m.id}
                onClick={() => handleSelectMember(m.id)}
                style={{ display: "flex", alignItems: "center", gap: 12, background: C.page, border: `1px solid ${C.rule}`, padding: "10px 14px", borderRadius: 8, cursor: "pointer", textAlign: "left", transition: "all 0.15s" }}
              >
                <div style={{ width: 28, height: 28, borderRadius: "50%", background: m.color, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700 }}>
                  {m.name.charAt(0).toUpperCase()}
                </div>
                <div style={{ flex: 1, fontWeight: 600, fontSize: 14, color: C.ink }}>
                  {m.name}
                  {m.isAdmin && <span style={{ marginLeft: 6, fontSize: 11, color: C.gold }}>★ Admin</span>}
                </div>
                <span style={{ fontSize: 12, color: C.gold, fontWeight: 600 }}>Login →</span>
              </button>
            ))}
          </div>

          {/* Add myself as new member to this family */}
          <form onSubmit={handleAddNewMember} style={{ borderTop: `1px solid ${C.rule}`, paddingTop: 16 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: C.inkSoft, marginBottom: 8 }}>
              Not listed above? Join as a new member:
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                type="text"
                placeholder={authUser?.displayName || "Your name"}
                value={newMemberName}
                onChange={(e) => setNewMemberName(e.target.value)}
                style={{ flex: 1, border: `1px solid ${C.rule}`, background: C.page, borderRadius: 8, padding: "8px 12px", fontSize: 13, color: C.ink, outline: "none" }}
              />
              <button
                type="submit"
                disabled={loading}
                style={{ background: C.gold, color: "#fff", border: "none", padding: "8px 14px", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer" }}
              >
                Join
              </button>
            </div>
          </form>
        </div>
      ) : (
        /* Standard Join or Create Ledger */
        <div style={{ background: C.card, border: `1px solid ${C.rule}`, borderRadius: 12, padding: 24, width: "100%", maxWidth: 400, marginBottom: 20, boxShadow: "0 4px 16px rgba(0,0,0,0.03)" }}>
          <h2 style={{ fontFamily: "'Outfit'", fontSize: 16, fontWeight: 600, marginTop: 0, marginBottom: 16, color: C.ink }}>
            Join a Family Ledger
          </h2>

          <form onSubmit={handleJoin} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: C.inkSoft, marginBottom: 6 }}>
                Household Code or Invite Code
              </label>
              <div style={{ position: "relative" }}>
                <KeyRound size={16} style={{ position: "absolute", left: 14, top: 14, color: C.inkSoft }} />
                <input
                  type="text"
                  placeholder="e.g. 6-digit code or ABCD-1234"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  style={{ width: "100%", border: `1px solid ${C.page}`, background: C.page, borderRadius: 8, padding: "12px 14px 12px 40px", fontSize: 14, fontFamily: "'Inter', sans-serif", color: C.ink, boxSizing: "border-box", outline: "none" }}
                />
              </div>
              <div style={{ fontSize: 11, color: C.inkSoft, marginTop: 4 }}>
                Enter the 6-character Household Code shared by your family.
              </div>
            </div>

            <button
              type="submit"
              disabled={!inviteCode.trim() || loading}
              style={{ background: C.gold, color: "#fff", border: "none", padding: "12px", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: inviteCode.trim() ? "pointer" : "not-allowed", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, opacity: inviteCode.trim() ? 1 : 0.6 }}
            >
              {loading ? "Verifying..." : "Join with Code"}
              <span style={{ marginLeft: 4 }}>→</span>
            </button>
          </form>

          {/* Create New Family Option */}
          <div style={{ display: "flex", alignItems: "center", gap: 16, margin: "20px 0 16px" }}>
            <div style={{ flex: 1, height: 1, background: C.rule }} />
            <div style={{ fontSize: 11, color: C.inkSoft, fontWeight: 600 }}>OR</div>
            <div style={{ flex: 1, height: 1, background: C.rule }} />
          </div>

          <button
            onClick={handleCreate}
            disabled={loading}
            style={{ width: "100%", background: C.card, color: C.ink, border: `1px solid ${C.rule}`, padding: "12px", borderRadius: 8, fontSize: 14, fontWeight: 500, cursor: loading ? "not-allowed" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, transition: "background 0.2s" }}
          >
            <PlusCircle size={17} color={C.gold} />
            Create new family ledger
          </button>
        </div>
      )}

      {/* Guest / Direct Access Notice */}
      <div style={{ fontSize: 12, color: C.inkSoft, textAlign: "center", maxWidth: 360, lineHeight: 1.5 }}>
        No existing data is ever deleted. Logging in syncs your family ledger across devices securely.
      </div>
    </div>
  );
}
