import React, { useState, useEffect } from "react";
import { BookOpen, KeyRound, PlusCircle } from "lucide-react";
import { doc, setDoc, getDoc } from "firebase/firestore";
import { db } from "../firebase";
import { uid, C, MEMBER_COLORS } from "../utils";

export function JoinTab({ onLogin }) {
  const [inviteCode, setInviteCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [savedProfiles, setSavedProfiles] = useState([]);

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
  }, []);

  const handleJoin = async (e) => {
    e.preventDefault();
    const code = inviteCode.trim();
    if (!code.includes("-")) {
      alert("Invalid invite code format. Expected format: e.g., ABCD-1234");
      return;
    }
    const [hId, mId] = code.split("-");
    if (hId && mId) {
      setLoading(true);
      try {
        const docSnap = await getDoc(doc(db, "households", hId, "members", mId));
        if (docSnap.exists()) {
          onLogin(hId, mId);
        } else {
          alert("Invalid code. No such family or member found.");
          setLoading(false);
        }
      } catch (err) {
        alert("Error verifying code: " + err.message);
        setLoading(false);
      }
    }
  };

  const handleRecentLogin = async (hId, mId) => {
    setLoading(true);
    try {
      const docSnap = await getDoc(doc(db, "households", hId, "members", mId));
      if (docSnap.exists()) {
        onLogin(hId, mId);
      } else {
        alert("This account no longer exists in the family ledger.");
        try {
          const profiles = JSON.parse(localStorage.getItem("ll_profiles") || "{}");
          delete profiles[`${hId}-${mId}`];
          localStorage.setItem("ll_profiles", JSON.stringify(profiles));
          setSavedProfiles(Object.values(profiles).sort((a, b) => b.lastLogin - a.lastLogin));
        } catch (error) {
          console.error("Failed to update profiles:", error);
        }
        setLoading(false);
      }
    } catch (err) {
      alert("Error verifying account: " + err.message);
      setLoading(false);
    }
  };

  const handleCreate = async () => {
    setLoading(true);
    const householdId = uid().slice(0, 6).toUpperCase();
    const adminMemberId = uid().slice(0, 6).toUpperCase();

    const admin = {
      id: adminMemberId,
      name: "Admin",
      color: MEMBER_COLORS[0],
      isContributor: true,
      isAdmin: true,
    };

    try {
      await setDoc(doc(db, "households", householdId, "members", adminMemberId), admin);
      onLogin(householdId, adminMemberId);
    } catch (err) {
      alert("Error creating household: " + err.message);
      setLoading(false);
    }
  };

  return (
    <div style={{ padding: "40px 20px", display: "flex", flexDirection: "column", alignItems: "center" }}>
      <div style={{ textAlign: "center", marginBottom: 32 }}>
        <div style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 56, height: 56, background: C.card, borderRadius: 16, border: `1px solid ${C.rule}`, marginBottom: 20 }}>
          <BookOpen size={28} color={C.gold} />
        </div>
        <h1 style={{ fontFamily: "'Outfit'", fontSize: 32, fontWeight: 700, margin: "0 0 10px", color: C.ink }}>MyHouseBook</h1>
        <p style={{ fontSize: 15, color: C.inkSoft, margin: 0, maxWidth: 280, lineHeight: 1.5 }}>
          A private, shared space for your family to track expenses and settle up seamlessly.
        </p>
      </div>

      {savedProfiles.length > 0 && (
        <div style={{ marginBottom: 32, width: "100%", maxWidth: 400 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, justifyContent: "center" }}>
            {savedProfiles.map(p => (
              <button
                key={`${p.householdId}-${p.memberId}`}
                onClick={() => handleRecentLogin(p.householdId, p.memberId)}
                disabled={loading}
                style={{ display: "flex", alignItems: "center", gap: 10, background: C.card, border: `1px solid ${C.rule}`, padding: "10px 16px", borderRadius: 24, cursor: loading ? "wait" : "pointer", opacity: loading ? 0.6 : 1 }}
              >
                <div style={{ width: 24, height: 24, borderRadius: "50%", background: p.color, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 600 }}>
                  {p.name.charAt(0).toUpperCase()}
                </div>
                <span style={{ fontWeight: 600, color: C.ink, fontSize: 14 }}>{p.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div style={{ background: C.card, border: `1px solid ${C.rule}`, borderRadius: 12, padding: 24, width: "100%", maxWidth: 400 }}>
        <h2 style={{ fontFamily: "'Outfit'", fontSize: 16, fontWeight: 600, marginTop: 0, marginBottom: 20, color: C.ink }}>Join your family</h2>

        <form onSubmit={handleJoin} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div>
            <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: C.inkSoft, marginBottom: 8 }}>
              Invite Code
            </label>
            <div style={{ position: "relative" }}>
              <KeyRound size={16} style={{ position: "absolute", left: 14, top: 14, color: C.inkSoft }} />
              <input
                type="text"
                placeholder="Enter 6-digit code"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                style={{ width: "100%", border: `1px solid ${C.page}`, background: C.page, borderRadius: 8, padding: "12px 14px 12px 40px", fontSize: 15, fontFamily: "'Inter', sans-serif", color: C.ink, boxSizing: "border-box", outline: "none" }}
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={!inviteCode.trim() || loading}
            style={{ background: C.gold, color: "#fff", border: "none", padding: "14px", borderRadius: 8, fontSize: 15, fontWeight: 600, cursor: inviteCode.trim() ? "pointer" : "not-allowed", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, opacity: inviteCode.trim() ? 1 : 0.6 }}
          >
            Join with Code
            <span style={{ marginLeft: 4 }}>→</span>
          </button>
        </form>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 16, margin: "24px 0", width: "100%", maxWidth: 400 }}>
        <div style={{ flex: 1, height: 1, background: C.rule }} />
        <div style={{ fontSize: 12, color: C.inkSoft, fontWeight: 600 }}>OR</div>
        <div style={{ flex: 1, height: 1, background: C.rule }} />
      </div>

      <button
        onClick={handleCreate}
        disabled={loading}
        style={{ width: "100%", maxWidth: 400, background: C.card, color: C.ink, border: `1px solid ${C.rule}`, padding: "14px", borderRadius: 8, fontSize: 14, fontWeight: 500, cursor: loading ? "not-allowed" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 10 }}
      >
        <PlusCircle size={18} color={C.inkSoft} />
        Create new family ledger
      </button>
    </div>
  );
}
