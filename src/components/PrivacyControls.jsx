import React, { useState } from 'react';
import { deleteUser, getIdTokenResult } from 'firebase/auth';
import { collection, doc, getDocsFromServer, limit, query, writeBatch } from 'firebase/firestore';
import { auth, db } from '../firebase';

function legacyKeys() {
  try {
    return Object.keys(localStorage).filter(key =>
      /^ll_(profiles|householdId|memberId|last_linked_account|account_.+|personal_.+)$/.test(key));
  } catch {
    return [];
  }
}

export function DeviceCleanup() {
  const [keys, setKeys] = useState(legacyKeys);
  if (!keys.length) return null;
  return <section className="privacy-box">
    <strong>Older browser data found</strong>
    <p>Old sign-in links and local records may include unsynced transactions from other profiles.
      Check that everyone has recovered their records before clearing this browser.</p>
    <button onClick={() => {
      if (!confirm('Permanently remove old ledger data for all profiles in this browser? Unsynced entries cannot be recovered.')) return;
      keys.forEach(key => localStorage.removeItem(key));
      setKeys(legacyKeys());
    }}>Clear old browser data</button>
  </section>;
}

export function AccountDeletion({ user, householdId, member }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function erase() {
    if (busy || !user || auth.currentUser !== user) return;
    if (householdId && (!member || member.isAdmin)) {
      setMessage('Ask another administrator to remove your admin role first, or delete the household separately.');
      return;
    }
    if (prompt('Delete your account and all personal transactions permanently? Shared expenses and text in them will remain. Type DELETE ACCOUNT to proceed.') !== 'DELETE ACCOUNT') return;
    setBusy(true);
    try {
      const token = await getIdTokenResult(user, true);
      if (Date.now() - Date.parse(token.authTime) > 240000) {
        setMessage('Sign out and sign back in before deleting your account.');
        return;
      }
      const profile = doc(db, 'users', user.uid);
      const txs = collection(profile, 'personalTransactions');
      while (true) {
        const page = await getDocsFromServer(query(txs, limit(200)));
        if (page.empty) break;
        const batch = writeBatch(db);
        page.forEach(item => batch.delete(item.ref));
        await batch.commit();
      }
      const finish = writeBatch(db);
      if (householdId) {
        finish.set(doc(db, 'households', householdId, 'members', member.id), {
          id: member.id, name: 'Former member', revoked: true,
          isAdmin: false, isContributor: false, color: '#888888'
        });
      }
      finish.delete(doc(profile, 'keys', 'personal'));
      finish.delete(profile);
      await finish.commit();
      await deleteUser(user);
    } catch {
      setMessage('Deletion incomplete. Some records may already be gone. Sign in again and retry.');
    } finally {
      setBusy(false);
    }
  }
  return <section className="privacy-box">
    <strong>Account privacy</strong>
    <p>Personal transactions are private to your account. Household members can see shared expenses, names and settlements.
      Deleting your account removes personal transactions and your sign-in. Shared financial history remains.</p>
    <button disabled={busy} onClick={erase}>{busy ? 'Deleting…' : 'Delete my account'}</button>
    {message && <p role="alert">{message}</p>}
  </section>;
}
