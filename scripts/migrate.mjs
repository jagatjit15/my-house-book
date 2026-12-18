import {readFile} from 'node:fs/promises';
import {initializeApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {FieldValue,getFirestore} from 'firebase-admin/firestore';
import {pathToFileURL} from 'node:url';

export async function migrate(db,auth,records,apply=false) {
  const roots = await db.collection('households').listDocuments();
  const mapping = new Map(records.map(r=>[r.house,r]));
  if (!roots.length || mapping.size !== records.length || roots.length !== mapping.size ||
      roots.some(root=>!mapping.has(root.id))) throw Error('Supply exactly one verified owner for every household');
  const verified = new Set();
  for (const {uid,email} of records) {
    const account = await auth.getUser(uid);
    if (account.disabled || !account.emailVerified || !email || account.email !== email ||
        !account.providerData.some(p=>p.providerId==='google.com' && p.email===email))
      throw Error('Google identity verification failed');
    verified.add(uid);
  }

  // Verify every household before writing. Recheck inside each atomic transaction.
  async function inspect(tx,root,write) {
    const {uid,member} = mapping.get(root.id);
    const parent = await tx.get(root);
    const members = await tx.get(root.collection('members'));
    const access = await tx.get(root.collection('access'));
    const admin = members.docs.find(m=>m.id===member);
    if (!admin || !verified.has(uid) || members.docs.some(m=>m.data().id!==m.id))
      throw Error('Invalid legacy member mapping');
    if (parent.get('owner') || parent.get('firstMember') || !access.empty) {
      if (parent.get('owner')===uid && parent.get('firstMember')===member &&
          admin.get('uid')===uid && admin.get('isAdmin')===true &&
          access.docs.some(d=>d.id===uid && d.get('memberId')===member)) return 'linked';
      throw Error('Conflicting ownership or access. Manual review required');
    }
    if (members.size > 490) throw Error('Household exceeds transaction limit');
    if (write) {
      tx.set(root,{owner:uid,firstMember:member},{merge:true});
      for (const m of members.docs) tx.update(m.ref,m.id===member ?
        {uid,isAdmin:true} : {uid:FieldValue.delete(),isAdmin:false});
      tx.create(root.collection('access').doc(uid),{memberId:member});
    }
    return write ? 'migrated' : 'ready';
  }
  const result = [];
  for (const root of roots) result.push(await db.runTransaction(tx=>inspect(tx,root,false)));
  if (apply) for (const [i,root] of roots.entries())
    result[i] = await db.runTransaction(tx=>inspect(tx,root,true));
  return result;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [projectId,file,flag] = process.argv.slice(2);
  if (!projectId || !file || (flag && flag!=='--apply-'+projectId))
    throw Error('Usage: node scripts/migrate.mjs PROJECT PRIVATE_MAP [--apply-PROJECT]');
  if (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST)
    throw Error('Use the integration suite for emulator runs');
  const app = initializeApp({projectId});
  const records = JSON.parse(await readFile(file,'utf8'));
  const results = await migrate(getFirestore(app),getAuth(app),records,Boolean(flag));
  console.log(results.reduce((counts,key)=>({...counts,[key]:(counts[key]||0)+1}),{}));
}
