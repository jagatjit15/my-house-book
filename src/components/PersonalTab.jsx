import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Wallet, TrendingUp, TrendingDown, Sparkles, Upload, Plus,
  Search, Trash2, Edit2, X, FileText, Lock, ShieldCheck,
  Eye, EyeOff, RefreshCw, AlertTriangle
} from 'lucide-react';
import { collection, onSnapshot, doc, setDoc, deleteDoc, writeBatch, getDocsFromServer } from 'firebase/firestore';
import { db } from '../firebase';
import {
  C, inr, toKey, startOfMonth, endOfMonth, startOfYear, endOfYear,
  computeStats, uid
} from '../utils';
import {
  encryptPersonalTransaction, decryptPersonalTransaction
} from '../crypto';
import { reviewStatement } from "../utils/statementReview.js";
import { parseBankStatement } from '../utils/statementParser';

const INCOME_CATEGORIES = [
  'Salary', 'Freelance / Consulting', 'Business', 'Rental Income',
  'Investment Returns', 'Bonus', 'Refund / Cashback', 'Other Income'
];

const EXPENSE_CATEGORIES = [
  'Food & Dining', 'Shopping', 'Bills & Utilities', 'Transport & Fuel',
  'Health & Medical', 'Entertainment', 'Personal Care', 'Education', 'Travel', 'Self Transfer', 'General Expense'
];

const INVESTMENT_CATEGORIES = [
  'Mutual Funds / SIP', 'Stocks & Equity', 'Fixed Deposit / PPF',
  'Gold & Silver', 'Real Estate', 'Crypto', 'Retirement / NPS', 'Other Investment'
];

