import { describe, it, expect } from 'vitest';
import { snapToEvents, fmEnabled } from './fmsnapshot';
import snap from './fmsnapshot.json';
describe('fotmob snapshot (experimental)', () => {
  it('is off unless the preview flag is set', () => { expect(fmEnabled).toBe(false); });
  it('maps UTC kickoff and states, drops cancelled', () => {
    const f = snapToEvents({ capturedAt: '2026-11-25T12:14:42Z', events: [
      { id: '1', l: 'KSA', h: 'A', a: 'B', hs: 0, as: 0, st: 'pre', utc: '2026-11-26T14:25:00.000Z', x: false },
      { id: '2', l: 'X', h: 'C', a: 'D', hs: 2, as: 1, st: 'post', utc: '2026-11-25T03:00:00.000Z', x: false },
      { id: '3', l: 'X', h: 'E', a: 'F', hs: null, as: null, st: 'pre', utc: '2026-11-26T10:00:00.000Z', x: true }] });
    expect(f.events).toHaveLength(3);
    expect(f.events[2].tag?.en).toBe('Postponed');
    expect(f.events[0]).toMatchObject({ at: Date.UTC(2026, 10, 26, 14, 25), hs: null, state: 'pre' });
    expect(f.events[1]).toMatchObject({ hs: '2', as: '1', state: 'post' });
    expect(f.updated).toBe(Date.UTC(2026, 10, 25, 12, 14, 42));
  });
  it('in-play at capture is never shown as live', () => {
    const f = snapToEvents({ capturedAt: '2026-11-25T12:14:42Z', events: [{ id: '9', l: 'X', h: 'A', a: 'B', hs: 1, as: 0, st: 'in', utc: '2026-11-25T12:00:00.000Z', x: false }] });
    expect(f.events[0]).toMatchObject({ state: 'pre', hs: null });
    expect(f.events[0].tag?.en).toMatch(/Started at capture/);
  });
  it('real capture parses, every event has a valid UTC time and both teams', () => {
    const f = snapToEvents(snap as never);
    expect(f.events.length).toBe(356);
    expect(f.events.every(e => e.at > 0 && e.home && e.away)).toBe(true);
  });
});
