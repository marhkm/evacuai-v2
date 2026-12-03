import { screen } from '@testing-library/react';
import { vi } from 'vitest';

import { mockFetch, renderApp, type FetchTable } from '../test-utils';

vi.mock('../socket', () => ({ connectSocket: () => new Promise(() => {}) }));
afterEach(() => vi.unstubAllGlobals());

const base: FetchTable = {
  'GET /api/officer/overview': [200, { stats: { open_sos: 0 }, active_alert: null }],
  'GET /api/officer/evaluations': [200, { results: [
    { kind: 'acceptance', title: 'Acceptance testing', scale: ['Poor', 'Fair', 'Good', 'Very Good', 'Excellent'], respondents: 2, grand_mean: 4.5, grand_interpretation: 'Excellent',
      rows: [{ group: 'Acceptance', key: 'overall', text: 'Overall: acceptable', n: 2, mean: 4.5, interpretation: 'Excellent' }], comments: ['Easy to use'] },
  ] }],
  'GET /api/officer/analytics': [200, {
    alert: { id: 7, label: 'Drill · Earthquake' }, alerts: [{ id: 7, label: 'Drill · Earthquake', active: false }],
    summary: { monitored: 4, safe: 2, sos: 1, unknown: 1, check_in_rate: 75, median_minutes: 5, slowest_minutes: 7, sos_requests: 1, sos_response_seconds: 40 },
    timeline: [{ minute: 3, safe: 1 }, { minute: 7, safe: 2 }],
    incidents: [{ id: 3, user: 'Cy', place: 'Annex 1 · Room 201', status: 'resolved', requested_at: '2026-12-03T08:05:00+08:00', acknowledged_at: '2026-12-03T08:05:40+08:00',
      acknowledged_by: 'Officer Cruz', responded_at: null, resolved_at: null, ack_seconds: 40 }],
    history: [{ id: 7, label: 'Drill · Earthquake', check_in_rate: 75, sos: 1, sos_response_seconds: 40 }],
  }],
};

test('shows the evacuation summary, SOS incidents, evaluation results and the downloads', async () => {
  mockFetch({ ...base, 'GET /api/officer/me': [200, { id: 1, name: 'Olive Officer', role: 'safety_officer' }] });
  renderApp('/analytics');
  expect(await screen.findByText('Monitored')).toBeTruthy();
  expect(screen.getByRole('img', { name: 'Safe 2, SOS 1, Unknown 1' })).toBeTruthy();
  expect(screen.getByText('Annex 1 · Room 201')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'SOS incident report (CSV)' }).getAttribute('href')).toBe('/api/officer/alerts/7/sos-incidents.csv');
  expect(screen.queryByRole('link', { name: 'Activity log (CSV)' })).toBeNull(); // admins only
  expect(await screen.findByText(/grand mean 4.50 \(Excellent\)/)).toBeTruthy();
});

test('admins also get the activity log download', async () => {
  mockFetch({ ...base, 'GET /api/officer/me': [200, { id: 1, name: 'Ada Admin', role: 'admin' }] });
  renderApp('/analytics');
  expect(await screen.findByRole('link', { name: 'Activity log (CSV)' })).toBeTruthy();
});
