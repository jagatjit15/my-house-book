import { mutateVault, vaultVersion } from '../src/utils/vaultMutation.js';
import { prepareImport, importStatement } from '../src/utils/statementImport.js';
import { computeStats, expenseSelection } from '../src/utils.js';
import { ensureSplitRoles, beginErasure, formerMember, changeMember, resolveSettlement } from '../src/privacy.js';
import { readSharedRecord } from '../src/crypto.js';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { getFirestore, connectFirestoreEmulator, collection, getDocsFromServer, doc, getDocFromServer, setDoc,
  updateDoc, writeBatch, serverTimestamp, deleteDoc, setLogLevel } from 'firebase/firestore';
import { encryptText, decryptText, openKey, randomKey, encryptPersonalTransaction, decryptPersonalTransaction } from '../src/crypto.js';

test('field encryption rejects missing keys and round trips Unicode', async () => {
  await assert.rejects(encryptText('private', ''));
  const cipher = await encryptText('₹100', 'test');
  assert.match(cipher, /^enc:v1:/);
  assert.equal(await decryptText(cipher, 'test'), '₹100');
});

test('household boundaries and invitation lifecycle', {
  skip: process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8198'
}, async t => {
  const content = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
  const response = await fetch('http://127.0.0.1:8198/emulator/v1/projects/demo-hk:securityRules', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content }] } })
  });
  assert.ok(response.ok, await response.text());
  setLogLevel('silent');
  const id = () => crypto.randomUUID().replaceAll('-', '').toUpperCase();
  const hid = id();
  function client(uid) {
    const app = initializeApp({ projectId: 'demo-hk' }, id());
    t.after(() => deleteApp(app));
    const db = getFirestore(app);
    connectFirestoreEmulator(db, '127.0.0.1', 8198, uid ? { mockUserToken: { sub: hid + uid, auth_time: Math.floor(Date.now() / 1000) } } : {});
    return db;
  }
  const a = client('a'), b = client('b'), c = client('c'), guest = client();
  const root = db => doc(db, 'households', hid);
  const member = (db, mid) => doc(root(db), 'members', mid);
  const invite = db => doc(root(db), 'invites', 'second');
  const profile = (db, uid) => doc(db, 'users', hid + uid);
  const deny = p => assert.rejects(p, { code: 'permission-denied' });
  const batch = writeBatch(a);
  batch.set(root(a), { ownerUid: hid + 'a', accessVersion: 2, fieldKey: randomKey() });
  batch.set(member(a, 'first'), { id: 'first', name: 'A', authUid: hid + 'a', isAdmin: true });
  batch.set(profile(a, 'a'), { householdId: hid, memberId: 'first' });
  await batch.commit();
  await setDoc(member(a, 'second'), { id: 'second', name: 'B', isContributor: true });
  await deny(getDocFromServer(member(guest, 'first')));
  await deny(setDoc(profile(c, 'c'), { householdId: hid, memberId: 'first' }));
  await deny(getDocFromServer(root(c)));
  await deny(deleteDoc(member(c, 'first')));
  const token = id();
  await setDoc(invite(a), { token, issuedAt: serverTimestamp() });
  await deny(getDocFromServer(invite(b)));
  await deny(updateDoc(member(b, 'second'), { authUid: hid + 'b', claim: id() }));
  const join = writeBatch(b);
  join.update(member(b, 'second'), { authUid: hid + 'b', claim: token });
  join.set(profile(b, 'b'), { householdId: hid, memberId: 'second' });
  await join.commit();
  await getDocFromServer(member(b, 'first'));
  await deny(updateDoc(member(c, 'second'), { authUid: hid + 'c', claim: token }));
  await deny(updateDoc(member(b, 'second'), { isAdmin: true }));
  await deny(getDocFromServer(doc(profile(b, 'a'), 'personalTransactions', 'tx')));
  await t.test('partial statement retries verify prior writes without duplicates or overwrites', async () => {
    const secret = await openKey(randomKey(), hid + 'a');
    const items = prepareImport(Array.from({ length: 32 }, (_, i) => ({
      selected: i !== 31, type: 'expense', amount: i + 1, category: 'Food',
      description: 'Test ' + i, date: '2024-01-01'
    })));
    const vault = collection(profile(a, 'a'), 'personalTransactions');
    const save = (guard, progress = () => {}) =>
      importStatement(a, hid + 'a', secret, items, guard, progress);
    let count = 0;
    await assert.rejects(save(commit => {
      if (count) throw new Error('Sync interrupted');
      return commit();
    }, n => { count = n; }), /Sync interrupted/);
    assert.equal(count, 30);
    assert.equal((await getDocsFromServer(vault)).size, 30);
    await save(commit => commit(), n => { count = n; });
    assert.equal(count, 31);
    await save(commit => commit());
    assert.equal((await getDocsFromServer(vault)).size, 31);
    const ref = doc(vault, items[0].id);
    const removed = doc(vault, items[1].id);
    const saved = (await getDocFromServer(removed)).data();
    await deleteDoc(removed);
    await assert.rejects(save(commit => commit()), /deleted/);
    assert.equal((await getDocFromServer(removed)).exists(), false);
    await setDoc(removed, saved);
    const oldVersion = vaultVersion((await getDocFromServer(ref)).data());
    const edited = await encryptPersonalTransaction({ ...items[0], amount: 999 }, secret);
    await setDoc(ref, edited);
    const guarded = (expected, next) => mutateVault(ref, secret, expected, next, commit => commit());
    await assert.rejects(guarded(oldVersion, items[0]), /changed/);
    await assert.rejects(guarded(oldVersion, null), /changed/);
    await assert.rejects(guarded(null, items[0]), /changed/);
    const manual = doc(vault, crypto.randomUUID());
    const record = { ...items[0], id: manual.id };
    const modify = (version, next) => mutateVault(manual, secret, version, next, commit => commit());
    await modify(null, record);
    const version = async () => vaultVersion((await getDocFromServer(manual)).data());
    const v1 = await version();
    await modify(v1, { ...record, amount: 50 });
    await modify(await version(), null);
    await assert.rejects(modify(v1, record), /changed/);
    assert.equal((await getDocFromServer(manual)).exists(), false);
    await assert.rejects(save(commit => commit()), /Stored transaction differs/);
    assert.deepEqual((await getDocFromServer(ref)).data(), edited);
  });
  const expense = db => doc(root(db), 'expenses', 'e');
  const data = { id: 'e', addedBy: 'second', allocationIds: ['first','second'], splitAmong: ['first','second'], amount: 1, paidBy: 'second', category: 'food', date: '2026-01-01' };
  const request = db => doc(root(db), 'settlementRequests', 'second.first');
  const payment = { id: 'second.first', paymentId: 'a'.repeat(32), timestamp: Date.now(), fromId: 'second', toId: 'first', amount: 2, status: 'pending' };
  await deny(setDoc(request(b), { ...payment, fromId: 'first' }));
  await deny(setDoc(request(b), { ...payment, toId: 'second' }));
  await deny(setDoc(request(b), { ...payment, toId: 'missing' }));
  await deny(setDoc(request(b), { ...payment, amount: 0 }));
  await deny(setDoc(expense(b), { ...data, splitAmong: [] }));
  await deny(setDoc(expense(b), { ...data, category: 'settlement' }));
  await deny(setDoc(doc(root(b), 'settlementRequests', 'other'), { ...payment, id: 'other' }));
  const sends = await Promise.allSettled([setDoc(request(b), payment), setDoc(request(b), payment)]);
  assert.equal(sends.filter(r => r.status === 'fulfilled').length, 1);
  await deny(deleteDoc(request(b)));
  const key = await openKey(randomKey(), hid);
  const approve = () => resolveSettlement(a, hid, 'first', payment, 'accept', key, '2026-01-01');
  const results = await Promise.allSettled([approve(), approve()]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  await assert.rejects(approve());
  const settlement = doc(root(a), 'expenses', 'settlement_' + payment.paymentId);
  assert.equal((await getDocFromServer(settlement)).data().amount, payment.amount);
  const later = { ...payment, paymentId: 'b'.repeat(32) };
  await setDoc(request(b), later);
  await assert.rejects(approve(), /changed/);
  await resolveSettlement(a, hid, 'first', later, 'accept', key, '2026-02-01');
  const nextSettlement = doc(root(a), 'expenses', 'settlement_' + later.paymentId);
  assert.ok((await getDocFromServer(nextSettlement)).exists());
  assert.ok((await getDocFromServer(settlement)).exists());
  await deny(updateDoc(settlement, { amount: 3 }));
  const undo = { ...payment, id: 'first.second', fromId: 'first', toId: 'second',
    paymentId: 'c'.repeat(32), reversalOf: settlement.id };
  const undoRef = doc(root(a), 'settlementRequests', undo.id);
  await deny(setDoc(undoRef, { ...undo, amount: 10 }));
  await setDoc(undoRef, undo);
  await assert.rejects(resolveSettlement(a, hid, 'first', undo, 'accept', key, '2026-03-01'));
  await resolveSettlement(b, hid, 'second', undo, 'accept', key, '2026-03-01');
  const reversed = doc(root(a), 'expenses', 'settlement_reverse_' + settlement.id);
  const entries = await Promise.all([settlement, reversed].map(async r => (await getDocFromServer(r)).data()));
  assert.ok(computeStats(entries, [{id:'first'}, {id:'second'}]).every(m => m.balance === 0));
  await deny(setDoc(undoRef, undo));
  await deny(deleteDoc(reversed));
  await deny(deleteDoc(nextSettlement));
  await deny(deleteDoc(settlement));
  await deny(updateDoc(member(a, 'first'), { isAdmin: false }));
  await deny(updateDoc(member(a, 'first'), { revoked: true }));
  await deny(deleteDoc(member(a, 'first')));
  await changeMember(a, hid, 'first', 'second', { isAdmin: true });
  await deny(updateDoc(member(b, 'first'), { isAdmin: false }));
  await deny(deleteDoc(member(b, 'first')));
  await changeMember(b, hid, 'second', 'first', { isAdmin: false });
  assert.equal((await getDocFromServer(root(b))).data().ownerUid, hid + 'b');
  await changeMember(b, hid, 'second', 'first', { isAdmin: true });
  const race = await Promise.allSettled([
    changeMember(a, hid, 'first', 'second', { isAdmin: false }),
    changeMember(b, hid, 'second', 'first', { isAdmin: false })
  ]);
  assert.equal(race.filter(r => r.status === 'fulfilled').length, 1);
  if (race[1].status === 'fulfilled') {
    await changeMember(b, hid, 'second', 'first', { isAdmin: true });
    await changeMember(a, hid, 'first', 'second', { isAdmin: false });
  }
  assert.equal((await getDocFromServer(root(a))).data().ownerUid, hid + 'a');
  await deny(setDoc(expense(b), { ...data, description: 'private' }));
  const vault = db => doc(profile(db, 'b'), 'keys', 'personal');
  await setDoc(vault(b), { material: randomKey() });
  await deny(getDocFromServer(vault(a)));
  await deny(updateDoc(vault(b), { material: randomKey() }));
  const tx = doc(profile(b, 'b'), 'personalTransactions', 'tx');
  await deny(setDoc(tx, { amount: 1 }));
  await setDoc(tx, { payload: await encryptText('private', await openKey(randomKey(), 'b')) });
  await t.test('large splits verify roles and invalidate the index on revocation', async () => {
    const extras = Array.from({length: 6}, (_, i) => 'extra' + i);
    for (const id of extras) await setDoc(member(a, id), { id, name: id, isContributor: true });
    const ids = [...data.splitAmong, ...extras];
    const seven = ids.slice(0, 7);
    await setDoc(expense(b), { ...data, splitAmong: seven, allocationIds: seven });
    const large = { ...data, splitAmong: ids, allocationIds: ids };
    const index = doc(root(a), 'allocation', 'roles');
    await deny(setDoc(index, { contributors: ids, viewers: [], last: ids[0] }));
    await ensureSplitRoles(b, hid, large);
    await setDoc(expense(b), large);
    await deny(updateDoc(expense(b), {allocationIds: seven}));
    await deny(updateDoc(expense(b), {paidBy: 'missing'}));
    await deny(updateDoc(member(a, extras[0]), { revoked: true }));
    await changeMember(a, hid, 'first', extras[0], { revoked: true });
    assert.equal((await getDocFromServer(index)).exists(), false);
    await deleteDoc(expense(a));
    await deny(setDoc(expense(b), large));
    for (const id of extras) await deleteDoc(member(a, id));
  });
  await setDoc(member(a, 'child'), { id: 'child', name: 'Viewer', isContributor: false });
  await deny(setDoc(expense(b), { ...data, allocationIds: ['child'] }));
  await deny(setDoc(expense(b), { ...data, allocationIds: ['first'] }));
  await deny(setDoc(expense(b), { ...data, paidBy: 'child' }));
  await deny(setDoc(expense(b), { ...data, splitAmong: ['missing'], allocationIds: ['missing'] }));
  await deny(setDoc(expense(b), { ...data, splitAmong: ['first'], allocationIds: ['second'], fallbackContributors: ['second'] }));
  await setDoc(expense(b), { ...data, splitAmong: ['child'], fallbackContributors: data.allocationIds });
  await setDoc(expense(b), data);
  await deleteDoc(member(a, 'child'));
  await updateDoc(expense(b), { amount: 2 });
  await deny(updateDoc(expense(b), { addedBy: 'first' }));
  await deny(setDoc(doc(root(b), 'expenses', 'bad'), { ...data, id: 'bad', addedBy: 'first' }));
  const other = db => doc(root(db), 'expenses', 'other');
  await setDoc(other(a), { ...data, id: 'other', addedBy: 'first' });
  await deny(updateDoc(other(b), { amount: 3 }));
  await deny(deleteDoc(other(b)));
  await updateDoc(expense(a), { amount: 4 });
  await deleteDoc(other(a));
  await deny(getDocFromServer(expense(c)));
  await deny(deleteDoc(expense(guest)));
  await updateDoc(member(a, 'second'), { isContributor: false });
  await deny(setDoc(expense(b), data));
  await getDocFromServer(expense(b));
  await updateDoc(member(a, 'second'), { revoked: true });
  await deny(getDocFromServer(expense(b)));
  await updateDoc(member(a, 'second'), { revoked: false, isContributor: true });
  await assert.rejects(beginErasure(a, hid + 'a'));
  await assert.rejects(beginErasure(a, hid + 'a', hid, 'first'));
  await deny(setDoc(profile(a, 'a'), { deleting: true }));
  await deny(deleteDoc(profile(a, 'a')));
  await deny(updateDoc(profile(a, 'a'), { householdId: null, memberId: null }));
  await deny(setDoc(profile(a, 'a'), { householdId: 'new', memberId: 'new' }));
  await deny(deleteDoc(vault(b)));
  const secondSession = client('b');
  await beginErasure(b, hid + 'b', hid, 'second');
  await beginErasure(b, hid + 'b');
  const former = (await getDocFromServer(member(a, 'second'))).data();
  assert.equal(former.isContributor, true);
  assert.equal(former.authUid, undefined);
  await deny(setDoc(doc(profile(secondSession, 'b'), 'personalTransactions', 'new'), {payload: 'enc:v2:test'}));
  await deny(updateDoc(tx, {payload: 'enc:v2:test'}));
  await deleteDoc(tx);
  await deleteDoc(vault(b));
  await deny(setDoc(vault(secondSession), { material: randomKey() }));
  await deny(setDoc(profile(b, 'b'), { householdId: hid, memberId: 'second' }));
  await deleteDoc(expense(a));
  await deleteDoc(member(a, 'second'));
  await deny(getDocFromServer(root(b)));
  await deny(updateDoc(root(c), { deletingBy: hid + 'c' }));
  await updateDoc(root(a), { deletingBy: hid + 'a', ownerUid: hid + 'a' });
  await deny(setDoc(expense(a), data));
  await deleteDoc(reversed);
  await deleteDoc(nextSettlement);
  await deleteDoc(settlement);
  await getDocFromServer(root(a));
  const wipe = writeBatch(a);
  wipe.delete(member(a, 'first'));
  wipe.delete(invite(a));
  wipe.set(root(a), { deleted: true });
  wipe.update(profile(a, 'a'), { householdId: null, memberId: null });
  await wipe.commit();
  await deny(setDoc(root(c), { ownerUid: hid + 'c', accessVersion: 2 }));
});

