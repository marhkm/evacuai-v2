import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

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
type Trend = { id: number; label: string; check_in_rate: number; sos: number; sos_response_seconds: number | null };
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

/** Reports: evacuation summary, SOS incident report and trends with charts, and every report as a download. */
export function Analytics() {
  const me = useMe();
  const [alertId, setAlertId] = useState<number | null>(null);
  const q = useQuery({ queryKey: ['analytics', alertId ?? 'current'], queryFn: () => api<Data>(`/api/officer/analytics${alertId ? `?alert=${alertId}` : ''}`) });
  const d = q.data;
  const id = d?.alert?.id ?? null;

  return (
    <div className="stack analytics">
      <div className="row">
        <h1>Evacuation reports</h1>
        <span className="spacer" />
        {d && d.alerts.length > 0 && (
          <label className="inline no-print">Alert
            <select value={id ?? ''} onChange={e => setAlertId(Number(e.target.value))}>
              {d.alerts.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
            </select>
          </label>
        )}
      </div>
      <section className="row no-print" aria-label="Download reports">
        {id && <a className="button" href={`/api/officer/alerts/${id}/report.csv`} download>Evacuation report (CSV)</a>}
        {id && <a className="button" href={`/api/officer/alerts/${id}/sos-incidents.csv`} download>SOS incident report (CSV)</a>}
        <a className="button" href="/api/officer/evaluations.csv" download>Evaluation results (CSV)</a>
        {me.data?.role === 'admin' && <a className="button" href="/api/officer/activity.csv" download>Activity log (CSV)</a>}
        <button onClick={() => window.print()}>Print / Save as PDF</button>
      </section>
      {q.error && <p className="banner danger" role="alert">Can't load the reports. <button onClick={() => q.refetch()}>Retry</button></p>}
      {d && !d.alert && <p className="muted">No alerts or drills yet. Reports appear after the first one.</p>}
      {d?.alert && d.summary && (
        <>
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
                  <thead><tr><th>#</th><th>Requesting user</th><th>Location</th><th>Requested</th><th>Acknowledged</th><th>First response</th><th>Resolved</th><th>Status</th></tr></thead>
                  <tbody>
                    {d.incidents.map(i => (
                      <tr key={i.id}>
                        <td>{i.id}</td><td>{i.user}</td><td>{i.place ?? 'Unknown'}</td><td>{time(i.requested_at)}</td>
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
      {d && d.history.length > 0 && (
        <section className="card stack" aria-labelledby="trend-h">
          <h2 id="trend-h">Evacuation analytics across alerts</h2>
          <h3>Check-in rate</h3>
          <Bars rows={d.history.map(h => ({ label: h.label, value: h.check_in_rate }))} unit={v => `${v}%`} max={100} />
          <h3>Average SOS response</h3>
          <Bars rows={d.history.map(h => ({ label: h.label, value: h.sos_response_seconds }))} unit={secs} />
        </section>
      )}
      <Evaluations />
    </div>
  );
}
