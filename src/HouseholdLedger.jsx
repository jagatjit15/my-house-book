import { changeMember, resolveSettlement, ensureSplitRoles } from './privacy';
import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  BookOpen, Plus, Calendar, CalendarRange, Users, Wallet, ArrowRightLeft, UserPlus, LayoutGrid, PlusCircle, BarChart3, TrendingUp, TrendingDown, Activity, MoreHorizontal, FileText, ArrowLeft, Bell, LogOut, Copy, Check, X, Mail, Lock, Sparkles, AlertTriangle
} from "lucide-react";
import { collection, onSnapshot, doc, setDoc, deleteDoc, updateDoc, getDocsFromServer, writeBatch, query, limit, getDocFromServer } from "firebase/firestore";
import {
  db, auth, googleProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile
} from "./firebase";
import {
  C, catById, toKey, fromKey,
  startOfMonth, endOfMonth, startOfYear, endOfYear, addMonths, addYears, fmtDayLabel,
  fmtMonthYear, fmtYear, inr, inRangeKey, computeStats, simplifyDebts
} from "./utils";
import { EmptyState } from "./components/UI";
import { ExpenseRow } from "./components/ExpenseRow";
import { ExpenseForm } from "./components/ExpenseForm";
import { MembersTab } from "./components/MembersTab";
import { JoinTab } from "./components/JoinTab";
import { PersonalTab } from "./components/PersonalTab";
import { encryptExpense, encryptSettlement, encryptMember, readSharedRecord } from "./crypto";

const SpendingChart = React.lazy(() => import("./components/SpendingChart").catch(() => ({
  default: () => <div role="status">Chart unavailable. Reload when connected.</div>
})));

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
    </svg>
  );
}

