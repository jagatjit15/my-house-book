import React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { C, catById } from "../utils";

export function Avatar({ member, size = 26 }) {
  if (!member) return null;
  const initial = member.name.trim().charAt(0).toUpperCase();
  return (
    <div
      style={{
        width: size, height: size, borderRadius: "50%", background: member.color,
        color: "#fff", display: "flex", alignItems: "center", justifyContent: "center",
        fontFamily: "'Inter'", fontWeight: 600, fontSize: size * 0.42, flexShrink: 0,
      }}
      title={member.name}
    >
      {initial}
    </div>
  );
}

export function CategoryTag({ id }) {
  const cat = catById(id);
  const Icon = cat.icon;
  return (
    <span
      style={{
        display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5,
        padding: "4px 9px", borderRadius: 20, background: cat.color + "1c",
        color: cat.color, fontWeight: 600, whiteSpace: "nowrap",
      }}
    >
      <Icon size={13} />
      {cat.label}
    </span>
  );
}

export function StatCard({ label, value, sub, tone }) {
  const color = tone === "clay" ? C.clay : tone === "sage" ? C.sage : C.ink;
  return (
    <div className="ll-card" style={{ padding: "18px 20px", flex: 1, minWidth: 150 }}>
      <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: "0.08em", color: C.inkSoft, fontWeight: 600 }}>
        {label}
      </div>
      <div style={{ fontFamily: "'IBM Plex Mono'", fontSize: 24, fontWeight: 600, color, marginTop: 8, fontVariantNumeric: "tabular-nums" }}>
        {value}
      </div>
      {sub && <div style={{ fontSize: 12, color: C.inkSoft, marginTop: 4 }}>{sub}</div>}
    </div>
  );
}

export function RangeNav({ label, onPrev, onNext, onToday, todayLabel = "Today" }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
      <button className="ll-icon-btn" onClick={onPrev} aria-label="Previous">
        <ChevronLeft size={17} />
      </button>
      <div style={{ fontFamily: "'Source Serif 4'", fontSize: 19, color: C.ink, minWidth: 210, textAlign: "center" }}>
        {label}
      </div>
      <button className="ll-icon-btn" onClick={onNext} aria-label="Next">
        <ChevronRight size={17} />
      </button>
      {onToday && (
        <button className="ll-btn-ghost" onClick={onToday} style={{ marginLeft: 6 }}>
          {todayLabel}
        </button>
      )}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, body, actionLabel, onAction }) {
  return (
    <div className="ll-card" style={{ padding: "44px 24px", textAlign: "center" }}>
      <div
        style={{
          width: 48, height: 48, borderRadius: "50%", background: C.goldSoft + "55",
          display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 14px",
        }}
      >
        <Icon size={22} color={C.gold} />
      </div>
      <div style={{ fontFamily: "'Source Serif 4'", fontSize: 18, color: C.ink }}>{title}</div>
      <div style={{ fontSize: 13.5, color: C.inkSoft, marginTop: 6, maxWidth: 380, marginLeft: "auto", marginRight: "auto" }}>
        {body}
      </div>
      {actionLabel && (
        <button className="ll-btn-primary" onClick={onAction} style={{ marginTop: 18 }}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function SectionHeader({ title, sub, right }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 18, gap: 12, flexWrap: "wrap" }}>
      <div>
        <h2 style={{ fontFamily: "'Source Serif 4'", fontSize: 22, color: C.ink, margin: 0 }}>{title}</h2>
        {sub && <div style={{ fontSize: 13, color: C.inkSoft, marginTop: 4 }}>{sub}</div>}
      </div>
      {right}
    </div>
  );
}
