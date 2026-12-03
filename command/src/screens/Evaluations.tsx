import { useQuery } from '@tanstack/react-query';

import { api } from '../api';
import { Bars } from './Analytics';

type Result = {
  kind: string; title: string; scale: string[]; respondents: number; grand_mean: number | null; grand_interpretation: string | null;
  rows: { group: string; key: string; text: string; n: number; mean: number | null; interpretation: string | null }[];
  comments: string[];
};

/** Alpha and acceptance testing results from the in-app survey: the Chapter IV tables, with a bar per criterion. */
export function Evaluations() {
  const q = useQuery({ queryKey: ['evaluations'], queryFn: () => api<{ results: Result[] }>('/api/officer/evaluations') });

  return (
    <>
      {q.data?.results.map(r => (
        <section key={r.kind} className="card stack" aria-labelledby={`eval-${r.kind}`}>
          <h2 id={`eval-${r.kind}`}>{r.title} results</h2>
          <p className="muted">
            {r.respondents} respondent(s) · scale 1 = {r.scale[0]} to {r.scale.length} = {r.scale[r.scale.length - 1]}
            {r.grand_mean !== null ? ` · grand mean ${r.grand_mean.toFixed(2)} (${r.grand_interpretation})` : ' · no answers yet'}
          </p>
          {r.respondents > 0 && (
            <>
              <Bars rows={r.rows.map(x => ({ label: x.text.split(':')[0], value: x.mean }))} unit={v => v.toFixed(2)} max={r.scale.length} />
              <table>
                <thead><tr><th>Criterion</th><th>Responses</th><th>Mean</th><th>Interpretation</th></tr></thead>
                <tbody>
                  {r.rows.map(x => <tr key={x.key}><td>{x.text}</td><td>{x.n}</td><td>{x.mean?.toFixed(2) ?? '–'}</td><td>{x.interpretation ?? '–'}</td></tr>)}
                </tbody>
              </table>
              {r.comments.length > 0 && <ul className="muted">{r.comments.map((c, i) => <li key={i}>{c}</li>)}</ul>}
            </>
          )}
        </section>
      ))}
    </>
  );
}
