import test from 'node:test';
import assert from 'node:assert/strict';
import { parse2DTable, parseBankStatement, parseJSONStatement, parseRawBankOrPhonePeText } from '../src/utils/statementParser.js';
import { reviewStatement } from '../src/utils/statementReview.js';

const date = '2026-11-15';
const types = rows => rows.map(row => row.type);

test('CSV direction wins over narration, even with descending balances', async () => {
  const csv = [
    'Date,Description,Debit,Credit,Balance',
    '2026-11-17,Payment from Groww,,150,500',
    '2026-11-16,Salary reversal,150,,350',
    '2026-11-15,Mutual Fund SIP,50,,500',
    '2026-11-14,Fixed Deposit,50,,550',
    '2026-11-13,Gold loan EMI,50,,600'
  ].join('\n');
  const { transactions } = await parseBankStatement(new TextEncoder().encode(csv).buffer, 'test.csv');
  assert.deepEqual(types(transactions), ['income', 'expense', 'investment', 'investment', 'expense']);
  assert.equal(transactions[0].category, 'Other Income');
  assert.notEqual(transactions[1].category, 'Salary');
});

test('positive spreadsheet amounts obey explicit debit labels', () => {
  const rows = parse2DTable([['Date','Description','Amount','Mode','Dr/Cr'],
    [date,'Cafe',100,'UPI','DR'], [date,'Zerodha',200,'UPI','CR'],
    [date,'SIP',300,'UPI','DR']]);
  assert.deepEqual(types(rows), ['expense','income','investment']);
});

test('signed amounts and inline direction markers', () => {
  const rows = parse2DTable([['Date','Description','Amount'],
    ...['-100','+100','100Dr','100 CR','(100)'].map(amount => [date,'Shop',amount])]);
  assert.deepEqual(types(rows), ['expense','income','expense','income','expense']);
});

test('JSON uses populated columns, including when debit is zero', () => {
  const rows = parseJSONStatement([{date, debit:'0', credit:'250', description:'SIP redemption'},
    {date, amount:300, type:'debit', description:'Rent'}, {date, amount:-30, description:'PPF'}]);
  assert.deepEqual(types(rows), ['income','expense','investment']);
  assert.equal(rows[0].amount,250);
});

test('raw bank text respects explicit directions', () => {
  const rows = parseRawBankOrPhonePeText('15/11/2026 Groww CREDIT INR 120\n16/11/2026 Received from shop DEBIT INR 80');
  assert.deepEqual(types(rows), ['income','expense']);
});

test('overlaps, repeated rows, manual inclusion, and opposite directions', () => {
  const a = {date, description:'Coffee Shop', amount:10.25, type:'expense'};
  const b = {...a, description:'Books'};
  const input = [a,b,{...b},{...a,type:'income'},{...a,date:'2026-11-16'}];
  const saved = [{...a, description:' COFFEE   shop ',type:'investment'}];
  const { rows, summary } = reviewStatement(input, saved);
  assert.deepEqual(rows.map(r => r.selected), [false,true,false,true,true]);
  assert.deepEqual(summary, {selected:3,duplicates:2,totalIncome:10.25,totalExpense:20.5,totalInvestment:0});
  assert.equal(reviewStatement(input,input).summary.selected,0);
  assert.equal(reviewStatement([{...a,choice:true}],saved).summary.selected,1);
});

test('QIF investment withdrawals are income and purchases are investments', async () => {
  const text = '!Type:Bank\nD11/15/2026\nT100\nPGroww\n^\nD11/16/2026\nT-100\nPGroww\n^';
  const { transactions } = await parseBankStatement(text, 'test.qif');
  assert.deepEqual(types(transactions), ['income', 'investment']);
});
