import { DeviceCleanup, AccountDeletion } from './PrivacyControls';
import { randomKey } from '../crypto';
import React, { useState } from "react";
import {
  BookOpen, KeyRound, PlusCircle, Mail, Lock, User,
  LogOut, ArrowRight, Check, AlertCircle
} from "lucide-react";
import { doc, writeBatch } from "firebase/firestore";
import {
  db, auth, googleProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
  signOut
} from "../firebase";
import { C, MEMBER_COLORS } from "../utils";
const randomId = () => crypto.randomUUID().replaceAll("-", "").toUpperCase();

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

export function JoinTab({ onLogin, authUser, initialInvite = "" }) {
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
  const [inviteCode, setInviteCode] = useState(initialInvite);
  const [loading, setLoading] = useState(false);


  const formatAuthError = (err) => {
    const code = err?.code || "";
    if (code === "auth/invalid-credential" || code === "auth/wrong-password") {
      return "Incorrect email or password.";
    }
    if (code === "auth/user-not-found") {
      return "Incorrect email or password.";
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
    return "Authentication failed. Please retry.";
  };

  // Google Sign-In
  const handleGoogleSignIn = async () => {
    setAuthError("");
    setAuthSuccess("");
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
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
        await signInWithEmailAndPassword(auth, email.trim(), password);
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
    } catch (err) {
      setAuthError("Failed to sign out: " + err.message);
    }
  };


  const connect = async (householdId, memberId, token) => {
    if (!authUser || auth.currentUser !== authUser) return;
    setLoading(true);
    setAuthError("");
    try {
      const batch = writeBatch(db);
      const root = doc(db, "households", householdId);
      const member = doc(root, "members", memberId);
      const authUid = authUser.uid;
      if (token) {
        batch.update(member, { authUid, claim: token });
      } else {
        batch.set(root, { accessVersion: 2, ownerUid: authUid, fieldKey: randomKey() });
        batch.set(member, {
          id: memberId, name: authUser.displayName?.trim().slice(0, 99) || "Admin",
          color: MEMBER_COLORS[0], isContributor: true, isAdmin: true, authUid
        });
      }
      batch.set(doc(db, "users", authUid), { householdId, memberId }, { merge: true });
      await batch.commit();
      await onLogin(householdId, memberId);
    } catch {
      setAuthError(token ? "Invitation invalid, expired or already used." : "Unable to create ledger. Please retry.");
    } finally {
      setLoading(false);
    }
  };

  const handleCreate = () => connect(randomId(), randomId());
  const handleJoin = e => {
    e.preventDefault();
    const code = inviteCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{1,32}-[A-Z0-9]{1,32}-[A-F0-9]{32}$/.test(code)) {
      setAuthError("Ask an administrator for a new member invitation.");
      return;
    }
    connect(...code.split("-"));
  };
  return (
    <div className="join-screen" style={{ padding: "30px 16px 60px", display: "flex", flexDirection: "column", alignItems: "center", minHeight: "100%" }}>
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

      <DeviceCleanup />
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

            <div style={{ fontSize: 13, color: C.sage, fontWeight: 500, background: "#ECFDF5", padding: "8px 12px", borderRadius: 6, marginBottom: 0 }}>
              Your account is active. Connect to an existing ledger or create one below.
            </div>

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
                  <label htmlFor="signup-name" style={{ display: "block", fontSize: 12, fontWeight: 600, color: C.inkSoft, marginBottom: 6 }}>
                    Full Name
                  </label>
                  <div style={{ position: "relative" }}>
                    <User size={16} style={{ position: "absolute", left: 12, top: 13, color: C.inkSoft }} />
                    <input id="signup-name"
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
                <label htmlFor="login-email" style={{ display: "block", fontSize: 12, fontWeight: 600, color: C.inkSoft, marginBottom: 6 }}>
                  Email Address
                </label>
                <div style={{ position: "relative" }}>
                  <Mail size={16} style={{ position: "absolute", left: 12, top: 13, color: C.inkSoft }} />
                  <input id="login-email"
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
                  <label htmlFor="login-password" style={{ fontSize: 12, fontWeight: 600, color: C.inkSoft }}>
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
                  <input id="login-password"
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
                <input aria-label="Password reset email"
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

      {authUser && (
        <div style={{ background: C.card, border: `1px solid ${C.rule}`, borderRadius: 12, padding: 24, width: "100%", maxWidth: 400, marginBottom: 20, boxShadow: "0 4px 16px rgba(0,0,0,0.03)" }}>
          <h2 style={{ fontFamily: "'Outfit'", fontSize: 16, fontWeight: 600, marginTop: 0, marginBottom: 16, color: C.ink }}>
            Join a Family Ledger
          </h2>

          <form onSubmit={handleJoin} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div>
              <label htmlFor="invite-code" style={{ display: "block", fontSize: 12, fontWeight: 600, color: C.inkSoft, marginBottom: 6 }}>
                Member invitation
              </label>
              <div style={{ position: "relative" }}>
                <KeyRound size={16} style={{ position: "absolute", left: 14, top: 14, color: C.inkSoft }} />
                <input id="invite-code"
                  type="text"
                  placeholder="Paste invitation code"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  style={{ width: "100%", border: `1px solid ${C.page}`, background: C.page, borderRadius: 8, padding: "12px 14px 12px 40px", fontSize: 14, fontFamily: "'Inter', sans-serif", color: C.ink, boxSizing: "border-box", outline: "none" }}
                />
              </div>
              <div style={{ fontSize: 11, color: C.inkSoft, marginTop: 4 }}>
                Use the private invitation from your administrator.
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
      {authUser && <AccountDeletion user={authUser} />}
    </div>
  );
}
