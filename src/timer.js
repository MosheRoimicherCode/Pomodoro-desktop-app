export const fresh = () => ({ phase: 'idle', running: false, elapsed: 0, planned: 0, cycles: 0 });

export function advance(timer, elapsed, settings) {
  if (!timer.running) return { timer };
  const next = { ...timer, elapsed: Math.min(timer.planned, timer.elapsed + Math.max(0, elapsed)) };
  if (next.elapsed < next.planned) return { timer: next };
  if (next.phase !== 'focus') return { timer: { ...fresh(), cycles: timer.cycles } };
  const cycles = timer.cycles + 1;
  const long = cycles >= settings.cycles;
  return {
    completed: next,
    timer: { ...fresh(), phase: long ? 'long' : 'short', running: true,
      cycles: long ? 0 : cycles, planned: settings[long ? 'long' : 'short'] * 60000 },
  };
}

export function localDay(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index ? 2 : 4, '0')).join('-');
}

export function statistics(blocks, now = new Date()) {
  const end = localDay(now);
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7);
  const sevenStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
  const eligible = blocks.filter(block => block.completed && !block.interruptions);
  const lastSeven = eligible.filter(block => block.day >= localDay(sevenStart) && block.day <= end);
  const sum = list => list.reduce((total, block) => total + block.elapsed, 0);
  const days = new Set(blocks.filter(block => block.elapsed >= 1000).map(block => block.day));
  const cursor = new Date(now);
  if (!days.has(end)) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (days.has(localDay(cursor))) { streak++; cursor.setDate(cursor.getDate() - 1); }
  return { today: sum(blocks.filter(block => block.day === end)),
    week: sum(blocks.filter(block => block.day >= localDay(weekStart) && block.day <= end)),
    month: sum(blocks.filter(block => block.day.slice(0, 7) === end.slice(0, 7))),
    best: eligible.reduce((best, block) => Math.max(best, block.elapsed), 0),
    average: lastSeven.length ? sum(lastSeven) / lastSeven.length : null, streak,
    completion: blocks.length ? blocks.filter(block => block.completed).length / blocks.length : null };
}
