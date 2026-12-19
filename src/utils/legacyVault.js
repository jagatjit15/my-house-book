import { normalizeDate } from './statementParser.js';

// Compatibility only for the retired browser cache format.
function decode(raw) {
  if (!raw.startsWith('sec:v1:')) return raw;
  const value = atob(raw.slice(7));
  const mask = 'hk_dev_sec_2026';
  let result = '';
  for (let i = 0; i < value.length; i++) {
    result += String.fromCharCode(value.charCodeAt(i) ^ mask.charCodeAt(i % mask.length));
  }
  return result;
}

export function readLegacyVault(storage, uid) {
  if (!uid || uid === 'personal_vault' || uid === 'include_family') return null;
  const key = 'll_personal_' + uid;
  const raw = storage.getItem(key);
  if (!raw) return null;
  const rows = JSON.parse(decode(raw));
  if (!Array.isArray(rows)) throw new Error('Unexpected local data');
  if (!rows.length) return null;
  const preview = rows.map(row => {
    if (!['income', 'expense', 'investment'].includes(row.type)
      || typeof row.category !== 'string' || typeof (row.description ?? '') !== 'string'
      || !Number.isSafeInteger(Math.round(row.amount * 100))
      || !(row.amount > 0) || Math.round(row.amount * 100) / 100 !== row.amount) {
      throw new Error('Invalid local transaction');
    }
    return {
      id: crypto.randomUUID(), type: row.type, category: row.category,
      date: normalizeDate(row.date), amount: row.amount, description: row.description ?? ''
    };
  });
  return {
    preview,
    remove(currentUid) {
      if (currentUid !== uid || storage.getItem(key) !== raw) throw new Error('Local data changed');
      storage.removeItem(key);
    }
  };
}
