import React, { useMemo } from "react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend } from "recharts";
import { C, catById, inr } from "../utils";

export function CategoryPie({ expenses }) {
  const data = useMemo(() => {
    const map = {};
    expenses.forEach((e) => {
      map[e.category] = (map[e.category] || 0) + e.amount;
    });
    return Object.entries(map)
      .map(([id, value]) => ({ name: catById(id).label, value, color: catById(id).color }))
      .sort((a, b) => b.value - a.value);
  }, [expenses]);

  if (data.length === 0) return null;

  return (
    <div className="ll-card" style={{ padding: "18px 12px 6px" }}>
      <div style={{ fontSize: 12.5, fontWeight: 600, color: C.inkSoft, textTransform: "uppercase", letterSpacing: "0.06em", padding: "0 12px 4px" }}>
        By category
      </div>
      <ResponsiveContainer width="100%" height={230}>
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius={50} outerRadius={82} paddingAngle={2}>
            {data.map((d, i) => (
              <Cell key={i} fill={d.color} stroke={C.card} strokeWidth={2} />
            ))}
          </Pie>
          <Tooltip formatter={(v) => inr(v)} contentStyle={{ fontFamily: "Inter", fontSize: 12, borderRadius: 6, border: `1px solid ${C.rule}` }} />
          <Legend
            iconType="circle"
            iconSize={8}
            formatter={(v) => <span style={{ fontSize: 12, color: C.ink }}>{v}</span>}
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

export function PersonBarChart({ stats }) {
  const data = stats.map((s) => ({ name: s.name, Paid: Math.round(s.paid), Share: Math.round(s.share), color: s.color }));
  if (data.length === 0) return null;
  return (
    <div className="ll-card" style={{ padding: "18px 12px 6px" }}>
      <div style={{ fontSize: 12.5, fontWeight: 600, color: C.inkSoft, textTransform: "uppercase", letterSpacing: "0.06em", padding: "0 12px 8px" }}>
        Paid vs. share owed
      </div>
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={data} margin={{ left: 0, right: 12, top: 4, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={C.rule} vertical={false} />
          <XAxis dataKey="name" tick={{ fontSize: 12, fill: C.inkSoft, fontFamily: "Inter" }} axisLine={{ stroke: C.rule }} tickLine={false} />
          <YAxis tick={{ fontSize: 11, fill: C.inkSoft, fontFamily: "IBM Plex Mono" }} axisLine={false} tickLine={false} width={54} />
          <Tooltip formatter={(v) => inr(v)} contentStyle={{ fontFamily: "Inter", fontSize: 12, borderRadius: 6, border: `1px solid ${C.rule}` }} />
          <Legend formatter={(v) => <span style={{ fontSize: 12, color: C.ink }}>{v}</span>} />
          <Bar dataKey="Paid" fill={C.sage} radius={[3, 3, 0, 0]} />
          <Bar dataKey="Share" fill={C.gold} radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function TrendChart({ months, title = "Monthly trend" }) {
  if (months.length === 0) return null;
  return (
    <div className="ll-card" style={{ padding: "18px 12px 6px" }}>
      <div style={{ fontSize: 12.5, fontWeight: 600, color: C.inkSoft, textTransform: "uppercase", letterSpacing: "0.06em", padding: "0 12px 8px" }}>
        {title}
      </div>
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={months} margin={{ left: 0, right: 12, top: 4, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={C.rule} vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 11.5, fill: C.inkSoft, fontFamily: "Inter" }} axisLine={{ stroke: C.rule }} tickLine={false} />
          <YAxis tick={{ fontSize: 11, fill: C.inkSoft, fontFamily: "IBM Plex Mono" }} axisLine={false} tickLine={false} width={54} />
          <Tooltip formatter={(v) => inr(v)} contentStyle={{ fontFamily: "Inter", fontSize: 12, borderRadius: 6, border: `1px solid ${C.rule}` }} />
          <Bar dataKey="total" fill={C.clay} radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
