import { AccountDeletion } from './components/PrivacyControls';
import { openKey, randomKey } from './crypto';
import React, { useState, useEffect } from 'react';
import HouseholdLedger from './HouseholdLedger';
import { JoinTab } from './components/JoinTab';
import { db, auth, onAuthStateChanged, signOut } from './firebase';
import { doc, getDocFromServer, runTransaction } from 'firebase/firestore';

async function loadLedger(user, householdId, memberId) {
  const root = doc(db, 'households', householdId);
  const member = await getDocFromServer(doc(root, 'members', memberId));
  if (member.data()?.authUid !== user.uid) throw new Error();
  const household = await getDocFromServer(root);
  const sharedKey = await openKey(household.data().fieldKey, householdId);
  const vault = doc(db, 'users', user.uid, 'keys', 'personal');
  const material = await runTransaction(db, async transaction => {
    const current = await transaction.get(vault);
    if (current.exists()) return current.data().material;
    const value = randomKey();
    transaction.set(vault, { material: value });
    return value;
  });
  return { householdId, memberId, sharedKey, personalKey: await openKey(material, user.uid) };
}

export default function App() {
  const [invite, setInvite] = useState(() => new URLSearchParams(location.hash.slice(1)).get('invite') || '');
  const [session, setSession] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (location.hash.startsWith('#invite=')) history.replaceState(null, '', location.pathname);
    let generation = 0;
    const stop = onAuthStateChanged(auth, async user => {
      const attempt = ++generation;
      setSession(null);
      setError('');
      let link = {};
      if (user) {
        try {
          const profile = await getDocFromServer(doc(db, 'users', user.uid));
          const { householdId, memberId } = profile.data() || {};
          if (profile.data()?.deleting) {
            link = { deleting: true };
          } else if (householdId || memberId) {
            if (!householdId || !memberId) throw new Error();
            link = await loadLedger(user, householdId, memberId);
          }
        } catch {
          if (generation === attempt) setError('Unable to verify your ledger. Check your connection or contact the household administrator before creating another ledger.');
        }
      }
      if (generation === attempt) setSession({ user, ...link });
    });
    return () => { generation++; stop(); };
  }, []);

  if (!session) return <p>Checking account…</p>;
  const { user, householdId, memberId } = session;
  const logout = async () => {
    setInvite("");
    setSession(null);
    try { await signOut(auth); }
    catch { setError('Sign-out failed. Please retry.'); setSession({ user }); }
  };
  async function clearDetachedLink() {
    if (!confirm('Clear your old link only if membership has ended? You will need a new invitation to rejoin.')) return;
    try {
      await runTransaction(db, async tx => {
        const profile = doc(db, 'users', user.uid);
        const current = (await tx.get(profile)).data();
        if (!current?.householdId || current.deleting) throw new Error();
        // Rules reject this write for an active member, even during a read failure.
        tx.update(profile, { householdId: null, memberId: null });
      });
      location.reload();
    } catch {
      setError('Could not confirm that membership ended. Your link was preserved.');
    }
  }
  if (error || session.deleting) return <section className="privacy-box">
    {error && <p role="alert">{error}</p>}
    {session.deleting && <>
      <p>Account deletion is in progress. Resume to finish removing your data.</p>
      <AccountDeletion user={user} />
    </>}
    <button onClick={() => location.reload()}>Retry verification</button>
    {error && user && !session.deleting && <button onClick={clearDetachedLink}>Clear expired membership</button>}
    <button onClick={logout}>Sign out</button>
  </section>;
  if (!householdId) return <>
    <JoinTab key={user?.uid || "signed-out"} initialInvite={invite} authUser={user} onLogin={async (hid, mid) => {
      let link;
      try {
        link = await loadLedger(user, hid, mid);
      } catch {
        if (auth.currentUser === user) setError('Account linked. Retry verification to open your ledger.');
        return;
      }
      setInvite("");
      if (user && auth.currentUser === user) setSession({ user, ...link });
    }} />
  </>;
  return <HouseholdLedger key={user.uid + householdId + memberId}
    householdId={householdId} currentMemberId={memberId} authUser={user}
    sharedKey={session.sharedKey} personalKey={session.personalKey} onLogout={logout} authLoading={false} />;
}
