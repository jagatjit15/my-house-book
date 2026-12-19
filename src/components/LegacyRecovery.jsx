import React, { useState } from 'react';
import { auth } from '../firebase';
import { readLegacyVault } from '../utils/legacyVault.js';

export function LegacyRecovery({ uid, onReview }) {
  const [cache, setCache] = useState(null);
  const [message, setMessage] = useState('');
  const check = () => {
    setCache(null);
    try {
      if (!uid || auth.currentUser?.uid !== uid) throw new Error();
      const found = readLegacyVault(localStorage, uid);
      setCache(found);
      setMessage(found ? found.preview.length + ' local entries found.' : 'No older entries found for this account.');
    } catch {
      setMessage('Unable to read this account’s older data. Keep browser storage intact.');
    }
  };
  const download = () => {
    if (auth.currentUser?.uid !== uid || !confirm('Download an unencrypted JSON file? Anyone with the file can read these financial records.')) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(cache.preview)], { type: 'application/json' }));
    link.download = 'MyHouseBook-local-records.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  };
  const remove = () => {
    if (prompt('This permanently removes only this account’s older browser copy. Verify your backup or imported entries first. Type REMOVE LOCAL to proceed.') !== 'REMOVE LOCAL') return;
    try {
      cache.remove(auth.currentUser?.uid);
      setMessage('Removed this account’s old local copy. Cloud records are unchanged.');
    } catch {
      setMessage('Unable to remove local data. Check this account again.');
    }
    setCache(null);
  };
  return <details className="ll-card" style={{ padding: 14 }} onToggle={e => {
    if (!e.currentTarget.open) { setCache(null); setMessage(''); }
  }}>
    <summary>Recover older browser records</summary>
    <p>Check only your signed-in account on this device. Guest records remain separate.</p>
    <button onClick={check}>Check this account</button>
    <p role="status">{message}</p>
    {cache && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <button onClick={() => {
        if (auth.currentUser?.uid !== uid) return;
        if (cache.preview.length > 5000) return setMessage('Export and split into files of up to 5,000 entries.');
        onReview(cache.preview);
      }}>Review before import</button>
      <button onClick={download}>Export local JSON</button>
      <button onClick={remove}>Remove old local copy</button>
    </div>}
  </details>;
}
