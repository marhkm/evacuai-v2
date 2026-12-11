import { useEffect, useState } from 'react';

import { api, ApiError } from '../api';
import { query, type Period } from '../period';
import { Bars } from './Analytics';
import { usePaged } from '../paged';
import { useAction } from '../useAction';

type Report = {
  id: number;
  hazard_type: string;
  place: string;
  description: string | null;
  status: 'pending' | 'verified' | 'dismissed' | 'resolved';
  reporter: string | null;
  matching: number;
  independent?: number; // different students, different photos, nobody flagged
  photo_url: string | null;
  created_at: string | null;
  ai_verdict?: Verdict | null;
  ai_note?: string | null;
  duplicate_of?: number | null;
  reporter_place?: 'match' | 'elsewhere' | 'unknown' | null;
  reporter_place_label?: string | null;
  reporter_flagged?: boolean;
  auto_verified?: boolean;
};

type Verdict = 'match' | 'no_match' | 'unclear' | 'poor_quality' | 'unavailable';
const hazardWord = (h: string) => h.replace('_', ' ');
/** The AI photo check as four clear outcomes (plus "not checked"): a title, a status pill and what it means. */
export const VERDICTS: Record<Verdict, { title: string; pill: string; text: (h: string) => string }> = {
  match: { title: 'Verified', pill: 'Valid', text: h => `The photo passed the AI check: it shows ${hazardWord(h)}.` },
  no_match: { title: 'Rejected', pill: 'Invalid', text: h => `The photo doesn't show ${hazardWord(h)}, or looks edited or staged.` },
  unclear: { title: 'Pending review', pill: 'Manual review', text: () => "The AI can't tell confidently whether the photo is genuine. Check it yourself." },
  poor_quality: { title: 'Poor image quality', pill: 'Resubmission', text: () => 'The photo is blurry, dark, cut off or unreadable.' },
  unavailable: { title: 'Not checked', pill: 'AI unavailable', text: () => 'No AI model answered. Check the photo yourself.' },
};

function PhotoCheck({ verdict, note, hazard }: { verdict: Verdict; note?: string | null; hazard: string }) {
  const v = VERDICTS[verdict];
  return (
    <div className={`photo-check ${verdict}`}>
      <div className="row"><strong>{v.title}</strong><span className="spacer" /><span className="pill-status">{v.pill}</span></div>
      <p>{v.text(hazard)}</p>
      {note && <p className="muted">AI: {note}</p>}
    </div>
  );
}
const PLACE: Record<string, (label: string | null | undefined) => string> = {
  match: () => 'Location matches', elsewhere: label => `Reporter was elsewhere (${label ?? 'another floor'})`, unknown: () => 'Location unknown',
};

