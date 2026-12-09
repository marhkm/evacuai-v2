import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';

import { api } from '../api';
import { useMe } from '../auth';
import { Evaluations } from './Evaluations';
import type { AlertOption } from './Safety';

type Summary = {
  monitored: number; safe: number; sos: number; unknown: number; check_in_rate: number;
  median_minutes: number | null; slowest_minutes: number | null; sos_requests: number; sos_response_seconds: number | null;
};
type Incident = {
  id: number; user: string | null; place: string | null; status: string; requested_at: string; acknowledged_at: string | null;
  acknowledged_by: string | null; responded_at: string | null; resolved_at: string | null; ack_seconds: number | null;
};
type Trend = {
  id: number; label: string; issued_at: string | null; drill: boolean;
  check_in_rate: number; sos: number; sos_response_seconds: number | null; median_minutes: number | null;
};
type Data = {
  alert: { id: number; label: string } | null; alerts: AlertOption[]; summary: Summary | null;
  timeline: { minute: number; safe: number }[]; incidents: Incident[]; history: Trend[];
};

const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '–');
const secs = (s: number | null) => (s === null ? '–' : s < 90 ? `${Math.round(s)} s` : `${(s / 60).toFixed(1)} min`);

/** Safe / SOS / Unknown as one stacked bar out of everyone monitored. */
function StackedBar({ s }: { s: Summary }) {
  const parts = [
    { label: 'Safe', n: s.safe, color: 'var(--evac-safe)' },
    { label: 'SOS', n: s.sos, color: 'var(--evac-danger)' },
    { label: 'Unknown', n: s.unknown, color: 'var(--evac-muted)' },
  ];
  let x = 0;
  return (
    <figure className="chart">
      <svg viewBox="0 0 100 8" preserveAspectRatio="none" role="img" aria-label={parts.map(p => `${p.label} ${p.n}`).join(', ')}>
        {parts.map(p => {
          const w = s.monitored ? (100 * p.n) / s.monitored : 0;
          const rect = <rect key={p.label} x={x} width={w} height="8" fill={p.color} />;
          x += w;
          return rect;
        })}
      </svg>
      <figcaption className="legend">
        {parts.map(p => <span key={p.label}><i style={{ background: p.color }} />{p.label} {p.n} ({s.monitored ? Math.round((100 * p.n) / s.monitored) : 0}%)</span>)}
      </figcaption>
    </figure>
  );
}

