import { useEffect, useState } from 'react';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';
import HouseholdLedger from './HouseholdLedger';

const auth = getAuth();

export default function App() {
  const [user, setUser] = useState();
  const [house, setHouse] = useState(new URLSearchParams(location.search).has('invite') ? null : localStorage.getItem('ll_householdId'));
  const [session, setSession] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => onAuthStateChanged(auth, setUser), []);
  function leave() {
    localStorage.removeItem('ll_householdId');
    localStorage.removeItem('ll_memberId');
    setSession(null);
    setHouse(null);
  }
  useEffect(() => {
    if (!user || !house) return;
    const denied = () => {
      leave();
      setError('Access unavailable. Ask your admin to link your account and check the household code.');
    };
    let stop;
    const unsubscribe = onSnapshot(doc(db, 'households', house, 'access', user.uid), snap => {
      stop?.();
      if (!snap.exists()) return denied();
      const id = snap.data().memberId;
      stop = onSnapshot(doc(db, 'households', house, 'members', id), member => {
        if (member.data()?.uid !== user.uid) return denied();
        setSession({house, id, uid: user.uid});
        localStorage.setItem('ll_householdId', house);
        window.history.replaceState({}, '', '/');
      }, denied);
    }, denied);
    return () => { unsubscribe(); stop?.(); };
  }, [user, house]);

  if (user === undefined) return <p>Checking session…</p>;
  if (!user) return <main style={{textAlign:'center', padding:40}}>
    <h1>MyHouseBook</h1>
    <button onClick={() => signInWithPopup(auth, new GoogleAuthProvider()).catch(e => setError(e.message))}>Continue with Google</button>
    <p role="alert">{error}</p>
  </main>;
  const active = session?.uid === user.uid && session.house === house;
  return <>
    <div style={{textAlign:'center',padding:10}}>
      {user.email} <button onClick={() => { leave(); signOut(auth); }}>Sign out</button>
      {!house && <p>Share this account ID privately with your household admin to join<br/><code>{user.uid}</code></p>}
      {error && <p role="alert">{error}</p>}
    </div>
    {house && !active ? <p>Checking household…</p> :
      <HouseholdLedger key={user.uid + house} householdId={house} currentMemberId={session?.id}
        onLogin={id => { setError(''); setHouse(id); }} onLogout={leave}/>}
  </>;
}