export function PersonalTab({ authUser, secretKey, currentMemberId, familyExpenses = [], members = [] }) {
  const [transactions, setTransactions] = useState([]);
  const [period, setPeriod] = useState('this_month'); // 'this_month' | 'this_year' | 'all_time'
  const [filterType, setFilterType] = useState('all'); // 'all' | 'income' | 'expense' | 'investment'
  const [searchQuery, setSearchQuery] = useState('');
  const [includeFamily, setIncludeFamily] = useState(false);

  // Modals state
  const [showAddModal, setShowAddModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showDeleteAllModal, setShowDeleteAllModal] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [isDeletingAll, setIsDeletingAll] = useState(false);
  const [editingTx, setEditingTx] = useState(null);

  // Add/Edit Form State
  const [formType, setFormType] = useState('expense');
  const [formAmount, setFormAmount] = useState('');
  const [formCategory, setFormCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [formDescription, setFormDescription] = useState('');
  const [formDate, setFormDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Statement Import State
  const [parsedRows, setStatementRows] = useState([]);
  const { rows: statementRows, summary: statementSummary } = useMemo(
    () => reviewStatement(parsedRows, transactions), [parsedRows, transactions]
  );
  const [statementFileName, setStatementFileName] = useState('');
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef(null);

  const [syncState, setSyncState] = useState('checking');
  const verified = useRef(false);
  const checking = useRef(null);
  const commitVerified = async commit => {
    // Wait for any newer snapshot (including our previous batch) to finish decrypting.
    while (checking.current) await checking.current;
    if (!verified.current) throw new Error('Personal ledger unavailable');
    return commit();
  };

  // Toggle family inclusion and persist preference
  const handleToggleFamily = () => {
    const next = !includeFamily;
    setIncludeFamily(next);

  };

  // Sync personal transactions
  useEffect(() => {
    let version = 0;
    const fail = () => {
      version++;
      verified.current = false;
      setSyncState('failed');
    };
    const stop = onSnapshot(collection(db, 'users', authUser.uid, 'personalTransactions'),
      { includeMetadataChanges: true }, async snapshot => {
        const attempt = ++version;
        verified.current = false;
        if (snapshot.metadata.fromCache) {
          setSyncState('checking');
          return;
        }
        let pending;
        try {
          pending = Promise.all(snapshot.docs.map(async d =>
            ({ ...await decryptPersonalTransaction(d.data(), secretKey), id: d.id })));
          checking.current = pending;
          const rows = await pending;
          if (attempt !== version) return;
          setTransactions(rows);
          verified.current = true;
          setSyncState('ready');
        } catch {
          if (attempt === version) fail();
        } finally {
          if (checking.current === pending) checking.current = null;
        }
      }, fail);
    return () => { version++; verified.current = false; stop(); };
  }, [authUser.uid, secretKey]);

  // Compute family share for this member based on selected period
  const myFamilyShare = useMemo(() => {
    if (!members.length || !familyExpenses.length) return 0;
    const nonSettlement = familyExpenses.filter(e => e.category !== 'settlement');
    const now = new Date();

    let sKey = '1970-01-01';
    let eKey = '2099-12-31';

    if (period === 'this_month') {
      sKey = toKey(startOfMonth(now));
      eKey = toKey(endOfMonth(now));
    } else if (period === 'this_year') {
      sKey = toKey(startOfYear(now));
      eKey = toKey(endOfYear(now));
    }

    const stats = computeStats(nonSettlement, members, sKey, eKey);
    const myStat = stats.find(s => s.id === currentMemberId);
    return myStat ? myStat.share : 0;
  }, [members, familyExpenses, currentMemberId, period]);

  // Filter transactions by period
  const periodTransactions = useMemo(() => {
    const now = new Date();
    const currentMonthKey = now.toISOString().slice(0, 7); // YYYY-MM
    const currentYearKey = now.toISOString().slice(0, 4); // YYYY

    return transactions.filter(t => {
      if (period === 'this_month') return (t.date || '').startsWith(currentMonthKey);
      if (period === 'this_year') return (t.date || '').startsWith(currentYearKey);
      return true;
    });
  }, [transactions, period]);

  // Accounting aggregates
  const aggregates = useMemo(() => {
    let income = 0;
    let expense = 0;
    let investment = 0;

    periodTransactions.forEach(t => {
      const amt = Number(t.amount) || 0;
      if (t.type === 'income') income += amt;
      else if (t.type === 'investment') investment += amt;
      else if (t.type === 'expense') expense += amt;
    });

    const totalExpense = includeFamily ? (expense + myFamilyShare) : expense;
    // Core user requirement: "investments will deduct from income but not added to expense"
    const netCashInHand = income - totalExpense - investment;

    return {
      income,
      personalExpense: expense,
      familyShare: myFamilyShare,
      totalExpense,
      investment,
      netCashInHand
    };
  }, [periodTransactions, includeFamily, myFamilyShare]);

  // Filtered list for display
  const displayList = useMemo(() => {
    return periodTransactions
      .filter(t => {
        if (filterType !== 'all' && t.type !== filterType) return false;
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const matchDesc = (t.description || '').toLowerCase().includes(q);
          const matchCat = (t.category || '').toLowerCase().includes(q);
          return matchDesc || matchCat;
        }
        return true;
      })
      .sort((a, b) => (a.date < b.date ? 1 : -1));
  }, [periodTransactions, filterType, searchQuery]);

  // Open Add Modal
  const openAddModal = (presetType = 'expense') => {
    setEditingTx(null);
    setFormType(presetType);
    setFormAmount('');
    setFormCategory(presetType === 'income' ? INCOME_CATEGORIES[0] : presetType === 'investment' ? INVESTMENT_CATEGORIES[0] : EXPENSE_CATEGORIES[0]);
    setFormDescription('');
    setFormDate(new Date().toISOString().slice(0, 10));
    setShowAddModal(true);
  };

  // Open Edit Modal
  const openEditModal = (tx) => {
    setEditingTx(tx);
    setFormType(tx.type || 'expense');
    setFormAmount(String(tx.amount || ''));
    setFormCategory(tx.category || (tx.type === 'income' ? INCOME_CATEGORIES[0] : tx.type === 'investment' ? INVESTMENT_CATEGORIES[0] : EXPENSE_CATEGORIES[0]));
    setFormDescription(tx.description || '');
    setFormDate(tx.date || new Date().toISOString().slice(0, 10));
    setShowAddModal(true);
  };

  // Save Add/Edit Transaction
  const handleSaveTransaction = async (e) => {
    e.preventDefault();
    if (!verified.current) return;
    const amt = parseFloat(formAmount);
    if (!amt || amt <= 0) return;

    const txId = editingTx ? editingTx.id : uid();
    const txData = {
      id: txId,
      type: formType,
      amount: amt,
      category: formCategory,
      description: formDescription.trim() || `${formCategory}`,
      date: formDate,
      updatedAt: Date.now()
    };

    // Cloud Firestore save (AES-256 encrypted)
    if (authUser?.uid) {
      try {
        const encrypted = await encryptPersonalTransaction(txData, secretKey);
        await commitVerified(() => setDoc(doc(db, 'users', authUser.uid, 'personalTransactions', txId), encrypted));
      } catch {
        alert('Unable to save this transaction. Please retry.');
        return;
      }
    }

    setShowAddModal(false);
  };

  // Delete Individual Transaction
  const handleDeleteTransaction = async (txId) => {
    if (!verified.current) return;
    if (!window.confirm('Delete this transaction?')) return;


    if (authUser?.uid) {
      try {
        await deleteDoc(doc(db, 'users', authUser.uid, 'personalTransactions', txId));
      } catch {
        alert('Unable to delete this transaction.');
      }
    }
  };

  // Delete All Personal Data (Bulk Wipe with Strict Security Safeguards)
  const handleDeleteAllPersonalData = async () => {
    if (!verified.current) return;
    if (confirmText.trim().toUpperCase() !== 'DELETE ALL') return;

    setIsDeletingAll(true);
    try {
      // Clear cloud records from Firestore in batches
      if (authUser?.uid) {
        const snap = await getDocsFromServer(collection(db, 'users', authUser.uid, 'personalTransactions'));
        const docs = snap.docs;
        const BATCH_SIZE = 400;
        for (let i = 0; i < docs.length; i += BATCH_SIZE) {
          const batch = writeBatch(db);
          docs.slice(i, i + BATCH_SIZE).forEach(d => batch.delete(d.ref));
          await commitVerified(() => batch.commit());
        }
      }

      setShowDeleteAllModal(false);
      setConfirmText('');
    } catch (err) {
      console.error('Error deleting personal transactions:', err);
      alert('Error clearing personal transactions: ' + err.message);
    } finally {
      setIsDeletingAll(false);
    }
  };

  // Handle File Input for Statement Import
  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setStatementRows([]);
    setStatementFileName(file.name);
    setParsing(true);

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const buffer = event.target?.result;
        const { transactions: parsed } = await parseBankStatement(buffer, file.name);
        setStatementRows(parsed);
      } catch (err) {
        alert('Failed to parse statement: ' + err.message);
      } finally {
        setParsing(false);
        // Wipe file input immediately to fulfill zero-cloud-storage guarantee
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.onerror = () => {
      alert('Error reading file.');
      setParsing(false);
    };
    reader.readAsArrayBuffer(file);
  };

  // Commit Statement Import
  const handleCommitImport = async () => {
    if (!verified.current) return;
    const selectedRows = statementRows.filter(r => r.selected);
    if (!selectedRows.length) return;

    setImporting(true);

    const newItems = selectedRows.map(r => ({
      id: r.id || uid(),
      type: r.type,
      amount: r.amount,
      category: r.category,
      description: r.description,
      date: r.date,
      source: 'statement_import',
      createdAt: Date.now()
    }));


    // Cloud sync with encryption
    if (authUser?.uid) {
      try {
        for (let i = 0; i < newItems.length; i += 200) {
          const batch = writeBatch(db);
          await Promise.all(newItems.slice(i, i + 200).map(async item => {
            const enc = await encryptPersonalTransaction(item, secretKey);
            batch.set(doc(db, 'users', authUser.uid, 'personalTransactions', item.id), enc);
          }));
          await commitVerified(() => batch.commit());
        }
      } catch {
        setImporting(false);
        alert('Import incomplete. Review saved transactions before retrying.');
        return;
      }
    }

    setImporting(false);
    setShowImportModal(false);
    setStatementRows([]);
    setStatementFileName('');
  };

  if (syncState !== 'ready') return <section className="privacy-box" role="alert">
    {syncState === 'failed' ? 'Unable to verify personal records. Changes are disabled.' : 'Checking personal records with the server...'}
    <button onClick={() => location.reload()}>Reload</button>
  </section>;

  return (
    <div style={{ maxWidth: 880, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="ll-card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 42, height: 42, borderRadius: 12, background: `${C.gold}15`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Wallet size={22} color={C.gold} />
            </div>
            <div>
              <div style={{ fontSize: 18, fontWeight: 700, color: C.ink, fontFamily: "'Outfit'" }}>
                Personal Vault
              </div>
              <div style={{ fontSize: 12, color: C.inkSoft, display: 'flex', alignItems: 'center', gap: 5 }}>
                <Lock size={12} color={C.sage} />
                <span>Private to you &bull; Hidden from family members</span>
              </div>
            </div>
          </div>

          {/* Action buttons */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              onClick={() => {
                setStatementRows([]);
                setShowImportModal(true);
              }}
              style={{ display: 'flex', alignItems: 'center', gap: 6, background: C.card, border: `1px solid ${C.rule}`, color: C.ink, padding: '8px 14px', borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
            >
              <Upload size={14} />
              Import Statement
            </button>

            <button
              onClick={() => openAddModal('expense')}
              style={{ display: 'flex', alignItems: 'center', gap: 6, background: C.gold, border: 'none', color: '#fff', padding: '8px 16px', borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
            >
              <Plus size={15} />
              Add Transaction
            </button>
          </div>
        </div>

        {/* Period Selector Tabs */}
        <div style={{ display: 'flex', background: C.page, borderRadius: 8, padding: 3, border: `1px solid ${C.rule}` }}>
          {[
            { id: 'this_month', label: 'This Month' },
            { id: 'this_year', label: 'This Year' },
            { id: 'all_time', label: 'All Time' }
          ].map(p => (
            <button
              key={p.id}
              onClick={() => setPeriod(p.id)}
              style={{
                flex: 1,
                padding: '6px 12px',
                border: 'none',
                borderRadius: 6,
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
                background: period === p.id ? C.card : 'transparent',
                color: period === p.id ? C.ink : C.inkSoft,
                boxShadow: period === p.id ? '0 1px 3px rgba(0,0,0,0.06)' : 'none'
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Summary Stat Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
        {/* Income Card */}
        <div className="ll-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 12, color: C.inkSoft, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Income
            </span>
            <div style={{ width: 28, height: 28, borderRadius: 8, background: `${C.sage}15`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <TrendingUp size={16} color={C.sage} />
            </div>
          </div>
          <div style={{ fontSize: 22, fontWeight: 700, color: C.sage, fontFamily: "'Outfit'" }}>
            {inr(aggregates.income)}
          </div>
          <div style={{ fontSize: 11, color: C.inkSoft }}>
            Salary, returns &amp; credits
          </div>
        </div>

        {/* Expenses Card */}
        <div className="ll-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 12, color: C.inkSoft, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Total Expenses
            </span>
            <div style={{ width: 28, height: 28, borderRadius: 8, background: `${C.clay}15`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <TrendingDown size={16} color={C.clay} />
            </div>
          </div>
          <div style={{ fontSize: 22, fontWeight: 700, color: C.clay, fontFamily: "'Outfit'" }}>
            {inr(aggregates.totalExpense)}
          </div>
          <div style={{ fontSize: 11, color: C.inkSoft }}>
            Personal: {inr(aggregates.personalExpense)} {includeFamily ? `+ Family: ${inr(aggregates.familyShare)}` : ''}
          </div>
        </div>

        {/* Investments Card */}
        <div className="ll-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 12, color: C.inkSoft, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Investments
            </span>
            <div style={{ width: 28, height: 28, borderRadius: 8, background: '#8B5CF615', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Sparkles size={16} color="#8B5CF6" />
            </div>
          </div>
          <div style={{ fontSize: 22, fontWeight: 700, color: '#8B5CF6', fontFamily: "'Outfit'" }}>
            {inr(aggregates.investment)}
          </div>
          <div style={{ fontSize: 11, color: C.inkSoft }}>
            Deducted from income, not in expenses
          </div>
        </div>

        {/* Net Cash in Hand */}
        <div className="ll-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 8, background: aggregates.netCashInHand >= 0 ? `${C.sage}08` : `${C.clay}08` }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 12, color: C.inkSoft, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Net Balance
            </span>
            <div style={{ width: 28, height: 28, borderRadius: 8, background: `${aggregates.netCashInHand >= 0 ? C.sage : C.clay}15`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Wallet size={16} color={aggregates.netCashInHand >= 0 ? C.sage : C.clay} />
            </div>
          </div>
          <div style={{ fontSize: 22, fontWeight: 700, color: aggregates.netCashInHand >= 0 ? C.sage : C.clay, fontFamily: "'Outfit'" }}>
            {inr(aggregates.netCashInHand)}
          </div>
          <div style={{ fontSize: 11, color: C.inkSoft }}>
            Income - (Expenses + Investments)
          </div>
        </div>
      </div>

      {/* Include Family Expense Toggle Banner */}
      <div className="ll-card" style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {includeFamily ? <Eye size={18} color={C.gold} /> : <EyeOff size={18} color={C.inkSoft} />}
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, color: C.ink }}>
              Include Family Expense Share ({inr(aggregates.familyShare)})
            </div>
            <div style={{ fontSize: 11, color: C.inkSoft }}>
              {includeFamily
                ? 'Your shared household expenses are currently included in your total expense calculation.'
                : 'Showing only your standalone personal expenses. Family expenses are excluded.'}
            </div>
          </div>
        </div>
        <button
          onClick={handleToggleFamily}
          style={{
            padding: '6px 14px',
            borderRadius: 20,
            fontSize: 12,
            fontWeight: 600,
            border: `1px solid ${includeFamily ? C.gold : C.rule}`,
            background: includeFamily ? `${C.gold}15` : 'transparent',
            color: includeFamily ? C.gold : C.inkSoft,
            cursor: 'pointer'
          }}
        >
          {includeFamily ? 'Family Included' : 'Exclude Family'}
        </button>
      </div>

      {/* Filter Tabs & Search Bar */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', gap: 6, background: C.page, padding: 3, borderRadius: 8, border: `1px solid ${C.rule}` }}>
            {[
              { id: 'all', label: 'All' },
              { id: 'income', label: 'Income' },
              { id: 'expense', label: 'Expenses' },
              { id: 'investment', label: 'Investments' }
            ].map(f => (
              <button
                key={f.id}
                onClick={() => setFilterType(f.id)}
                style={{
                  padding: '5px 12px',
                  border: 'none',
                  borderRadius: 6,
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  background: filterType === f.id ? C.card : 'transparent',
                  color: filterType === f.id ? C.ink : C.inkSoft,
                  boxShadow: filterType === f.id ? '0 1px 3px rgba(0,0,0,0.06)' : 'none'
                }}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div style={{ position: 'relative', width: 220 }}>
            <Search size={14} color={C.inkSoft} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)' }} />
            <input
              type="text"
              placeholder="Search narration or category..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              style={{
                width: '100%',
                padding: '6px 10px 6px 30px',
                borderRadius: 8,
                border: `1px solid ${C.rule}`,
                background: C.card,
                fontSize: 12,
                outline: 'none'
              }}
            />
          </div>
        </div>

        {/* Transactions Card List */}
        {displayList.length === 0 ? (
          <div className="ll-card" style={{ padding: 40, textAlign: 'center', color: C.inkSoft, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
            <FileText size={32} color={C.inkSoft} style={{ opacity: 0.5 }} />
            <div style={{ fontSize: 14, fontWeight: 600 }}>No personal transactions found</div>
            <div style={{ fontSize: 12 }}>
              Add a transaction or import your bank statement CSV to get started.
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
              <button
                onClick={() => {
                  setStatementRows([]);
                  setShowImportModal(true);
                }}
                className="ll-btn-primary"
                style={{ fontSize: 12, padding: '6px 14px' }}
              >
                <Upload size={13} style={{ marginRight: 6, display: 'inline' }} />
                Import Statement
              </button>
              <button
                onClick={() => openAddModal('expense')}
                style={{ fontSize: 12, padding: '6px 14px', background: 'transparent', border: `1px solid ${C.rule}`, borderRadius: 8, cursor: 'pointer', fontWeight: 600 }}
              >
                <Plus size={13} style={{ marginRight: 4, display: 'inline' }} />
                Add Record
              </button>
            </div>
          </div>
        ) : (
          <div className="ll-card" style={{ padding: 0, overflow: 'hidden' }}>
            {displayList.map((item, idx) => {
              const isIncome = item.type === 'income';
              const isInvestment = item.type === 'investment';
              const badgeColor = isIncome ? C.sage : isInvestment ? '#8B5CF6' : C.clay;

              return (
                <div
                  key={item.id || idx}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '12px 16px',
                    borderBottom: idx !== displayList.length - 1 ? `1px solid ${C.rule}` : 'none',
                    gap: 12
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                    <div style={{ width: 36, height: 36, borderRadius: 10, background: `${badgeColor}15`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      {isIncome ? <TrendingUp size={18} color={badgeColor} /> : isInvestment ? <Sparkles size={18} color={badgeColor} /> : <TrendingDown size={18} color={badgeColor} />}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: C.ink, textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                        {item.description || item.category}
                      </div>
                      <div style={{ fontSize: 11, color: C.inkSoft, display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                        <span>{item.date}</span>
                        <span>&bull;</span>
                        <span style={{ color: badgeColor, fontWeight: 500 }}>{item.category}</span>
                        {item.source === 'statement_import' && (
                          <>
                            <span>&bull;</span>
                            <span style={{ color: C.inkSoft }}>Imported</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexShrink: 0 }}>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: 14, fontWeight: 700, color: badgeColor }}>
                        {isIncome ? '+' : '-'}{inr(item.amount)}
                      </div>
                      <div style={{ fontSize: 10, textTransform: 'uppercase', color: C.inkSoft, letterSpacing: '0.04em' }}>
                        {item.type}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        onClick={() => openEditModal(item)}
                        style={{ background: 'transparent', border: 'none', color: C.inkSoft, cursor: 'pointer', padding: 4 }}
                        title="Edit"
                      >
                        <Edit2 size={14} />
                      </button>
                      <button
                        onClick={() => handleDeleteTransaction(item.id)}
                        style={{ background: 'transparent', border: 'none', color: C.clay, cursor: 'pointer', padding: 4 }}
                        title="Delete"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Danger Zone / Reset Vault Footer */}
      {transactions.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 18px', background: C.card, border: `1px dashed ${C.rule}`, borderRadius: 10, flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Lock size={15} color={C.inkSoft} />
            <span style={{ fontSize: 12, color: C.inkSoft }}>
              Personal Vault has {transactions.length} record{transactions.length === 1 ? '' : 's'}. Need a fresh start?
            </span>
          </div>
          <button
            onClick={() => {
              setConfirmText('');
              setShowDeleteAllModal(true);
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              background: 'transparent',
              border: `1px solid ${C.clay}40`,
              color: C.clay,
              padding: '6px 12px',
              borderRadius: 6,
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer'
            }}
          >
            <Trash2 size={13} />
            <span>Delete All Personal Data</span>
          </button>
        </div>
      )}

      {/* Add / Edit Transaction Modal */}
      {showAddModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div className="ll-card" style={{ width: '100%', maxWidth: 440, padding: 22, margin: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h3 style={{ margin: 0, fontFamily: "'Outfit'", fontSize: 18 }}>
                {editingTx ? 'Edit Transaction' : 'Add Personal Transaction'}
              </h3>
              <button onClick={() => setShowAddModal(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: C.inkSoft }}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveTransaction} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Type Switcher */}
              <div>
                <label className="ll-label">Transaction Type</label>
                <div style={{ display: 'flex', gap: 6, background: C.page, padding: 3, borderRadius: 8 }}>
                  {[
                    { id: 'expense', label: 'Expense', color: C.clay },
                    { id: 'income', label: 'Income', color: C.sage },
                    { id: 'investment', label: 'Investment', color: '#8B5CF6' }
                  ].map(t => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setFormType(t.id);
                        setFormCategory(t.id === 'income' ? INCOME_CATEGORIES[0] : t.id === 'investment' ? INVESTMENT_CATEGORIES[0] : EXPENSE_CATEGORIES[0]);
                      }}
                      style={{
                        flex: 1,
                        padding: '8px 10px',
                        border: 'none',
                        borderRadius: 6,
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                        background: formType === t.id ? t.color : 'transparent',
                        color: formType === t.id ? '#fff' : C.inkSoft
                      }}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Amount */}
              <div>
                <label className="ll-label">Amount (₹)</label>
                <input
                  type="number"
                  step="any"
                  placeholder="0.00"
                  required
                  value={formAmount}
                  onChange={e => setFormAmount(e.target.value)}
                  className="ll-input"
                  style={{ fontSize: 18, fontWeight: 700 }}
                  autoFocus
                />
              </div>

              {/* Category */}
              <div>
                <label className="ll-label">Category</label>
                <select
                  value={formCategory}
                  onChange={e => setFormCategory(e.target.value)}
                  className="ll-input"
                >
                  {(formType === 'income' ? INCOME_CATEGORIES : formType === 'investment' ? INVESTMENT_CATEGORIES : EXPENSE_CATEGORIES).map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              {/* Description */}
              <div>
                <label className="ll-label">Description / Note</label>
                <input
                  type="text"
                  placeholder="e.g. Monthly Salary, Groceries, SIP"
                  value={formDescription}
                  onChange={e => setFormDescription(e.target.value)}
                  className="ll-input"
                />
              </div>

              {/* Date */}
              <div>
                <label className="ll-label">Date</label>
                <input
                  type="date"
                  required
                  value={formDate}
                  onChange={e => setFormDate(e.target.value)}
                  className="ll-input"
                />
              </div>

              {/* Action buttons */}
              <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  style={{ flex: 1, padding: 10, background: 'transparent', border: `1px solid ${C.rule}`, borderRadius: 8, cursor: 'pointer', fontWeight: 600 }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="ll-btn-primary"
                  style={{ flex: 1, padding: 10 }}
                >
                  {editingTx ? 'Update' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bank Statement Upload & Extraction Modal */}
      {showImportModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div className="ll-card" style={{ width: '100%', maxWidth: 760, maxHeight: '90vh', overflowY: 'auto', padding: 22, margin: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 style={{ margin: '0 0 4px', fontFamily: "'Outfit'", fontSize: 18 }}>
                  Import Bank Statement
                </h3>
                <div style={{ fontSize: 12, color: C.inkSoft }}>
                  Extract income, expenses, and investments directly into your private vault.
                </div>
              </div>
              <button onClick={() => setShowImportModal(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: C.inkSoft }}>
                <X size={18} />
              </button>
            </div>

            {/* Zero-Cloud Privacy Guarantee Banner */}
            <div style={{ background: '#ECFDF5', border: '1px solid #A7F3D0', padding: '10px 14px', borderRadius: 8, display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: '#065F46' }}>
              <ShieldCheck size={18} style={{ flexShrink: 0 }} />
              <div>
                The statement file stays in this browser. Selected transactions are saved to your private cloud account when you import them.
              </div>
            </div>

            {/* File Dropzone */}
            <div
              onClick={() => fileInputRef.current?.click()}
              style={{
                border: `2px dashed ${C.gold}`,
                borderRadius: 12,
                padding: '24px 16px',
                textAlign: 'center',
                cursor: 'pointer',
                background: `${C.gold}05`,
                transition: 'all 0.2s'
              }}
            >
              <Upload size={28} color={C.gold} style={{ margin: '0 auto 8px' }} />
              <div style={{ fontSize: 14, fontWeight: 600, color: C.ink }}>
                {statementFileName ? statementFileName : 'Click to select Statement (.pdf, .xlsx, .xls, .csv, .tsv, .json, .ofx, .qfx, .qif)'}
              </div>
              <div style={{ fontSize: 12, color: C.inkSoft, marginTop: 4 }}>
                Supports PDF, Excel (.xlsx, .xls), CSV, TSV, JSON, OFX, and all bank &amp; PhonePe statements (PhonePe, Paytm, HDFC, SBI, ICICI, Axis, Kotak, Money Manager, etc.)
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.csv,.xlsx,.xls,.tsv,.txt,.json,.ofx,.qfx,.qif,.ods,.xlsb,.xlsm"
                onChange={handleFileUpload}
                style={{ display: 'none' }}
              />
            </div>

            {parsing && (
              <div style={{ textAlign: 'center', padding: 20, color: C.inkSoft, fontSize: 13, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                <RefreshCw size={16} className="spin" />
                Parsing statement details in memory...
              </div>
            )}

            {/* Extracted Preview Table */}
            {statementRows.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {/* Summary bar */}
                {statementSummary && (
                  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', background: C.page, padding: '10px 14px', borderRadius: 8, fontSize: 12, fontWeight: 600 }}>
                    <span style={{ color: C.ink }}>Selected: {statementSummary.selected} of {statementRows.length}</span>
                    <span style={{ color: C.sage }}>Income: {inr(statementSummary.totalIncome)}</span>
                    <span style={{ color: C.clay }}>Expenses: {inr(statementSummary.totalExpense)}</span>
                    <span style={{ color: '#8B5CF6' }}>Investments: {inr(statementSummary.totalInvestment)}</span>
                  </div>
                )}

                <div style={{ fontSize: 12, fontWeight: 600, color: C.inkSoft }}>
                  Credits count as income. Debits count as expenses unless identified as investments.
                  {statementSummary.duplicates > 0 && (
                    <div role="status" style={{ marginTop: 6, color: C.clay }}>
                      Possible duplicates: {statementSummary.duplicates}. Unchecked by default. Select individually to include.
                    </div>
                  )}
                </div>

                <div style={{ maxHeight: 280, overflowY: 'auto', border: `1px solid ${C.rule}`, borderRadius: 8 }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                    <thead style={{ background: C.page, position: 'sticky', top: 0 }}>
                      <tr style={{ textAlign: 'left', borderBottom: `1px solid ${C.rule}` }}>
                        <th style={{ padding: '8px 10px', width: 30 }}>
                          <input
                            type="checkbox"
                            aria-label="Select all new transactions"
                            disabled={statementRows.every(r => r.duplicate)}
                            checked={statementRows.some(r => !r.duplicate) && statementRows.every(r => r.duplicate || r.selected)}
                            onChange={e => {
                              const checked = e.target.checked;
                              setStatementRows(prev => prev.map((r, i) => statementRows[i].duplicate ? r : { ...r, choice: checked ? undefined : false }));
                            }}
                          />
                        </th>
                        <th style={{ padding: '8px 10px' }}>Date</th>
                        <th style={{ padding: '8px 10px' }}>Narration</th>
                        <th style={{ padding: '8px 10px' }}>Type</th>
                        <th style={{ padding: '8px 10px' }}>Category</th>
                        <th style={{ padding: '8px 10px', textAlign: 'right' }}>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {statementRows.map((row, idx) => (
                        <tr key={row.id || idx} style={{ borderBottom: `1px solid ${C.rule}`, opacity: row.selected ? 1 : 0.75 }}>
                          <td style={{ padding: '8px 10px' }}>
                            <input
                              type="checkbox"
                              checked={row.selected}
                              onChange={() => {
                                setStatementRows(prev => {
                                  const next = [...prev];
                                  next[idx] = { ...next[idx], choice: row.selected ? false : (row.duplicate ? true : undefined) };
                                  return next;
                                });
                              }}
                            />
                          </td>
                          <td style={{ padding: '8px 10px', whiteSpace: 'nowrap' }}>{row.date}</td>
                          <td style={{ padding: '8px 10px', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {row.duplicate && <strong style={{ display: 'block', color: C.clay }}>{row.duplicate}</strong>}
                            {row.description}
                          </td>
                          <td style={{ padding: '8px 10px' }}>
                            <select
                              value={row.type}
                              onChange={e => {
                                const newType = e.target.value;
                                setStatementRows(prev => {
                                  const next = [...prev];
                                  next[idx] = {
                                    ...next[idx],
                                    type: newType,
                                    category: newType === 'income' ? INCOME_CATEGORIES[0] : newType === 'investment' ? INVESTMENT_CATEGORIES[0] : EXPENSE_CATEGORIES[0]
                                  };
                                  return next;
                                });
                              }}
                              style={{ padding: '3px 6px', fontSize: 11, borderRadius: 4, border: `1px solid ${C.rule}` }}
                            >
                              <option value="expense">Expense</option>
                              <option value="income">Income</option>
                              <option value="investment">Investment</option>
                            </select>
                          </td>
                          <td style={{ padding: '8px 10px' }}>
                            <span style={{ fontSize: 11, color: C.inkSoft }}>{row.category}</span>
                          </td>
                          <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 600, color: row.type === 'income' ? C.sage : row.type === 'investment' ? '#8B5CF6' : C.clay }}>
                            {inr(row.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Import Submit Button */}
                <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 10 }}>
                  <button
                    onClick={() => {
                      setStatementRows([]);
                      setShowImportModal(false);
                    }}
                    style={{ padding: '8px 16px', background: 'transparent', border: `1px solid ${C.rule}`, borderRadius: 8, cursor: 'pointer', fontWeight: 600 }}
                  >
                    Cancel
                  </button>

                  <button
                    onClick={handleCommitImport}
                    disabled={importing || !statementRows.some(r => r.selected)}
                    className="ll-btn-primary"
                    style={{ padding: '8px 20px', cursor: (importing || !statementRows.some(r => r.selected)) ? 'not-allowed' : 'pointer' }}
                  >
                    {importing ? 'Importing...' : `Import ${statementRows.filter(r => r.selected).length} Transactions`}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Secure Delete All Personal Data Modal */}
      {showDeleteAllModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div className="ll-card" style={{ width: '100%', maxWidth: 460, padding: 24, margin: 0, display: 'flex', flexDirection: 'column', gap: 16, border: `1px solid ${C.clay}40` }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{ width: 44, height: 44, borderRadius: 12, background: `${C.clay}15`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <AlertTriangle size={24} color={C.clay} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontFamily: "'Outfit'", fontSize: 18, color: C.ink }}>
                    Delete All Personal Data
                  </h3>
                  <div style={{ fontSize: 12, color: C.inkSoft }}>
                    Irreversible action &bull; Permanent vault wipe
                  </div>
                </div>
              </div>
              <button
                onClick={() => {
                  if (!isDeletingAll) {
                    setShowDeleteAllModal(false);
                    setConfirmText('');
                  }
                }}
                disabled={isDeletingAll}
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: C.inkSoft }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Warning Box */}
            <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 8, padding: '12px 14px', fontSize: 13, color: '#991B1B', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontWeight: 700 }}>
                ⚠️ You are about to permanently delete {transactions.length} personal record{transactions.length === 1 ? '' : 's'}.
              </div>
              <div style={{ fontSize: 12, lineHeight: 1.4 }}>
                This will wipe all personal income, expenses, and investments from your private vault and encrypted cloud storage.
              </div>
            </div>

            <div style={{ background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: 8, padding: '10px 14px', fontSize: 12, color: '#166534', display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldCheck size={16} style={{ flexShrink: 0 }} />
              <div>
                <strong>Safe from family ledger:</strong> Shared family expenses, family dashboard, and household members will <strong>not</strong> be touched.
              </div>
            </div>

            {/* Confirmation Phrase Input */}
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: C.ink, marginBottom: 6 }}>
                To confirm permanent deletion, please type <span style={{ color: C.clay, fontFamily: 'monospace', fontWeight: 800 }}>DELETE ALL</span> below:
              </label>
              <input
                type="text"
                value={confirmText}
                onChange={e => setConfirmText(e.target.value)}
                placeholder="Type DELETE ALL to confirm"
                disabled={isDeletingAll}
                className="ll-input"
                style={{
                  borderColor: confirmText.trim().toUpperCase() === 'DELETE ALL' ? C.clay : C.rule,
                  fontWeight: 600,
                  letterSpacing: '0.5px'
                }}
                autoFocus
              />
            </div>

            {/* Action Buttons */}
            <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
              <button
                type="button"
                onClick={() => {
                  setShowDeleteAllModal(false);
                  setConfirmText('');
                }}
                disabled={isDeletingAll}
                style={{ flex: 1, padding: '10px 14px', background: 'transparent', border: `1px solid ${C.rule}`, borderRadius: 8, cursor: 'pointer', fontWeight: 600 }}
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleDeleteAllPersonalData}
                disabled={confirmText.trim().toUpperCase() !== 'DELETE ALL' || isDeletingAll}
                style={{
                  flex: 1.4,
                  padding: '10px 16px',
                  background: confirmText.trim().toUpperCase() === 'DELETE ALL' ? C.clay : '#D1D5DB',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 8,
                  fontWeight: 600,
                  fontSize: 13,
                  cursor: (confirmText.trim().toUpperCase() === 'DELETE ALL' && !isDeletingAll) ? 'pointer' : 'not-allowed',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  transition: 'background 0.2s'
                }}
              >
                {isDeletingAll ? (
                  <>
                    <RefreshCw size={14} className="spin" />
                    <span>Purging Vault...</span>
                  </>
                ) : (
                  <>
                    <Trash2 size={14} />
                    <span>Delete All Data</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