/** Cumulative safe check-ins per minute after the alert, as a step line. */
function Timeline({ points, total }: { points: Data['timeline']; total: number }) {
  if (points.length === 0) return <p className="muted">No safe check-ins yet.</p>;
  const maxX = Math.max(1, points[points.length - 1].minute);
  const maxY = Math.max(1, total);
  const W = 600, H = 180, P = 28;
  const X = (m: number) => P + ((W - 2 * P) * m) / maxX;
  const Y = (n: number) => H - P - ((H - 2 * P) * n) / maxY;
  const d = points.reduce((acc, p, i) => `${acc}${i ? ` H${X(p.minute)}` : `M${X(0)},${Y(0)} H${X(p.minute)}`} V${Y(p.safe)}`, '');
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Safe check-ins reached ${points[points.length - 1].safe} of ${total} after ${maxX} minutes`}>
        <line x1={P} y1={H - P} x2={W - P} y2={H - P} stroke="var(--evac-line)" />
        <line x1={P} y1={P} x2={P} y2={H - P} stroke="var(--evac-line)" />
        <line x1={P} y1={Y(total)} x2={W - P} y2={Y(total)} stroke="var(--evac-muted)" strokeDasharray="4 4" />
        <path d={d} fill="none" stroke="var(--evac-safe)" strokeWidth="3" />
        <text x={P} y={H - 8} fontSize="11" fill="var(--evac-muted)">0 min</text>
        <text x={W - P} y={H - 8} fontSize="11" fill="var(--evac-muted)" textAnchor="end">{maxX} min</text>
        <text x={W - P} y={Y(total) - 4} fontSize="11" fill="var(--evac-muted)" textAnchor="end">monitored: {total}</text>
      </svg>
    </figure>
  );
}

/** Horizontal bars with the value at the end. */
export function Bars({ rows, unit, max }: { rows: { label: string; value: number | null }[]; unit?: (v: number) => string; max?: number }) {
  const top = max ?? Math.max(1, ...rows.map(r => r.value ?? 0));
  return (
    <div className="chart-bars">
      {rows.map((r, i) => (
        <div key={i} className="bar-row">
          <span title={r.label}>{r.label}</span>
          <span className="bar"><span style={{ width: `${((r.value ?? 0) / top) * 100}%` }} /></span>
          <strong>{r.value === null ? '–' : unit ? unit(r.value) : r.value}</strong>
        </div>
      ))}
    </div>
  );
}

/** Vertical columns over time (one per alert), value on top, date underneath. */
function Columns({ rows, unit, max, color }: { rows: { label: string; title: string; value: number | null }[]; unit?: (v: number) => string; max?: number; color: string }) {
  const top = max ?? Math.max(1, ...rows.map(r => r.value ?? 0));
  const W = 640, H = 200, P = 24, gap = 6;
  const w = Math.max(4, (W - 2 * P) / Math.max(1, rows.length) - gap);
  const show = (v: number | null) => (v === null ? '–' : unit ? unit(v) : String(v));
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={rows.map(r => `${r.title}: ${show(r.value)}`).join('; ')}>
        <line x1={P} y1={H - P} x2={W - P} y2={H - P} stroke="var(--evac-line)" />
        {rows.map((r, i) => {
          const h = ((H - 2.5 * P) * (r.value ?? 0)) / top;
          const x = P + i * (w + gap);
          return (
            <g key={i}>
              <title>{`${r.title}: ${show(r.value)}`}</title>
              <rect x={x} y={H - P - h} width={w} height={h} fill={color} />
              {rows.length <= 16 && <text x={x + w / 2} y={H - P - h - 4} fontSize="11" fill="var(--evac-ink)" textAnchor="middle">{show(r.value)}</text>}
              {rows.length <= 16 && <text x={x + w / 2} y={H - 8} fontSize="10" fill="var(--evac-muted)" textAnchor="middle">{r.label}</text>}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

type Mode = 'all' | 'month' | 'year' | 'range';
const pad = (n: number) => String(n).padStart(2, '0');
const today = new Date();
const thisMonth = `${today.getFullYear()}-${pad(today.getMonth() + 1)}`;
const YEARS = Array.from({ length: 6 }, (_, i) => String(today.getFullYear() - i));
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' }) : '–');
const fullDay = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium' }) : '–');
const mean = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

/** The period as from/to dates (Manila days); all time sends neither. */
function range(mode: Mode, month: string, year: string, from: string, to: string): { from?: string; to?: string } {
  if (mode === 'month' && month) {
    const [y, m] = month.split('-').map(Number);
    return { from: `${month}-01`, to: `${month}-${pad(new Date(y, m, 0).getDate())}` };
  }
  if (mode === 'year') return { from: `${year}-01-01`, to: `${year}-12-31` };
  if (mode === 'range') return { ...(from ? { from } : {}), ...(to ? { to } : {}) };
  return {};
}

/** Reports: every alert and drill in a period (all time by default) with charts, each alert's full report, and downloads. */
export function Analytics() {
  const me = useMe();
  const [alertId, setAlertId] = useState<number | null>(null);
  const [mode, setMode] = useState<Mode>('all');
  const [month, setMonth] = useState(thisMonth);
  const [year, setYear] = useState(YEARS[0]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const period = range(mode, month, year, from, to);
  const badRange = !!(period.from && period.to && period.from > period.to);
  const params = new URLSearchParams({ ...period, ...(alertId ? { alert: String(alertId) } : {}) }).toString();
  const q = useQuery({ queryKey: ['analytics', params], queryFn: () => api<Data>(`/api/officer/analytics${params ? `?${params}` : ''}`), enabled: !badRange });
  const d = q.data;
  const id = d?.alert?.id ?? null;
  const h = d?.history ?? [];
  const drills = h.filter(x => x.drill).length;

  return (
    <div className="stack analytics">
      <div className="row">
        <h1>Evacuation reports</h1>
        <span className="spacer" />
        <label className="inline no-print">Period
          <select value={mode} onChange={e => { setMode(e.target.value as Mode); setAlertId(null); }}>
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
      </div>
      {badRange && <p className="banner danger" role="alert">The start date is after the end date.</p>}
      <section className="row no-print" aria-label="Download reports">
        {id && <a className="button" href={`/api/officer/alerts/${id}/report.csv`} download>Evacuation report (CSV)</a>}
        {id && <a className="button" href={`/api/officer/alerts/${id}/sos-incidents.csv`} download>SOS incident report (CSV)</a>}
        <a className="button" href="/api/officer/evaluations.csv" download>Evaluation results (CSV)</a>
        {me.data?.role === 'admin' && <a className="button" href="/api/officer/activity.csv" download>Activity log (CSV)</a>}
        <button onClick={() => window.print()}>Print / Save as PDF</button>
      </section>
      {q.error && <p className="banner danger" role="alert">Can't load the reports. <button onClick={() => q.refetch()}>Retry</button></p>}

      {d && !d.alert && (
        <>
          <p className="muted print-only">Period: {period.from ?? 'the start'} to {period.to ?? 'today'}</p>
          {h.length === 0 ? <p className="muted">No alerts or drills in this period. Reports appear after the first one.</p> : (
            <>
              <section className="card stack" aria-labelledby="overview-h">
                <h2 id="overview-h">Overview</h2>
                <div className="counters wide">
                  <div className="counter-box"><span className="counter">{h.length}</span>Alerts and drills ({drills} drill{drills === 1 ? '' : 's'})</div>
                  <div className="counter-box safe"><span className="counter">{Math.round(mean(h.map(x => x.check_in_rate)) ?? 0)}%</span>Average check-in rate</div>
                  <div className="counter-box danger"><span className="counter">{h.reduce((n, x) => n + x.sos, 0)}</span>SOS requests</div>
                  <div className="counter-box"><span className="counter">{secs(mean(h.map(x => x.sos_response_seconds)))}</span>Average SOS response</div>
                </div>
                <div className="chart-grid">
                  <div><h3>Check-in rate per alert</h3><Columns rows={h.map(x => ({ label: day(x.issued_at), title: x.label, value: x.check_in_rate }))} unit={v => `${v}%`} max={100} color="var(--evac-safe)" /></div>
                  <div><h3>SOS requests per alert</h3><Columns rows={h.map(x => ({ label: day(x.issued_at), title: x.label, value: x.sos }))} color="var(--evac-danger)" /></div>
                </div>
                <h3>Average SOS response</h3>
                <Bars rows={h.map(x => ({ label: x.label, value: x.sos_response_seconds }))} unit={secs} />
              </section>
              <section className="card stack" aria-labelledby="all-h">
                <h2 id="all-h">All reports ({h.length})</h2>
                <table>
                  <thead><tr><th>Date</th><th>Alert</th><th>Check-in rate</th><th>Median evacuation</th><th>SOS</th><th>Average response</th><th><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>
                    {[...h].reverse().map(x => (
                      <tr key={x.id}>
                        <td>{fullDay(x.issued_at)}</td><td>{x.label}</td><td>{x.check_in_rate}%</td><td>{x.median_minutes ?? '–'} min</td>
                        <td>{x.sos}</td><td>{secs(x.sos_response_seconds)}</td>
                        <td className="actions no-print">
                          <button onClick={() => setAlertId(x.id)}>Open report</button>
                          <a href={`/api/officer/alerts/${x.id}/report.csv`} download>CSV</a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </>
          )}
        </>
      )}

      {d?.alert && d.summary && (
        <>
          <div className="row no-print">
            <button onClick={() => setAlertId(null)}>‹ All reports</button>
            <span className="spacer" />
            <label className="inline">Alert
              <select value={id ?? ''} onChange={e => setAlertId(Number(e.target.value))}>
                {!d.alerts.some(a => a.id === id) && <option value={id ?? ''}>{d.alert.label}</option>}
                {d.alerts.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
              </select>
            </label>
          </div>
          <p className="muted print-only">{d.alert.label}</p>
          <section className="card stack" aria-labelledby="summary-h">
            <h2 id="summary-h">Evacuation summary</h2>
            <div className="counters wide">
              <div className="counter-box"><span className="counter">{d.summary.monitored}</span>Monitored</div>
              <div className="counter-box safe"><span className="counter">{d.summary.safe}</span>Safe</div>
              <div className="counter-box danger"><span className="counter">{d.summary.sos}</span>SOS</div>
              <div className="counter-box"><span className="counter">{d.summary.unknown}</span>Unknown</div>
            </div>
            <StackedBar s={d.summary} />
            <p className="muted">
              Check-in rate {d.summary.check_in_rate}% · median evacuation {d.summary.median_minutes ?? '–'} min · slowest {d.summary.slowest_minutes ?? '–'} min
              · {d.summary.sos_requests} SOS request(s), average response {secs(d.summary.sos_response_seconds)}
            </p>
            <h3>Safe check-ins over time</h3>
            <Timeline points={d.timeline} total={d.summary.monitored} />
          </section>
          <section className="card stack" aria-labelledby="sos-h">
            <h2 id="sos-h">SOS incident report</h2>
            {d.incidents.length === 0 ? <p className="muted">No SOS during this alert.</p> : (
              <>
                <h3>Time to acknowledge</h3>
                <Bars rows={d.incidents.map(i => ({ label: `#${i.id} ${i.user ?? ''}`, value: i.ack_seconds }))} unit={secs} />
                <table>
                  <thead><tr><th>Ticket</th><th>Requesting user</th><th>Location</th><th>Requested</th><th>Acknowledged</th><th>First response</th><th>Resolved</th><th>Status</th></tr></thead>
                  <tbody>
                    {d.incidents.map(i => (
                      <tr key={i.id}>
                        <td><Link to={`/sos/${i.id}/ticket`}>SOS-{String(i.id).padStart(6, '0')}</Link></td><td>{i.user}</td><td>{i.place ?? 'Unknown'}</td><td>{time(i.requested_at)}</td>
                        <td>{time(i.acknowledged_at)}{i.acknowledged_by ? <span className="muted"> · {i.acknowledged_by}</span> : null}</td>
                        <td>{time(i.responded_at)}</td><td>{time(i.resolved_at)}</td><td><span className={`chip ${i.status}`}>{i.status}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </section>
        </>
      )}
      <Evaluations />
    </div>
  );
}
