import assert from 'node:assert/strict';
import {initializeApp} from 'firebase/app';
import {getFirestore, connectFirestoreEmulator, doc, writeBatch, getDoc, setDoc, updateDoc, terminate} from 'firebase/firestore';

const root = 'households/H' + crypto.randomUUID().replaceAll('-', '').toUpperCase();
const databases = [];
function client(uid) {
  const db = getFirestore(initializeApp({projectId:'demo-ledger'},uid || 'guest'));
  databases.push(db);
  connectFirestoreEmulator(db,'127.0.0.1',8182,uid ? {mockUserToken:{sub:uid,firebase:{sign_in_provider:'google.com'}}} : {});
  return path => doc(db,root + (path ? '/'+path : ''));
}
const a=client('owner'), b=client('second'), stranger=client('outsider'), guest=client();
const denied = promise => assert.rejects(promise,{code:'permission-denied'});
try {
  const batch=writeBatch(databases[0]);
  batch.set(a(),{owner:'owner',firstMember:'A'});
  batch.set(a('members/A'),{uid:'owner',id:'A',isAdmin:true,name:'Admin'});
  batch.set(a('access/owner'),{memberId:'A'});
  await batch.commit();
  await setDoc(a('members/B'),{id:'B',name:'Member'});
  const link=writeBatch(databases[0]);
  link.update(a('members/B'),{uid:'second'});
  link.set(a('access/second'),{memberId:'B'});
  await link.commit();
  await getDoc(b('members/A'));
  await denied(updateDoc(b('members/B'),{isAdmin:true}));
  await denied(setDoc(stranger('access/outsider'),{memberId:'A'}));
  const entry={id:'x',amount:30,paidBy:'B',addedBy:'B',date:'2026-01-01',category:'food',splitAmong:['A','B']};
  await setDoc(b('expenses/x'),entry);
  await denied(getDoc(guest('expenses/x')));
  await denied(getDoc(stranger('expenses/x')));
  await denied(updateDoc(b(),{budget:1}));
  await updateDoc(a(),{budget:100});
  await setDoc(b('settlementRequests/r'),{id:'r',fromId:'B',toId:'A',amount:30,method:'Cash',status:'pending'});
  const accept=(ref,i,addedBy,amount=30)=>{
    const tx=writeBatch(databases[i]);
    tx.set(ref('expenses/r'),{...entry,id:'r',category:'settlement',addedBy,amount,splitAmong:['A']});
    tx.delete(ref('settlementRequests/r'));
    return tx.commit();
  };
  await denied(accept(b,1,'B'));
  await denied(accept(a,0,'A',31));
  await accept(a,0,'A');
  await denied(accept(a,0,'A'));
  await updateDoc(a('members/B'),{uid:'replacement'});
  await denied(getDoc(b('expenses/x')));
  console.log('Access checks passed');
} finally { await Promise.all(databases.map(terminate)); }
