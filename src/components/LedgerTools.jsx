import {useEffect, useState} from 'react';
import {doc, onSnapshot, updateDoc, runTransaction} from 'firebase/firestore';
import {db} from '../firebase';
import {dueDate,report} from '../finance';
import {inr,toKey} from '../utils';

export function LedgerTools({house, user, members, expenses, spent}) {
  const [limit,setLimit] = useState(0);
  const [error,setError] = useState('');
  useEffect(() => onSnapshot(doc(db,'households',house), snap => setLimit(snap.data()?.budget || 0)),[house]);
  async function edit() {
    const value = prompt('Monthly household budget in INR (0 disables alerts)',limit);
    if (value === null) return;
    const budget = Number(value);
    if (!value.trim() || !Number.isFinite(budget) || budget < 0) return setError('Enter a valid budget.');
    try { await updateDoc(doc(db,'households',house),{budget}); setError(''); }
    catch (e) { setError(e.message); }
  }
  function download() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\uFEFF',report(expenses,members)],{type:'text/csv;charset=utf-8'}));
    a.download = 'household-ledger.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href),1000);
  }
  const today = toKey(new Date());
  async function record(e) {
    const date = dueDate(e,today);
    const id = e.id + '_' + date.slice(0,7);
    try {
      await runTransaction(db,async tx => {
        const target = doc(db,'households',house,'expenses',id);
        if ((await tx.get(target)).exists()) return;
        const original = (await tx.get(doc(db,'households',house,'expenses',e.id))).data();
        if (!original || dueDate(original,today) !== date || original.amount !== e.amount)
          throw Error('Expense changed. Review before recording.');
        tx.set(target,{...original,date,id,monthly:false,addedBy:user.id});
      });
      setError('');
    } catch (err) { setError(err.message); }
  }
  return <section className="ll-card" style={{padding:16,marginBottom:16}}>
    {limit > 0 && <div role="status">
      <strong>{spent >= limit ? 'Budget reached' : spent >= limit*.8 ? 'Near budget' : 'Monthly budget'}</strong>
      <p>{inr(spent)} of {inr(limit)} · {inr(Math.abs(limit-spent))} {spent > limit ? 'over' : 'left'}</p>
      <progress style={{width:'100%'}} max={limit} value={spent}/>
    </div>}
    {user?.isAdmin && <button className="ll-btn-ghost" onClick={edit}>Set monthly budget</button>}
    <button className="ll-btn-ghost" onClick={download}>Export all CSV</button>
    {expenses.filter(e => dueDate(e,today) && !expenses.some(x => x.id === e.id+'_'+today.slice(0,7))).map(e =>
      <p key={e.id}>Due {dueDate(e,today)} · {e.description || e.category} · {inr(e.amount)}{' '}
        <button disabled={!user} onClick={() => record(e)}>Record this month</button></p>)}
    {error && <p role="alert">{error}</p>}
  </section>;
}

export function UpiPayment({tx}) {
  const [address,setAddress] = useState('');
  const params = new URLSearchParams({pa:address,pn:tx.to,am:tx.amount.toFixed(2),cu:'INR'});
  return <div style={{marginBottom:16}}>
    <input className="ll-input" aria-label="Recipient UPI ID" placeholder="Recipient UPI ID" value={address} onChange={e => setAddress(e.target.value.trim())}/>
    {/^[\w.-]+@[\w.-]+$/.test(address) && <a href={'upi://pay?'+params}>Open UPI app for {inr(tx.amount)}</a>}
    <p>Verify the recipient in your payment app. Send a request only after payment. The recipient confirms receipt manually.</p>
  </div>;
}
