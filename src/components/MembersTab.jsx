import { changeMember } from '../privacy';
import { DeviceCleanup, AccountDeletion } from './PrivacyControls';
import React, { useState } from "react";
import { UserPlus, Users, Trash2, QrCode, X, ShieldCheck, LogOut, Copy, Check, Mail, AlertTriangle } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { C, MEMBER_COLORS } from "../utils";
import { doc, setDoc, serverTimestamp } from "firebase/firestore";
import { db } from "../firebase";
import { Avatar, SectionHeader, EmptyState } from "./UI";

export function MembersTab({ householdId, members, expenses, addMember, removeMember, toggleContributor, currentMemberId, onLogout, authUser, onOpenConnectAccount, deleteEntireHousehold }) {
  const [name, setName] = useState("");
  const [colorIdx, setColorIdx] = useState(0);
  const [isContributor, setIsContributor] = useState(true);
  const [qrModal, setQrModal] = useState(null);
  const [editingMemberId, setEditingMemberId] = useState(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [showDeleteHouseholdModal, setShowDeleteHouseholdModal] = useState(false);
  const [confirmDeleteCode, setConfirmDeleteCode] = useState("");
  const [deletingHousehold, setDeletingHousehold] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const currentUser = members.find(m => m.id === currentMemberId);

  const isAdmin = currentUser?.isAdmin === true;
  const invite = async member => {
    const token = crypto.randomUUID().replaceAll("-", "").toUpperCase();
    try {
      await setDoc(doc(db, "households", householdId, "invites", member.id), {
        token, issuedAt: serverTimestamp()
      });
      setQrModal({ ...member, token });
    } catch {
      alert("Could not issue invitation.");
    }
  };

  const toggleAdmin = async (id, currentIsAdmin) => {
    try {
      await changeMember(db, householdId, currentMemberId, id, {
        isAdmin: !currentIsAdmin
      });
    } catch (err) {
      alert("Error updating admin status: " + err.message);
    }
  };

  const add = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const memberId = crypto.randomUUID().replaceAll("-", "").toUpperCase();
    try {
      await addMember({ id: memberId, name: trimmed, color: MEMBER_COLORS[colorIdx % MEMBER_COLORS.length], isContributor });
    } catch {
      alert("Unable to add member. Check your access and the name length.");
      return;
    }
    setName("");
    setColorIdx((i) => i + 1);
  };

  return (
    <div>
      <SectionHeader title="Household members" sub="Everyone whose expenses and contributions get tracked." />
      {isAdmin && (
      <div className="ll-card" style={{ padding: 20, marginBottom: 20 }}>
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
      </div>
      )}

      {members.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No one in the ledger yet"
          body="Add each family member who spends or contributes money, then start logging expenses against them."
        />
      ) : (
        <div className="ll-list-card">
          {members.map((m) => {
            const used = expenses.some((e) => e.paidBy === m.id || e.splitAmong.includes(m.id) || e.fallbackContributors?.includes(m.id));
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
                  {isAdmin && !m.authUid && !m.revoked && (
                  <button 
                    onClick={() => invite(m)}
                    style={{ display: "flex", alignItems: "center", gap: 6, background: "transparent", border: `1px solid ${C.rule}`, padding: "6px 12px", borderRadius: 4, cursor: "pointer", fontSize: 12, fontWeight: 600, color: C.inkSoft }}
                  >
                    <QrCode size={14} />
                    Invite
                  </button>
                  )}
                  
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
                          disabled={m.revoked && !m.authUid}
                          checked={contributor}
                          onChange={() => toggleContributor(m.id)}
                          style={{ accentColor: C.sage, width: 14, height: 14 }}
                        />
                        Contributor
                      </label>
                      
                      <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: C.inkSoft, cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          disabled={m.id === currentMemberId || !m.authUid || m.revoked}
                          checked={m.isAdmin || false}
                          onChange={() => toggleAdmin(m.id, m.isAdmin)}
                          style={{ accentColor: C.gold, width: 14, height: 14 }}
                        />
                        Admin
                      </label>

                      {m.authUid && m.id !== currentMemberId && (
                        <button onClick={async () => {
                          try {
                            await changeMember(db, householdId, currentMemberId, m.id, {
                              revoked: !m.revoked, isAdmin: false
                            });
                          } catch {
                            alert("Unable to change access.");
                          }
                        }}>
                          {m.revoked ? "Restore access" : "Revoke access"}
                        </button>
                      )}
                      <button
                        className="ll-icon-btn small"
                        style={{ color: C.clay, padding: 4, display: "flex", alignItems: "center", justifyContent: "center" }}
                        disabled={m.id === currentMemberId}
                        onClick={() => {
                          if (used) {
                            alert(`${m.name} appears in existing expense entries. Remove or reassign those entries first.`);
                            return;
                          }
                          removeMember(m.id).catch(() => alert("Unable to remove member."));
                        }}
                        aria-label={`Remove ${m.name}`}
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

      {/* Active Session & Account Card */}
      <div className="ll-card" style={{ padding: 20, marginTop: 24, background: C.card, borderRadius: 12, border: `1px solid ${C.rule}` }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16 }}>
          <div>
            <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: "0.08em", color: C.inkSoft, fontWeight: 700, marginBottom: 4 }}>
              Active Session
            </div>
            <div style={{ fontSize: 15, fontWeight: 600, color: C.ink }}>
              Logged in as {currentUser?.name || "Member"}
              {currentUser?.isAdmin && <span style={{ marginLeft: 6, fontSize: 11, color: C.gold, fontWeight: 600 }}>★ Admin</span>}
            </div>
            <div style={{ fontSize: 12, color: C.inkSoft, marginTop: 2 }}>
              {authUser?.email ? `Connected to ${authUser.email}` : "Local Profile"} • Household ID: <strong style={{ color: C.ink, fontFamily: "'IBM Plex Mono'" }}>{householdId}</strong>
            </div>
          </div>

          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <button
              onClick={() => {
                navigator.clipboard.writeText(householdId);
                setCopiedCode(true);
                setTimeout(() => setCopiedCode(false), 2000);
              }}
              style={{ display: "flex", alignItems: "center", gap: 6, background: "transparent", border: `1px solid ${C.rule}`, color: C.ink, padding: "8px 14px", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer" }}
            >
              {copiedCode ? <Check size={15} color={C.sage} /> : <Copy size={15} />}
              {copiedCode ? "Copied" : "Copy ID"}
            </button>

            <button
              onClick={onLogout}
              style={{ display: "flex", alignItems: "center", gap: 6, background: "#FEF2F2", border: "1px solid #FECACA", color: C.clay, padding: "8px 16px", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer" }}
            >
              <LogOut size={15} />
              Log Out
            </button>
          </div>
        </div>

        {!authUser ? (
          <div style={{ marginTop: 16, paddingTop: 14, borderTop: `1px solid ${C.rule}`, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
            <div style={{ fontSize: 13, color: C.inkSoft }}>
              ⚠️ Currently a local profile on this device. Connect an email to make it permanent.
            </div>
            <button
              onClick={onOpenConnectAccount}
              style={{ background: C.gold, color: "#fff", border: "none", padding: "8px 16px", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", gap: 6 }}
            >
              <Mail size={15} />
              Connect Email to Profile
            </button>
          </div>
        ) : (
          <div style={{ marginTop: 12, paddingTop: 10, borderTop: `1px solid ${C.rule}`, fontSize: 12, color: C.sage, fontWeight: 600, display: "flex", alignItems: "center", gap: 6 }}>
            <Check size={14} />
            Permanently linked to {authUser.email} (auto-loads whenever you sign in)
          </div>
        )}
      </div>

      <DeviceCleanup />
      <AccountDeletion user={authUser} householdId={householdId} member={currentUser} />
      {/* Danger Zone (Admin Only) */}
      {isAdmin && (
        <div className="ll-card" style={{ padding: 20, marginTop: 20, border: `1px solid ${C.clay}40`, background: "#FFF5F5", borderRadius: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, color: C.clay }}>
            <AlertTriangle size={18} />
            <div style={{ fontSize: 13, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em" }}>
              Danger Zone (Admin Only)
            </div>
          </div>
          <div style={{ fontSize: 13, color: C.ink, marginBottom: 14, lineHeight: 1.5 }}>
            Permanently delete this entire family ledger (<strong style={{ fontFamily: "'IBM Plex Mono'" }}>{householdId}</strong>), including all {members.length} members, {expenses.length} expenses, debt balances, and settlement history. This freezes the ledger immediately. If interrupted, retry deletion from this account. This cannot be undone.
          </div>
          <button
            onClick={() => {
              setShowDeleteHouseholdModal(true);
              setConfirmDeleteCode("");
              setDeleteError("");
            }}
            style={{ display: "inline-flex", alignItems: "center", gap: 8, background: C.clay, color: "#fff", border: "none", padding: "10px 18px", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer" }}
          >
            <Trash2 size={15} />
            Delete Entire Family Account
          </button>
        </div>
      )}

      {/* Delete Household Confirmation Modal */}
      {showDeleteHouseholdModal && (
        <div style={{ position: "fixed", inset: 0, zIndex: 3000, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.6)", padding: 20 }}>
          <div style={{ background: C.card, borderRadius: 12, padding: 24, width: "100%", maxWidth: 400, position: "relative", boxShadow: "0 20px 40px rgba(0,0,0,0.25)" }}>
            <button
              onClick={() => setShowDeleteHouseholdModal(false)}
              disabled={deletingHousehold}
              style={{ position: "absolute", top: 14, right: 14, background: "transparent", border: "none", cursor: "pointer", color: C.inkSoft }}
            >
              <X size={20} />
            </button>

            <div style={{ textAlign: "center", marginBottom: 18 }}>
              <div style={{ width: 48, height: 48, borderRadius: "50%", background: "#FEE2E2", color: C.clay, display: "inline-flex", alignItems: "center", justifyContent: "center", marginBottom: 12 }}>
                <AlertTriangle size={24} />
              </div>
              <h3 style={{ margin: "0 0 6px", fontSize: 18, fontWeight: 700, color: C.clay, fontFamily: "'Outfit'" }}>
                Delete Entire Family Ledger?
              </h3>
              <p style={{ margin: 0, fontSize: 13, color: C.inkSoft, lineHeight: 1.5 }}>
                This will permanently erase all data associated with household <strong style={{ color: C.ink, fontFamily: "'IBM Plex Mono'" }}>{householdId}</strong>.
              </p>
            </div>

            <div style={{ background: C.page, borderRadius: 8, padding: 12, marginBottom: 16, fontSize: 12, color: C.ink }}>
              <div style={{ fontWeight: 600, marginBottom: 6 }}>The following will be deleted forever:</div>
              <ul style={{ margin: 0, paddingLeft: 18, color: C.inkSoft, lineHeight: 1.6 }}>
                <li>{members.length} Family Member profile{members.length > 1 ? "s" : ""}</li>
                <li>{expenses.length} Expense record{expenses.length > 1 ? "s" : ""}</li>
                <li>All calculated debts, splits, and settlement history</li>
              </ul>
            </div>

            {deleteError && (
              <div style={{ background: "#FEF2F2", border: "1px solid #FECACA", color: C.clay, padding: "8px 12px", borderRadius: 6, fontSize: 12, marginBottom: 14 }}>
                {deleteError}
              </div>
            )}

            <div style={{ marginBottom: 18 }}>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: C.inkSoft, marginBottom: 6 }}>
                To confirm, type <strong style={{ fontFamily: "'IBM Plex Mono'", color: C.ink }}>{householdId}</strong> below:
              </label>
              <input
                type="text"
                placeholder={householdId}
                value={confirmDeleteCode}
                onChange={(e) => setConfirmDeleteCode(e.target.value.toUpperCase())}
                disabled={deletingHousehold}
                style={{ width: "100%", border: `1px solid ${C.rule}`, background: C.page, borderRadius: 8, padding: "10px 14px", fontSize: 14, fontFamily: "'IBM Plex Mono', monospace", fontWeight: 700, color: C.ink, boxSizing: "border-box", outline: "none", textAlign: "center", letterSpacing: "0.1em" }}
              />
            </div>

            <div style={{ display: "flex", gap: 10 }}>
              <button
                type="button"
                onClick={() => setShowDeleteHouseholdModal(false)}
                disabled={deletingHousehold}
                style={{ flex: 1, background: "transparent", border: `1px solid ${C.rule}`, color: C.ink, padding: "10px", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer" }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmDeleteCode.trim() !== householdId || deletingHousehold}
                onClick={async () => {
                  if (confirmDeleteCode.trim() !== householdId) return;
                  setDeletingHousehold(true);
                  setDeleteError("");
                  try {
                    await deleteEntireHousehold();
                  } catch (err) {
                    setDeleteError("Failed to delete family ledger: " + err.message);
                    setDeletingHousehold(false);
                  }
                }}
                style={{ flex: 1.2, background: C.clay, color: "#fff", border: "none", padding: "10px", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: (confirmDeleteCode.trim() !== householdId || deletingHousehold) ? "not-allowed" : "pointer", opacity: (confirmDeleteCode.trim() !== householdId || deletingHousehold) ? 0.5 : 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}
              >
                {deletingHousehold ? "Deleting..." : "Permanently Delete"}
              </button>
            </div>
          </div>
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
              <QRCodeSVG value={`${window.location.origin}/#invite=${householdId}-${qrModal.id}-${qrModal.token}`} size={200} />
            </div>

            <div style={{ fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em", color: C.inkSoft, marginBottom: 8 }}>
              Private code ? valid for 24 hours
            </div>
            <div style={{ background: C.page, overflowWrap: "anywhere", border: `1px dashed ${C.goldSoft}`, padding: "12px 16px", borderRadius: 4, fontFamily: "'IBM Plex Mono', monospace", fontSize: 18, fontWeight: 600, letterSpacing: "0.1em", color: C.ink }}>
              {householdId}-{qrModal.id}-{qrModal.token}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
