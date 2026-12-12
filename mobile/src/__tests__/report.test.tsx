import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { router } from 'expo-router';

import { peekAfterSignIn, rememberAfterSignIn, takeAfterSignIn } from '@/lib/afterSignIn';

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
let snapshotFails = false;

beforeEach(() => {
  mockMem.clear();
  snapshotFails = false;
  snapshot = loadDemoSnapshot();
  snapshot.nodes.find(n => n.id === 'DEMO/2/R201')!.qr_id = 'R201STKR';
  snapshot.nodes.find(n => n.id === 'DEMO/1/AP')!.qr_id = 'APSTICKR';
  global.fetch = jest.fn(async (url: string, init: any = {}) => {
    const path = url.replace(/^https?:\/\/[^/]+/, '');
    if (snapshotFails && path === '/api/campus-snapshot') throw new Error('offline');
    const body = path === '/api/me' ? { user }
      : path === '/api/auth/verify-email' ? { token: 't', user }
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

test('the unknown-sticker notice clears after a successful scan in the form', async () => {
  signIn();
  await renderRouter('./src/app', { initialUrl: '/q/ZZZZ' });
  expect(await screen.findByText(/sticker not recognised/i)).toBeTruthy();
  await fireEvent.press(await screen.findByRole('button', { name: 'Scan QR sticker' }));
  await waitFor(() => expect(selected('R201')).toBe(true));
  expect(screen.queryByText(/sticker not recognised/i)).toBeNull();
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

test('verifying an email after a signed-out sticker scan also lands on the report', async () => {
  await renderRouter('./src/app', { initialUrl: '/q/R201STKR' });
  expect(await screen.findByRole('header', { name: 'Sign in' })).toBeTruthy();
  await act(async () => router.replace({ pathname: '/verify', params: { email: 'j@x.test' } }));
  await fireEvent.changeText(await screen.findByLabelText('6-digit code'), '123456');
  await fireEvent.press(screen.getByRole('button', { name: 'Verify' }));
  expect(await screen.findByRole('header', { name: 'Report a hazard' })).toBeTruthy();
  await waitFor(() => expect(selected('R201')).toBe(true));
});

test('a map that cannot load says so instead of blaming the sticker', async () => {
  signIn();
  snapshotFails = true;
  await renderRouter('./src/app', { initialUrl: '/q/R201STKR' });
  expect(await screen.findByText(/couldn't load the campus map/i)).toBeTruthy();
  expect(screen.queryByText(/sticker not recognised/i)).toBeNull();
});

test('the sign-in target survives being read twice before it is used', () => {
  rememberAfterSignIn('/q/X');
  expect(peekAfterSignIn()).toBe('/q/X');
  expect(peekAfterSignIn()).toBe('/q/X'); // a second render of Home must still see it
  expect(takeAfterSignIn()).toBe('/q/X');
  expect(peekAfterSignIn()).toBeNull();
});