export default function HouseholdLedger({ householdId, sharedKey, personalKey, currentMemberId, onLogin, onLogout, authUser, authLoading, onLinkAccount }) {
  const [accessLost, setAccessLost] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [members, setMembers] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [settlementRequests, setSettlementRequests] = useState([]);
  const [tab, setTab] = useState(householdId ? "dashboard" : "join");

  useEffect(() => {
    if (householdId) {
      setTab(prev => (prev === "join" ? "dashboard" : prev));
    } else {
      setTab("join");
    }
  }, [householdId]);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [headerCopied, setHeaderCopied] = useState(false);
  const [connectModalOpen, setConnectModalOpen] = useState(false);
  const [connectMode, setConnectMode] = useState("signin");
  const [connectEmail, setConnectEmail] = useState("");
  const [connectPassword, setConnectPassword] = useState("");
  const [connectName, setConnectName] = useState("");
  const [connectError, setConnectError] = useState("");
  const [connectLoading, setConnectLoading] = useState(false);
  const [connectSuccess, setConnectSuccess] = useState("");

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

    let active = true;
    const denied = () => {
      if (!active) return;
      active = false;
      setLoaded(false);
      setMembers([]);
      setExpenses([]);
      setSettlementRequests([]);
      setAccessLost(true);
    };
    const listen = (kind, publish) => {
      let generation = 0;
      return onSnapshot(collection(db, "households", householdId, kind), async snapshot => {
        const version = ++generation;
        const data = await Promise.all(snapshot.docs.map(item =>
          readSharedRecord(kind, { ...item.data(), id: item.id }, sharedKey)));
        if (!active || version !== generation) return;
        publish(data);
        if (kind === "members") setLoaded(true);
      }, denied);
    };
    const unsubMembers = listen("members", setMembers);
    const unsubExpenses = listen("expenses", setExpenses);
    const unsubRequests = listen("settlementRequests", setSettlementRequests);

    return () => {
      active = false;
      unsubMembers();
      unsubExpenses();
      unsubRequests();
    };
  }, [householdId, sharedKey]);

  const addMember = useCallback(async (m) => {
    const encM = await encryptMember(m, sharedKey);
    await setDoc(doc(db, "households", householdId, "members", m.id), encM);
  }, [householdId, sharedKey]);
  const removeMember = useCallback(id =>
    changeMember(db, householdId, currentMemberId, id, null), [householdId, currentMemberId]);
  const toggleContributor = useCallback(async (id) => {
    const m = members.find((x) => x.id === id);
    if (m) {
      const batch = writeBatch(db);
      batch.delete(doc(db, "households", householdId, "allocation", "roles"));
      batch.update(doc(db, "households", householdId, "members", id), {
        isContributor: !(m.isContributor ?? true)
      });
      await batch.commit().catch(() => alert("Could not update contributor status. Check access and try again."));
    }
  }, [householdId, members]);

  const upsertExpense = useCallback(async (data) => {
    const payload = { ...data, addedBy: editingExpense?.addedBy || editingExpense?.paidBy || currentMemberId };
    const encryptedPayload = await encryptExpense(payload, sharedKey);
    if (!editingExpense?.id || JSON.stringify(data.splitAmong) !== JSON.stringify(editingExpense.splitAmong)) {
      await ensureSplitRoles(db, householdId, data);
    }
    await setDoc(doc(db, "households", householdId, "expenses", data.id), encryptedPayload);
    if (editingExpense) {
      setEditingExpense(null);
    }
    setTab("dashboard");
  }, [householdId, sharedKey, currentMemberId, editingExpense]);

  const deleteExpense = useCallback(async (id) => await deleteDoc(doc(db, "households", householdId, "expenses", id)), [householdId]);
  
  const startEdit = useCallback((e) => {
    setEditingExpense(e);
    setTab("expenses");
  }, []);

  const [sending, setSending] = useState(false);
  const requestReversal = useCallback(async payment => {
    if (sending || !confirm(`Request a reversal of ${inr(payment.amount)}? The original payer must agree. This only changes the ledger.`)) return;
    setSending(true);
    try {
      const id = currentMemberId + "." + payment.paidBy;
      const payload = await encryptSettlement({
        id, reversalOf: payment.id, fromId: currentMemberId, toId: payment.paidBy,
        amount: payment.amount, method: "Reversal", status: "pending", timestamp: Date.now(),
        paymentId: crypto.randomUUID().replaceAll("-", "")
      }, sharedKey);
      await setDoc(doc(db, "households", householdId, "settlementRequests", id), payload);
    } catch {
      alert("Unable to confirm the reversal request. Check both accounts and pending requests.");
    } finally {
      setSending(false);
    }
  }, [sending, currentMemberId, householdId, sharedKey]);
  const reversedIds = useMemo(() => new Set(expenses.filter(e =>
    e.category === "settlement" && e.reversalOf).map(e => e.reversalOf)), [expenses]);
  const reversalProps = payment => payment.category === "settlement" && ({
    onReverse: requestReversal,
    reversed: reversedIds.has(payment.id),
    reversePending: sending || settlementRequests.some(r => r.fromId === currentMemberId && r.toId === payment.paidBy)
  });
  const sendSettlementRequest = useCallback(async () => {
    if (!activeSettlementTx || sending) return;
    const current = simplifyDebts(computeStats(expenses, members)).find(tx =>
      tx.fromId === currentMemberId && tx.toId === activeSettlementTx.toId);
    if (!current || current.amount !== activeSettlementTx.amount || settlementRequests.some(r =>
      r.fromId === currentMemberId && r.toId === activeSettlementTx.toId)) {
      setActiveSettlementTx(null);
      alert("The balance or pending request changed. Review History before continuing.");
      return;
    }
    setSending(true);
    try {
      // One pending document per direction. A separate ID distinguishes later payments.
      const reqId = currentMemberId + "." + activeSettlementTx.toId;
      const reqData = {
        id: reqId,
        paymentId: crypto.randomUUID().replaceAll("-", ""),
        fromId: currentMemberId,
        toId: activeSettlementTx.toId,
        amount: activeSettlementTx.amount,
        method: settleMethod,
        status: "pending",
        timestamp: Date.now()
      };
      const encryptedReq = await encryptSettlement(reqData, sharedKey);
      await setDoc(doc(db, "households", householdId, "settlementRequests", reqId), encryptedReq);
      setActiveSettlementTx(null);
    } catch {
      alert("Could not confirm the request. Check pending payments before retrying.");
    } finally {
      setSending(false);
    }
  }, [householdId, sharedKey, currentMemberId, activeSettlementTx, settleMethod, sending, settlementRequests, expenses, members]);

  const [resolving, setResolving] = useState(null);
  const handleSettlementAction = async (req, action) => {
    if (resolving) return;
    setResolving(req.id);
    try {
      await resolveSettlement(db, householdId, currentMemberId, req, action, sharedKey, toKey(new Date()));
    } catch {
      alert("Unable to complete this request. Check the latest ledger before retrying.");
    } finally {
      setResolving(null);
    }
  };

  const handleConnectGoogle = async () => {
    setConnectError("");
    setConnectSuccess("");
    setConnectLoading(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (onLinkAccount) {
        await onLinkAccount(result.user);
      }
      setConnectSuccess(`Permanently connected to ${result.user.email}!`);
      setTimeout(() => {
        setConnectModalOpen(false);
        setConnectSuccess("");
      }, 1500);
    } catch (err) {
      if (err?.code === "auth/unauthorized-domain") {
        setConnectError("This domain/IP is not authorized in Firebase. Add it in Firebase Console > Authentication > Settings > Authorized domains.");
      } else {
        setConnectError(err.message || "Failed to sign in with Google.");
      }
    } finally {
      setConnectLoading(false);
    }
  };

  const handleConnectEmail = async (e) => {
    e.preventDefault();
    setConnectError("");
    setConnectSuccess("");
    if (!connectEmail.trim() || !connectPassword) {
      setConnectError("Please enter both email and password.");
      return;
    }
    setConnectLoading(true);
    try {
      let user;
      if (connectMode === "signup") {
        const cred = await createUserWithEmailAndPassword(auth, connectEmail.trim(), connectPassword);
        user = cred.user;
        if (connectName.trim()) {
          await updateProfile(user, { displayName: connectName.trim() }).catch(() => {});
        }
      } else {
        const cred = await signInWithEmailAndPassword(auth, connectEmail.trim(), connectPassword);
        user = cred.user;
      }
      if (onLinkAccount) {
        await onLinkAccount(user);
      }
      setConnectSuccess(`Permanently connected to ${user.email}!`);
      setTimeout(() => {
        setConnectModalOpen(false);
        setConnectSuccess("");
      }, 1500);
    } catch (err) {
      if (err?.code === "auth/unauthorized-domain") {
        setConnectError("This domain/IP is not authorized in Firebase. Add it in Firebase Console > Authentication > Settings > Authorized domains.");
      } else {
        setConnectError(err.message || "Authentication failed.");
      }
    } finally {
      setConnectLoading(false);
    }
  };


  const deleteEntireHousehold = useCallback(async () => {
    const root = doc(db, "households", householdId);
    // Freeze new writes before paging through records. Retain the deleting
    // administrator until the final commit so an interrupted wipe can resume.
    if (!(await getDocFromServer(root)).data().deletingBy) {
      await updateDoc(root, { deletingBy: authUser.uid, ownerUid: authUser.uid });
    }
    for (const name of ["expenses", "settlementRequests", "invites", "members"]) {
      while (true) {
        const page = await getDocsFromServer(query(collection(root, name), limit(201)));
        const items = page.docs.filter(item => name !== "members" || item.id !== currentMemberId);
        if (!items.length) break;
        const chunk = writeBatch(db);
        items.forEach(item => chunk.delete(item.ref));
        await chunk.commit();
      }
    }
    const batch = writeBatch(db);
    batch.delete(doc(root, "allocation", "roles"));
    batch.delete(doc(root, "members", currentMemberId));
    batch.set(root, { deleted: true });
    batch.update(doc(db, "users", authUser.uid), { householdId: null, memberId: null });
    await batch.commit();
    await onLogout();
  }, [householdId, currentMemberId, authUser, onLogout]);

  // Android may suspend timers while the installed app is in the background.
  const [dayKey, setDayKey] = useState(() => toKey(new Date()));
  useEffect(() => {
    let midnight;
    const refresh = () => {
      clearTimeout(midnight);
      const now = new Date();
      setDayKey(toKey(now));
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      midnight = setTimeout(refresh, next.getTime() - now.getTime() + 100);
    };
    refresh();
    window.addEventListener("pageshow", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(midnight);
      window.removeEventListener("pageshow", refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const today = useMemo(() => fromKey(dayKey), [dayKey]);

  const sortedExpenses = useMemo(() => [...expenses].sort((a, b) => (a.date < b.date ? 1 : -1)), [expenses]);

  // Dashboard calculations memoized
  const { totalThisMonth, myShareThisMonth } = useMemo(() => {
    const sKey = toKey(startOfMonth(today));
    const eKey = toKey(endOfMonth(today));
    const nonSettlement = expenses.filter(e => e.category !== "settlement");
    
    const total = nonSettlement.filter(e => inRangeKey(e.date, sKey, eKey)).reduce((sum, e) => sum + e.amount, 0);
    const share = members.length > 0 
      ? computeStats(nonSettlement, members, sKey, eKey).find(s => s.id === currentMemberId)?.share || 0 
      : 0;
      
    return { totalThisMonth: total, myShareThisMonth: share };
  }, [expenses, members, currentMemberId, today]);

  // Current Month Analysis
  const currentMonthStats = useMemo(() => {
    const startKey = toKey(startOfMonth(today));
    const endKey = toKey(endOfMonth(today));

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
  }, [sortedExpenses, today]);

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
    const outstanding = computeStats(sortedExpenses, members);
    const settlements = simplifyDebts(outstanding);

    return {
      currTotal, prevTotal, percentChange, avgTitle, avgValue, sectors, entities, velocityData, maxVelocity,
      title: isYearly ? fmtYear(currStart) : fmtMonthYear(currStart),
      settlements
    };
  }, [historyMode, historyAnchor, sortedExpenses, members, today]);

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
    { id: "personal", label: "Personal", icon: Wallet },
    { id: "history", label: "History", icon: BarChart3 },
    { id: "calendar", label: "Calendar", icon: CalendarRange },
    { id: "join", label: householdId ? "Members" : "Join", icon: householdId ? Users : UserPlus },
  ];

  const needsMembers = members.length === 0;
  if (accessLost) return <section className="privacy-box" role="alert">
    Ledger access ended. Reload to verify your account or resume an interrupted deletion.
    <button onClick={() => location.reload()}>Reload</button>
    <button onClick={onLogout}>Sign out</button>
  </section>;
  const currentUser = members.find(m => m.id === currentMemberId);
  const canWrite = currentUser?.isAdmin || currentUser?.isContributor;

  return (
    <div className="ll-shell">
      <style>{`
        * { box-sizing: border-box; }
        body, html { margin: 0; padding: 0; height: 100%; background: ${C.page}; }
        .ll-shell { display:flex; flex-direction:column; min-height:100vh; font-family:'Inter',sans-serif; background:${C.page}; color:${C.ink}; padding-bottom: 70px; }
        .ll-top-header { display:flex; align-items:center; justify-content:space-between; padding:16px 20px; background:${C.cover}; }
        .ll-brand { display:flex; align-items:center; gap:10px; }
        .ll-brand h1 { font-family:'Outfit'; font-size:18px; font-weight:700; color:${C.ink}; margin:0; }
        .ll-main { flex:1; min-width:0; overflow-y:auto; padding: 20px 16px; }
        
        .ll-bottom-nav { position:fixed; bottom:0; left:0; right:0; height:70px; background:${C.cover}; display:flex; justify-content:space-around; align-items:center; border-top: 1px solid ${C.coverLine}; z-index: 1000; border-top-left-radius: 16px; border-top-right-radius: 16px; }
        .ll-nav-btn { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:2px; background:transparent; border:none; color:${C.inkSoft}; font-size:10px; font-weight: 500; cursor:pointer; flex: 1; max-width: 65px; height: 60px; border-radius: 12px; transition: all 0.2s; }
        .ll-nav-btn svg { width: 20px; height: 20px; }
        .ll-nav-btn.active { color:${C.gold}; background: ${C.gold}20; }
        
        .ll-cover-panel { border-radius:12px; padding:24px; background:${C.card}; margin-bottom:20px; box-shadow: 0 8px 24px rgba(0,0,0,0.06); border: 1px solid ${C.rule}; }
        @media (max-width: 420px) {
          .ll-payment > div:first-child { display:grid !important; grid-template-columns:28px minmax(0,1fr); }
          .ll-payment svg { grid-column:1; justify-self:center; }
          .ll-payment svg + div { grid-column:1; }
          .ll-payment > div:last-child { display:flex; width:100%; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; }
          .ll-expense-row { flex-wrap:wrap; row-gap:8px; }
          .ll-expense-row > div:last-child { flex:1 1 100%; }
        }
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
            <button
              onClick={() => setProfileModalOpen(true)}
              style={{
                width: 32,
                height: 32,
                borderRadius: "50%",
                background: currentUser.color,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 13,
                fontWeight: 700,
                color: "#fff",
                border: `2px solid ${C.card}`,
                cursor: "pointer",
                padding: 0,
                boxShadow: "0 2px 6px rgba(0,0,0,0.12)"
              }}
              title="Profile & Account Settings"
            >
              {currentUser.name.charAt(0).toUpperCase()}
            </button>
          )}
        </div>
      </div>

      {/* Profile & Account Settings Modal */}
      {profileModalOpen && currentUser && (
        <div style={{ position: "fixed", inset: 0, zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.5)", padding: 20 }}>
          <div style={{ background: C.card, borderRadius: 12, padding: 24, width: "100%", maxWidth: 360, position: "relative", boxShadow: "0 20px 40px rgba(0,0,0,0.2)" }}>
            <button
              onClick={() => setProfileModalOpen(false)}
              style={{ position: "absolute", top: 14, right: 14, background: "transparent", border: "none", cursor: "pointer", color: C.inkSoft }}
            >
              <X size={20} />
            </button>

            {/* Profile Avatar & Info */}
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", marginBottom: 20 }}>
              <div style={{ width: 56, height: 56, borderRadius: "50%", background: currentUser.color, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 24, fontWeight: 700, marginBottom: 12 }}>
                {currentUser.name.charAt(0).toUpperCase()}
              </div>
              <h3 style={{ margin: "0 0 4px", fontSize: 18, fontWeight: 700, color: C.ink, fontFamily: "'Outfit'" }}>
                {currentUser.name}
              </h3>
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: C.inkSoft, marginTop: 2, flexWrap: "wrap", justifyContent: "center" }}>
                <span style={{ background: currentUser.isAdmin ? C.gold + "1c" : "rgba(0,0,0,0.05)", color: currentUser.isAdmin ? C.gold : C.inkSoft, padding: "2px 8px", borderRadius: 12, fontWeight: 600 }}>
                  {currentUser.isAdmin ? "★ Admin" : (currentUser.isContributor ? "Contributor" : "Viewer")}
                </span>
                {authUser?.email && <span>• {authUser.email}</span>}
              </div>
            </div>

            {/* Account Status / Connect Card */}
            {!authUser ? (
              <div style={{ background: "#FEF3C7", border: "1px solid #FDE68A", borderRadius: 8, padding: 14, marginBottom: 16, textAlign: "left" }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: "#92400E", display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
                  <Sparkles size={15} color="#D97706" />
                  Local Profile on this Device
                </div>
                <div style={{ fontSize: 12, color: "#78350F", lineHeight: 1.4, marginBottom: 10 }}>
                  Connect your email to permanently save this ledger and log in from any device.
                </div>
                <button
                  onClick={() => {
                    setProfileModalOpen(false);
                    setConnectModalOpen(true);
                  }}
                  style={{ width: "100%", background: C.gold, color: "#fff", border: "none", padding: "8px 12px", borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}
                >
                  <Mail size={14} />
                  Connect Email / Google
                </button>
              </div>
            ) : (
              <div style={{ background: "#ECFDF5", border: "1px solid #A7F3D0", borderRadius: 8, padding: 12, marginBottom: 16, textAlign: "left" }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: C.sage, display: "flex", alignItems: "center", gap: 6 }}>
                  <Check size={14} color={C.sage} />
                  Permanently Linked
                </div>
                <div style={{ fontSize: 12, color: C.inkSoft, marginTop: 2 }}>
                  Connected to <strong>{authUser.email}</strong>. Whenever you sign in with this email, your ledger loads automatically.
                </div>
              </div>
            )}

            {/* Household ID Card */}
            <div style={{ background: C.page, border: `1px solid ${C.rule}`, borderRadius: 8, padding: 14, marginBottom: 20 }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: C.inkSoft, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6 }}>
                Household Code
              </div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <span style={{ fontFamily: "'IBM Plex Mono'", fontSize: 17, fontWeight: 700, letterSpacing: "0.08em", color: C.ink }}>
                  {householdId}
                </span>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(householdId);
                    setHeaderCopied(true);
                    setTimeout(() => setHeaderCopied(false), 2000);
                  }}
                  style={{ display: "flex", alignItems: "center", gap: 5, background: C.card, border: `1px solid ${C.rule}`, padding: "6px 10px", borderRadius: 6, fontSize: 12, fontWeight: 600, color: C.ink, cursor: "pointer" }}
                >
                  {headerCopied ? <Check size={13} color={C.sage} /> : <Copy size={13} />}
                  {headerCopied ? "Copied" : "Copy"}
                </button>
              </div>
            </div>

            {/* Actions */}
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <button
                onClick={() => {
                  setProfileModalOpen(false);
                  setTab("join");
                }}
                style={{ width: "100%", background: C.page, border: `1px solid ${C.rule}`, padding: "10px", borderRadius: 8, fontSize: 13, fontWeight: 600, color: C.ink, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}
              >
                <Users size={15} />
                Manage Family & Invites
              </button>

              {currentUser.isAdmin && (
                <button
                  onClick={() => {
                    setProfileModalOpen(false);
                    setTab("join");
                  }}
                  style={{ width: "100%", background: "#FFF5F5", border: `1px solid ${C.clay}40`, padding: "10px", borderRadius: 8, fontSize: 13, fontWeight: 600, color: C.clay, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}
                >
                  <AlertTriangle size={15} />
                  Delete Family Ledger (Admin)
                </button>
              )}

              <button
                onClick={() => {
                  setProfileModalOpen(false);
                  onLogout();
                }}
                style={{ width: "100%", background: "#FEF2F2", border: "1px solid #FECACA", padding: "10px", borderRadius: 8, fontSize: 13, fontWeight: 600, color: C.clay, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}
              >
                <LogOut size={15} />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* In-Place Connect Account Modal */}
      {connectModalOpen && (
        <div style={{ position: "fixed", inset: 0, zIndex: 3000, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.6)", padding: 20 }}>
          <div style={{ background: C.card, borderRadius: 12, padding: 24, width: "100%", maxWidth: 380, position: "relative", boxShadow: "0 20px 40px rgba(0,0,0,0.25)" }}>
            <button
              onClick={() => {
                setConnectModalOpen(false);
                setConnectError("");
                setConnectSuccess("");
              }}
              style={{ position: "absolute", top: 14, right: 14, background: "transparent", border: "none", cursor: "pointer", color: C.inkSoft }}
            >
              <X size={20} />
            </button>

            <div style={{ textAlign: "center", marginBottom: 18 }}>
              <div style={{ width: 44, height: 44, borderRadius: "50%", background: C.gold + "1a", color: C.gold, display: "inline-flex", alignItems: "center", justifyContent: "center", marginBottom: 10 }}>
                <Mail size={22} />
              </div>
              <h3 style={{ margin: "0 0 4px", fontSize: 18, fontWeight: 700, color: C.ink, fontFamily: "'Outfit'" }}>
                Connect {currentUser?.name}
              </h3>
              <p style={{ margin: 0, fontSize: 13, color: C.inkSoft, lineHeight: 1.4 }}>
                Permanently link your family ledger (<strong style={{ fontFamily: "'IBM Plex Mono'", color: C.ink }}>{householdId}</strong>) to your email account.
              </p>
            </div>

            {connectError && (
              <div style={{ background: "#FEF2F2", border: "1px solid #FECACA", color: C.clay, padding: "10px 12px", borderRadius: 8, fontSize: 12, marginBottom: 14 }}>
                {connectError}
              </div>
            )}

            {connectSuccess && (
              <div style={{ background: "#ECFDF5", border: "1px solid #A7F3D0", color: C.sage, padding: "10px 12px", borderRadius: 8, fontSize: 13, fontWeight: 600, display: "flex", alignItems: "center", gap: 6, marginBottom: 14 }}>
                <Check size={16} />
                {connectSuccess}
              </div>
            )}

            {/* Google Sign In */}
            <button
              onClick={handleConnectGoogle}
              disabled={connectLoading}
              style={{ width: "100%", background: "#fff", border: `1px solid ${C.rule}`, padding: "10px 14px", borderRadius: 8, fontSize: 13, fontWeight: 600, color: C.ink, cursor: connectLoading ? "wait" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginBottom: 14 }}
            >
              <GoogleIcon />
              Connect with Google
            </button>

            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
              <div style={{ flex: 1, height: 1, background: C.rule }} />
              <div style={{ fontSize: 11, color: C.inkSoft, fontWeight: 600 }}>OR EMAIL</div>
              <div style={{ flex: 1, height: 1, background: C.rule }} />
            </div>

            {/* Toggle sign in / sign up */}
            <div style={{ display: "flex", background: C.page, borderRadius: 6, padding: 2, marginBottom: 12 }}>
              <button
                type="button"
                onClick={() => setConnectMode("signin")}
                style={{ flex: 1, padding: "6px", border: "none", borderRadius: 5, background: connectMode === "signin" ? C.card : "transparent", color: connectMode === "signin" ? C.ink : C.inkSoft, fontWeight: 600, fontSize: 12, cursor: "pointer" }}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => setConnectMode("signup")}
                style={{ flex: 1, padding: "6px", border: "none", borderRadius: 5, background: connectMode === "signup" ? C.card : "transparent", color: connectMode === "signup" ? C.ink : C.inkSoft, fontWeight: 600, fontSize: 12, cursor: "pointer" }}
              >
                Create Account
              </button>
            </div>

            <form onSubmit={handleConnectEmail} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {connectMode === "signup" && (
                <div>
                  <input
                    type="text"
                    placeholder="Your Name"
                    value={connectName}
                    onChange={(e) => setConnectName(e.target.value)}
                    style={{ width: "100%", border: `1px solid ${C.rule}`, background: C.page, borderRadius: 6, padding: "8px 12px", fontSize: 13, color: C.ink, boxSizing: "border-box", outline: "none" }}
                  />
                </div>
              )}
              <div style={{ position: "relative" }}>
                <Mail size={15} style={{ position: "absolute", left: 10, top: 10, color: C.inkSoft }} />
                <input
                  type="email"
                  required
                  placeholder="you@example.com"
                  value={connectEmail}
                  onChange={(e) => setConnectEmail(e.target.value)}
                  style={{ width: "100%", border: `1px solid ${C.rule}`, background: C.page, borderRadius: 6, padding: "8px 12px 8px 32px", fontSize: 13, color: C.ink, boxSizing: "border-box", outline: "none" }}
                />
              </div>
              <div style={{ position: "relative" }}>
                <Lock size={15} style={{ position: "absolute", left: 10, top: 10, color: C.inkSoft }} />
                <input
                  type="password"
                  required
                  placeholder="Password (min 6 chars)"
                  value={connectPassword}
                  onChange={(e) => setConnectPassword(e.target.value)}
                  style={{ width: "100%", border: `1px solid ${C.rule}`, background: C.page, borderRadius: 6, padding: "8px 12px 8px 32px", fontSize: 13, color: C.ink, boxSizing: "border-box", outline: "none" }}
                />
              </div>
              <button
                type="submit"
                disabled={connectLoading}
                style={{ width: "100%", background: C.gold, color: "#fff", border: "none", padding: "10px", borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: connectLoading ? "wait" : "pointer", marginTop: 4 }}
              >
                {connectLoading ? "Connecting..." : (connectMode === "signin" ? "Connect & Sign In" : "Connect & Create Account")}
              </button>
            </form>
          </div>
        </div>
      )}

      <main className="ll-main">
        {[members, expenses, settlementRequests].some(rows => rows.some(row => row.unreadable)) &&
          <p role="alert">Some private details could not be verified. Amounts remain in totals.
            Reload to retry, edit affected expense descriptions or reject unverified requests.</p>}
        {!loaded || authLoading ? (
          <div style={{ padding: 40, color: C.inkSoft, textAlign: "center" }}>Loading...</div>
        ) : (
          <>
            {/* Incoming Settlement Requests Banner */}
            {settlementRequests.filter(r => r.toId === currentMemberId && r.status === "pending").map(req => {
              const sender = members.find(m => m.id === req.fromId);
              return (
                <div key={req.id} className="ll-card" style={{ padding: 16, borderLeft: `4px solid ${C.gold}`, marginBottom: 20 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 12 }}>
                    {req.reversalOf
                      ? `${sender?.name ?? "Someone"} requests reversal of your ${inr(req.amount)} payment. Accept only to undo this ledger entry. No money moves.`
                      : `${sender?.name ?? "Someone"} reported paying you ${inr(req.amount)} through ${req.method}. Accept only after you receive it.`}
                  </div>
                  <div style={{ display: "flex", gap: 12 }}>
                    <button className="ll-btn-primary" style={{ padding: "8px 16px", flex: 1, fontSize: 13 }} disabled={!!resolving || req.unreadable} onClick={() => handleSettlementAction(req, "accept")}>Accept</button>
                    <button style={{ padding: "8px 16px", flex: 1, fontSize: 13, background: "transparent", border: `1px solid ${C.rule}`, borderRadius: 8, cursor: "pointer", fontWeight: 600 }} disabled={!!resolving} onClick={() => handleSettlementAction(req, "reject")}>Reject</button>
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
                    Confirm you have already paid <strong style={{ color: C.ink }}>{inr(activeSettlementTx.amount)}</strong>. This request records a payment and does not transfer money.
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
                  </div>
                  <div style={{ display: "flex", gap: 12 }}>
                    <button className="ll-btn-primary" style={{ flex: 1 }} disabled={sending} onClick={sendSettlementRequest}>Send Request</button>
                    <button style={{ padding: "14px 20px", flex: 1, background: "transparent", border: `1px solid ${C.rule}`, borderRadius: 8, cursor: "pointer", fontWeight: 600 }} onClick={() => setActiveSettlementTx(null)}>Cancel</button>
                  </div>
                </div>
              </div>
            )}

            {/* DASHBOARD */}
            {tab === "dashboard" && (
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 20 }}>
                  <div>
                    <h2 style={{ fontSize: 24, margin: "0 0 4px", fontWeight: 700, fontFamily: "'Outfit'" }}>Overview</h2>
                    <div style={{ color: C.inkSoft, fontSize: 14 }}>{fmtMonthYear(today)}</div>
                  </div>
                  {canWrite && <button className="ll-btn-primary" style={{ width: "auto", padding: "8px 16px", borderRadius: 24, fontSize: 13 }} onClick={() => { setEditingExpense(null); setTab("expenses"); }}>
                    Add Expense
                  </button>}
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

                    {/* Personal Vault Shortcut Banner */}
                    <div
                      onClick={() => setTab("personal")}
                      style={{
                        background: `${C.gold}12`,
                        border: `1px solid ${C.gold}35`,
                        borderRadius: 14,
                        padding: "12px 16px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        marginBottom: 20,
                        cursor: "pointer",
                        boxShadow: "0 2px 8px rgba(0,0,0,0.02)"
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                        <div style={{ width: 36, height: 36, borderRadius: 10, background: `${C.gold}25`, display: "flex", alignItems: "center", justifyContent: "center" }}>
                          <Wallet size={18} color={C.gold} />
                        </div>
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 700, color: C.ink }}>
                            Personal Finance Vault
                          </div>
                          <div style={{ fontSize: 11, color: C.inkSoft }}>
                            Private salary, investments, and statement import &rarr;
                          </div>
                        </div>
                      </div>
                      <span style={{ fontSize: 12, fontWeight: 700, color: C.gold }}>Open &rarr;</span>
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
                          <ExpenseRow key={e.id} e={e} members={members} currentMemberId={currentMemberId} onEdit={startEdit} onDelete={deleteExpense} {...reversalProps(e)} />
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* EXPENSES (ADD/EDIT FORM) */}
            {tab === "expenses" && canWrite && (
              <div>
                <div style={{ textAlign: "center", marginBottom: 24 }}>
                  <h2 style={{ fontSize: 22, margin: "0 0 8px", fontWeight: 700, fontFamily: "'Outfit'" }}>{editingExpense?.id ? "Edit Expense" : "Add New Expense"}</h2>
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
                    <button aria-label="Previous month" className="ll-btn-ghost" style={{ padding: "6px 12px" }} onClick={() => { setCalAnchor(d => addMonths(d, -1)); setCalSelectedDate(null); }}>
                      <ArrowLeft size={16} />
                    </button>
                    <div style={{ fontWeight: 600, fontSize: 16 }}>{fmtMonthYear(calAnchor)}</div>
                    <button aria-label="Next month" className="ll-btn-ghost" style={{ padding: "6px 12px" }} onClick={() => { setCalAnchor(d => addMonths(d, 1)); setCalSelectedDate(null); }}>
                      <ArrowRightLeft size={16} style={{ transform: "rotate(180deg)" }} />
                    </button>
                  </div>

                  <div className="ll-cal-grid">
                    {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((day, i) => (
                      <div key={i} className="ll-cal-day-header">{day}</div>
                    ))}

                    {calDays.map((d, i) => {
                      const isActive = calSelectedDate && toKey(calSelectedDate) === d.key;
                      const isToday = d.key === dayKey;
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
                      {canWrite && <div style={{ fontSize: 13, color: C.gold, cursor: "pointer", fontWeight: 600, display: "flex", alignItems: "center", gap: 4 }} onClick={() => { setEditingExpense({ date: toKey(calSelectedDate) }); setTab("expenses"); }}>
                        <Plus size={14} /> Add
                      </div>}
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
                      <ExpenseRow key={e.id} e={e} members={members} currentMemberId={currentMemberId} onEdit={startEdit} onDelete={deleteExpense} {...reversalProps(e)} />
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
                  <button aria-label="Previous period" className="ll-btn-ghost" style={{ padding: "6px 12px" }} onClick={() => setHistoryAnchor(d => historyMode === "yearly" ? addYears(d, -1) : addMonths(d, -1))}>
                    <ArrowLeft size={16} />
                  </button>
                  <div style={{ fontWeight: 600, fontSize: 16 }}>{historyStats.title}</div>
                  <button aria-label="Next period" className="ll-btn-ghost" style={{ padding: "6px 12px" }} onClick={() => setHistoryAnchor(d => historyMode === "yearly" ? addYears(d, 1) : addMonths(d, 1))}>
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
                      <React.Suspense fallback={<div role="status">Loading chart...</div>}>
                        <SpendingChart sectors={historyStats.sectors} />
                      </React.Suspense>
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
                    <div style={{ fontSize: 16, fontWeight: 700, fontFamily: "'Outfit'" }}>Settlements (all time)</div>
                  </div>
                  {historyStats.settlements.length === 0 ? (
                    <div style={{ color: C.inkSoft, fontSize: 13, textAlign: "center", padding: 20 }}>All settled up!</div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                      {historyStats.settlements.map(tx => {
                        const pending = settlementRequests.some(r =>
                          r.fromId === tx.fromId && r.toId === tx.toId && r.status === "pending");
                        return (
                        <div key={tx.fromId + "." + tx.toId} className="ll-card ll-payment" style={{ padding: "12px 16px", marginBottom: 0, background: "rgba(0,0,0,0.02)", border: "none", display: "flex", flexWrap: "wrap", overflowWrap: "anywhere", alignItems: "center", gap: 12 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flex: "1 1 220px", minWidth: 0 }}>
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
                          <div style={{ marginLeft: "auto", maxWidth: "100%", fontSize: 16, fontWeight: 700, fontFamily: "'Outfit'", color: C.clay, textAlign: "right" }}>
                            {inr(tx.amount)}
                            {tx.fromId === currentMemberId && canWrite && members.some(m =>
                              m.id === tx.toId && m.authUid && !m.revoked && (m.isAdmin || m.isContributor)) && (
                              <button type="button" disabled={pending} onClick={() => setActiveSettlementTx(tx)}
                                style={{ display: "block", padding: "8px 0", marginLeft: "auto", minHeight: 44, border: 0,
                                  background: "transparent", color: pending ? C.inkSoft : C.gold, fontSize: 14, fontWeight: 600 }}>
                                {pending ? "Pending..." : "Settle Now"}
                              </button>
                            )}
                          </div>
                        </div>
                        );
                      })}
                    </div>
                  )}
                </div>

              </div>
            )}

            {/* PERSONAL VAULT */}
            {tab === "personal" && (
              <PersonalTab today={today} secretKey={personalKey}
                authUser={authUser}
                currentMemberId={currentMemberId}
                householdId={householdId}
                familyExpenses={expenses}
                members={members}
              />
            )}

            {/* JOIN / PROFILE */}
            {tab === "join" && (
              <div>
                {!householdId ? (
                  <JoinTab onLogin={onLogin} authUser={authUser} />
                ) : (
                  <MembersTab
                    householdId={householdId}
                    members={members}
                    expenses={expenses}
                    addMember={addMember}
                    removeMember={removeMember}
                    toggleContributor={toggleContributor}
                    currentMemberId={currentMemberId}
                    authUser={authUser}
                    onOpenConnectAccount={() => setConnectModalOpen(true)}
                    deleteEntireHousehold={deleteEntireHousehold}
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
        {NAV.filter(n => n.id !== "expenses" || canWrite).map((n) => {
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
