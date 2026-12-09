import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';

import { api } from '../api';
import { dayLabel, timeLabel } from '../chatTime';
import { usePaged } from '../paged';
import { useAction } from '../useAction';
import type { SosItem } from './LiveOps';

type Message = { id: number; body: string; mine: boolean; sender: string; created_at: string };
type SosDetail = SosItem & { responder: string | null; can_reply?: boolean; messages: Message[] };

const when = (iso: string) => `${dayLabel(iso)} ${timeLabel(iso)}`;
const OPEN = ['pending', 'acknowledged'];

function Chat({ id }: { id: string }) {
  const sos = useQuery({ queryKey: ['sos', id], queryFn: () => api<{ sos: SosDetail }>(`/api/officer/sos/${id}`) });
  const action = useAction(['sos'], ['live'], ['overview']);
  const [body, setBody] = useState('');
  const s = sos.data?.sos;
  const client = useQueryClient();
  // Loading the chat marks it seen on the server: refresh the list's "New" marks and the rail's badge.
  useEffect(() => {
    if (!sos.dataUpdatedAt) return;
    client.invalidateQueries({ queryKey: ['sos', 'list'] });
    client.invalidateQueries({ queryKey: ['overview'] });
  }, [sos.dataUpdatedAt, client]);

  async function send(e: FormEvent) {
    e.preventDefault();
    const text = body.trim();
    if (!text) return;
    const ok = await action.run(() => api(`/api/officer/sos/${id}/messages`, { method: 'POST', body: { body: text } }));
    if (ok) setBody('');
  }
  const post = (verb: string) => action.run(() => api(`/api/officer/sos/${id}/${verb}`, { method: 'POST' }));

  if (sos.error) return <p className="banner danger" role="alert">Can't load this SOS. <button onClick={() => sos.refetch()}>Retry</button></p>;
  if (!s) return <p className="muted">Loading…</p>;
  const open = OPEN.includes(s.status);
  const mineToHandle = s.can_reply !== false; // someone else handles it: watch, or take over
  return (
    <section className="chat card" aria-label={`SOS from ${s.person ?? 'someone'}`}>
      <header className="row">
        <div>
          <h2>{s.person ?? 'Someone'}</h2>
          <div>{placeWithSource(s)}</div>
          <div className="muted">Sent {when(s.created_at)}{s.responder ? ` · Handled by ${s.responder}` : ''}</div>
        </div>
        <span className="spacer" />
        <Link to={`/sos/${id}/ticket`}>Ticket</Link>
        <span className={`chip ${s.status}`}>{s.status}</span>
        {s.status === 'pending' && <button className="primary" onClick={() => post('acknowledge')}>Acknowledge</button>}
        {open && <button onClick={() => window.confirm('Mark this person as helped and close the SOS?') && post('resolve')}>Resolve</button>}
      </header>
      {s.message && <p className="banner danger">{s.message}</p>}
      <ol className="messages">
        {s.messages.map((m, i) => (
          <Fragment key={m.id}>
            {(i === 0 || dayLabel(m.created_at) !== dayLabel(s.messages[i - 1].created_at)) && (
              <li role="separator" className="day">{dayLabel(m.created_at)}</li>
            )}
            <li className={m.mine ? 'mine' : undefined}>
              <span className="muted">{m.sender} · {timeLabel(m.created_at)}</span>
              <p>{m.body}</p>
            </li>
          </Fragment>
        ))}
        {s.messages.length === 0 && <li className="muted">No messages yet. Tell them help is coming.</li>}
      </ol>
      {action.error && <p className="banner danger" role="alert">{action.error}</p>}
      {open && !mineToHandle && (
        <div className="row">
          <strong>Handled by {s.responder}</strong>
          <span className="spacer" />
          <button onClick={() => window.confirm(`${s.responder} is handling this. Take over?`) && post('take-over')}>Take over</button>
        </div>
      )}
      {open && mineToHandle && (
        <form className="row" onSubmit={send}>
          <label className="grow">Message
            <textarea rows={2} maxLength={500} value={body} onChange={e => setBody(e.target.value)} />
          </label>
          <button className="primary" type="submit" disabled={action.busy || !body.trim()}>Send</button>
        </form>
      )}
    </section>
  );
}

export function Sos() {
  const { id } = useParams();
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const list = usePaged<SosItem>(['sos', 'list', filter], filter === 'open' ? '/api/officer/sos?open=1' : '/api/officer/sos', 'sos');

  return (
    <div className="sos-screen">
      <section className="stack">
        <div className="row">
          <h1>SOS</h1>
          <span className="spacer" />
          <div className="toggle" role="group" aria-label="Show">
            <button aria-pressed={filter === 'open'} onClick={() => setFilter('open')}>Open</button>
            <button aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All</button>
          </div>
        </div>
        {list.error && <p className="banner danger" role="alert">Can't load SOS requests. <button onClick={() => list.refetch()}>Retry</button></p>}
        {list.isSuccess && list.items.length === 0 && <p className="muted">No open SOS. New requests appear here instantly.</p>}
        {list.items.map(s => (
          <Link key={s.id} to={`/sos/${s.id}`} className={`feed-item sos ${s.status}${s.unread ? ' unread' : ''}${String(s.id) === id ? ' selected' : ''}`}>
            <strong>
              {s.person ?? 'Someone'}{' '}
              {s.unread ? <span className="chip unread">{s.unseen ? `New · ${s.unseen}` : 'Unread'}</span> : <span className="muted read-mark">Read</span>}
            </strong>
            <span>{placeWithSource(s)}</span>
            <span className="muted">{s.status} · {when(s.created_at)}</span>
            {s.acknowledged_by && <span>Handled by {s.acknowledged_by}</span>}
            {s.message && <span>{s.message}</span>}
          </Link>
        ))}
        {list.hasNextPage && <button onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage}>Load more</button>}
      </section>
      {id ? <Chat key={id} id={id} /> : <p className="muted center">Pick an SOS to see the conversation.</p>}
    </div>
  );
}

const SOURCES: Record<string, string> = {
  schedule: 'from class schedule', gps: 'from GPS', estimate: 'approximate (last known)', qr: 'scanned sticker', manual: 'picked by student',
};

/** Where an SOS location came from, so officers know how far to trust it. */
export const sourceLabel = (source?: string | null) => (source ? SOURCES[source] ?? null : null);

const placeWithSource = (s: { place: string | null; location_source?: string | null }) =>
  s.place ? [s.place, sourceLabel(s.location_source)].filter(Boolean).join(' · ') : 'Location unknown';
