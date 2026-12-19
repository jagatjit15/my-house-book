import { readLegacyVault } from '../src/utils/legacyVault.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, expenseSelection, toKey, simplifyDebts, computeStats } from '../src/utils.js';
import { cleanAmountWithMeta, normalizeDate, parseBankStatement } from '../src/utils/statementParser.js';
import * as XLSX from 'xlsx';

test('payments clear previous months including paise without changing spending', () => {
  const members = [{ id: 'b' }, { id: 'a' }];
  const expense = { date: '2026-01-31', amount: 1.01, paidBy: 'a', splitAmong: ['b','a'] };
  const payment = { date: '2026-02-01', category: 'settlement', amount: 0.5, paidBy: 'b', splitAmong: ['a'] };
  const ledger = [expense, payment];
  const jan = computeStats(ledger, members, '2026-01-01', '2026-01-31');
  assert.equal(simplifyDebts(jan)[0].amount, 0.5);
  assert.equal(jan[1].share, 0.51);
  assert.deepEqual(simplifyDebts(computeStats(ledger, members)), []);
});

test('calendar clamps month end and invalid statement dates fail closed', () => {
  assert.equal(toKey(addMonths(new Date(2024, 0, 31), 1)), '2024-02-29');
  assert.equal(normalizeDate('15012026'), '2026-01-15');
  assert.equal(normalizeDate('20260217'), '2026-02-17');
  for (const value of ['', '31/02/2026', '2025-02-29', '12-Fake-26']) {
    assert.throws(() => normalizeDate(value));
  }
});

test('spreadsheet import preserves synthetic date and paise', async () => {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ['Date','Description','Debit'], ['17/01/2024','TestShop',100.25]
  ]), 'Transactions');
  const bytes = XLSX.write(book, { bookType: 'xlsx', type: 'array' });
  const { transactions } = await parseBankStatement(bytes, 'test.xlsx');
  assert.equal(transactions[0].amount, 100.25);
  assert.equal(transactions[0].date, '2024-01-17');
});

test('new allocations survive role changes and do not charge new contributors', () => {
  const members = [{ id: 'a' }, { id: 'b' }, { id: 'c', isContributor: false }];
  const row = { amount: 10, ...expenseSelection(members, ['a','b','c'], 'a') };
  const after = [{ id: 'a' }, { id: 'b', isContributor: false }, { id: 'c' }];
  assert.deepEqual(computeStats([row], after).map(m => m.balance), [5, -5, 0]);
});

test('text statements recognize trailing debit and credit markers', async () => {
  const result = await parseBankStatement('17/01/2024 TestShop 100.00 DR\n18/01/2024 TestIncome 50.25 CR', 'sample.txt');
  assert.deepEqual(result.transactions.map(t => [t.amount, t.type]), [[100, 'expense'], [50.25, 'income']]);
});

test('uneven splits conserve every paise and suggested transfers clear both sides', () => {
  for (let size = 2; size <= 12; size++) {
    const members = Array.from({length: size}, (_, i) => ({ id: 'm' + i }));
    const ids = members.map(m => m.id);
    const ledger = [];
    for (let i = 1; i <= 100; i++) {
      ledger.push({ amount: i * 13 / 100, paidBy: ids[i % size], splitAmong: ids.slice(i % size) });
      const stats = computeStats(ledger, members);
      assert.equal(stats.reduce((sum, m) => sum + Math.round(m.balance * 100), 0), 0);
      const payments = simplifyDebts(stats).map(t => ({
        category: 'settlement', amount: t.amount, paidBy: t.fromId, splitAmong: [t.toId]
      }));
      const after = computeStats([...ledger, ...payments], members.slice().reverse());
      assert.ok(after.every(m => m.balance === 0));
    }
  }
});

test('serial dates stay in the workbook calendar and currency prefixes preserve paise', () => {
  assert.equal(normalizeDate(45657), '2024-12-31');
  assert.equal(normalizeDate(45657.99), '2024-12-31');
  for (const label of ['Rs. 1,234.56', 'INR 1234.56', '\u20b91,234.56', '-1.234,56']) {
    assert.equal(cleanAmountWithMeta(label).amount, 1234.56);
  }
  assert.equal(cleanAmountWithMeta('1,23,456.78').amount, 123456.78);
  assert.equal(cleanAmountWithMeta('500/-').amount, 500);
  assert.equal(cleanAmountWithMeta('100xyz').amount, 0);
  assert.equal(cleanAmountWithMeta('Rs. -10').isNegative, true);
});

test('ambiguous amounts and unsupported JSON categories fail before review', async () => {
  await assert.rejects(parseBankStatement('Date,Description,Debit,Credit\n17/01/2024,Cafe,100,100', 'sample.csv'), /debit and credit/);
  await assert.rejects(parseBankStatement(JSON.stringify([
    { date: '2024-01-17', amount: 1, category: { label: 'Cafe' } }
  ]), 'sample.json'), /JSON/);
  await assert.rejects(parseBankStatement(JSON.stringify([
    { date: '2024-01-17', amount: 1e20 }
  ]), 'sample.json'), /amounts/);
});

test('references, trailing signs and dates survive bank imports', async () => {
  const text = await parseBankStatement('2026.01.15 Cafe 100.00 DR', 'test.txt');
  assert.equal(text.transactions[0].date, '2026-01-15');
  for (const label of ['DR','CREDIT']) {
    const { transactions } = await parseBankStatement('17/01/2024 Cafe 123456 ' + label + ' 100.00', 'test.txt');
    assert.equal(transactions[0].amount, 100);
    assert.equal(transactions[0].type, label === 'DR' ? 'expense' : 'income');
  }
  const csv = 'Date,Description,Amount\n2026.01.15,Cafe,25\n16th Jan 2026,Shop,100.00-';
  const { transactions } = await parseBankStatement(csv, 'test.csv');
  assert.equal(transactions.length, 2);
  assert.equal(transactions[0].date, '2026-01-15');
  assert.equal(transactions[1].amount, 100);
  assert.equal(transactions[1].type, 'expense');
  await assert.rejects(parseBankStatement(csv.replace('100.00-', '100xyz'), 'test.csv'), /row 3/);
});

test('legacy recovery is account scoped and refuses cleanup after a change', () => {
  const raw = JSON.stringify([{type:'expense', category:'Cafe', amount:10, date:'2026-01-15'}]);
  const map = new Map([['ll_personal_guest', raw], ['ll_personal_other', raw]]);
  const storage = { getItem:k => map.get(k), removeItem:k => map.delete(k) };
  assert.equal(readLegacyVault(storage, 'owner'), null);
  const mask = 'hk_dev_sec_2026';
  const masked = btoa([...raw].map((c,i) => String.fromCharCode(c.charCodeAt(0) ^ mask.charCodeAt(i % mask.length))).join(''));
  map.set('ll_personal_owner', 'sec:v1:' + masked);
  assert.equal(readLegacyVault(storage, 'owner').preview[0].amount, 10);
  map.set('ll_personal_owner', raw);
  const cache = readLegacyVault(storage, 'owner');
  assert.equal(cache.preview[0].amount, 10);
  assert.throws(() => cache.remove('other'));
  map.set('ll_personal_owner', raw + ' ');
  assert.throws(() => cache.remove('owner'));
  readLegacyVault(storage, 'owner').remove('owner');
  assert.equal(map.size, 2);
  assert.equal(map.get('ll_personal_other'), raw);
  assert.equal(map.get('ll_personal_guest'), raw);
});
