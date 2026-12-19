import { runTransaction } from 'firebase/firestore';
import { encryptPersonalTransaction } from '../crypto.js';

// Match the exact version the user saw. Older records have no payload field.
export function vaultVersion(data) {
  return data.payload ?? JSON.stringify(data);
}

export async function mutateVault(ref, key, expectedVersion, next, guard) {
  if (!key?.key || (next && next.id !== ref.id) || (!next && !expectedVersion)) {
    throw new Error('Invalid vault operation');
  }
  const encrypted = next ? await encryptPersonalTransaction(next, key) : null;
  await runTransaction(ref.firestore, async tx => {
    const current = await tx.get(ref);
    const version = current.exists() ? vaultVersion(current.data()) : null;
    if (expectedVersion !== version) throw new Error('Vault record changed');
    await guard(() => {
      if (encrypted) tx.set(ref, encrypted);
      else tx.delete(ref);
    });
  });
}
