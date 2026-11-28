// HOW FAR AWAY A MAKE-UP IS, in whole local days.
//
// 29 Nov 2026: his Push B make-up was due that day and the card said "Due
// tomorrow". The old sum took the due date at NOON and today at MIDNIGHT, so
// every gap was off by half a day and Math.round pushed it the wrong way:
// today read as tomorrow, and yesterday (-0.5 -> -0) read as "due today", so
// an overdue make-up never looked overdue on its first day. Both ends are at
// noon now, so the gap is a whole number of days.

const localIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function daysUntil(forDate, now = new Date()) {
  return Math.round((new Date(`${forDate}T12:00:00`) - new Date(`${localIso(now)}T12:00:00`)) / 86400000);
}
