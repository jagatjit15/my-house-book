import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { getFirestore, connectFirestoreEmulator, doc, getDocFromServer, setDoc,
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
    connectFirestoreEmulator(db, '127.0.0.1', 8198, uid ? { mockUserToken: { sub: hid + uid } } : {});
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
  await setDoc(profile(c, 'c'), { householdId: hid, memberId: 'first' });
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
  const expense = db => doc(root(db), 'expenses', 'e');
  const data = { id: 'e', amount: 1, paidBy: 'second', category: 'food', date: '2026-01-01' };
  const request = db => doc(root(db), 'settlementRequests', 'r');
  const payment = { id: 'r', fromId: 'second', toId: 'first', amount: 2, status: 'pending' };
  await deny(setDoc(request(b), { ...payment, fromId: 'first' }));
  await setDoc(request(b), payment);
  await deny(deleteDoc(request(b)));
  await deleteDoc(request(a));
  await deny(setDoc(expense(b), { ...data, description: 'private' }));
  const vault = db => doc(profile(db, 'b'), 'keys', 'personal');
  await setDoc(vault(b), { material: randomKey() });
  await deny(getDocFromServer(vault(a)));
  await deny(updateDoc(vault(b), { material: randomKey() }));
  const tx = doc(profile(b, 'b'), 'personalTransactions', 'tx');
  await deny(setDoc(tx, { amount: 1 }));
  await setDoc(tx, { payload: await encryptText('private', await openKey(randomKey(), 'b')) });
  await setDoc(expense(b), data);
  await deny(getDocFromServer(expense(c)));
  await deny(deleteDoc(expense(guest)));
  await updateDoc(member(a, 'second'), { isContributor: false });
  await deny(setDoc(expense(b), data));
  await getDocFromServer(expense(b));
  await updateDoc(member(a, 'second'), { revoked: true });
  await deny(getDocFromServer(expense(b)));
  await deleteDoc(expense(a));
  await deleteDoc(member(a, 'second'));
  await deny(getDocFromServer(root(b)));
  await deny(updateDoc(root(c), { deletingBy: hid + 'c' }));
  await updateDoc(root(a), { deletingBy: hid + 'a' });
  await deny(setDoc(expense(a), data));
  await getDocFromServer(root(a));
  const wipe = writeBatch(a);
  wipe.delete(member(a, 'first'));
  wipe.delete(invite(a));
  wipe.set(root(a), { deleted: true });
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
