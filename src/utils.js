import {
  ShoppingCart, Zap, Home, Car, HeartPulse, GraduationCap, Film, MoreHorizontal, Coffee, ShoppingBag, Handshake,
  Fish, Drumstick, Carrot, Apple
} from "lucide-react";

export const C = {
  cover: "#FFFFFF",
  coverLight: "#F9FAFB",
  coverLine: "rgba(0,0,0,0.05)",
  page: "#F3F4F6",
  pageAlt: "#E5E7EB",
  card: "#FFFFFF",
  ink: "#111827",
  inkSoft: "#6B7280",
  gold: "#0F766E",
  goldSoft: "#5EEAD4",
  clay: "#E11D48",
  claySoft: "#FDA4AF",
  sage: "#059669",
  sageSoft: "#6EE7B7",
  rule: "rgba(0,0,0,0.08)",
};


export const CATEGORIES = [
  { id: "groceries", label: "Groceries", icon: ShoppingCart, color: "#10B981" },
  { id: "utilities", label: "Utilities", icon: Zap, color: "#06B6D4" },
  { id: "housing", label: "Housing & Rent", icon: Home, color: "#6366F1" },
  { id: "transport", label: "Transport", icon: Car, color: "#3B82F6" },
  { id: "health", label: "Health", icon: HeartPulse, color: "#F43F5E" },
  { id: "education", label: "Education", icon: GraduationCap, color: "#8B5CF6" },
  { id: "entertainment", label: "Entertainment", icon: Film, color: "#F59E0B" },
  { id: "food_beverage", label: "Food & Beverage", icon: Coffee, color: "#F97316" },
  { id: "shopping", label: "Shopping", icon: ShoppingBag, color: "#EC4899" },
  { id: "fish", label: "Fish", icon: Fish, color: "#0EA5E9" },
  { id: "meat", label: "Meat", icon: Drumstick, color: "#DC2626" },
  { id: "vegetables", label: "Vegetables", icon: Carrot, color: "#84CC16" },
  { id: "fruits", label: "Fruits", icon: Apple, color: "#EAB308" },
  { id: "settlement", label: "Settlement", icon: Handshake, color: "#14B8A6" },
  { id: "other", label: "Other", icon: MoreHorizontal, color: "#64748B" },
];

export const catById = (id) => CATEGORIES.find((c) => c.id === id) || CATEGORIES[CATEGORIES.length - 1];

export const MEMBER_COLORS = ["#10B981", "#06B6D4", "#3B82F6", "#6366F1", "#8B5CF6", "#EC4899", "#F43F5E", "#F59E0B"];

export const pad = (n) => n.toString().padStart(2, "0");
export const toKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromKey = (k) => {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d);
};
export const startOfWeek = (d) => {
  const x = new Date(d);
  const day = (x.getDay() + 6) % 7; // Monday = 0
  x.setDate(x.getDate() - day);
  x.setHours(0, 0, 0, 0);
  return x;
};
export const startOfMonth = (d) => new Date(d.getFullYear(), d.getMonth(), 1);
export const endOfMonth = (d) => new Date(d.getFullYear(), d.getMonth() + 1, 0);
export const startOfYear = (d) => new Date(d.getFullYear(), 0, 1);
export const endOfYear = (d) => new Date(d.getFullYear(), 11, 31);
export const addMonths = (d, n) => {
  const x = new Date(d);
  x.setMonth(x.getMonth() + n, 1);
  x.setDate(Math.min(d.getDate(), endOfMonth(x).getDate()));
  return x;
};
export const addYears = (d, n) => addMonths(d, 12 * n);
export const fmtLong = (d) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
export const fmtDayLabel = (d) => d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short" });
export const fmtDayShort = (d) => d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
export const fmtMonthYear = (d) => d.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
export const fmtYear = (d) => d.toLocaleDateString("en-IN", { year: "numeric" });
export const inr = (n) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(
    n || 0
  );
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const inRangeKey = (key, startKey, endKey) => key >= startKey && key <= endKey;

