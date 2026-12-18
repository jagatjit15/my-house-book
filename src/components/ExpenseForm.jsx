import React, { useState } from "react";
import { IndianRupee, Check } from "lucide-react";
import { C, CATEGORIES, toKey, uid, inr } from "../utils";
import { Avatar } from "./UI";

const ExpenseForm = React.memo(({ members, currentMemberId, initial, onSubmit, onCancel }) => {
  const [date, setDate] = useState(initial?.date || toKey(new Date()));
  const [amount, setAmount] = useState(initial ? String(initial.amount) : "");
  const [category, setCategory] = useState(initial?.category || CATEGORIES[0].id);
  const [description, setDescription] = useState(initial?.description || "");
  const [paidBy, setPaidBy] = useState(initial?.paidBy || (members.find(m => m.id === currentMemberId && (m.isContributor ?? true)) ? currentMemberId : null) || members.find(m => m.isContributor ?? true)?.id || "");
  const [splitAmong, setSplitAmong] = useState(initial?.splitAmong || members.map((m) => m.id));
  const [error, setError] = useState("");

  const toggleSplit = (id) => {
    setSplitAmong((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const submit = async () => {
    const amt = parseFloat(amount);
    if (!amt || amt <= 0) return setError("Enter an amount greater than zero.");
    if (!paidBy) return setError("Choose who paid for this.");
    if (splitAmong.length === 0) return setError("Choose at least one person to split this with.");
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
      });
    } catch {
      setError("Expense could not be saved. Check your access and connection.");
      return;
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
              step="1"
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
          {CATEGORIES.map((c) => {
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
          {members.filter(m => (m.isContributor ?? true) || m.id === paidBy).map((m) => {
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
          {members.map((m) => {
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
        {splitAmong.length > 0 && (
          <div style={{ fontSize: 12, color: C.inkSoft, marginTop: 8 }}>
            {inr((parseFloat(amount) || 0) / splitAmong.length)} each across {splitAmong.length} member
            {splitAmong.length !== 1 ? "s" : ""}
          </div>
        )}
      </div>

      {error && <div style={{ color: C.clay, fontSize: 13, marginTop: 12 }}>{error}</div>}

      <div style={{ display: "flex", gap: 10, marginTop: 22 }}>
        <button className="ll-btn-primary" onClick={submit} type="button">
          {initial ? "Save changes" : "Add to ledger"}
        </button>
        {onCancel && (
          <button className="ll-btn-ghost" onClick={onCancel} type="button">
            Cancel
          </button>
        )}
      </div>
    </div>
  );
});

export { ExpenseForm };
