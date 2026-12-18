export function allocation(ids, amount, mode, values) {
  if (mode === 'equal') return null;
  const cents = Math.round(amount * 100);
  const weights = ids.map(id => Math.round(Number(values[id]) * 100));
  const total = mode === 'percent' ? 10000 : cents;
  if (weights.some(n => !Number.isSafeInteger(n) || n < 0) ||
      weights.reduce((a,b) => a+b,0) !== total)
    throw Error('Shares must total ' + (mode === 'percent' ? '100%' : 'the expense amount'));
  let sum = 0, assigned = 0;
  return Object.fromEntries(ids.map((id,i) => {
    sum += weights[i];
    const next = Math.round(sum / total * cents);
    const share = next - assigned;
    assigned = next;
    return [id, share / 100];
  }));
}

export function dueDate(entry,today) {
  if (!entry.monthly || entry.category === 'settlement' || entry.date.slice(0,7) >= today.slice(0,7)) return null;
  const [year,month] = today.split('-').map(Number);
  const day = Math.min(Number(entry.date.slice(8)),new Date(year, month, 0).getDate());
  const due = today.slice(0,8) + String(day).padStart(2,'0');
  return due <= today ? due : null;
}

export function report(entries, members) {
  const name = id => members.find(m => m.id === id)?.name || id;
  const rows = [['Date','Category','Description','Paid by','INR','Participants','Custom shares INR']];
  for (const e of entries) rows.push([e.date,e.category,e.description,name(e.paidBy),e.amount,
    e.splitAmong.map(name).join(' | '),e.shares ? e.splitAmong.map(id => e.shares[id]).join(' | ') : 'Equal']);
  const quote = v => '"' + String(v ?? '').replace(/^(?=\s*[=+@-])/,"'").replaceAll('"','""') + '"';
  return rows.map(row => row.map(quote).join(',')).join('\r\n');
}