test('personal vault encrypts the entire record and rejects the wrong key', async () => {
  const key = await openKey(randomKey(), 'test');
  const tx = { id: '1', amount: 100, description: 'test' };
  const saved = await encryptPersonalTransaction(tx, key);
  assert.deepEqual(Object.keys(saved), ['payload']);
  assert.deepEqual(await decryptPersonalTransaction(saved, key), tx);
  await assert.rejects(decryptPersonalTransaction(saved, await openKey(randomKey(), 'test')));
  assert.equal(await decryptText(await encryptText('old', 'test'), key), 'old');
});

test('anonymization preserves payments, shares and balances', () => {
  const expenses = [{ paidBy: 'b', amount: 87, splitAmong: ['a','b'] }];
  for (const isContributor of [true, false, undefined]) {
    const a = { id: 'a' }, b = { id: 'b', name: 'B', isContributor };
    const totals = member => computeStats(expenses, [a, member]).map(
      ({ id, paid, share, balance }) => ({ id, paid, share, balance }));
    assert.deepEqual(totals(formerMember(b)), totals(b));
  }
});

test('damaged encrypted details do not hide other records or change totals', async () => {
  const key = await openKey(randomKey(), 'test');
  const valid = await encryptText('ok', key);
  const broken = await encryptText('secret', await openKey(randomKey(), 'test'));
  const rows = await Promise.all([broken, valid].map(description =>
    readSharedRecord('expenses', { description, amount: 25 }, key)));
  assert.deepEqual(rows.map(r => r.description), ['', 'ok']);
  assert.equal(rows[0].unreadable, true);
  assert.equal(rows[0].amount, 25);
  assert.equal((await readSharedRecord('members', { email: broken }, key)).email, undefined);
  assert.equal((await readSharedRecord('settlementRequests', { method: broken }, key)).unreadable, true);
});

test('new child-only expenses exclude former contributors without rewriting history', () => {
  const a = { id: 'a' }, b = { id: 'b' }, child = { id: 'child', isContributor: false };
  const before = [a, b, child], after = [a, formerMember(b), child];
  const entry = members => ({ amount: 100, ...expenseSelection(members, ['child'], 'a') });
  const share = expense => computeStats([expense], after).map(row => row.share);
  assert.deepEqual(share(entry(before)), [50, 50]);
  assert.deepEqual(share(entry(after)), [100, 0]);
  const stale = expenseSelection(after, ['a','b','child'], 'b');
  assert.deepEqual(stale.splitAmong, ['a','child']);
  assert.equal(stale.paidBy, '');
});
