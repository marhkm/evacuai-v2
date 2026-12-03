import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';

import EvaluateScreen from '@/app/evaluate';

const puts: { path: string; body: unknown }[] = [];
const form = (kind: string, title: string, scale: string[], keys: string[]) => ({
  kind, title, intro: `${title} intro`, scale, answers: {}, comment: null,
  groups: [{ name: 'G', items: keys.map(k => ({ key: k, text: `${k}: statement` })) }],
});

jest.mock('@/lib/auth', () => ({ useAuth: () => ({ state: { status: 'signedIn', user: { name: 'Ana', role: 'student', consented: true } }, token: 't' }) }));
jest.mock('@/lib/api', () => ({
  ApiError: Error,
  api: async (path: string, init?: { method?: string; body?: unknown }) => {
    if (init?.method === 'PUT') { puts.push({ path, body: init.body }); return { message: 'Thank you. Your ratings were saved.' }; }
    return { forms: [form('alpha', 'Alpha testing', ['Poor', 'Fair', 'Good', 'Very Good'], ['a1']), form('acceptance', 'Acceptance testing', ['Poor', 'Fair', 'Good', 'Very Good', 'Excellent'], ['functionality', 'overall'])] };
  },
}));

test('asks for every statement, then sends the acceptance ratings', async () => {
  await renderRouter({ evaluate: EvaluateScreen }, { initialUrl: '/evaluate' });
  await fireEvent.press(await screen.findByRole('button', { name: 'Excellent for functionality' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Send ratings' }));
  expect(await screen.findByText('Please rate all statements (1 left).')).toBeTruthy();

  await fireEvent.press(screen.getByRole('button', { name: 'Very Good for overall' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Send ratings' }));
  expect(await screen.findByText('Thank you. Your ratings were saved.')).toBeTruthy();
  expect(puts[0]).toEqual({ path: '/api/evaluation/acceptance', body: { answers: { functionality: 5, overall: 4 }, comment: null } });
});
