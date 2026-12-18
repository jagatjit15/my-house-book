function matchKey(row) {
  const description = String(row.description ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  // Reclassifying an outgoing payment as an investment does not change its direction.
  return JSON.stringify([row.date, Math.round(Number(row.amount) * 100), row.type === 'income', description]);
}

export function reviewStatement(parsed, vault) {
  const saved = new Set(vault.map(matchKey));
  const seen = new Set();
  const totals = { income: 0, expense: 0, investment: 0 };
  const summary = { selected: 0, duplicates: 0 };
  const rows = parsed.map(row => {
    const key = matchKey(row);
    const duplicate = saved.has(key) ? 'Already in vault' : seen.has(key) ? 'Repeated in statement' : null;
    seen.add(key);
    if (duplicate) summary.duplicates++;
    const selected = row.choice ?? !duplicate;
    if (selected) {
      summary.selected++;
      totals[row.type] += Math.round(row.amount * 100);
    }
    return { ...row, duplicate, selected };
  });
  summary.totalIncome = totals.income / 100;
  summary.totalExpense = totals.expense / 100;
  summary.totalInvestment = totals.investment / 100;
  return { rows, summary };
}
