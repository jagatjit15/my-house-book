import { decryptSettlement, encryptExpense } from './crypto.js';
import { doc, runTransaction } from 'firebase/firestore';

// Cache only IDs and roles. Rules invalidate this document on role changes.
export async function ensureSplitRoles(db, householdId, expense) {
  const ids = new Set([...expense.splitAmong, ...(expense.fallbackContributors ?? []), expense.paidBy]);
  if (ids.size <= 7) return;
  const root = doc(db, 'households', householdId);
  const index = doc(root, 'allocation', 'roles');
  const addMissingRole = () => runTransaction(db, async tx => {
    const roles = (await tx.get(index)).data() ?? { contributors: [], viewers: [] };
    const known = new Set([...roles.contributors, ...roles.viewers]);
    const last = [...ids].find(id => !known.has(id));
    if (!last) return false;
    const member = (await tx.get(doc(root, 'members', last))).data();
    if (!member || member.revoked) throw new Error('Membership changed');
    const group = member.isContributor === false ? 'viewers' : 'contributors';
    tx.set(index, { ...roles, last, [group]: [...roles[group], last] });
    return true;
  });
  // Stop if concurrent changes keep invalidating the index.
  for (let count = 0; count < ids.size; count++) {
    if (!await addMissingRole()) return;
  }
}

export function formerMember(member) {
  return {
    id: member.id, name: 'Former member', revoked: true, isAdmin: false,
    isContributor: member.isContributor ?? true, color: '#888888'
  };
}

// A stale browser must never unlink a newly promoted admin or erase a different ledger.
export function beginErasure(db, uid, householdId, memberId) {
  return runTransaction(db, async tx => {
    const profile = doc(db, 'users', uid);
    const current = (await tx.get(profile)).data() || {};
    if (current.deleting) return;
    if ((current.householdId ?? null) !== (householdId ?? null)
      || (current.memberId ?? null) !== (memberId ?? null)) throw new Error('Account link changed');
    if (householdId) {
      const ref = doc(db, 'households', householdId, 'members', memberId);
      const member = (await tx.get(ref)).data();
      if (!member || member.authUid !== uid || member.isAdmin || member.revoked) {
        throw new Error('Membership changed');
      }
      tx.set(ref, formerMember(member));
      tx.delete(doc(db, 'households', householdId, 'allocation', 'roles'));
    }
    tx.set(profile, { deleting: true });
  });
}

// Read inside the transaction so retries cannot approve a consumed or changed request.
export function resolveSettlement(db, householdId, memberId, expected, action, key, date) {
  const root = doc(db, 'households', householdId);
  const request = doc(root, 'settlementRequests', expected.id);
  const expense = doc(root, 'expenses', expected.reversalOf
    ? 'settlement_reverse_' + expected.reversalOf : 'settlement_' + (expected.paymentId ?? expected.id));
  return runTransaction(db, async tx => {
    const current = (await tx.get(request)).data();
    if (!current || current.status !== 'pending' || current.toId !== memberId
      || current.fromId !== expected.fromId || current.amount !== expected.amount
      || current.reversalOf !== expected.reversalOf || current.paymentId !== expected.paymentId
      || current.timestamp !== expected.timestamp) throw new Error('Request changed');
    if (action === 'accept') {
      const verified = await decryptSettlement(current, key);
      if (verified.method !== expected.method || (await tx.get(expense)).exists()) {
        throw new Error('Settlement changed');
      }
      tx.set(expense, await encryptExpense({
        id: expense.id, requestId: expected.id, amount: current.amount, paidBy: current.fromId,
        splitAmong: [memberId], category: 'settlement', date, addedBy: memberId,
        ...(current.reversalOf && { reversalOf: current.reversalOf }),
        description: current.reversalOf ? 'Settlement reversed by agreement' : 'Settlement via ' + verified.method
      }, key));
    } else if (action !== 'reject') throw new Error('Invalid action');
    tx.delete(request);
  });
}

// Transfer responsibility before demoting, revoking or removing the designated owner.
export function changeMember(db, householdId, actorId, targetId, changes) {
  const root = doc(db, 'households', householdId);
  return runTransaction(db, async tx => {
    const actor = (await tx.get(doc(root, 'members', actorId))).data();
    const target = doc(root, 'members', targetId);
    const member = (await tx.get(target)).data();
    const household = (await tx.get(root)).data();
    if (!actor?.isAdmin || actor.revoked || actorId === targetId || !member) throw new Error('Invalid role change');
    if (member.authUid === household.ownerUid && (!changes || changes.revoked || changes.isAdmin === false)) {
      tx.update(root, { ownerUid: actor.authUid });
    }
    if (!changes || 'revoked' in changes || 'isContributor' in changes) {
      tx.delete(doc(root, 'allocation', 'roles'));
    }
    if (changes) tx.update(target, changes);
    else {
      tx.delete(doc(root, 'invites', targetId));
      tx.delete(target);
    }
  });
}
