import React, { useState } from "react";
import { UserPlus, Users, Trash2, QrCode, X, ShieldCheck } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { C, MEMBER_COLORS, uid } from "../utils";
import { doc, updateDoc, writeBatch } from "firebase/firestore";
import { db } from "../firebase";
import { Avatar, SectionHeader, EmptyState } from "./UI";

export function MembersTab({ householdId, members, expenses, addMember, removeMember, toggleContributor, currentMemberId, onLogout }) {
  const [name, setName] = useState("");
  const [colorIdx, setColorIdx] = useState(0);
  const [isContributor, setIsContributor] = useState(true);
  const [qrModal, setQrModal] = useState(null);
  const [editingMemberId, setEditingMemberId] = useState(null);

  const currentUser = members.find(m => m.id === currentMemberId);
  const isAdmin = currentUser?.isAdmin === true;
  async function linkAccount(m) {
    const uid = window.prompt("Enter the Google account ID shown on the member’s MyHouseBook join screen. Replacing it revokes their previous access.", m.uid || "")?.trim();
    if (!uid || uid === m.uid) return;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(uid) || members.some(other => other.uid === uid)) return alert("Invalid or already linked account ID.");
    const root = doc(db, "households", householdId);
    const batch = writeBatch(db);
    batch.update(doc(root, "members", m.id), {uid});
    batch.set(doc(root, "access", uid), {memberId: m.id});
    try { await batch.commit(); } catch (e) { alert(e.message); }
  }

  const toggleAdmin = async (id, currentIsAdmin) => {
    try {
      await updateDoc(doc(db, "households", householdId, "members", id), {
        isAdmin: !currentIsAdmin
      });
    } catch (err) {
      alert("Error updating admin status: " + err.message);
    }
  };

  const add = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const memberId = uid().slice(0, 6).toUpperCase();
    addMember({ id: memberId, name: trimmed, color: MEMBER_COLORS[colorIdx % MEMBER_COLORS.length], isContributor });
    setName("");
    setColorIdx((i) => i + 1);
  };

  return (
    <div>
      <button onClick={onLogout}>Switch household</button>
      <SectionHeader title="Household members" sub="Everyone whose expenses and contributions get tracked." />
      {isAdmin && <div className="ll-card" style={{ padding: 20, marginBottom: 20 }}>
        <label className="ll-label">Add a member</label>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <input
            className="ll-input"
            style={{ flex: 1, minWidth: 200 }}
            placeholder="e.g. Amma, Papa, Rani…"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && add()}
          />
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: C.ink, cursor: "pointer", marginRight: 10 }}>
            <input type="checkbox" checked={isContributor} onChange={(e) => setIsContributor(e.target.checked)} style={{ accentColor: C.sage, width: 16, height: 16 }} />
            Can pay for expenses
          </label>
          <button className="ll-btn-primary" onClick={add} style={{ flexShrink: 0 }}>
            <UserPlus size={15} style={{ marginRight: 6 }} />
            Add member
          </button>
        </div>
      </div>}

      {members.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No one in the ledger yet"
          body="Add each family member who spends or contributes money, then start logging expenses against them."
        />
      ) : (
        <div className="ll-list-card">
          {members.map((m) => {
            const used = expenses.some((e) => e.paidBy === m.id || e.splitAmong.includes(m.id));
            const contributor = m.isContributor ?? true;
            return (
              <div key={m.id} className="ll-row" style={{ paddingLeft: 16, flexWrap: "wrap", gap: 16 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12, flex: 1, minWidth: 200 }}>
                  <Avatar member={m} size={32} />
                  <div style={{ fontWeight: 600, color: C.ink, display: 'flex', alignItems: 'center', gap: 6 }}>
                    {m.name}
                    {m.isAdmin && <ShieldCheck size={14} color={C.gold} />}
                  </div>
                </div>
                
                <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                  <button 
                    onClick={() => setQrModal(m)} 
                    style={{ display: "flex", alignItems: "center", gap: 6, background: "transparent", border: `1px solid ${C.rule}`, padding: "6px 12px", borderRadius: 4, cursor: "pointer", fontSize: 12, fontWeight: 600, color: C.inkSoft }}
                  >
                    <QrCode size={14} />
                    Invite
                  </button>
                  
                  {isAdmin && m.id !== currentMemberId && <button onClick={() => linkAccount(m)}>{m.uid ? "Relink" : "Link account"}</button>}
                  {isAdmin && editingMemberId !== m.id && (
                    <button 
                      onClick={() => setEditingMemberId(m.id)} 
                      style={{ background: "transparent", border: `1px solid ${C.rule}`, padding: "6px 12px", borderRadius: 4, cursor: "pointer", fontSize: 12, fontWeight: 600, color: C.inkSoft }}
                    >
                      Edit
                    </button>
                  )}

                  {isAdmin && editingMemberId === m.id && (
                    <div style={{ display: "flex", alignItems: "center", gap: 16, background: "rgba(0,0,0,0.02)", padding: "4px 12px", borderRadius: 8 }}>
                      <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: C.inkSoft, cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          checked={contributor}
                          onChange={() => toggleContributor(m.id)}
                          style={{ accentColor: C.sage, width: 14, height: 14 }}
                        />
                        Contributor
                      </label>
                      
                      <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: C.inkSoft, cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          disabled={m.id === currentMemberId} checked={m.isAdmin || false}
                          onChange={() => toggleAdmin(m.id, m.isAdmin)}
                          style={{ accentColor: C.gold, width: 14, height: 14 }}
                        />
                        Admin
                      </label>

                      <button
                        className="ll-icon-btn small"
                        style={{ color: C.clay, padding: 4, display: "flex", alignItems: "center", justifyContent: "center" }}
                        onClick={() => {
                          if (used) {
                            alert(`${m.name} appears in existing expense entries. Remove or reassign those entries first.`);
                            return;
                          }
                          if (m.id === currentMemberId) {
                            if (window.confirm("Are you sure you want to delete your own account? You will be logged out.")) {
                              removeMember(m.id);
                              onLogout();
                            }
                          } else {
                            removeMember(m.id);
                          }
                        }}
                        disabled={m.id === currentMemberId} aria-label={`Remove ${m.name}`}
                      >
                        <Trash2 size={14} />
                      </button>
                      <button 
                        onClick={() => setEditingMemberId(null)} 
                        style={{ background: C.gold, border: "none", color: "#fff", padding: "4px 10px", borderRadius: 4, cursor: "pointer", fontSize: 11, fontWeight: 600 }}
                      >
                        Done
                      </button>
                    </div>
                  )}

                  {!isAdmin && (
                    <div style={{ fontSize: 13, color: C.inkSoft, fontWeight: 500 }}>
                      {contributor ? "Contributor" : "Viewer"}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {qrModal && (
        <div style={{ position: "fixed", inset: 0, zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.6)", padding: 20 }}>
          <div style={{ background: C.card, borderRadius: 8, padding: 32, width: "100%", maxWidth: 360, position: "relative", textAlign: "center", boxShadow: "0 20px 40px rgba(0,0,0,0.2)" }}>
            <button onClick={() => setQrModal(null)} style={{ position: "absolute", top: 12, right: 12, background: "transparent", border: "none", cursor: "pointer", color: C.inkSoft }}>
              <X size={20} />
            </button>
            <h3 style={{ fontFamily: "'Source Serif 4'", fontSize: 20, margin: "0 0 8px", color: C.ink }}>Invite {qrModal.name}</h3>
            <p style={{ fontSize: 13, color: C.inkSoft, margin: "0 0 24px" }}>Have them scan this QR code with their phone's camera to join this household.</p>
            
            <div style={{ background: "#fff", padding: 16, borderRadius: 8, display: "inline-block", border: `1px solid ${C.rule}`, marginBottom: 24 }}>
              <QRCodeSVG value={`${window.location.origin}/?invite=${householdId}-${qrModal.id}`} size={200} />
            </div>

            <div style={{ fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em", color: C.inkSoft, marginBottom: 8 }}>
              Or use manual code
            </div>
            <div style={{ background: C.page, border: `1px dashed ${C.goldSoft}`, padding: "12px 16px", borderRadius: 4, fontFamily: "'IBM Plex Mono', monospace", fontSize: 18, fontWeight: 600, letterSpacing: "0.1em", color: C.ink }}>
              <span style={{overflowWrap:"anywhere"}}>{householdId}-{qrModal.id}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
