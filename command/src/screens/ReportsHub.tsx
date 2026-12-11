import { useSearchParams } from 'react-router';

import { usePeriod } from '../period';
import { Analytics } from './Analytics';
import { Reports } from './Reports';

/** One page for every report: the live hazard-report desk and the evacuation reports, over one period. */
export function ReportsHub() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'evacuation' ? 'evacuation' : 'hazards';
  const { period, bad, picker } = usePeriod();

  return (
    <div className="stack">
      <div className="row">
        <h1>Reports &amp; analytics</h1>
        <span className="spacer" />
        {picker}
      </div>
      <div className="toggle no-print" role="group" aria-label="Show">
        <button aria-pressed={tab === 'hazards'} onClick={() => setParams({})}>Hazard reports</button>
        <button aria-pressed={tab === 'evacuation'} onClick={() => setParams({ tab: 'evacuation' })}>Evacuation reports</button>
      </div>
      {bad ? <p className="banner danger" role="alert">The start date is after the end date.</p>
        : tab === 'hazards' ? <Reports period={period} />
          : <Analytics key={JSON.stringify(period)} period={period} />}
    </div>
  );
}
