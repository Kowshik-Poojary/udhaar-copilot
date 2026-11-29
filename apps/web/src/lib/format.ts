import { rupees } from '@udhaar/shared';
export { rupees };
/** Whole rupees, for estimates like savings where paise are noise. */
export const rupeesWhole = (paise: number) => rupees(Math.round(paise / 100) * 100);

const DAY = 86_400_000;
const dateFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });
const timeFmt = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' });

export const shortDate = (t: number) => dateFmt.format(t);
export const timeOf = (t: number) => timeFmt.format(t);

export function ago(t: number, now = Date.now()) {
  const s = Math.round((now - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < DAY / 1000) return `${Math.floor(s / 3600)} h ago`;
  return shortDate(t);
}

export function closesIn(t: number, now = Date.now()) {
  const h = (t - now) / 3_600_000;
  if (h <= 0) return 'closing now';
  if (h < 1) return `closes in ${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `closes in ${Math.round(h)} h`;
  return `closes in ${Math.round(h / 24)} days`;
}

export function dueLabel(e: { dueAt: number; remaining: number; settledAt: number | null }, now = Date.now()) {
  if (e.remaining === 0) return { text: 'Paid', tone: 'good' as const };
  const d = Math.floor((e.dueAt - now) / DAY);
  if (d < 0) return { text: `Overdue ${-d} d`, tone: 'risky' as const };
  if (d <= 3) return { text: d === 0 ? 'Due today' : `Due in ${d} d`, tone: 'watch' as const };
  return { text: `Due ${shortDate(e.dueAt)}`, tone: 'quiet' as const };
}
