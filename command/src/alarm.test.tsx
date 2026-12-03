import { act, fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';

import { useSosAlarm } from './alarm';

const beeps = vi.fn();
class FakeAudio {
  state = 'running';
  currentTime = 0;
  destination = {};
  createOscillator = () => { beeps(); return { type: '', frequency: {}, connect: (g: unknown) => g, start() {}, stop() {} }; };
  createGain = () => ({ gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (d: unknown) => d });
  resume = async () => undefined;
}

function Probe({ waiting }: { waiting: number }) {
  const s = useSosAlarm(waiting);
  return <button onClick={s.toggle}>{s.on ? 'Sound on' : 'Sound off'}</button>;
}

beforeEach(() => { vi.stubGlobal('AudioContext', FakeAudio); localStorage.clear(); beeps.mockClear(); });
afterEach(() => vi.unstubAllGlobals());

test('one click turns the sound on, and it sounds only while an SOS waits', async () => {
  const { rerender } = render(<Probe waiting={0} />);
  await act(async () => fireEvent.click(screen.getByText('Sound off')));
  expect(screen.getByText('Sound on')).toBeTruthy();
  expect(beeps).not.toHaveBeenCalled();
  rerender(<Probe waiting={1} />);
  expect(beeps).toHaveBeenCalled();
  await act(async () => fireEvent.click(screen.getByText('Sound on')));
  expect(screen.getByText('Sound off')).toBeTruthy();
  expect(localStorage.getItem('evacuai.sosSound')).toBe('off');
});
