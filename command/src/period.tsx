import { useState, type ReactNode } from 'react';

/** A reporting period as Manila days; all time sends neither date. */
export type Period = { from?: string; to?: string };
type Mode = 'all' | 'month' | 'year' | 'range';

const pad = (n: number) => String(n).padStart(2, '0');
const today = new Date();
const thisMonth = `${today.getFullYear()}-${pad(today.getMonth() + 1)}`;
const YEARS = Array.from({ length: 6 }, (_, i) => String(today.getFullYear() - i));

function range(mode: Mode, month: string, year: string, from: string, to: string): Period {
  if (mode === 'month' && month) {
    const [y, m] = month.split('-').map(Number);
    return { from: `${month}-01`, to: `${month}-${pad(new Date(y, m, 0).getDate())}` };
  }
  if (mode === 'year') return { from: `${year}-01-01`, to: `${year}-12-31` };
  if (mode === 'range') return { ...(from ? { from } : {}), ...(to ? { to } : {}) };
  return {};
}

/** The Period picker (All time / Month / Year / Date range, native inputs) and the period it picks. */
export function usePeriod(): { period: Period; bad: boolean; picker: ReactNode } {
  const [mode, setMode] = useState<Mode>('all');
  const [month, setMonth] = useState(thisMonth);
  const [year, setYear] = useState(YEARS[0]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const period = range(mode, month, year, from, to);
  const picker = (
    <>
      <label className="inline no-print">Period
        <select value={mode} onChange={e => setMode(e.target.value as Mode)}>
          <option value="all">All time</option>
          <option value="month">Month</option>
          <option value="year">Year</option>
          <option value="range">Date range</option>
        </select>
      </label>
      {mode === 'month' && <label className="inline no-print">Month <input type="month" value={month} onChange={e => setMonth(e.target.value)} /></label>}
      {mode === 'year' && (
        <label className="inline no-print">Year
          <select value={year} onChange={e => setYear(e.target.value)}>{YEARS.map(y => <option key={y}>{y}</option>)}</select>
        </label>
      )}
      {mode === 'range' && <>
        <label className="inline no-print">From <input type="date" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} /></label>
        <label className="inline no-print">To <input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} /></label>
      </>}
    </>
  );
  return { period, bad: !!(period.from && period.to && period.from > period.to), picker };
}

/** "?from=…&to=…" plus any extra params, or "" when there are none. */
export function query(period: Period, extra: Record<string, string> = {}): string {
  const s = new URLSearchParams({ ...period, ...extra }).toString();
  return s ? `?${s}` : '';
}
