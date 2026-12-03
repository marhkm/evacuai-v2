import { useEffect, useState } from 'react';

const KEY = 'evacuai.sosSound';

/** Two-tone siren (880/660 Hz) every 2 s, made with Web Audio: no sound file to ship or cache. */
function beep(ctx: AudioContext) {
  const t = ctx.currentTime;
  [880, 660, 880].forEach((hz, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = hz;
    gain.gain.setValueAtTime(0.0001, t + i * 0.25);
    gain.gain.exponentialRampToValueAtTime(0.2, t + i * 0.25 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.25 + 0.22);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t + i * 0.25);
    osc.stop(t + i * 0.25 + 0.24);
  });
}

function stored(): boolean {
  try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; }
}

/**
 * Sounds the alarm while any SOS is waiting for an officer (nobody acknowledged it yet), and stops once someone does.
 * Browsers only allow sound after a click on the page, so the officer turns it on with the "Sound" button (remembered).
 */
export function useSosAlarm(waiting: number) {
  const [on, setOn] = useState(stored);
  const [ctx, setCtx] = useState<AudioContext | null>(null);

  // After a reload the setting is remembered, but audio unlocks only on a click: the first click anywhere does it.
  useEffect(() => {
    if (!on || ctx || typeof AudioContext === 'undefined') return;
    const unlock = () => setCtx(c => c ?? new AudioContext());
    document.addEventListener('click', unlock, { once: true }); // click, not pointerdown: the Sound button's own handler runs first
    return () => document.removeEventListener('click', unlock);
  }, [on, ctx]);

  useEffect(() => {
    if (!on || waiting <= 0 || !ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => undefined);
    beep(ctx);
    const t = setInterval(() => beep(ctx), 2000);
    return () => clearInterval(t);
  }, [on, waiting > 0, ctx]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Turning it on (a click) also unlocks audio for this page. */
  function toggle() {
    const next = !on || !ctx;
    if (next && typeof AudioContext !== 'undefined') setCtx(c => c ?? new AudioContext());
    setOn(next);
    try { localStorage.setItem(KEY, next ? 'on' : 'off'); } catch { /* private mode: not remembered */ }
  }

  return { on: on && !!ctx, toggle };
}
