import test from 'node:test';
import assert from 'node:assert/strict';
import {allocation,dueDate,report} from '../src/finance.js';
import {computeStats,simplifyDebts} from '../src/utils.js';

const members = [{id:'a',name:'First'},{id:'b',name:'Second'}];
const entry = {date:'2024-01-31',amount:10,paidBy:'a',splitAmong:['a','b'],category:'food'};
const debts = rows => simplifyDebts(computeStats(rows,members));

test('custom amounts and percentage splits conserve paise',()=>{
  assert.deepEqual(allocation(['a','b'],10,'amount',{a:2,b:8}),{a:2,b:8});
  assert.deepEqual(allocation(['a','b'],10.01,'percent',{a:50,b:50}),{a:5.01,b:5});
  assert.throws(()=>allocation(['a','b'],10,'percent',{a:90,b:20}));
  assert.throws(()=>allocation(['a','b'],10,'amount',{a:-2,b:12}));
  assert.equal(debts([{...entry,shares:{a:9.75,b:0.25}}])[0].amount,0.25);
});
test('accepted repayment clears debt across periods',()=>{
  assert.equal(debts([entry])[0].amount,5);
  assert.deepEqual(debts([entry,{date:'2024-02-01',category:'settlement',amount:5,paidBy:'b',splitAmong:['a']}]),[]);
});
test('monthly reminders clamp to month end',()=>{
  const e = {...entry,monthly:true};
  assert.equal(dueDate(e,'2024-02-28'),null);
  assert.equal(dueDate(e,'2024-02-29'),'2024-02-29');
  assert.equal(dueDate(e,'2025-02-28'),'2025-02-28');
  assert.equal(dueDate(e,'2024-01-31'),null);
});
test('CSV quotes delimiters and escapes formulas',()=>{
  const csv = report([{...entry,description:'=SUM("x",1)'}],members);
  assert.ok(csv.includes(`"'=SUM(""x"",1)"`));
});
