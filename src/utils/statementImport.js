import { collection, doc, documentId, getDocsFromServer, query, runTransaction, where } from 'firebase/firestore';
import { decryptPersonalTransaction, encryptPersonalTransaction } from '../crypto.js';

// Retry state lives only as long as the open preview's item objects.
const committed = new WeakSet();
export class ImportConflict extends Error {}

// Keep the same IDs and timestamp for every retry of this preview.
export function prepareImport(rows) {
  const createdAt = Date.now();
  return rows.filter(row => row.selected).map(({ type, amount, category, description, date }) => ({
    id: crypto.randomUUID(), type, amount, category, description: description ?? '', date,
    source: 'statement_import', createdAt
  }));
}

async function checkRecord(snapshot, expected, key) {
  if (!snapshot?.exists() || snapshot.metadata.hasPendingWrites || snapshot.metadata.fromCache) {
    throw new Error('Record unconfirmed');
  }
  const saved = await decryptPersonalTransaction(snapshot.data(), key);
  if (!saved || Object.keys(saved).length !== Object.keys(expected).length ||
      Object.keys(expected).some(field => saved[field] !== expected[field])) {
    throw new ImportConflict('Stored transaction differs');
  }
}

export async function importStatement(db, uid, key, items, guard, onVerified) {
  if (!key?.key || !uid || !items.length) throw new Error('Vault unavailable');
  const vault = collection(db, 'users', uid, 'personalTransactions');
  // Each verification query fits one Firestore "in" clause.
  for (let offset = 0; offset < items.length; offset += 30) {
    const page = items.slice(offset, offset + 30);
    const refs = page.map(item => doc(vault, item.id));
    const encrypted = await Promise.all(page.map(item => encryptPersonalTransaction(item, key)));
    await runTransaction(db, async transaction => {
      const existing = await Promise.all(refs.map(ref => transaction.get(ref)));
      if (existing.some((snap, i) => !snap.exists() && committed.has(page[i]))) {
        throw new ImportConflict('Previously saved transaction was deleted');
      }
      // An interrupted import may already have committed. Never replace edited rows.
      await Promise.all(existing.map((snap, i) =>
        snap.exists() ? checkRecord(snap, page[i], key) : undefined));
      await guard(() => {
        existing.forEach((snap, i) => {
          if (!snap.exists()) transaction.set(refs[i], encrypted[i]);
        });
      });
    });
    page.forEach(item => committed.add(item));
    const result = await getDocsFromServer(query(vault, where(documentId(), 'in', page.map(item => item.id))));
    const byId = new Map(result.docs.map(snap => [snap.id, snap]));
    await Promise.all(page.map(item => checkRecord(byId.get(item.id), item, key)));
    onVerified(offset + page.length);
  }
}