/** What the checks found: advice for the officer (the AI never decides alone). */
function Signals({ r }: { r: Report }) {
  return (
    <div className="signals">
      {r.ai_verdict && <PhotoCheck verdict={r.ai_verdict} note={r.ai_note} hazard={r.hazard_type} />}
      {r.duplicate_of && <span className="chip danger">Same photo as #{r.duplicate_of}</span>}
      {r.reporter_place && <span className={`chip place-${r.reporter_place}`}>{PLACE[r.reporter_place](r.reporter_place_label)}</span>}
      {r.reporter_flagged && <span className="chip danger">Often false</span>}
      {r.auto_verified && <span className="chip verified">Auto-verified</span>}
    </div>
  );
}

const STATUSES = ['pending', 'verified', 'dismissed', 'resolved'];
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' }) : '–');

function Lightbox({ src, onClose }: { src: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label="Report photo" onClick={onClose}>
      <img src={src} alt="Photo attached to the hazard report" onClick={e => e.stopPropagation()} />
      <button autoFocus onClick={onClose}>Close</button>
    </div>
  );
}

type Stats = { total: number; by_hazard: Record<string, number>; by_status: Record<string, number>; by_ai: Record<string, number> };
const rows = (counts: Record<string, number>, label: (k: string) => string = k => k) =>
  Object.entries(counts).map(([k, n]) => ({ label: label(k), value: n }));

/** The period's hazard reports at a glance: by type, by status and by AI photo check. */
function HazardCharts({ stats }: { stats: Stats }) {
  return (
    <section className="card stack" aria-labelledby="hazard-stats-h">
      <h2 id="hazard-stats-h">Hazard reports in this period: {stats.total}</h2>
      <div className="chart-grid">
        <div><h3>By hazard</h3><Bars rows={rows(stats.by_hazard, hazardWord)} /></div>
        <div><h3>By status</h3><Bars rows={rows(stats.by_status)} /></div>
        <div><h3>AI photo check</h3><Bars rows={rows(stats.by_ai, k => VERDICTS[k as Verdict]?.title ?? 'Not checked')} /></div>
      </div>
    </section>
  );
}

export function Reports({ period = {} }: { period?: Period }) {
  const [status, setStatus] = useState('');
  const list = usePaged<Report>(['reports', 'desk', status, period], `/api/officer/reports${query(period, status ? { status } : {})}`, 'reports');
  const stats = (list.data?.pages[0] as { stats?: Stats } | undefined)?.stats;
  const action = useAction(['reports'], ['live'], ['overview']);
  const [photo, setPhoto] = useState<string | null>(null);
  const [summaries, setSummaries] = useState<Record<number, string>>({});
  const [summarizing, setSummarizing] = useState<number | null>(null); // the server's own AI can take ~20 s

  const act = (r: Report, verb: string) => action.run(() => api(`/api/officer/reports/${r.id}/${verb}`, { method: 'POST' }));
  const rejectFalse = (r: Report) => window.confirm(`Count this as a false report by ${r.reporter ?? 'this student'}?`) && act(r, 'reject-false');
  async function summarize(r: Report) {
    action.setError(null);
    setSummarizing(r.id);
    try {
      const s = await api<{ text: string }>(`/api/officer/reports/${r.id}/summary`, { method: 'POST' });
      setSummaries(m => ({ ...m, [r.id]: s.text }));
    } catch (e) {
      action.setError(e instanceof ApiError && e.status === 404 ? "AI summaries aren't set up on this server." : 'No summary right now. Try again in a minute.');
    } finally {
      setSummarizing(null);
    }
  }

  return (
    <div className="stack">
      {stats && stats.total > 0 && <HazardCharts stats={stats} />}
      <div className="row">
        <h2>Hazard report desk</h2>
        <span className="spacer" />
        <label className="inline">Status
          <select value={status} onChange={e => setStatus(e.target.value)}>
            <option value="">All</option>
            {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
      </div>
      <p className="muted">
        During an active alert, reports verify themselves when enough different people who were on that floor send
        different photos of the same hazard within a few minutes, and the AI says yes to at least two photos (numbers set
        by the admin in Report rules). Re-sent photos and people marked "Often false" do not count. You can always
        verify or reject; rejecting or dismissing one auto-verified report clears its whole group.
      </p>
      {action.error && <p className="banner danger" role="alert">{action.error}</p>}
      {list.error && <p className="banner danger" role="alert">Can't load reports. <button onClick={() => list.refetch()}>Retry</button></p>}
      {list.isSuccess && list.items.length === 0 && <p className="muted">No hazard reports. New ones appear here instantly.</p>}
      {list.items.length > 0 && (
        <table>
          <thead><tr><th>Matching</th><th>Hazard</th><th>Report</th><th>Place</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {list.items.map(r => (
              <tr key={r.id}>
                <td><span className={(r.independent ?? r.matching) >= 3 ? 'badge hot' : 'badge muted-badge'} aria-label={`${r.independent ?? r.matching} matching reports`}>{r.independent ?? r.matching}</span></td>
                <td>{r.hazard_type}</td>
                <td>
                  {r.description ?? <span className="muted">No description</span>}
                  <div className="muted">{r.reporter ?? 'Unknown'} · {when(r.created_at)}</div>
                  <Signals r={r} />
                  {summaries[r.id] && <p className="summary">{summaries[r.id]}</p>}
                </td>
                <td>{r.place}</td>
                <td><span className={`chip ${r.status}`}>{r.status}</span></td>
                <td className="actions">
                  {r.photo_url && <button onClick={() => setPhoto(r.photo_url)}>View photo</button>}
                  {r.status === 'pending' && <button onClick={() => act(r, 'verify')}>Verify</button>}
                  {(r.status === 'pending' || r.status === 'verified') && <>
                    <button onClick={() => rejectFalse(r)}>Reject as false</button>
                    <button onClick={() => act(r, 'dismiss')}>Dismiss</button>
                  </>}
                  {r.status === 'verified' && <button onClick={() => act(r, 'resolve')}>Resolve</button>}
                  <button disabled={summarizing === r.id} onClick={() => summarize(r)}>{summarizing === r.id ? 'Summarizing…' : 'Summarize'}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {list.hasNextPage && <button onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage}>Load more</button>}
      {photo && <Lightbox src={photo} onClose={() => setPhoto(null)} />}
    </div>
  );
}
