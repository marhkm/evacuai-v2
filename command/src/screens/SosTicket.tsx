import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';

import { api } from '../api';
import { sourceLabel } from './Sos';

type Step = { at: string; action: string; by: string; kind: 'status' | 'message'; body?: string };
type Ticket = {
  id: number; number: string; status: string; requester: string | null; alert: string | null; place: string | null;
  location_source: string | null; message: string | null; handled_by: string | null;
  created_at: string; acknowledged_at: string | null; resolved_at: string | null; history: Step[];
};

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'medium' }) : '–');

/** One SOS as an incident ticket: every detail, and who did what and when (for accountability and audits). */
export function SosTicket() {
  const { id } = useParams();
  const q = useQuery({ queryKey: ['sos', id, 'ticket'], queryFn: () => api<{ ticket: Ticket }>(`/api/officer/sos/${id}/ticket`) });
  const t = q.data?.ticket;

  if (q.error) return <p className="banner danger" role="alert">Can't load this ticket. <button onClick={() => q.refetch()}>Retry</button></p>;
  if (!t) return <p className="muted">Loading…</p>;
  return (
    <div className="stack ticket">
      <div className="row">
        <Link className="no-print" to={`/sos/${t.id}`}>‹ Back to the chat</Link>
        <span className="spacer" />
        <button className="no-print" onClick={() => window.print()}>Print ticket</button>
      </div>
      <h1>Incident ticket {t.number} <span className={`chip ${t.status}`}>{t.status}</span></h1>
      <section className="card">
        <dl className="ticket-details">
          <dt>Requested by</dt><dd>{t.requester ?? 'Unknown'}</dd>
          <dt>Alert</dt><dd>{t.alert ?? 'No alert (outside an alert)'}</dd>
          <dt>Location</dt><dd>{t.place ?? 'Unknown'}{sourceLabel(t.location_source) ? <span className="muted"> · {sourceLabel(t.location_source)}</span> : null}</dd>
          <dt>Message</dt><dd>{t.message ?? <span className="muted">None</span>}</dd>
          <dt>Handled by</dt><dd>{t.handled_by ?? <span className="muted">Nobody yet</span>}</dd>
          <dt>Requested</dt><dd>{when(t.created_at)}</dd>
          <dt>Acknowledged</dt><dd>{when(t.acknowledged_at)}</dd>
          <dt>Resolved</dt><dd>{when(t.resolved_at)}</dd>
        </dl>
      </section>
      <section className="card stack" aria-labelledby="history-h">
        <h2 id="history-h">History</h2>
        <table>
          <thead><tr><th>When</th><th>What</th><th>By</th></tr></thead>
          <tbody>
            {t.history.map((h, i) => (
              <tr key={i} className={h.kind}>
                <td>{when(h.at)}</td>
                <td>{h.kind === 'message' ? <>{h.action}: <q>{h.body}</q></> : <strong>{h.action}</strong>}</td>
                <td>{h.by}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
