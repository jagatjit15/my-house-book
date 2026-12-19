import React, { useRef, useState } from "react";
import { IndianRupee, Check } from "lucide-react";
import { C, CATEGORIES, computeStats, expenseSelection, toKey, uid, inr } from "../utils";
import { Avatar } from "./UI";

const ExpenseForm = React.memo(({ members, currentMemberId, initial, onSubmit, onCancel }) => {
  const [date, setDate] = useState(initial?.date || toKey(new Date()));
  const [amount, setAmount] = useState(initial?.amount != null ? String(initial.amount) : "");
  const [category, setCategory] = useState(initial?.category || CATEGORIES[0].id);
  const [description, setDescription] = useState(initial?.description || "");
  const [payer, setPaidBy] = useState(() => initial?.paidBy ||
    members.find(m => m.id === currentMemberId && !m.revoked && m.isContributor !== false)?.id ||
    members.find(m => !m.revoked && m.isContributor !== false)?.id || "");
  const [selected, setSplitAmong] = useState(() => initial?.splitAmong || members.filter(m => !m.revoked).map(m => m.id));
  const { participants, paidBy, splitAmong, fallbackContributors, allocationIds } = expenseSelection(members, selected, payer, initial);
  const shares = paidBy && splitAmong.length ? computeStats([{
    amount: Number(amount), paidBy, splitAmong, allocationIds, fallbackContributors
  }], members).filter(member => member.share > 0) : [];
  const [error, setError] = useState("");

  const pending = useRef(false);
  const [saving, setSaving] = useState(false);

  const toggleSplit = (id) => {
    setSplitAmong((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const submit = async () => {
    if (pending.current) return;
    const amt = parseFloat(amount);
    if (!Number.isFinite(amt) || amt <= 0 || amt > 1e11 || amt !== Math.round(amt * 100) / 100)
      return setError("Enter a positive amount with at most two decimal places.");
    if (!date) return setError("Choose a date.");
    if (!paidBy) return setError("Choose who paid for this.");
    if (splitAmong.length === 0) return setError("Choose at least one person to split this with.");
    if (initial?.id && (initial.splitAmong?.length !== splitAmong.length ||
        splitAmong.some(id => !initial.splitAmong?.includes(id)))) {
      const summary = rows => rows.filter(m => m.share > 0).map(m => m.name + ' ' + inr(m.share)).join(', ');
      const before = summary(computeStats([initial], members));
      if (!confirm(`Change this historical split?\nPrevious shares: ${before}\nNew shares: ${summary(shares)}`)) return;
    }
    pending.current = true;
    setSaving(true);
    setError("");
    try {
      await onSubmit({
        id: initial?.id || uid(),
        date,
        amount: amt,
        category,
        description: description.trim(),
        paidBy,
        splitAmong,
        ...(allocationIds && { allocationIds }),
        ...(fallbackContributors && { fallbackContributors }),
      });
    } catch {
      setError("Expense could not be saved. Check your access and connection.");
      return;
    } finally {
      pending.current = false;
      setSaving(false);
    }

    if (!initial) {
      setAmount("");
      setDescription("");
    }
  };

  return (
    <div className="ll-card" style={{ padding: 24 }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        <div>
          <label className="ll-label">Date</label>
          <input type="date" className="ll-input" value={date} onChange={(ev) => setDate(ev.target.value)} />
        </div>
        <div>
          <label className="ll-label">Amount</label>
          <div style={{ position: "relative" }}>
            <IndianRupee size={14} style={{ position: "absolute", left: 11, top: 12, color: C.inkSoft }} />
            <input
              type="number"
              min="0"
              step="0.01"
              className="ll-input"
              style={{ paddingLeft: 30 }}
              placeholder="0"
              value={amount}
              onChange={(ev) => setAmount(ev.target.value)}
            />
          </div>
        </div>
      </div>

      <div style={{ marginTop: 14 }}>
        <label className="ll-label">What was it for</label>
        <input
          className="ll-input"
          placeholder="e.g. Weekly vegetables, electricity bill…"
          value={description}
          onChange={(ev) => setDescription(ev.target.value)}
        />
      </div>

      <div style={{ marginTop: 14 }}>
        <label className="ll-label">Category</label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {CATEGORIES.filter(c => c.id !== 'settlement').map((c) => {
            const Icon = c.icon;
            const active = category === c.id;
            return (
              <button
                key={c.id}
                onClick={() => setCategory(c.id)}
                className="ll-chip"
                style={{
                  background: active ? c.color : "transparent",
                  color: active ? "#fff" : C.ink,
                  borderColor: active ? c.color : C.rule,
                }}
                type="button"
              >
                <Icon size={13} />
                {c.label}
              </button>
            );
          })}
        </div>
      </div>

      <div style={{ marginTop: 14 }}>
        <label className="ll-label">Paid by</label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {participants.filter(m => (m.isContributor ?? true) || m.id === paidBy).map((m) => {
            const active = paidBy === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setPaidBy(m.id)}
                className="ll-chip"
                style={{ background: active ? m.color : "transparent", color: active ? "#fff" : C.ink, borderColor: active ? m.color : C.rule }}
              >
                <Avatar member={m} size={16} />
                {m.name}
              </button>
            );
          })}
        </div>
      </div>

      <div style={{ marginTop: 14 }}>
        <label className="ll-label">Per head (Split among)</label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {participants.map((m) => {
            const active = splitAmong.includes(m.id);
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => toggleSplit(m.id)}
                className="ll-chip"
                style={{ background: active ? C.sage : "transparent", color: active ? "#fff" : C.ink, borderColor: active ? C.sage : C.rule }}
              >
                {active ? <Check size={13} /> : null}
                <Avatar member={m} size={16} />
                {m.name}
              </button>
            );
          })}
        </div>
        {shares.length > 0 && (
          <div role="status" style={{ fontSize: 12, color: C.inkSoft, marginTop: 8, overflowWrap: "anywhere" }}>
            Contributor shares {shares.map(m => m.name + " " + inr(m.share)).join(" / ")}
          </div>
        )}
      </div>

      {error && <div style={{ color: C.clay, fontSize: 13, marginTop: 12 }}>{error}</div>}

      <div style={{ display: "flex", gap: 10, marginTop: 22 }}>
        <button className="ll-btn-primary" disabled={saving} onClick={submit} type="button">
          {saving ? "Saving..." : initial?.id ? "Save changes" : "Add to ledger"}
        </button>
        {onCancel && (
          <button className="ll-btn-ghost" disabled={saving} onClick={onCancel} type="button">
            Cancel
          </button>
        )}
      </div>
    </div>
  );
});

export { ExpenseForm };
