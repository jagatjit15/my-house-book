import React from "react";
import { Trash2 } from "lucide-react";
import { C, catById, inr, fmtDayShort, fromKey } from "../utils";

const ExpenseRow = React.memo(({ e, members, currentMemberId, onEdit, onDelete, onReverse, reversed, reversePending }) => {
  const paidBy = members.find((m) => m.id === e.paidBy);
  const cat = catById(e.category);
  const Icon = cat.icon;
  const actor = members.find(m => m.id === currentMemberId);
  const canEdit = e.category !== "settlement" && (actor?.isAdmin || (actor?.isContributor && (e.addedBy || e.paidBy) === currentMemberId));

  return (
    <div className="ll-expense-row" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px", background: C.card, borderRadius: 12, border: `1px solid ${C.rule}`, cursor: canEdit ? "pointer" : "default", transition: "all 0.2s" }} onClick={() => canEdit && onEdit(e)}>
      {e.unreadable && <span role="alert">Description unavailable</span>}
      {/* 1. Transaction Column */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, flex: 1, minWidth: 0 }}>
        <div style={{ background: cat.color || C.gold, width: 36, height: 36, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center" }}>
          {Icon && <Icon size={18} color="#fff" />}
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: C.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {e.description || cat.label}
          </div>
          <div style={{ fontSize: 11, color: C.inkSoft, marginTop: 2 }}>
            {fmtDayShort(fromKey(e.date))}
          </div>
        </div>
      </div>

      {/* 2. Paid By Column */}
      <div style={{ width: 60, display: "flex", justifyContent: "center" }}>
        {paidBy ? (
          <div style={{ width: 24, height: 24, borderRadius: "50%", background: paidBy.color || C.gold, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700, color: "#fff" }}>
            {paidBy.name.charAt(0).toUpperCase()}
          </div>
        ) : (
          <div style={{ width: 24, height: 24, borderRadius: "50%", background: C.rule }} />
        )}
      </div>

      {/* 3. Amount Column & Actions */}
      <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 8, minWidth: 100, flexWrap: "wrap" }}>
        <div style={{ background: "rgba(16, 185, 129, 0.1)", color: "#10B981", fontSize: 10, fontWeight: 700, padding: "2px 6px", borderRadius: 12, display: "flex", alignItems: "center", gap: 4 }}>
          Paid
          {paidBy && (
            <span style={{ background: paidBy.color || C.gold, color: "#fff", width: 14, height: 14, borderRadius: "50%", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 8 }}>
              {paidBy.name.charAt(0).toUpperCase()}
            </span>
          )}
        </div>
        <div style={{ fontSize: 14, fontWeight: 700, color: C.ink }}>
          {inr(e.amount)}
        </div>
        {e.category === 'settlement' && !e.reversalOf && (reversed ? <span>Reversed</span> :
          e.splitAmong?.[0] === currentMemberId && (actor?.isAdmin || actor?.isContributor)
            && paidBy?.authUid && !paidBy.revoked && (paidBy.isAdmin || paidBy.isContributor)
            && <button type="button" disabled={reversePending} onClick={() => onReverse(e)}>Request reversal</button>)}
        {canEdit && (
          <button type="button" aria-label="Delete expense" onClick={(ev) => { ev.stopPropagation(); onDelete(e.id); }} style={{ padding: 8, border: 0, background: "transparent", cursor: "pointer", color: C.clay, display: "flex", alignItems: "center", marginLeft: 4 }}>
            <Trash2 size={16} />
          </button>
        )}
      </div>
    </div>
  );
});

export { ExpenseRow };
