import React from "react";
import { C, catById, inr } from "../utils";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip as RechartsTooltip } from "recharts";

export default function SpendingChart({ sectors }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <PieChart>
        <Pie
          data={sectors}
          cx="50%"
          cy="50%"
          innerRadius={60}
          outerRadius={80}
          paddingAngle={3}
          dataKey="amount"
          stroke="none"
          label={({ index, percent }) => {
            const cat = catById(sectors[index].id);
            if (percent < 0.05) return null;
            return `${cat.label} ${(percent * 100).toFixed(0)}%`;
          }}
          labelLine={{ stroke: C.inkSoft, strokeWidth: 1, strokeOpacity: 0.5 }}
        >
          {sectors.map((entry, index) => {
            const cat = catById(entry.id);
            return <Cell key={`cell-${index}`} fill={cat.color || C.gold} />;
          })}
        </Pie>
        <RechartsTooltip
          formatter={(value, name, props) => {
            const cat = catById(props.payload.id);
            return [inr(value), cat.label];
          }}
          contentStyle={{ borderRadius: 8, border: `none`, boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}
        />
      </PieChart>
    </ResponsiveContainer>
  );
}
