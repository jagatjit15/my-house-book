import * as XLSX from 'xlsx';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { uid } from '../utils.js';

const MONTH_MAP = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
  january: 1, february: 2, march: 3, april: 4, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12
};

/**
 * Formats a JS Date using local calendar units to prevent timezone date shifts.
 */
function formatLocalDate(d) {
  if (!d || isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Normalizes any date format into YYYY-MM-DD.
 * Supports:
 * - Date instances
 * - Excel date numbers (e.g. 45657 -> 2024-12-31)
 * - Unix timestamps in ms or s
 * - Named months: '15-Jan-2026', '15 Jan 2026', '15-JAN-26', '15/Jan/2026', '15 Sep, 2025'
 * - Slash/dash/dot: 'DD/MM/YYYY', 'YYYY/MM/DD', 'DD-MM-YYYY', 'DD.MM.YYYY', 'MM/DD/YYYY'
 * - Compact integers: '20260115', '15012026'
 */
export function normalizeDate(val) {
  if (!val && val !== 0) return new Date().toISOString().slice(0, 10);

  // 1. JS Date instance
  if (val instanceof Date && !isNaN(val.getTime())) {
    return formatLocalDate(val);
  }

  // 2. Numeric representations
  if (typeof val === 'number') {
    // Excel serial date (e.g. 45657 for 2024-12-31)
    if (val > 20000 && val < 75000) {
      const d = new Date(Math.round((val - 25569) * 86400 * 1000));
      if (!isNaN(d.getTime())) return formatLocalDate(d);
    }
    // Unix timestamp in ms
    if (val > 1e11) {
      const d = new Date(val);
      if (!isNaN(d.getTime())) return formatLocalDate(d);
    }
    // Unix timestamp in seconds
    if (val > 1e9 && val < 2.5e9) {
      const d = new Date(val * 1000);
      if (!isNaN(d.getTime())) return formatLocalDate(d);
    }
  }

  const str = String(val).trim().replace(/"/g, '');
  if (!str) return new Date().toISOString().slice(0, 10);

  // 3. ISO format: YYYY-MM-DD or YYYY/MM/DD
  let m = str.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  if (m) {
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }

  // 4. Named month formats: '15-Jan-2026', '15 Jan 2026', '15-JAN-26', '15/Jan/2026', '15 Sep, 2025'
  m = str.match(/^(\d{1,2})[-/\s.,]+([a-zA-Z]{3,9})[-/\s.,]+(\d{2,4})/);
  if (m) {
    const day = m[1].padStart(2, '0');
    const moStr = m[2].toLowerCase();
    const moNum = MONTH_MAP[moStr] || 1;
    let yr = m[3];
    if (yr.length === 2) yr = '20' + yr;
    return `${yr}-${String(moNum).padStart(2, '0')}-${day}`;
  }

  // Named month first: 'Jan 15, 2026', 'January 15 2026', 'Sep 15, 2025'
  m = str.match(/^([a-zA-Z]{3,9})[-/\s.,]+(\d{1,2})(?:st|nd|rd|th)?(?:,)?[-/\s.,]+(\d{2,4})/);
  if (m) {
    const moStr = m[1].toLowerCase();
    const moNum = MONTH_MAP[moStr] || 1;
    const day = m[2].padStart(2, '0');
    let yr = m[3];
    if (yr.length === 2) yr = '20' + yr;
    return `${yr}-${String(moNum).padStart(2, '0')}-${day}`;
  }

  // 5. Slash/Hyphen/Dot dates: DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, or MM/DD/YYYY
  m = str.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) {
    let p1 = parseInt(m[1], 10);
    let p2 = parseInt(m[2], 10);
    let yr = m[3];
    if (yr.length === 2) yr = '20' + yr;

    let day = p1;
    let mo = p2;

    // Disambiguate if p2 > 12 (must be MM/DD/YYYY)
    if (p2 > 12 && p1 <= 12) {
      day = p2;
      mo = p1;
    }

    return `${yr}-${String(mo).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  // 6. Compact numeric dates: 20260115 (YYYYMMDD)
  m = str.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) {
    return `${m[1]}-${m[2]}-${m[3]}`;
  }

  // 7. General JS Date parse fallback using local calendar
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    return formatLocalDate(parsed);
  }

  return new Date().toISOString().slice(0, 10);
}

/**
 * Cleans monetary amount string and extracts sign metadata.
 * Supports:
 * - Standard: 1234.56
 * - Indian numbering: 1,23,456.78
 * - European decimal: 1.234,56 or 1234,56
 * - Currency symbols: ₹, $, €, £, Rs., INR, /-
 * - Accounting negative parentheses: (5,000.00)
 * - Dr / Cr tags: 5000 Dr, 5000 Cr
 */
export function cleanAmountWithMeta(val) {
  if (typeof val === 'number') {
    return {
      amount: Math.abs(val),
      isNegative: val < 0,
      rawSign: val < 0 ? 'dr' : (val > 0 ? 'cr' : null)
    };
  }

  if (!val || typeof val !== 'string') {
    return { amount: 0, isNegative: false, rawSign: null };
  }

  const str = val.trim();
  if (!str) return { amount: 0, isNegative: false, rawSign: null };

  const isDr = /\b(dr|debit)\b|\(dr\)/i.test(str);
  const isCr = /\b(cr|credit)\b|\(cr\)/i.test(str);
  const isParentheses = /^\(.*\)$/.test(str);
  const isLeadingMinus = /^-/.test(str);

  // Clean currency symbols, signs, labels
  let cleaned = str.replace(/[₹$€£RsINR\s/]/gi, '');
  cleaned = cleaned.replace(/[()]/g, '');
  cleaned = cleaned.replace(/\b(dr|cr|debit|credit)\b/gi, '');

  // Detect European decimal separator (e.g. 1.234,56 or 1234,56)
  if (/^\d{1,3}(\.\d{3})*,\d{2}$/.test(cleaned) || /^\d+,\d{2}$/.test(cleaned)) {
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else {
    // Standard US / Indian commas (e.g. 1,23,456.78 or 123,456.78)
    cleaned = cleaned.replace(/,/g, '');
  }

  const num = parseFloat(cleaned);
  const finalNum = isNaN(num) ? 0 : Math.abs(num);
  const isNegative = isLeadingMinus || isParentheses || isDr;

  return {
    amount: finalNum,
    isNegative,
    rawSign: isCr ? 'cr' : (isDr ? 'dr' : null)
  };
}

/**
 * Detects if a text represents an investment, wealth creation, or self-transfer/savings.
 * IMPORTANT USER RULE: Investments deduct from income but are NEVER added to expenses!
 */
export function isInvestmentKeyword(text) {
  const upper = (text || '').toUpperCase();

  // If debt/bill/EMI/loan/creditcard payment, it is strictly an expense, NEVER an investment
  if (/EMI|LOAN|INSURANCE|PREMIUM|\bLIC\b|CRD-PMNT|CREDIT CARD|BILL/i.test(upper)) {
    return false;
  }

  // Self transfers are EXPENSES as requested by user, NOT investments
  if (/TRANSFER TO SELF|SELF TRANSFER|OWN A\/C|OWN ACCOUNT|TO OWN|TRF TO OWN|\bTO SELF\b|\bMY A\/C\b/i.test(upper)) {
    return false;
  }

  // Broker / Stock Trading platforms
  if (/INDSTOCKS|RAISE SECURITIES|DHAN\b|ZERODHA|GROWW|UPSTOX|KITE\b|IND MONEY|INDMONEY|ANGEL ONE|5PAISA|SHAREKHAN|MOTILAL|ICICIDIRECT|KOTAK SEC|HDFC SEC|GEOJIT|PAYTM MONEY|SMALLCASE|WINT WEALTH/i.test(upper)) {
    return true;
  }

  // Asset classes & schemes
  if (/\bSIP\b|MUTUAL|EQUITY|\bSTOCK\b|\bSTOCKS\b|\bDEMAT\b|\bSECURIT\b|\bIPO\b|\bETF\b|GOLD|SGB|SOVEREIGN GOLD|SAFEGOLD|MMTC|CRYPTO|BINANCE|COINDCX|COINSWITCH|WAZIRX/i.test(upper)) {
    return true;
  }

  // Deposits & Fixed returns / Pension
  if (/\bPPF\b|SID-RD|MBB-RD|SID-TD|MBB-TD|AUTOSWEEP|SWEEP TRF|AUTO SWEEP|MOD BAL|\bTERM DEP\b|\bRECURRING DEP\b|\bFIXED DEP\b|\bNPS\b|\bAPY\b|\bPLI\b|\bSSY\b|SUKANYA/i.test(upper)) {
    return true;
  }

  return false;
}

/**
 * Intelligent categorization based on narration keywords.
 */
export function detectTypeAndCategoryFromNarration(narration, debit = 0, credit = 0, accountHolder = '') {
  const upper = (narration || '').toUpperCase();

  // 1. Check Investment & Savings (deducts from net balance, not in expenses)
  if (isInvestmentKeyword(upper)) {
    let cat = 'Other Investment';
    if (upper.includes('SIP') || upper.includes('MUTUAL') || upper.includes('MF')) cat = 'Mutual Funds / SIP';
    else if (upper.includes('STOCK') || upper.includes('INDSTOCKS') || upper.includes('RAISE') || upper.includes('DHAN') || upper.includes('ZERODHA') || upper.includes('GROWW') || upper.includes('UPSTOX') || upper.includes('EQUITY') || upper.includes('KITE') || upper.includes('ETF')) cat = 'Stocks & Equity';
    else if (upper.includes('GOLD') || upper.includes('SGB') || upper.includes('SAFEGOLD') || upper.includes('MMTC')) cat = 'Gold & Silver';
    else if (upper.includes('FD') || upper.includes('TD') || upper.includes('RD') || upper.includes('FIXED') || upper.includes('PPF') || upper.includes('TERM DEP') || upper.includes('SWEEP') || upper.includes('MOD BAL')) cat = 'Fixed Deposit / PPF';
    else if (upper.includes('NPS') || upper.includes('RETIRE') || upper.includes('PENSION') || upper.includes('PLI') || upper.includes('APY')) cat = 'Retirement / NPS';
    else if (upper.includes('CRYPTO') || upper.includes('BINANCE') || upper.includes('COIN')) cat = 'Crypto';
    return { type: 'investment', category: cat };
  }

  // 2. Check Income
  if ((credit > 0 && debit <= 0) || /SAL PAY|SALARY|PAYROLL|WAGES|FS PAY|INT\.PD|CREDIT INTEREST|DIVIDEND|REFUND|CASHBACK|BONUS|INCENTIVE|STIPEND|PENSION CREDIT|ALLOWANCE|HONORARIUM|RECEIVED FROM|REWARD FROM/.test(upper)) {
    let cat = 'Other Income';
    if (/SAL PAY|SALARY|PAYROLL|FS PAY/.test(upper)) cat = 'Salary';
    else if (/INT\.PD|INTEREST|DIVIDEND/.test(upper)) cat = 'Investment Returns';
    else if (/RENT/.test(upper)) cat = 'Rental Income';
    else if (/BONUS|INCENTIVE|ALLOWANCE/.test(upper)) cat = 'Bonus';
    else if (/REFUND|CASHBACK|REWARD/.test(upper)) cat = 'Refund / Cashback';
    return { type: 'income', category: cat };
  }

  // 3. Check Expense Categories
  let cat = 'General Expense';
  if (/EMI|CAPITALFLOAT|LOAN|CRD-PMNT|CREDITCARD PAYMENT|ELECTRIC|WATER|BESCOM|AIRTEL|JIO|BROADBAND|BILL|RECHARGE|GAS|DTH|POWER|WIFI|TATA PLAY|BSNL|VI\b/.test(upper)) {
    cat = 'Bills & Utilities';
  } else if (/TRANSFER TO SELF|SELF TRANSFER|OWN A\/C|OWN ACCOUNT|TO OWN|TRF TO OWN|\bTO SELF\b|\bMY A\/C\b/i.test(upper) || (accountHolder && accountHolder.trim().length >= 3 && upper.replace(/\s+/g, ' ').includes(accountHolder.replace(/\s+/g, ' ').trim().toUpperCase()))) {
    cat = 'Self Transfer';
  } else if (/SWIGGY|ZOMATO|RESTAU|CAFE|BAKERY|BLINKIT|ZEPTO|INSTAMART|BIGBASKET|GROCER|FOOD|MCDONALD|DOMINO|PIZZA|BURGER|KFC|DINING|CHAI|TEA|COFFEE/.test(upper)) {
    cat = 'Food & Dining';
  } else if (/UBER|OLA|RAPIDO|PETROL|FUEL|METRO|IRCTC|RAIL|FLIGHT|INDIGO|AIRLINE|BUS|FASTAG|TOLL|\bAUTO\b|\bCAB\b|\bCABS\b/.test(upper)) {
    cat = 'Transport & Fuel';
  } else if (/AMAZON|FLIPKART|MYNTRA|ZARA|SHOPPING|RETAIL|H&M|AJIO|CLOTHING|MALL|MEESHO|NYKAA|JEANS/.test(upper)) {
    cat = 'Shopping';
  } else if (/PHARMA|APOLLO|1MG|HOSPITAL|CLINIC|LAB|DOCTOR|MEDICINE|DENTAL|HEALTH|DIAGNOSTIC|NETMEDS/.test(upper)) {
    cat = 'Health & Medical';
  } else if (/NETFLIX|PRIME|HOTSTAR|BOOKMYSHOW|CINEMA|PVR|INOX|SPOTIFY|YOUTUBE|GAMING|SONYLIV/.test(upper)) {
    cat = 'Entertainment';
  } else if (/SALON|SPA|BEAUTY|HAIRCUT|GROOMING|PARLOUR/.test(upper)) {
    cat = 'Personal Care';
  } else if (/RENT|PG RENT|HOUSING|MAINTENANCE|ACCOMMODATION|FLAT/.test(upper)) {
    cat = 'Housing & Rent';
  } else if (/SCHOOL|COLLEGE|FEES|COURSE|UDEMY|COURSERA|BOOKS|TUITION|EDUCATION|EXAM/.test(upper)) {
    cat = 'Education';
  } else if (/HOTEL|RESORT|AIRBNB|TRAVEL|VACATION|\bTOUR\b|\bTOURS\b|\bTRIP\b|\bTRIPS\b|BOOKING\.COM|MAKEMYTRIP/.test(upper)) {
    cat = 'Travel';
  }

  return { type: 'expense', category: cat };
}

/**
 * Extracts plain text from a binary PDF file in the browser or Node.js.
 */
export async function extractTextFromPDF(arrayBuffer) {
  try {
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(arrayBuffer),
      useWorkerFetch: false,
      isEvalSupported: false,
      useSystemFonts: true
    });
    const doc = await loadingTask.promise;
    const pagesText = [];

    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const strings = content.items.map(it => it.str);
      pagesText.push(strings.join('\n'));
    }

    return pagesText.join('\n\n');
  } catch (err) {
    console.warn('PDF extraction error:', err);
    return '';
  }
}

/**
 * Parses a single CSV line respecting quotes and delimiters.
 */
function parseCSVLine(line, delimiter = ',') {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
}

/**
 * Parses multi-section CSV files (e.g. #DAILY_DATAS, #CATEGORIES).
 */
function parseSections(text) {
  const sections = {};
  let currentSection = 'DEFAULT';
  const lines = text.split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('#')) {
      currentSection = trimmed.replace(/^#+/, '').trim().toUpperCase();
      sections[currentSection] = [];
    } else {
      if (!sections[currentSection]) sections[currentSection] = [];
      sections[currentSection].push(trimmed);
    }
  }
  return sections;
}

/**
 * Dedicated parser for PhonePe statements, Paytm statements, and free-form raw bank text.
 * Handles multi-line transactions with UTR numbers, timestamps, and payment statuses.
 */
export function parseRawBankOrPhonePeText(text) {
  if (!text || typeof text !== 'string') return [];

  const transactions = [];
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

  let detectedAccountHolder = '';
  for (let i = 0; i < Math.min(lines.length, 25); i++) {
    const m = lines[i].match(/(?:name|customer\s*name|account\s*holder)\s*[:\-\s]+\s*([a-zA-Z\s]{3,40})/i);
    if (m) {
      detectedAccountHolder = m[1].replace(/joint\s*holder.*/i, '').replace(/[\r\n]/g, '').trim();
      break;
    }
  }

  const datePattern = /(?:([a-zA-Z]{3,9}\s+\d{1,2}(?:st|nd|rd|th)?(?:,)?\s+\d{2,4})|(?:\d{1,2}(?:st|nd|rd|th)?\s+[a-zA-Z]{3,9}(?:,)?\s+\d{2,4})|(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}))/i;

  let curTxn = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Skip headers and separators
    if (line.startsWith('---') || line.startsWith('===') ||
        line.toLowerCase().includes('transaction statement') ||
        line.toLowerCase().includes('statement for') ||
        line.toLowerCase().startsWith('date ') ||
        line.toLowerCase() === 'date' ||
        /^\d{1,2}\s+[a-z]{3},\s+\d{4}\s*-\s*\d{1,2}\s+[a-z]{3},\s+\d{4}/i.test(line)) {
      continue;
    }

    const dateMatch = line.match(datePattern);
    const startsWithDate = dateMatch && line.indexOf(dateMatch[0]) <= 5;

    if (startsWithDate) {
      if (curTxn && curTxn.amount > 0) {
        transactions.push(curTxn);
      }

      const rawDate = dateMatch[0];
      const afterDate = line.slice(line.indexOf(rawDate) + rawDate.length).trim();

      curTxn = {
        rawDate,
        date: normalizeDate(rawDate),
        lines: [afterDate].filter(Boolean),
        amount: 0,
        type: 'expense',
        rawType: ''
      };

      const typeMatch = line.match(/\b(DEBIT|CREDIT|DR|CR)\b/i);
      const amtMatch = line.match(/(?:(?:DEBIT|CREDIT|DR|CR)\s*)?(?:[₹$€£]|Rs\.?|INR)\s*([0-9,]+(?:\.[0-9]{1,2})?)/i) ||
                       line.match(/(?:DEBIT|CREDIT|DR|CR)\s+([0-9,]+(?:\.[0-9]{1,2})?)/i);

      if (typeMatch) curTxn.rawType = typeMatch[1].toUpperCase();
      if (amtMatch) curTxn.amount = cleanAmountWithMeta(amtMatch[1] || amtMatch[0]).amount;
    } else if (curTxn) {
      curTxn.lines.push(line);
      const typeMatch = line.match(/\b(DEBIT|CREDIT|DR|CR)\b/i);
      const amtMatch = line.match(/(?:(?:DEBIT|CREDIT|DR|CR)\s*)?(?:[₹$€£]|Rs\.?|INR)\s*([0-9,]+(?:\.[0-9]{1,2})?)/i) ||
                       line.match(/(?:DEBIT|CREDIT|DR|CR)\s+([0-9,]+(?:\.[0-9]{1,2})?)/i);

      if (typeMatch && !curTxn.rawType) curTxn.rawType = typeMatch[1].toUpperCase();
      if (amtMatch && !curTxn.amount) curTxn.amount = cleanAmountWithMeta(amtMatch[1] || amtMatch[0]).amount;
    }
  }

  if (curTxn && curTxn.amount > 0) {
    transactions.push(curTxn);
  }

  return transactions.map(t => {
    // Pick the most descriptive line for narration
    const descLines = t.lines.filter(l =>
      !/^(transaction id|utr no|\d{1,2}:\d{2}|paid by|credited to|debit|credit)/i.test(l) &&
      !l.match(/^[₹$€£RsINR\s0-9.,]+$/)
    );
    let desc = descLines[0] || 'Bank / PhonePe Transaction';
    desc = desc.replace(/\b(DEBIT|CREDIT|DR|CR)\b/gi, '')
               .replace(/[₹$€£RsINR\s0-9.,]+$/g, '')
               .trim();

    let type = 'expense';
    let category = 'General Expense';

    if (t.rawType === 'CREDIT' || t.rawType === 'CR' || desc.toLowerCase().startsWith('received from')) {
      type = 'income';
      category = detectTypeAndCategoryFromNarration(desc, 0, t.amount, detectedAccountHolder).category;
    } else if (isInvestmentKeyword(desc, detectedAccountHolder)) {
      type = 'investment';
      category = detectTypeAndCategoryFromNarration(desc, t.amount, 0, detectedAccountHolder).category;
    } else {
      type = 'expense';
      category = detectTypeAndCategoryFromNarration(desc, t.amount, 0, detectedAccountHolder).category;
    }

    return {
      id: uid(),
      date: t.date,
      description: desc.slice(0, 150),
      amount: Math.round(t.amount * 100) / 100,
      type,
      category,
      source: 'statement_import',
      selected: true
    };
  });
}

/**
 * Universal 2D Table Parser for rows extracted from Excel sheets or CSV lines.
 */
export function parse2DTable(rows, categoryMap = {}) {
  if (!rows || rows.length === 0) return [];

  // Detect Account Holder Name from statement header metadata if present
  let detectedAccountHolder = '';
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const line = Array.isArray(rows[i]) ? rows[i].join(' ') : String(rows[i]);
    const m = line.match(/(?:name|customer\s*name|account\s*holder)\s*[:\-\s]+\s*([a-zA-Z\s]{3,40})/i);
    if (m) {
      detectedAccountHolder = m[1].replace(/joint\s*holder.*/i, '').replace(/[\r\n]/g, '').trim();
      break;
    }
  }

  // 1. Search up to 50 rows for the table header row
  let headerIndex = -1;
  let dateCol = -1;
  let amountCol = -1;
  let memoCol = -1;
  let categoryCol = -1;
  let typeCol = -1;
  let debitCol = -1;
  let creditCol = -1;
  let balCol = -1;

  for (let i = 0; i < Math.min(rows.length, 50); i++) {
    const rawTokens = Array.isArray(rows[i]) ? rows[i] : parseCSVLine(String(rows[i]));
    const tokens = rawTokens.map(t => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, ''));

    const dIdx = tokens.findIndex(t => t.includes('date') || t === 'inputdatestring' || t.includes('txn') || t.includes('tran') || t === 'valuedate');
    const aIdx = tokens.findIndex(t => t === 'amount' || t === 'amt' || t === 'totalamount');
    const mIdx = tokens.findIndex(t => t === 'memo' || t.includes('narr') || t.includes('desc') || t.includes('partic') || t.includes('detail') || t.includes('remark') || t.includes('payee'));
    const cIdx = tokens.findIndex(t => t === 'categoryid' || t.includes('cat') || t === 'group');
    const tIdx = tokens.findIndex(t => t === 'type' || t === 'trxtype' || t === 'crdrmode' || t === 'crdr' || t === 'drcr' || t === 'mode');
    const debIdx = tokens.findIndex(t => t.includes('debit') || t.includes('withdr') || t === 'dr');
    const crIdx = tokens.findIndex(t => t.includes('credit') || t.includes('depo') || t === 'cr');
    const bIdx = tokens.findIndex(t => t === 'bal' || t.includes('balance') || t.includes('closingbal'));

    if (dIdx !== -1 && (aIdx !== -1 || debIdx !== -1 || crIdx !== -1)) {
      headerIndex = i;
      dateCol = dIdx;
      amountCol = aIdx;
      memoCol = mIdx;
      categoryCol = cIdx;
      typeCol = tIdx;
      debitCol = debIdx;
      creditCol = crIdx;
      balCol = bIdx;
      break;
    }
  }

  // Mathematical Ground-Truth Calibration: check balance deltas to confirm or swap DR/CR
  if (debitCol !== -1 && creditCol !== -1 && balCol !== -1) {
    let drIncreases = 0;
    let drDecreases = 0;
    let crIncreases = 0;
    let crDecreases = 0;
    let prevBal = null;

    for (let r = headerIndex + 1; r < Math.min(rows.length, 100); r++) {
      const row = Array.isArray(rows[r]) ? rows[r] : parseCSVLine(String(rows[r]));
      if (row.length <= balCol) continue;
      const bMeta = cleanAmountWithMeta(row[balCol]);
      if (bMeta.amount <= 0) continue;
      const curBal = bMeta.amount;

      if (prevBal !== null) {
        const delta = curBal - prevBal;
        const dAmt = cleanAmountWithMeta(row[debitCol]).amount;
        const cAmt = cleanAmountWithMeta(row[creditCol]).amount;

        if (dAmt > 0) {
          if (delta > 0.01) drIncreases++;
          else if (delta < -0.01) drDecreases++;
        }
        if (cAmt > 0) {
          if (delta > 0.01) crIncreases++;
          else if (delta < -0.01) crDecreases++;
        }
      }
      prevBal = curBal;
    }

    if (drIncreases > drDecreases && crDecreases > crIncreases) {
      const tmp = debitCol;
      debitCol = creditCol;
      creditCol = tmp;
    }
  }

  // Fallback heuristic: If no header row was detected, inspect column types across data rows
  if (headerIndex === -1) {
    headerIndex = -1; // Parse from line 0
    for (let c = 0; c < 8; c++) {
      let dateScore = 0;
      let numScore = 0;
      let textScore = 0;
      for (let r = 0; r < Math.min(rows.length, 10); r++) {
        const row = Array.isArray(rows[r]) ? rows[r] : parseCSVLine(String(rows[r]));
        const val = String(row[c] || '').trim();
        if (/\d{4}[/-]\d{1,2}[/-]\d{1,2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}/.test(val)) dateScore++;
        if (cleanAmountWithMeta(val).amount > 0) numScore++;
        if (val.length > 3 && isNaN(Number(val))) textScore++;
      }
      if (dateScore >= 3 && dateCol === -1) dateCol = c;
      else if (numScore >= 3 && amountCol === -1) amountCol = c;
      else if (textScore >= 3 && memoCol === -1) memoCol = c;
    }
    if (dateCol === -1 && amountCol !== 0) dateCol = 0;
    if (amountCol === -1 && dateCol !== 1) amountCol = 1;
    if (memoCol === -1 && dateCol !== 2 && amountCol !== 2) memoCol = 2;

    // If still no valid date and amount columns, abort table parse so free-form parser can handle it
    if (dateCol === -1 || (amountCol === -1 && debitCol === -1 && creditCol === -1)) {
      return [];
    }
  }

  const transactions = [];

  for (let i = headerIndex + 1; i < rows.length; i++) {
    const cols = Array.isArray(rows[i]) ? rows[i] : parseCSVLine(String(rows[i]));
    if (!cols || cols.length < 2) continue;

    const rawDate = cols[dateCol];
    const rawMemo = String(memoCol !== -1 && cols[memoCol] !== undefined ? cols[memoCol] : '').replace(/"/g, '').trim();
    const rawCatId = String(categoryCol !== -1 && cols[categoryCol] !== undefined ? cols[categoryCol] : '').replace(/"/g, '').trim();
    const rawTypeVal = String(typeCol !== -1 && cols[typeCol] !== undefined ? cols[typeCol] : '').replace(/"/g, '').trim().toUpperCase();

    // Check category lookup
    const catMeta = categoryMap[rawCatId] || categoryMap[rawCatId.toLowerCase()] || null;
    const categoryName = catMeta ? catMeta.name : (rawCatId && isNaN(Number(rawCatId)) ? rawCatId : '');

    // Amount extraction
    let debitMeta = { amount: 0, isNegative: false, rawSign: null };
    let creditMeta = { amount: 0, isNegative: false, rawSign: null };
    let amountMeta = { amount: 0, isNegative: false, rawSign: null };

    if (debitCol !== -1 && cols[debitCol] !== undefined) debitMeta = cleanAmountWithMeta(cols[debitCol]);
    if (creditCol !== -1 && cols[creditCol] !== undefined) creditMeta = cleanAmountWithMeta(cols[creditCol]);
    if (amountCol !== -1 && cols[amountCol] !== undefined) amountMeta = cleanAmountWithMeta(cols[amountCol]);

    let finalAmount = 0;
    let isCredit = false;

    if (creditMeta.amount > 0 && debitMeta.amount <= 0) {
      finalAmount = creditMeta.amount;
      isCredit = true;
    } else if (debitMeta.amount > 0 && creditMeta.amount <= 0) {
      finalAmount = debitMeta.amount;
      isCredit = false;
    } else if (amountMeta.amount > 0) {
      finalAmount = amountMeta.amount;
      isCredit = amountMeta.rawSign === 'cr' || rawTypeVal === 'CR' || rawTypeVal === 'CREDIT' || rawTypeVal === '1';
    }

    if (finalAmount <= 0) continue; // Skip 0 or blank amount rows

    // Ground truth narration override:
    // If narration explicitly indicates an outflow (e.g. Paid to, Advanc, Paymen, Withdrawal) and not a credit, mark as debit
    if (isCredit && (/^(paid to|payment to)\b|advanc|paymen|withdrawal/i.test(rawMemo) && !/sal pay|fs pay|received from|refund|cashback/i.test(rawMemo))) {
      isCredit = false;
    }

    // Determine classification (income, investment, expense)
    let type = 'expense';
    let finalCategory = categoryName || 'General Expense';

    if (isCredit) {
      type = 'income';
      if (categoryName) {
        finalCategory = categoryName;
      } else {
        const detected = detectTypeAndCategoryFromNarration(rawMemo, 0, finalAmount, detectedAccountHolder);
        finalCategory = detected.category;
      }
    } else {
      // It is a DEBIT: check if debited for INVESTMENT or SAVINGS or SELF-TRANSFER
      const isInvest = isInvestmentKeyword(categoryName, detectedAccountHolder) || isInvestmentKeyword(rawMemo, detectedAccountHolder);
      if (isInvest) {
        type = 'investment';
        if (categoryName) {
          finalCategory = categoryName;
        } else {
          const detected = detectTypeAndCategoryFromNarration(rawMemo, finalAmount, 0, detectedAccountHolder);
          finalCategory = detected.category;
        }
      } else {
        type = 'expense';
        if (categoryName) {
          finalCategory = categoryName;
        } else {
          const detected = detectTypeAndCategoryFromNarration(rawMemo, finalAmount, 0, detectedAccountHolder);
          finalCategory = detected.category;
        }
      }
    }

    // Build user-friendly Description
    let description = rawMemo;
    if (!description) {
      description = categoryName || finalCategory;
    } else if (categoryName && !description.toLowerCase().includes(categoryName.toLowerCase())) {
      description = `${categoryName} (${rawMemo})`;
    }

    const date = normalizeDate(rawDate);

    transactions.push({
      id: uid(),
      date,
      description: description.replace(/\s+/g, ' ').slice(0, 150),
      amount: Math.round(finalAmount * 100) / 100,
      type,
      category: finalCategory,
      source: 'statement_import',
      selected: true
    });
  }

  return transactions;
}

/**
 * Parses JSON formatted statements (array of transactions or enveloped object).
 */
export function parseJSONStatement(jsonObj) {
  let list = [];
  if (Array.isArray(jsonObj)) {
    list = jsonObj;
  } else if (jsonObj && typeof jsonObj === 'object') {
    list = jsonObj.transactions || jsonObj.items || jsonObj.data || jsonObj.records || jsonObj.results || [];
  }

  const transactions = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;

    const rawDate = item.date || item.txnDate || item.transactionDate || item.inputDateString || item.timestamp || item.time;
    const rawAmt = item.amount ?? item.amt ?? item.value ?? item.total ?? item.debit ?? item.credit ?? 0;
    const rawDesc = item.description || item.memo || item.narration || item.particulars || item.note || item.payee || item.name || '';
    const rawCat = item.category || item.categoryName || item.group || '';
    const rawType = item.type || item.trxType || item.transactionType || '';

    const meta = cleanAmountWithMeta(rawAmt);
    if (meta.amount <= 0 && !item.credit && !item.debit) continue;

    const date = normalizeDate(rawDate);
    const desc = String(rawDesc || rawCat || 'Transaction').trim();

    let type = 'expense';
    let category = rawCat || 'General Expense';

    const isInc = String(rawType) === '1' ||
                  String(rawType).toLowerCase() === 'income' ||
                  String(rawType).toLowerCase() === 'cr' ||
                  String(rawType).toLowerCase() === 'credit' ||
                  (item.credit && cleanAmountWithMeta(item.credit).amount > 0 && !item.debit);

    if (isInc) {
      type = 'income';
      if (!category || category === 'General Expense') {
        category = detectTypeAndCategoryFromNarration(desc, 0, meta.amount).category;
      }
    } else if (isInvestmentKeyword(category) || isInvestmentKeyword(desc)) {
      type = 'investment';
      if (!category || category === 'General Expense') {
        category = detectTypeAndCategoryFromNarration(desc, meta.amount, 0).category;
      }
    } else {
      type = 'expense';
      if (!category || category === 'General Expense') {
        category = detectTypeAndCategoryFromNarration(desc, meta.amount, 0).category;
      }
    }

    transactions.push({
      id: uid(),
      date,
      description: desc.slice(0, 150),
      amount: Math.round(meta.amount * 100) / 100,
      type,
      category,
      source: 'statement_import',
      selected: true
    });
  }

  return transactions;
}

/**
 * Parses Open Financial Exchange (OFX / QFX) statements.
 */
export function parseOFXStatement(text) {
  const transactions = [];
  const trnRegex = /<STMTTRN>([\s\S]*?)<\/STMTTRN>/gi;
  let match;

  while ((match = trnRegex.exec(text)) !== null) {
    const block = match[1];
    const getTag = (tag) => {
      const m = block.match(new RegExp(`<${tag}>([^<\\r\\n]+)`, 'i'));
      return m ? m[1].trim() : '';
    };

    const trnType = getTag('TRNTYPE').toUpperCase();
    const dtPosted = getTag('DTPOSTED');
    const trnAmt = getTag('TRNAMT');
    const name = getTag('NAME') || getTag('MEMO');
    const memo = getTag('MEMO');

    const meta = cleanAmountWithMeta(trnAmt);
    const date = normalizeDate(dtPosted);
    const desc = [name, memo && memo !== name ? memo : ''].filter(Boolean).join(' - ') || 'Transaction';

    let type = 'expense';
    let category = 'General Expense';

    if (trnType === 'CREDIT' || trnType === 'DEP' || trnType === 'INT' || trnType === 'DIV' || (!meta.isNegative && meta.amount > 0 && trnType !== 'DEBIT')) {
      type = 'income';
      const detected = detectTypeAndCategoryFromNarration(desc, 0, meta.amount);
      category = detected.category;
    } else {
      if (isInvestmentKeyword(desc)) {
        type = 'investment';
        const detected = detectTypeAndCategoryFromNarration(desc, meta.amount, 0);
        category = detected.category;
      } else {
        type = 'expense';
        const detected = detectTypeAndCategoryFromNarration(desc, meta.amount, 0);
        category = detected.category;
      }
    }

    transactions.push({
      id: uid(),
      date,
      description: desc.slice(0, 150),
      amount: Math.round(meta.amount * 100) / 100,
      type,
      category,
      source: 'statement_import',
      selected: true
    });
  }

  return transactions;
}

/**
 * Parses Quicken Interchange Format (QIF) statements.
 */
export function parseQIFStatement(text) {
  const transactions = [];
  const lines = text.split(/\r?\n/);
  let cur = {};

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (trimmed === '^') {
      if (cur.amount !== undefined) {
        const meta = cleanAmountWithMeta(cur.amount);
        const date = normalizeDate(cur.date);
        const desc = cur.payee || cur.memo || cur.category || 'Transaction';

        let type = 'expense';
        let category = cur.category || 'General Expense';

        if (cur.isCredit && meta.amount > 0) {
          type = 'income';
          if (!cur.category) {
            category = detectTypeAndCategoryFromNarration(desc, 0, meta.amount).category;
          }
        } else if (isInvestmentKeyword(category) || isInvestmentKeyword(desc)) {
          type = 'investment';
          if (!cur.category) {
            category = detectTypeAndCategoryFromNarration(desc, meta.amount, 0).category;
          }
        } else {
          type = meta.isNegative ? 'expense' : 'income';
          if (!cur.category) {
            category = detectTypeAndCategoryFromNarration(desc, meta.amount, 0).category;
          }
        }

        transactions.push({
          id: uid(),
          date,
          description: desc.slice(0, 150),
          amount: Math.round(meta.amount * 100) / 100,
          type,
          category,
          source: 'statement_import',
          selected: true
        });
      }
      cur = {};
    } else {
      const code = trimmed[0];
      const val = trimmed.slice(1).trim();
      if (code === 'D') cur.date = val;
      else if (code === 'T') {
        cur.amount = val;
        cur.isCredit = !val.startsWith('-');
      } else if (code === 'P') {
        cur.payee = val;
      } else if (code === 'M') {
        cur.memo = val;
      } else if (code === 'L') {
        cur.category = val;
      }
    }
  }

  return transactions;
}

/**
 * Universal Master Statement Parser (Async).
 * Supports:
 * - PDF statements (PhonePe, HDFC, SBI, ICICI, etc.)
 * - Excel Spreadsheets (.xlsx, .xls, .ods, .xlsm, .xlsb)
 * - Raw PhonePe / Paytm / Bank text exports
 * - CSV / TSV / Semicolon / Pipe delimited tables
 * - JSON, OFX, QFX, QIF backups
 */
export async function parseBankStatement(input, fileName = '') {
  if (!input) {
    return { transactions: [], summary: { totalFound: 0, totalIncome: 0, totalExpense: 0, totalInvestment: 0 } };
  }

  let transactions = [];

  const isArrayBuffer = input instanceof ArrayBuffer;
  const isUint8Array = input instanceof Uint8Array;
  const isBinary = isArrayBuffer || isUint8Array;
  const bytes = isBinary ? new Uint8Array(isArrayBuffer ? input : input.buffer) : null;

  // 1. Check if input is a PDF
  const isPDF = (bytes && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) ||
                /\.pdf$/i.test(fileName);

  if (isPDF) {
    try {
      const pdfText = await extractTextFromPDF(input);
      if (pdfText) {
        // Try PhonePe / raw bank text parser first
        transactions = parseRawBankOrPhonePeText(pdfText);
        if (!transactions.length) {
          // Fallback: try table parser on whitespace-delimited columns
          const lines = pdfText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
          transactions = parse2DTable(lines.map(l => l.split(/\s{2,}|\t/)));
        }
      }
    } catch (err) {
      console.warn('PDF parsing error:', err);
    }
  }

  // 2. Check if input is an Excel Spreadsheet
  let isExcel = false;
  if (!transactions.length && isBinary) {
    if ((bytes[0] === 0x50 && bytes[1] === 0x4B && bytes[2] === 0x03 && bytes[3] === 0x04) ||
        (bytes[0] === 0xD0 && bytes[1] === 0xCF && bytes[2] === 0x11 && bytes[3] === 0xE0) ||
        /\.(xlsx|xls|ods|xlsb|xlsm)$/i.test(fileName)) {
      isExcel = true;
    }
  } else if (!transactions.length && typeof input === 'string' && /\.(xlsx|xls|ods|xlsb|xlsm)$/i.test(fileName)) {
    isExcel = true;
  }

  if (isExcel && !transactions.length) {
    try {
      const wb = XLSX.read(input, { type: isBinary ? 'array' : 'binary', cellDates: true });
      const categoryMap = {};

      const catSheetName = wb.SheetNames.find(n => n.toUpperCase().includes('CAT'));
      if (catSheetName) {
        const catRows = XLSX.utils.sheet_to_json(wb.Sheets[catSheetName], { header: 1 });
        if (catRows && catRows.length > 1) {
          const header = (catRows[0] || []).map(h => String(h).toLowerCase());
          const idIdx = header.findIndex(h => h === 'id');
          const nameIdx = header.findIndex(h => h === 'name');
          const typeIdx = header.findIndex(h => h === 'type');

          for (let i = 1; i < catRows.length; i++) {
            const cols = catRows[i];
            const id = String(cols[idIdx] || '').trim();
            const name = String(cols[nameIdx] || '').trim();
            const typeNum = parseInt(cols[typeIdx], 10);
            if (id) categoryMap[id] = { id, name, type: isNaN(typeNum) ? 0 : typeNum };
          }
        }
      }

      let targetSheetName = wb.SheetNames[0];
      let maxRows = 0;
      for (const name of wb.SheetNames) {
        if (name === catSheetName) continue;
        const sheet = wb.Sheets[name];
        const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 });
        if (rows.length > maxRows) {
          maxRows = rows.length;
          targetSheetName = name;
        }
      }

      const sheet = wb.Sheets[targetSheetName];
      const dataRows = XLSX.utils.sheet_to_json(sheet, { header: 1 });
      transactions = parse2DTable(dataRows, categoryMap);
    } catch (err) {
      console.warn('Excel parse failed, trying text fallback:', err);
    }
  }

  // 3. Process Text formats (PhonePe text, CSV, TSV, JSON, OFX, QIF)
  if (!transactions.length) {
    let text = '';
    if (isBinary) {
      text = new TextDecoder('utf-8').decode(input);
    } else {
      text = String(input);
    }

    const cleanText = text.replace(/^\uFEFF/, '').trim();
    if (!cleanText) {
      return { transactions: [], summary: { totalFound: 0, totalIncome: 0, totalExpense: 0, totalInvestment: 0 } };
    }

    // A. Check JSON
    if (cleanText.startsWith('[') || (cleanText.startsWith('{') && !cleanText.startsWith('<?xml') && !cleanText.includes('<OFX>'))) {
      try {
        const parsed = JSON.parse(cleanText);
        transactions = parseJSONStatement(parsed);
      } catch {
        // Not valid JSON
      }
    }

    // B. Check OFX / QFX
    if (!transactions.length && (cleanText.includes('<OFX>') || cleanText.includes('<STMTTRN>'))) {
      transactions = parseOFXStatement(cleanText);
    }

    // C. Check QIF
    if (!transactions.length && (cleanText.includes('!Type:') || (cleanText.includes('^') && cleanText.includes('T-')))) {
      transactions = parseQIFStatement(cleanText);
    }

    // D. Check Multi-Section or Delimited Tables (CSV / TSV / Semicolon / Pipe)
    const hasDelimiters = /[\t;,|]/.test(cleanText.slice(0, 3000)) || /\.csv$|\.tsv$/i.test(fileName);
    if (!transactions.length && hasDelimiters) {
      const sections = parseSections(cleanText);
      const categoryMap = {};

      if (sections['CATEGORIES'] && sections['CATEGORIES'].length > 1) {
        const catLines = sections['CATEGORIES'];
        const catHeader = parseCSVLine(catLines[0]);
        const idIdx = catHeader.findIndex(h => h.toLowerCase() === 'id');
        const nameIdx = catHeader.findIndex(h => h.toLowerCase() === 'name');
        const typeIdx = catHeader.findIndex(h => h.toLowerCase() === 'type');

        for (let i = 1; i < catLines.length; i++) {
          const cols = parseCSVLine(catLines[i]);
          const id = (cols[idIdx] || '').replace(/"/g, '').trim();
          const name = (cols[nameIdx] || '').replace(/"/g, '').trim();
          const rawType = cols[typeIdx];
          const typeNum = parseInt(rawType, 10);
          if (id) {
            categoryMap[id] = { id, name, type: isNaN(typeNum) ? 0 : typeNum };
          }
        }
      }

      const dataLines = sections['DAILY_DATAS'] || sections['EXPENSES'] || sections['DEFAULT'] || [];
      if (dataLines.length > 0) {
        const firstFew = dataLines.slice(0, 5).join('\n');
        const delimiter = firstFew.includes('\t') ? '\t' : (firstFew.includes(';') ? ';' : (firstFew.includes('|') ? '|' : (firstFew.includes(',') ? ',' : '')));
        if (delimiter) {
          const rows = dataLines.map(line => parseCSVLine(line, delimiter));
          transactions = parse2DTable(rows, categoryMap);
        }
      }
    }

    // E. Check PhonePe / Paytm / raw bank text format (multi-line transactions or free-form text)
    if (!transactions.length) {
      transactions = parseRawBankOrPhonePeText(cleanText);
    }
  }

  // Summary aggregation
  const totalFound = transactions.length;
  const totalIncome = transactions.filter(t => t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const totalExpense = transactions.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
  const totalInvestment = transactions.filter(t => t.type === 'investment').reduce((s, t) => s + t.amount, 0);

  return {
    transactions,
    summary: {
      totalFound,
      totalIncome: Math.round(totalIncome * 100) / 100,
      totalExpense: Math.round(totalExpense * 100) / 100,
      totalInvestment: Math.round(totalInvestment * 100) / 100
    }
  };
}
