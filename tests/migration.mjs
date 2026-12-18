import assert from 'node:assert/strict';
import {initializeApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {migrate} from '../scripts/migrate.mjs';

assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8182');
const db = getFirestore(initializeApp({projectId:'demo-ledger'}));
const house = 'LEGACY';
const root = db.collection('households').doc(house);
const email = 'owner@example.test';
const auth = {getUser:async ()=>({email,emailVerified:true,providerData:[{providerId:'google.com',email}]})};
const records = [{house,member:'A',uid:'verified',email}];
try {
  await root.collection('members').doc('A').set({id:'A',name:'Owner'});
  await root.collection('members').doc('B').set({id:'B',isAdmin:true,uid:'unverified'});
  await root.collection('expenses').doc('x').set({amount:150});
  await assert.rejects(migrate(db,auth,[],true),/exactly one/);
  await assert.rejects(migrate(db,auth,[{...records[0],email:'other@example.test'}],true),/verification/);
  assert.deepEqual(await migrate(db,auth,records),['ready']);
  assert.equal((await root.get()).exists,false);
  assert.deepEqual(await migrate(db,auth,records,true),['migrated']);
  assert.deepEqual(await migrate(db,auth,records,true),['linked']);
  assert.deepEqual((await root.collection('members').doc('B').get()).data(),{id:'B',isAdmin:false});
  assert.equal((await root.collection('expenses').doc('x').get()).get('amount'),150);
  await assert.rejects(migrate(db,auth,[{...records[0],member:'B'}],true),/Conflicting/);
  console.log('Legacy migration passed');
} finally { await db.terminate(); }
