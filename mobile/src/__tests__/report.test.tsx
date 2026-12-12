import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { loadDemoSnapshot } from './helpers';

const mockMem = new Map<string, string>();
jest.mock('@/lib/storage', () => ({
  storage: {
    get: async (k: string) => mockMem.get(k) ?? null,
    set: async (k: string, v: string) => void mockMem.set(k, v),
    remove: async (k: string) => void mockMem.delete(k),
  },
}));
jest.mock('@/lib/realtime', () => ({
  subscribeAlerts: async () => () => undefined,
  subscribeCampus: async () => () => undefined,
  subscribeSos: async () => () => undefined,
}));
jest.mock('@/lib/push', () => ({ registerForPush: async () => undefined }));
jest.mock('expo-camera', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require('react');
  return {
    useCameraPermissions: () => [{ granted: true }, async () => ({ granted: true })],
    CameraView: ({ onBarcodeScanned }: { onBarcodeScanned: (r: { data: string }) => void }) => {
      useEffect(() => { onBarcodeScanned({ data: 'evacuai://q/R201STKR' }); }, [onBarcodeScanned]);
      return null;
    },
  };
});

const user = { id: 1, name: 'Juan', email: 'j@x.test', role: 'student', department: null, phone: null, email_verified: true, consented: true, has_password: true };
let snapshot = loadDemoSnapshot();

beforeEach(() => {
  mockMem.clear();
  snapshot = loadDemoSnapshot();
  snapshot.nodes.find(n => n.id === 'DEMO/2/R201')!.qr_id = 'R201STKR';
  snapshot.nodes.find(n => n.id === 'DEMO/1/AP')!.qr_id = 'APSTICKR';
  global.fetch = jest.fn(async (url: string, init: any = {}) => {
    const path = url.replace(/^https?:\/\/[^/]+/, '');
    const body = path === '/api/me' ? { user }
      : path === '/api/auth/login' ? { token: 't', user }
      : path === '/api/campus-snapshot' ? JSON.parse(JSON.stringify(snapshot)) : {};
    return { ok: true, status: 200, json: async () => body, headers: { get: () => null } } as unknown as Response;
  }) as jest.Mock;
});

const signIn = () => { mockMem.set('token', 't'); mockMem.set('user', JSON.stringify(user)); };
const selected = (name: string) => screen.getByRole('button', { name }).props.accessibilityState?.selected;

test('opening evacuai://q/<id> lands on the report form with building, floor and room filled in', async () => {
  signIn();
  await renderRouter('./src/app', { initialUrl: '/q/R201STKR' });
  expect(await screen.findByRole('header', { name: 'Report a hazard' })).toBeTruthy();
  await waitFor(() => expect(selected('Second')).toBe(true));
  expect(selected('R201')).toBe(true);
  expect(selected('Fire')).toBe(false);
  expect(selected('Flood')).toBe(false);
});

test('an unknown sticker code opens the empty form with a message', async () => {
  signIn();
  await renderRouter('./src/app', { initialUrl: '/q/ZZZZ' });
  expect(await screen.findByText(/sticker not recognised/i)).toBeTruthy();
  expect(selected('Fire')).toBe(false);
});

test('signed out, the sticker link signs in first and then opens the report', async () => {
  await renderRouter('./src/app', { initialUrl: '/q/R201STKR' });
  expect(await screen.findByRole('header', { name: 'Sign in' })).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText('Email'), 'j@x.test');
  await fireEvent.changeText(screen.getByLabelText('Password'), 'correct-horse-1');
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
  expect(await screen.findByRole('header', { name: 'Report a hazard' })).toBeTruthy();
  await waitFor(() => expect(selected('R201')).toBe(true));
});

test('scanning a sticker inside the report form fills the place', async () => {
  signIn();
  await renderRouter('./src/app', { initialUrl: '/report' });
  await fireEvent.press(await screen.findByRole('button', { name: 'Scan QR sticker' }));
  await waitFor(() => expect(selected('R201')).toBe(true));
  expect(selected('Second')).toBe(true);
});