export function expenseSelection(members, selected, payer, initial) {
  const active = members.filter(m => !m.revoked);
  const participants = members.filter(m => !m.revoked || initial?.paidBy === m.id || initial?.splitAmong?.includes(m.id));
  const splitAmong = selected.filter(id => participants.some(m => m.id === id));
  const paidBy = participants.some(m => m.id === payer && (m.isContributor !== false || initial?.paidBy === payer)) ? payer : '';
  // Keep the original allocation when editing historical details.
  const unchanged = initial?.splitAmong?.length === splitAmong.length &&
    splitAmong.every(id => initial.splitAmong.includes(id));
  const contributors = active.filter(m => m.isContributor !== false).map(m => m.id);
  const needsFallback = !contributors.some(id => splitAmong.includes(id));
  const fallbackContributors = unchanged ? initial.fallbackContributors :
    (needsFallback ? contributors : undefined);
  const allocationIds = unchanged ? initial.allocationIds :
    (fallbackContributors ?? splitAmong.filter(id => contributors.includes(id)));
  return { participants, splitAmong, paidBy, fallbackContributors, allocationIds };
}

export function computeStats(expenses, members, startKey, endKey) {
  const allContribIds = new Set();
  const map = Object.create(null);
  
  // O(N) map initialization instead of O(N^2)
  members.forEach(m => {
    if (m.isContributor ?? true) allContribIds.add(m.id);
    map[m.id] = { id: m.id, name: m.name, color: m.color, paid: 0, share: 0, count: 0 };
  });

  expenses.forEach((e) => {
    if (startKey && endKey && !inRangeKey(e.date, startKey, endKey)) return;
    
    const amount = Math.round(e.amount * 100);
    if (!map[e.paidBy] || !Number.isSafeInteger(amount) || amount <= 0) return;
    const split = Array.isArray(e.splitAmong) ? e.splitAmong : [];
    const involved = split.filter(id => allContribIds.has(id));
    const fallback = Array.isArray(e.fallbackContributors)
      ? e.fallbackContributors.filter(id => allContribIds.has(id)) : [...allContribIds];
    // Viewers' shares are covered equally by participating contributors.
    // Preserve new allocations across contributor changes. Legacy records use the old fallback.
    const recorded = e.category === 'settlement' ? split : e.allocationIds ?? e.fallbackContributors;
    const ids = Array.isArray(recorded) ? recorded.filter(id => map[id])
      : involved.length ? involved : fallback;
    const recipients = [...new Set(ids)].sort();
    if (!recipients.length) recipients.push(e.paidBy);
    map[e.paidBy].paid += amount;
    recipients.forEach((id, index) => {
      map[id].share += Math.floor(amount / recipients.length) + Number(index < amount % recipients.length);
      if (split.includes(id)) map[id].count++;
    });
  });

  return Object.values(map).filter(m => allContribIds.has(m.id) || m.paid || m.share).map(m => ({
    ...m, paid: m.paid / 100, share: m.share / 100, balance: (m.paid - m.share) / 100
  }));
}

export function simplifyDebts(stats) {
  const paise = stats.map(s => ({ ...s, balance: Math.round(s.balance * 100) }));
  const creditors = paise
    .filter((s) => s.balance > 0)
    .map((s) => ({ ...s }))
    .sort((a, b) => b.balance - a.balance || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const debtors = paise
    .filter((s) => s.balance < 0)
    .map((s) => ({ ...s, balance: -s.balance }))
    .sort((a, b) => b.balance - a.balance || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const txns = [];
  let i = 0, j = 0;
  while (i < debtors.length && j < creditors.length) {
    const amt = Math.min(debtors[i].balance, creditors[j].balance);
    txns.push({ fromId: debtors[i].id, from: debtors[i].name, fromColor: debtors[i].color, toId: creditors[j].id, to: creditors[j].name, toColor: creditors[j].color, amount: amt / 100 });
    debtors[i].balance -= amt;
    creditors[j].balance -= amt;
    if (debtors[i].balance < 1) i++;
    if (creditors[j].balance < 1) j++;
  }
  return txns;
}
