import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  BookOpen, Plus, Calendar, CalendarRange, Users, Wallet, ArrowRightLeft, UserPlus, LayoutGrid, PlusCircle, BarChart3, TrendingUp, TrendingDown, Activity, MoreHorizontal, FileText, ArrowLeft, Bell
} from "lucide-react";
import { collection, onSnapshot, doc, setDoc, deleteDoc, updateDoc, writeBatch } from "firebase/firestore";
import { db } from "./firebase";
import {
  C, FONTS_CSS, catById, toKey,
  startOfMonth, endOfMonth, startOfYear, endOfYear, addMonths, addYears, fmtDayLabel,
  fmtMonthYear, fmtYear, inr, inRangeKey, computeStats, simplifyDebts, uid
} from "./utils";
import { EmptyState } from "./components/UI";
import { ExpenseRow } from "./components/ExpenseRow";
import { ExpenseForm } from "./components/ExpenseForm";
import { MembersTab } from "./components/MembersTab";
import { LedgerTools, UpiPayment } from "./components/LedgerTools";
import { JoinTab } from "./components/JoinTab";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip as RechartsTooltip } from "recharts";

export default function HouseholdLedger({ householdId, currentMemberId, onLogin, onLogout }) {
  const [loaded, setLoaded] = useState(false);
  const [members, setMembers] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [settlementRequests, setSettlementRequests] = useState([]);
  const [tab, setTab] = useState(householdId ? "dashboard" : "join");

  // Expenses tab state (now only used for Add/List, history is separate)
  const [editingExpense, setEditingExpense] = useState(null);

  // Settlement state
  const [activeSettlementTx, setActiveSettlementTx] = useState(null);
  const [settleMethod, setSettleMethod] = useState("PhonePe");

  // History tab state
  const [historyMode, setHistoryMode] = useState("yearly"); // "monthly" or "yearly"
  const [historyAnchor, setHistoryAnchor] = useState(new Date());
  const [perHeadMode, setPerHeadMode] = useState("contributors");

  // Calendar tab state
  const [calAnchor, setCalAnchor] = useState(new Date());
  const [calSelectedDate, setCalSelectedDate] = useState(null);

  // load from Firebase
  useEffect(() => {
    if (!householdId) {
      setLoaded(true);
      return;
    }
    const unsubMembers = onSnapshot(collection(db, "households", householdId, "members"), (snapshot) => {
      const data = snapshot.docs.map(d => d.data());
      setMembers(data);

      const me = data.find(m => m.id === currentMemberId);
      if (me) {
        try {
          const profiles = JSON.parse(localStorage.getItem("ll_profiles_" + me.uid) || "{}");
          profiles[`${householdId}-${currentMemberId}`] = {
            householdId,
            memberId: currentMemberId,
            name: me.name,
            color: me.color,
            lastLogin: Date.now()
          };
          localStorage.setItem("ll_profiles_" + me.uid, JSON.stringify(profiles));
        } catch (error) {
          console.error("Failed to save profile:", error);
        }
      }

      setLoaded(true);
    });
    const unsubExpenses = onSnapshot(collection(db, "households", householdId, "expenses"), (snapshot) => {
      const data = snapshot.docs.map(d => d.data());
      setExpenses(data);
    });
    const unsubRequests = onSnapshot(collection(db, "households", householdId, "settlementRequests"), (snapshot) => {
      const data = snapshot.docs.map(d => d.data());
      setSettlementRequests(data);
    });

    return () => {
      unsubMembers();
      unsubExpenses();
      unsubRequests();
    };
  }, [householdId, currentMemberId]);

  const addMember = useCallback(async (m) => await setDoc(doc(db, "households", householdId, "members", m.id), m), [householdId]);
  const removeMember = useCallback(async (id) => await deleteDoc(doc(db, "households", householdId, "members", id)), [householdId]);
  const toggleContributor = useCallback(async (id) => {
    const m = members.find((x) => x.id === id);
    if (m) {
      await updateDoc(doc(db, "households", householdId, "members", id), {
        isContributor: !(m.isContributor ?? true)
      }).catch(err => console.error("Failed to update contributor:", err));
    }
  }, [householdId, members]);

  const upsertExpense = useCallback(async (data) => {
    const payload = { ...data, addedBy: data.addedBy || currentMemberId };
    await setDoc(doc(db, "households", householdId, "expenses", data.id), payload);
    if (editingExpense) {
      setEditingExpense(null);
    }
    setTab("dashboard");
  }, [householdId, currentMemberId, editingExpense]);

  const deleteExpense = useCallback(async (id) => await deleteDoc(doc(db, "households", householdId, "expenses", id)), [householdId]);
  
  const startEdit = useCallback((e) => {
    setEditingExpense(e);
    setTab("expenses");
  }, []);

  const sendSettlementRequest = useCallback(async () => {
    if (!activeSettlementTx) return;
    const reqId = uid();
    await setDoc(doc(db, "households", householdId, "settlementRequests", reqId), {
      id: reqId,
      fromId: currentMemberId,
      toId: activeSettlementTx.toId,
      amount: activeSettlementTx.amount,
      method: settleMethod,
      status: "pending",
      timestamp: Date.now()
    });
    setActiveSettlementTx(null);
  }, [householdId, currentMemberId, activeSettlementTx, settleMethod]);

  const handleSettlementAction = useCallback(async (req, action) => {
    const batch = writeBatch(db);
    if (action === "accept") {
      const expId = req.id;
      batch.set(doc(db, "households", householdId, "expenses", expId), {
        id: expId,
        amount: req.amount,
        paidBy: req.fromId,
        splitAmong: [req.toId],
        category: "settlement",
        description: `Settlement via ${req.method}`,
        date: toKey(new Date()),
        addedBy: currentMemberId
      });
    }
    batch.delete(doc(db, "households", householdId, "settlementRequests", req.id));
    await batch.commit().catch(() => alert("Could not process request. Check if already handled."));
  }, [householdId, currentMemberId]);

  const sortedExpenses = useMemo(() => [...expenses].sort((a, b) => (a.date < b.date ? 1 : -1)), [expenses]);

  // Dashboard calculations memoized
  const { totalThisMonth, myShareThisMonth } = useMemo(() => {
    const sKey = toKey(startOfMonth(new Date()));
    const eKey = toKey(endOfMonth(new Date()));
    const nonSettlement = expenses.filter(e => e.category !== "settlement");
    
    const total = nonSettlement.filter(e => inRangeKey(e.date, sKey, eKey)).reduce((sum, e) => sum + e.amount, 0);
    const share = members.length > 0 
      ? computeStats(nonSettlement, members, sKey, eKey).find(s => s.id === currentMemberId)?.share || 0 
      : 0;
      
    return { totalThisMonth: total, myShareThisMonth: share };
  }, [expenses, members, currentMemberId]);

  // Current Month Analysis
  const currentMonthStats = useMemo(() => {
    const startKey = toKey(startOfMonth(new Date()));
    const endKey = toKey(endOfMonth(new Date()));

    const periodExpenses = sortedExpenses.filter(e => e.category !== "settlement" && inRangeKey(e.date, startKey, endKey));
    
    // Group by category
    const byCategory = {};
    periodExpenses.forEach(e => {
      if (!byCategory[e.category]) byCategory[e.category] = { amount: 0 };
      byCategory[e.category].amount += e.amount;
    });

    // Top categories overall
    const topCategories = Object.keys(byCategory).map(cat => ({
      category: cat,
      amount: byCategory[cat].amount
    })).sort((a, b) => b.amount - a.amount).slice(0, 5);

    const maxTopAmount = topCategories.length > 0 ? topCategories[0].amount : 1;

    return {
      topCategories,
      maxTopAmount,
    };
  }, [sortedExpenses]);

  // History calculations
  const historyStats = useMemo(() => {
    const isYearly = historyMode === "yearly";
    const currStart = isYearly ? startOfYear(historyAnchor) : startOfMonth(historyAnchor);
    const currEnd = isYearly ? endOfYear(historyAnchor) : endOfMonth(historyAnchor);
    const prevStart = isYearly ? startOfYear(addYears(historyAnchor, -1)) : startOfMonth(addMonths(historyAnchor, -1));
    const prevEnd = isYearly ? endOfYear(addYears(historyAnchor, -1)) : endOfMonth(addMonths(historyAnchor, -1));

    const currKeyStart = toKey(currStart);
    const currKeyEnd = toKey(currEnd);
    const prevKeyStart = toKey(prevStart);
    const prevKeyEnd = toKey(prevEnd);

    const currExpenses = sortedExpenses.filter(e => e.category !== "settlement" && inRangeKey(e.date, currKeyStart, currKeyEnd));
    const prevExpenses = sortedExpenses.filter(e => e.category !== "settlement" && inRangeKey(e.date, prevKeyStart, prevKeyEnd));

    const currTotal = currExpenses.reduce((sum, e) => sum + e.amount, 0);
    const prevTotal = prevExpenses.reduce((sum, e) => sum + e.amount, 0);

    const percentChange = prevTotal === 0 ? (currTotal > 0 ? 100 : 0) : ((currTotal - prevTotal) / prevTotal) * 100;

    // Avg calculations
    const today = new Date();
    let avgTitle = isYearly ? "Avg Monthly" : "Avg Daily";
    let avgValue = 0;

    if (isYearly) {
      // if we are in the current year, average by elapsed months (including current partial month)
      let months = 12;
      if (currStart.getFullYear() === today.getFullYear()) {
        months = today.getMonth() + 1;
      }
      avgValue = currTotal / months;
    } else {
      // if we are in the current month, average by elapsed days
      let days = new Date(currStart.getFullYear(), currStart.getMonth() + 1, 0).getDate();
      if (currStart.getMonth() === today.getMonth() && currStart.getFullYear() === today.getFullYear()) {
        days = today.getDate();
      }
      avgValue = currTotal / days;
    }

    // Dominant Sectors (Categories)
    const cats = {};
    currExpenses.forEach(e => {
      cats[e.category] = (cats[e.category] || 0) + e.amount;
    });
    const sectors = Object.entries(cats)
      .map(([id, amt]) => ({ id, amount: amt, pct: (amt / currTotal) * 100 }))
      .sort((a, b) => b.amount - a.amount);

    // Entity Contributions (Members)
    const mems = {};
    currExpenses.forEach(e => {
      mems[e.paidBy] = (mems[e.paidBy] || 0) + e.amount;
    });
    const entities = Object.entries(mems)
      .map(([id, amt]) => {
        const m = members.find(x => x.id === id);
        return {
          id,
          name: m ? m.name : "Unknown",
          color: m ? m.color : C.inkSoft,
          amount: amt,
          pct: (amt / currTotal) * 100
        };
      })
      .sort((a, b) => b.amount - a.amount);

    // Annual/Monthly Velocity Chart Data
    let velocityData = [];
    if (isYearly) {
      const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const monthlyBuckets = new Array(12).fill(0);
      currExpenses.forEach(e => {
        const m = parseInt(e.date.split("-")[1], 10) - 1;
        monthlyBuckets[m] += e.amount;
      });
      velocityData = months.map((label, i) => ({ label, value: monthlyBuckets[i] }));
    } else {
      // For monthly, let's group by week
      let w1 = 0, w2 = 0, w3 = 0, w4 = 0, w5 = 0;
      currExpenses.forEach(e => {
        const d = parseInt(e.date.split("-")[2], 10);
        if (d <= 7) w1 += e.amount;
        else if (d <= 14) w2 += e.amount;
        else if (d <= 21) w3 += e.amount;
        else if (d <= 28) w4 += e.amount;
        else w5 += e.amount;
      });
      velocityData = [
        { label: "W1", value: w1 },
        { label: "W2", value: w2 },
        { label: "W3", value: w3 },
        { label: "W4", value: w4 },
        { label: "W5", value: w5 }
      ];
      if (w5 === 0) velocityData.pop(); // remove week 5 if empty
    }
    const maxVelocity = Math.max(...velocityData.map(d => d.value), 1);

    // Settlements
    const periodStats = computeStats(sortedExpenses, members);
    const settlements = simplifyDebts(periodStats);

    return {
      currTotal, prevTotal, percentChange, avgTitle, avgValue, sectors, entities, velocityData, maxVelocity,
      title: isYearly ? fmtYear(currStart) : fmtMonthYear(currStart),
      settlements
    };
  }, [historyMode, historyAnchor, sortedExpenses, members]);

  // Calendar computations
  const calDays = useMemo(() => {
    const sMonth = startOfMonth(calAnchor);
    const eMonth = endOfMonth(calAnchor);
    const startDayOfWeek = sMonth.getDay(); // 0 is Sunday
    const days = [];

    // Add padded previous month days
    for (let i = startDayOfWeek; i > 0; i--) {
      const d = new Date(sMonth);
      d.setDate(d.getDate() - i);
      days.push({ date: d, key: toKey(d), inMonth: false });
    }

    // Add current month days
    for (let i = 1; i <= eMonth.getDate(); i++) {
      const d = new Date(sMonth.getFullYear(), sMonth.getMonth(), i);
      days.push({ date: d, key: toKey(d), inMonth: true });
    }

    // Add padded next month days
    for (let i = 1; days.length % 7 !== 0; i++) {
      const d = new Date(eMonth);
      d.setDate(d.getDate() + i);
      days.push({ date: d, key: toKey(d), inMonth: false });
    }

    return days;
  }, [calAnchor]);

  const calFilteredExpenses = useMemo(() => {
    if (calSelectedDate) {
      const key = toKey(calSelectedDate);
      return sortedExpenses.filter(e => e.date === key);
    } else {
      const sMonth = toKey(startOfMonth(calAnchor));
      const eMonth = toKey(endOfMonth(calAnchor));
      return sortedExpenses.filter(e => inRangeKey(e.date, sMonth, eMonth));
    }
  }, [calSelectedDate, calAnchor, sortedExpenses]);

  // To quickly check if a day has expenses or settlements
  const calExpenseMap = useMemo(() => {
    const map = {};
    const sMonth = toKey(startOfMonth(calAnchor));
    const eMonth = toKey(endOfMonth(calAnchor));
    const currExpenses = sortedExpenses.filter(e => inRangeKey(e.date, sMonth, eMonth));

    currExpenses.forEach(e => {
      if (!map[e.date]) {
        map[e.date] = { amount: 0, hasSettlement: false };
      }
      if (e.category === "settlement") {
        map[e.date].hasSettlement = true;
      } else {
        map[e.date].amount += e.amount;
      }
    });
    return map;
  }, [calAnchor, sortedExpenses]);

  const NAV = [
    { id: "dashboard", label: "Dashboard", icon: LayoutGrid },
    { id: "expenses", label: "Expenses", icon: PlusCircle },
    { id: "calendar", label: "Calendar", icon: CalendarRange },
    { id: "history", label: "History", icon: BarChart3 },
    { id: "join", label: "Join", icon: UserPlus },
  ];

  const needsMembers = members.length === 0;
  const currentUser = members.find(m => m.id === currentMemberId);

  return (
    <div className="ll-shell">
      <style>{`
        ${FONTS_CSS}
        * { box-sizing: border-box; }
        body, html { margin: 0; padding: 0; height: 100%; background: ${C.page}; }
        .ll-shell { display:flex; flex-direction:column; min-height:100vh; font-family:'Inter',sans-serif; background:${C.page}; color:${C.ink}; padding-bottom: 70px; }
        .ll-top-header { display:flex; align-items:center; justify-content:space-between; padding:16px 20px; background:${C.cover}; }
        .ll-brand { display:flex; align-items:center; gap:10px; }
        .ll-brand h1 { font-family:'Outfit'; font-size:18px; font-weight:700; color:${C.ink}; margin:0; }
        .ll-main { flex:1; min-width:0; overflow-y:auto; padding: 20px 16px; }
        
        .ll-bottom-nav { position:fixed; bottom:0; left:0; right:0; height:70px; background:${C.cover}; display:flex; justify-content:space-around; align-items:center; border-top: 1px solid ${C.coverLine}; z-index: 1000; border-top-left-radius: 16px; border-top-right-radius: 16px; }
        .ll-nav-btn { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:4px; background:transparent; border:none; color:${C.inkSoft}; font-size:11px; font-weight: 500; cursor:pointer; width: 60px; height: 60px; border-radius: 12px; transition: all 0.2s; }
        .ll-nav-btn.active { color:${C.gold}; background: ${C.gold}20; }
        
        .ll-cover-panel { border-radius:12px; padding:24px; background:${C.card}; margin-bottom:20px; box-shadow: 0 8px 24px rgba(0,0,0,0.06); border: 1px solid ${C.rule}; }
        .ll-card { background:${C.card}; border:1px solid ${C.rule}; border-radius:12px; margin-bottom: 16px; overflow: hidden; }
        .ll-row { display:flex; align-items:center; gap:12px; padding:16px; border-bottom:1px solid ${C.rule}; }
        .ll-row:last-child { border-bottom:none; }
        .ll-label { display:block; font-size:12px; font-weight:500; color:${C.inkSoft}; margin-bottom:8px; }
        .ll-input { width:100%; border:1px solid ${C.rule}; background:${C.page}; border-radius:8px; padding:12px 14px; font-size:15px; font-family:'Inter'; color:${C.ink}; outline: none; transition: border-color 0.2s; }
        .ll-input:focus { border-color:${C.gold}; }
        
        .ll-btn-primary { background:${C.gold}; color:#fff; border:none; padding:14px 20px; border-radius:8px; font-size:14px; font-weight:600; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; width: 100%; font-family:'Inter'; transition: opacity 0.2s; }
        .ll-btn-primary:hover { opacity: 0.9; }
        .ll-btn-ghost { background:transparent; color:${C.gold}; border:1px solid ${C.gold}; padding:10px 16px; border-radius:8px; font-size:13px; font-weight:600; cursor:pointer; font-family:'Inter'; }
        
        .ll-chip { display:inline-flex; align-items:center; gap:6px; border:1px solid ${C.rule}; background:${C.card}; border-radius:24px; padding:8px 14px; font-size:13px; font-weight:500; cursor:pointer; font-family:'Inter'; color:${C.ink}; transition: all 0.2s; }
        .ll-chip.active { background:${C.gold}; border-color:${C.gold}; color:#fff; }
        
        .ll-mono { font-family:'IBM Plex Mono'; }
        .ll-text-red { color: ${C.clay}; }
        .ll-text-green { color: ${C.sage}; }
        .ll-text-blue { color: ${C.gold}; }
        
        .ll-progress-bg { height: 4px; background: rgba(0,0,0,0.1); border-radius: 2px; overflow: hidden; margin-top: 12px; }
        .ll-progress-bar { height: 100%; background: ${C.gold}; border-radius: 2px; }

        .ll-seg-control { display:flex; background:${C.card}; border:1px solid ${C.rule}; border-radius:12px; padding:4px; margin-bottom:20px; }
        .ll-seg-btn { flex:1; padding:10px; text-align:center; border-radius:8px; font-size:14px; font-weight:600; cursor:pointer; border:none; background:transparent; color:${C.inkSoft}; transition:all 0.2s; }
        .ll-seg-btn.active { background:rgba(0,0,0,0.06); color:${C.ink}; }
        
        .ll-stat-box { background: rgba(0,0,0,0.03); border: 1px solid rgba(0,0,0,0.05); padding: 12px 16px; border-radius: 12px; text-align: center; }

        .ll-cal-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 8px; background: ${C.card}; border: none; margin: 0 auto 24px; max-width: 380px; }
        .ll-cal-day-header { text-align: center; font-size: 13px; font-weight: 500; color: ${C.inkSoft}; padding: 8px 0; }
        .ll-cal-cell { background: #F3F4F6; border-radius: 8px; aspect-ratio: 1; max-height: 52px; display: flex; flex-direction: column; align-items: center; justify-content: center; cursor: pointer; transition: all 0.2s; position: relative; }
        .ll-cal-cell:hover { background: #E5E7EB; }
        .ll-cal-cell.out { opacity: 0; pointer-events: none; }
        .ll-cal-cell.active { background: ${C.sage}; border-radius: 50%; border: none; }
      `}</style>

      <div className="ll-top-header" style={{ justifyContent: "center", position: "relative" }}>
        <h1 style={{ fontFamily: "'Outfit'", fontSize: 18, fontWeight: 700, color: C.ink, margin: 0 }}>MyHouseBook</h1>
        <div style={{ position: "absolute", right: 20, display: "flex", alignItems: "center", gap: 12 }}>
          <Bell size={20} color={C.ink} />
          {currentUser && (
            <div style={{ width: 28, height: 28, borderRadius: "50%", background: currentUser.color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700, color: "#fff", border: `2px solid ${C.card}` }}>
              {currentUser.name.charAt(0).toUpperCase()}
            </div>
          )}
        </div>
      </div>

      <main className="ll-main">
        {!loaded ? (
          <div style={{ padding: 40, color: C.inkSoft, textAlign: "center" }}>Loading...</div>
        ) : (
          <>
            {/* Incoming Settlement Requests Banner */}
            {settlementRequests.filter(r => r.toId === currentMemberId && r.status === "pending").map(req => {
              const sender = members.find(m => m.id === req.fromId);
              return (
                <div key={req.id} className="ll-card" style={{ padding: 16, borderLeft: `4px solid ${C.gold}`, marginBottom: 20 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 12 }}>
                    {sender ? sender.name : "Someone"} paid you {inr(req.amount)} through {req.method}.
                  </div>
                  <div style={{ display: "flex", gap: 12 }}>
                    <button className="ll-btn-primary" style={{ padding: "8px 16px", flex: 1, fontSize: 13 }} onClick={() => handleSettlementAction(req, "accept")}>Accept</button>
                    <button style={{ padding: "8px 16px", flex: 1, fontSize: 13, background: "transparent", border: `1px solid ${C.rule}`, borderRadius: 8, cursor: "pointer", fontWeight: 600 }} onClick={() => handleSettlementAction(req, "reject")}>Reject</button>
                  </div>
                </div>
              );
            })}

            {/* Outgoing Settlement Modal */}
            {activeSettlementTx && (
              <div style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: 0, background: "rgba(0,0,0,0.5)", zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
                <div className="ll-card" style={{ width: "100%", maxWidth: 400, padding: 24, margin: 0 }}>
                  <h3 style={{ margin: "0 0 16px", fontFamily: "'Outfit'" }}>Settle with {activeSettlementTx.to}</h3>
                  <div style={{ fontSize: 14, color: C.inkSoft, marginBottom: 20 }}>
                    You are about to settle your debt of <strong style={{ color: C.ink }}>{inr(activeSettlementTx.amount)}</strong>.
                  </div>
                  <div style={{ marginBottom: 20 }}>
                    <label className="ll-label">Payment Method</label>
                    <select className="ll-input" value={settleMethod} onChange={e => setSettleMethod(e.target.value)}>
                      <option value="PhonePe">PhonePe</option>
                      <option value="GPay">GPay</option>
                      <option value="Paytm">Paytm</option>
                      <option value="Bank Transfer">Bank Transfer</option>
                      <option value="Cash">Cash</option>
                    </select>
                    {["PhonePe","GPay","Paytm"].includes(settleMethod) && <UpiPayment tx={activeSettlementTx}/>}
                  </div>
                  <div style={{ display: "flex", gap: 12 }}>
                    <button className="ll-btn-primary" style={{ flex: 1 }} onClick={() => sendSettlementRequest().catch(e => alert(e.message))}>Send Request</button>
                    <button style={{ padding: "14px 20px", flex: 1, background: "transparent", border: `1px solid ${C.rule}`, borderRadius: 8, cursor: "pointer", fontWeight: 600 }} onClick={() => setActiveSettlementTx(null)}>Cancel</button>
                  </div>
                </div>
              </div>
            )}

            {/* DASHBOARD */}
            {tab === "dashboard" && (
              <div>
                {householdId && <LedgerTools house={householdId} user={currentUser} members={members} expenses={sortedExpenses} spent={totalThisMonth}/>}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 20 }}>
                  <div>
                    <h2 style={{ fontSize: 24, margin: "0 0 4px", fontWeight: 700, fontFamily: "'Outfit'" }}>Overview</h2>
                    <div style={{ color: C.inkSoft, fontSize: 14 }}>{fmtMonthYear(new Date())}</div>
                  </div>
                  <button className="ll-btn-primary" style={{ width: "auto", padding: "8px 16px", borderRadius: 24, fontSize: 13 }} onClick={() => { setEditingExpense(null); setTab("expenses"); }}>
                    Add Expense
                  </button>
                </div>

                {needsMembers ? (
                  <EmptyState icon={Users} title="Start by adding your family" body="The ledger needs to know who's in the household before you can log an expense." actionLabel="Go to Join" onAction={() => setTab("join")} />
                ) : (
                  <>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 20 }}>
                      <div className="ll-cover-panel" style={{ padding: 16, marginBottom: 0, boxShadow: "0 8px 24px rgba(6, 182, 212, 0.15)", borderRadius: 16, border: "none" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
                          <div style={{ fontSize: 12, color: C.ink, fontWeight: 500 }}>Total Monthly Spending</div>
                          <div style={{ background: "rgba(6, 182, 212, 0.1)", padding: 6, borderRadius: 8 }}><Wallet size={16} color="#06B6D4" /></div>
                        </div>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
                          <div style={{ fontSize: 24, fontWeight: 700, color: C.ink, fontFamily: "'Outfit'" }}>
                            {inr(totalThisMonth)}
                          </div>
                          <div style={{ background: "rgba(6, 182, 212, 0.2)", width: 24, height: 24, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center", color: "#06B6D4", cursor: "pointer" }}>
                            <Plus size={14} />
                          </div>
                        </div>
                      </div>

                      <div className="ll-cover-panel" style={{ padding: 16, marginBottom: 0, boxShadow: "0 8px 24px rgba(16, 185, 129, 0.15)", borderRadius: 16, border: "none" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
                          <div style={{ fontSize: 12, color: C.ink, fontWeight: 500 }}>Your Share</div>
                          <div style={{ background: "rgba(16, 185, 129, 0.1)", padding: 6, borderRadius: 8 }}><Users size={16} color="#10B981" /></div>
                        </div>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
                          <div style={{ fontSize: 24, fontWeight: 700, color: C.ink, fontFamily: "'Outfit'" }}>
                            {inr(myShareThisMonth)}
                          </div>
                          <div style={{ background: "rgba(16, 185, 129, 0.2)", width: 24, height: 24, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center", color: "#10B981", cursor: "pointer" }}>
                            <Plus size={14} />
                          </div>
                        </div>
                      </div>
                    </div>

                    {currentMonthStats.topCategories.length > 0 && (
                      <div style={{ marginTop: 24 }}>
                        <div style={{ fontSize: 16, color: C.ink, fontWeight: 600, marginBottom: 16 }}>Detailed Breakdown</div>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                          {currentMonthStats.topCategories.map((item, i) => {
                            const cat = catById(item.category);
                            const bg = cat.color || C.gold;
                            const Icon = cat.icon || FileText;
                            return (
                              <div key={i} style={{ background: bg, borderRadius: 16, padding: "16px 16px", color: "#fff", display: "flex", flexDirection: "column", gap: 12, boxShadow: "0 4px 12px rgba(0,0,0,0.1)" }}>
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                                  <div style={{ fontSize: 14, fontWeight: 600 }}>{cat.label}</div>
                                  <Icon size={18} color="rgba(255,255,255,0.8)" />
                                </div>
                                <div style={{ fontSize: 20, fontWeight: 700, fontFamily: "'Outfit'" }}>
                                  {inr(item.amount)}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 30, marginBottom: 16 }}>
                      <div style={{ fontSize: 16, fontWeight: 600, color: C.ink }}>Recent Activity</div>
                      <div style={{ fontSize: 13, color: C.gold, cursor: "pointer", fontWeight: 500 }} onClick={() => setTab("history")}>View All</div>
                    </div>
                    
                    {sortedExpenses.length > 0 && (
                      <div style={{ display: "flex", justifyContent: "space-between", padding: "0 16px", marginBottom: 8, fontSize: 12, fontWeight: 600, color: C.ink }}>
                        <div style={{ flex: 1 }}>Transaction</div>
                        <div style={{ width: 60, textAlign: "center" }}>Paid By</div>
                        <div style={{ width: 100, textAlign: "right" }}>Amount</div>
                      </div>
                    )}

                    {sortedExpenses.length === 0 ? (
                      <EmptyState icon={Wallet} title="No entries yet" body="Log your first household expense." />
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                        {sortedExpenses.slice(0, 4).map((e) => (
                          <ExpenseRow key={e.id} e={e} members={members} currentMemberId={currentMemberId} onEdit={startEdit} onDelete={deleteExpense} />
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* EXPENSES (ADD/EDIT FORM) */}
            {tab === "expenses" && (
              <div>
                <div style={{ textAlign: "center", marginBottom: 24 }}>
                  <h2 style={{ fontSize: 22, margin: "0 0 8px", fontWeight: 700, fontFamily: "'Outfit'" }}>{editingExpense ? "Edit Expense" : "Add New Expense"}</h2>
                  <div style={{ color: C.inkSoft, fontSize: 14 }}>Record a shared cost.</div>
                </div>
                {needsMembers ? (
                  <EmptyState icon={Users} title="Add members first" body="You'll need at least one household member." actionLabel="Go to Join" onAction={() => setTab("join")} />
                ) : (
                  <ExpenseForm
                    members={members}
                    currentMemberId={currentMemberId}
                    initial={editingExpense}
                    onSubmit={upsertExpense}
                    onCancel={() => {
                      setEditingExpense(null);
                      setTab("dashboard");
                    }}
                  />
                )}
              </div>
            )}

            {/* CALENDAR */}
            {tab === "calendar" && (
              <div>
                <div style={{ marginBottom: 20 }}>
                  <h2 style={{ fontSize: 24, margin: "0 0 4px", fontWeight: 700, fontFamily: "'Outfit'" }}>Calendar</h2>
                  <div style={{ color: C.inkSoft, fontSize: 14 }}>Date-wise expense history.</div>
                </div>

                <div className="ll-card" style={{ padding: 20 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
                    <button className="ll-btn-ghost" style={{ padding: "6px 12px" }} onClick={() => { setCalAnchor(d => addMonths(d, -1)); setCalSelectedDate(null); }}>
                      <ArrowLeft size={16} />
                    </button>
                    <div style={{ fontWeight: 600, fontSize: 16 }}>{fmtMonthYear(calAnchor)}</div>
                    <button className="ll-btn-ghost" style={{ padding: "6px 12px" }} onClick={() => { setCalAnchor(d => addMonths(d, 1)); setCalSelectedDate(null); }}>
                      <ArrowRightLeft size={16} style={{ transform: "rotate(180deg)" }} />
                    </button>
                  </div>

                  <div className="ll-cal-grid">
                    {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((day, i) => (
                      <div key={i} className="ll-cal-day-header">{day}</div>
                    ))}

                    {calDays.map((d, i) => {
                      const isActive = calSelectedDate && toKey(calSelectedDate) === d.key;
                      const isToday = d.key === toKey(new Date());
                      const dayData = calExpenseMap[d.key];
                      const hasExpense = dayData && dayData.amount > 0;
                      
                      let dateColor = isActive ? "#fff" : C.ink;
                      if (!isActive && isToday) dateColor = C.sage;

                      return (
                        <div
                          key={i}
                          className={`ll-cal-cell ${!d.inMonth ? "out" : ""} ${isActive ? "active" : ""}`}
                          onClick={() => setCalSelectedDate(isActive ? null : d.date)}
                          style={{
                            ...(isToday && !isActive ? { backgroundColor: "rgba(16, 185, 129, 0.1)", color: C.sage, fontWeight: 700 } : {})
                          }}
                        >
                          <span style={{ fontSize: isActive ? 16 : 14, fontWeight: isActive || isToday ? 600 : 500, color: dateColor }}>{d.date.getDate()}</span>
                          {hasExpense && (
                            <div style={{ fontSize: 9, fontWeight: 700, color: isActive ? "rgba(255,255,255,0.9)" : C.sage, marginTop: 2 }}>
                              {dayData.amount >= 1000 ? '₹' + (dayData.amount / 1000).toFixed(1) + 'K' : '₹' + dayData.amount}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 24, marginBottom: 16 }}>
                  <div style={{ fontSize: 16, fontWeight: 600 }}>
                    {calSelectedDate ? fmtDayLabel(calSelectedDate) : "All expenses this month"}
                  </div>
                  {calSelectedDate && (
                    <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                      <div style={{ fontSize: 13, color: C.gold, cursor: "pointer", fontWeight: 600, display: "flex", alignItems: "center", gap: 4 }} onClick={() => { setEditingExpense({ date: toKey(calSelectedDate) }); setTab("expenses"); }}>
                        <Plus size={14} /> Add
                      </div>
                      <div style={{ fontSize: 13, color: C.inkSoft, cursor: "pointer", fontWeight: 500 }} onClick={() => setCalSelectedDate(null)}>
                        Clear filter
                      </div>
                    </div>
                  )}
                </div>

                {calFilteredExpenses.length === 0 ? (
                  <EmptyState icon={Calendar} title="No expenses" body="Nothing spent on this date." />
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    {calFilteredExpenses.map((e) => (
                      <ExpenseRow key={e.id} e={e} members={members} currentMemberId={currentMemberId} onEdit={startEdit} onDelete={deleteExpense} />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* SPENDING HISTORY */}
            {tab === "history" && (
              <div>
                <div style={{ marginBottom: 20 }}>
                  <h2 style={{ fontSize: 24, margin: "0 0 4px", fontWeight: 700, fontFamily: "'Outfit'" }}>Spending History</h2>
                  <div style={{ color: C.inkSoft, fontSize: 14 }}>Analyzing financial velocity and distribution.</div>
                </div>

                <div className="ll-seg-control">
                  <button className={`ll-seg-btn ${historyMode === "monthly" ? "active" : ""}`} onClick={() => { setHistoryMode("monthly"); setHistoryAnchor(new Date()); }}>Monthly</button>
                  <button className={`ll-seg-btn ${historyMode === "yearly" ? "active" : ""}`} onClick={() => { setHistoryMode("yearly"); setHistoryAnchor(new Date()); }}>Yearly</button>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                  <button className="ll-btn-ghost" style={{ padding: "6px 12px" }} onClick={() => setHistoryAnchor(d => historyMode === "yearly" ? addYears(d, -1) : addMonths(d, -1))}>
                    <ArrowLeft size={16} />
                  </button>
                  <div style={{ fontWeight: 600, fontSize: 16 }}>{historyStats.title}</div>
                  <button className="ll-btn-ghost" style={{ padding: "6px 12px" }} onClick={() => setHistoryAnchor(d => historyMode === "yearly" ? addYears(d, 1) : addMonths(d, 1))}>
                    <ArrowRightLeft size={16} style={{ transform: "rotate(180deg)" }} />
                  </button>
                </div>

                {/* Hero Stats */}
                <div className="ll-card" style={{ padding: 24, border: `1px solid rgba(15, 118, 110, 0.3)` }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: C.inkSoft, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 8, textAlign: "center" }}>
                    TOTAL FISCAL OUTPUT {historyMode === "yearly" ? historyAnchor.getFullYear() : fmtMonthYear(historyAnchor)}
                  </div>
                  <div style={{ fontSize: 42, fontWeight: 700, color: C.gold, fontFamily: "'Outfit'", textAlign: "center", marginBottom: 24 }}>
                    <span style={{ fontSize: 20, color: C.inkSoft, verticalAlign: "top", marginRight: 4 }}>₹</span>
                    {inr(historyStats.currTotal).replace("₹", "").replace("INR", "").trim()}
                  </div>

                  <div style={{ display: "flex", gap: 12 }}>
                    <div className="ll-stat-box" style={{ flex: 1 }}>
                      <div style={{ fontSize: 11, color: C.inkSoft, fontWeight: 600, marginBottom: 8 }}>vs Last {historyMode === "yearly" ? "Year" : "Month"}</div>
                      <div style={{ fontSize: 15, fontWeight: 700, color: historyStats.percentChange > 0 ? C.clay : C.sage, display: "flex", alignItems: "center", justifyContent: "center", gap: 4 }}>
                        {historyStats.percentChange > 0 ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
                        {Math.abs(historyStats.percentChange).toFixed(1)}%
                      </div>
                    </div>
                    <div className="ll-stat-box" style={{ flex: 1 }}>
                      <div style={{ fontSize: 11, color: C.inkSoft, fontWeight: 600, marginBottom: 8 }}>{historyStats.avgTitle}</div>
                      <div style={{ fontSize: 15, fontWeight: 700, color: C.ink }}>
                        {inr(historyStats.avgValue)}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Per Head Share */}
                <div className="ll-card" style={{ padding: 20 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <Users size={18} color={C.gold} />
                      <div style={{ fontSize: 16, fontWeight: 700, fontFamily: "'Outfit'" }}>Per Head Share</div>
                    </div>
                    <div style={{ display: "flex", background: "rgba(0,0,0,0.05)", borderRadius: 8, padding: 2 }}>
                      <button
                        style={{ border: "none", background: perHeadMode === "contributors" ? "#fff" : "transparent", padding: "4px 8px", fontSize: 11, fontWeight: 600, borderRadius: 6, color: perHeadMode === "contributors" ? C.ink : C.inkSoft, cursor: "pointer", boxShadow: perHeadMode === "contributors" ? "0 1px 3px rgba(0,0,0,0.1)" : "none", transition: "all 0.2s" }}
                        onClick={() => setPerHeadMode("contributors")}
                      >
                        Contributors
                      </button>
                      <button
                        style={{ border: "none", background: perHeadMode === "all" ? "#fff" : "transparent", padding: "4px 8px", fontSize: 11, fontWeight: 600, borderRadius: 6, color: perHeadMode === "all" ? C.ink : C.inkSoft, cursor: "pointer", boxShadow: perHeadMode === "all" ? "0 1px 3px rgba(0,0,0,0.1)" : "none", transition: "all 0.2s" }}
                        onClick={() => setPerHeadMode("all")}
                      >
                        All Members
                      </button>
                    </div>
                  </div>
                  <div style={{ textAlign: "center", padding: "12px 0" }}>
                    <div style={{ fontSize: 32, fontWeight: 700, color: C.ink, fontFamily: "'Outfit'" }}>
                      {inr(historyStats.currTotal / Math.max(1, (perHeadMode === "contributors" ? (members.filter(m => m.isContributor ?? true).length || members.length) : members.length)))}
                    </div>
                    <div style={{ fontSize: 13, color: C.inkSoft, marginTop: 4 }}>
                      {historyMode === "yearly" ? "average per person this year" : "average per person this month"}
                    </div>
                  </div>
                </div>

                {/* Velocity Chart */}
                <div className="ll-card" style={{ padding: 20 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <Activity size={18} color={C.gold} />
                      <div style={{ fontSize: 16, fontWeight: 700, fontFamily: "'Outfit'" }}>{historyMode === "yearly" ? "Annual" : "Monthly"} Velocity</div>
                    </div>
                    <MoreHorizontal size={16} color={C.inkSoft} />
                  </div>

                  <div style={{ display: "flex", alignItems: "flex-end", height: 140, gap: 4, paddingBottom: 10, borderBottom: `1px solid ${C.rule}` }}>
                    {historyStats.velocityData.map((d, i) => (
                      <div key={i} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", height: "100%" }}>
                        {d.value > 0 && (
                          <div style={{ fontSize: 9, color: C.inkSoft, marginBottom: 2, fontWeight: 600, whiteSpace: "nowrap" }}>
                            {d.value >= 1000 ? (d.value / 1000).toFixed(1) + 'k' : Math.round(d.value)}
                          </div>
                        )}
                        <div style={{
                          width: "100%",
                          backgroundColor: C.gold,
                          opacity: 0.8,
                          borderTopLeftRadius: 4,
                          borderTopRightRadius: 4,
                          height: `calc(${Math.max((d.value / Math.max(historyStats.maxVelocity, 1)) * 100, 2)}% - 16px)`,
                          transition: "height 0.3s"
                        }} />
                      </div>
                    ))}
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}>
                    {historyStats.velocityData.map((d, i) => (
                      <div key={i} style={{ flex: 1, textAlign: "center", fontSize: 10, color: C.inkSoft }}>{d.label}</div>
                    ))}
                  </div>
                </div>

                {/* Dominant Sectors Pie Chart */}
                <div className="ll-card" style={{ padding: 20, boxShadow: "0 4px 12px rgba(0,0,0,0.03)", border: "none", borderRadius: 16 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 20 }}>
                    <BookOpen size={18} color={C.gold} />
                    <div style={{ fontSize: 16, fontWeight: 700, fontFamily: "'Outfit'" }}>Dominant Sectors</div>
                  </div>
                  {historyStats.sectors.length === 0 ? (
                    <div style={{ color: C.inkSoft, fontSize: 13, textAlign: "center", padding: 20 }}>No data for this period</div>
                  ) : (
                    <div style={{ position: "relative", width: '100%', height: 220 }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={historyStats.sectors}
                            cx="50%"
                            cy="50%"
                            innerRadius={60}
                            outerRadius={80}
                            paddingAngle={3}
                            dataKey="amount"
                            stroke="none"
                            label={({ index, percent }) => {
                              const cat = catById(historyStats.sectors[index].id);
                              if (percent < 0.05) return null;
                              return `${cat.label} ${(percent * 100).toFixed(0)}%`;
                            }}
                            labelLine={{ stroke: C.inkSoft, strokeWidth: 1, strokeOpacity: 0.5 }}
                          >
                            {historyStats.sectors.map((entry, index) => {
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
                      <div style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%, -50%)", textAlign: "center", pointerEvents: "none" }}>
                        <div style={{ fontSize: 12, color: C.inkSoft, fontWeight: 600 }}>Total</div>
                        <div style={{ fontSize: 16, fontWeight: 700, color: C.ink }}>
                          {inr(historyStats.sectors.reduce((sum, item) => sum + item.amount, 0))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Entity Contributions */}
                <div className="ll-card" style={{ padding: 20 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 20 }}>
                    <Users size={18} color={C.gold} />
                    <div style={{ fontSize: 16, fontWeight: 700, fontFamily: "'Outfit'" }}>Entity Contributions</div>
                  </div>
                  {historyStats.entities.length === 0 ? (
                    <div style={{ color: C.inkSoft, fontSize: 13, textAlign: "center", padding: 20 }}>No data for this period</div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                      {historyStats.entities.map(e => (
                        <div key={e.id} className="ll-card" style={{ padding: 16, marginBottom: 0, background: "rgba(0,0,0,0.02)", border: "none" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                            <div style={{ width: 40, height: 40, borderRadius: "50%", background: e.color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, fontWeight: 700, color: "#fff" }}>
                              {e.name.charAt(0).toUpperCase()}
                            </div>
                            <div style={{ flex: 1 }}>
                              <div style={{ fontSize: 14, fontWeight: 600 }}>{e.name}</div>
                              <div style={{ fontSize: 11, color: C.inkSoft }}>{e.pct > 50 ? "Primary Anchor" : "Co-Signer"}</div>
                            </div>
                            <div style={{ textAlign: "right" }}>
                              <div style={{ fontSize: 16, fontWeight: 700, fontFamily: "'Outfit'" }}>₹{e.amount > 1000 ? (e.amount / 1000).toFixed(1) + "K" : e.amount}</div>
                              <div style={{ fontSize: 11, color: C.sage, fontWeight: 600 }}>{e.pct.toFixed(0)}%</div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Settlements */}
                <div className="ll-card" style={{ padding: 20 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 20 }}>
                    <ArrowRightLeft size={18} color={C.gold} />
                    <div style={{ fontSize: 16, fontWeight: 700, fontFamily: "'Outfit'" }}>Outstanding balances · all dates</div>
                  </div>
                  {historyStats.settlements.length === 0 ? (
                    <div style={{ color: C.inkSoft, fontSize: 13, textAlign: "center", padding: 20 }}>All settled up!</div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                      {historyStats.settlements.map((tx, idx) => (
                        <div key={idx} className="ll-card" style={{ padding: "12px 16px", marginBottom: 0, background: "rgba(0,0,0,0.02)", border: "none", display: "flex", alignItems: "center", gap: 12 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flex: 1 }}>
                            <div style={{ width: 28, height: 28, borderRadius: "50%", background: tx.fromColor, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700, color: "#fff", flexShrink: 0 }}>
                              {tx.from.charAt(0).toUpperCase()}
                            </div>
                            <div style={{ fontSize: 14, fontWeight: 600 }}>{tx.from}</div>
                            <ArrowRightLeft size={14} color={C.inkSoft} style={{ margin: "0 4px", flexShrink: 0 }} />
                            <div style={{ width: 28, height: 28, borderRadius: "50%", background: tx.toColor, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700, color: "#fff", flexShrink: 0 }}>
                              {tx.to.charAt(0).toUpperCase()}
                            </div>
                            <div style={{ fontSize: 14, fontWeight: 600 }}>{tx.to}</div>
                          </div>
                          <div style={{ fontSize: 16, fontWeight: 700, fontFamily: "'Outfit'", color: C.clay, textAlign: "right" }}>
                            {inr(tx.amount)}
                            {tx.fromId === currentMemberId && (
                              <div style={{ fontSize: 12, color: settlementRequests.some(r => r.fromId === tx.fromId && r.toId === tx.toId && r.status === "pending") ? C.inkSoft : C.gold, cursor: settlementRequests.some(r => r.fromId === tx.fromId && r.toId === tx.toId && r.status === "pending") ? "default" : "pointer", marginTop: 4, fontWeight: 600 }} onClick={() => {
                                if (!settlementRequests.some(r => r.fromId === tx.fromId && r.toId === tx.toId && r.status === "pending")) {
                                  setActiveSettlementTx(tx);
                                }
                              }}>
                                {settlementRequests.some(r => r.fromId === tx.fromId && r.toId === tx.toId && r.status === "pending") ? "Pending..." : "Settle Now"}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

              </div>
            )}

            {/* JOIN / PROFILE */}
            {tab === "join" && (
              <div>
                {!householdId ? (
                  <JoinTab onLogin={onLogin} />
                ) : (
                  <MembersTab
                    householdId={householdId}
                    members={members}
                    expenses={expenses}
                    addMember={addMember}
                    removeMember={removeMember}
                    toggleContributor={toggleContributor}
                    currentMemberId={currentMemberId}
                    onLogout={() => {
                      onLogout();
                      setTab("join");
                    }}
                  />
                )}
              </div>
            )}
          </>
        )}
      </main>

      {/* BOTTOM NAV */}
      <nav className="ll-bottom-nav">
        {NAV.map((n) => {
          const Icon = n.icon;
          const isActive = tab === n.id;
          return (
            <button
              key={n.id}
              className={`ll-nav-btn ${isActive ? "active" : ""}`}
              onClick={() => {
                if (!householdId && n.id !== "join") {
                  setTab("join"); // force join if no household
                } else {
                  setTab(n.id);
                }
              }}
            >
              <Icon size={22} strokeWidth={isActive ? 2.5 : 2} />
              {n.label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
