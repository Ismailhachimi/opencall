import { describe, expect, it } from 'vitest';
import { captureNow, planCapture, shouldRecord } from './capture.js';

const call = {
  mode: 'all' as const,
  percent: 10,
  reason: 'Required by law',
  direction: 'inbound' as const,
  hasNotice: true,
  refusedBefore: false,
  draw: 50,
};

describe('planCapture', () => {
  it('plays the notice to callers, and lets our side say it on outgoing calls', () => {
    expect(planCapture(call)).toBe('play');
    expect(planCapture({ ...call, direction: 'outbound' })).toBe('say');
  });
  it('records nobody without a notice', () =>
    expect(planCapture({ ...call, hasNotice: false })).toBe('none'));
  it('records every call only with a reason', () =>
    expect(planCapture({ ...call, reason: null })).toBe('none'));
  it('is off when off', () => expect(planCapture({ ...call, mode: 'off' })).toBe('none'));
  it('respects a refusal in every mode', () => {
    for (const mode of ['manual', 'sample', 'all'] as const) {
      expect(planCapture({ ...call, mode, draw: 0, refusedBefore: true })).toBe('none');
    }
  });
  it('leaves the choice to the person in manual mode', () =>
    expect(planCapture({ ...call, mode: 'manual', hasNotice: false })).toBe('say'));
  it('takes exactly the wanted share', () => {
    const taken = (percent: number) =>
      Array.from({ length: 100 }, (_, draw) =>
        planCapture({ ...call, mode: 'sample', percent, draw }),
      ).filter((p) => p === 'play').length;
    expect([1, 10, 100].map(taken)).toEqual([1, 10, 100]);
  });
});

describe('what happens now', () => {
  const now = { capture: 'recording' as const, onHold: false, neverRecord: false, talking: true };
  it('records a conversation', () => expect(shouldRecord(now)).toBe(true));
  it('stops on hold and during a consultation, without forgetting the decision', () => {
    expect(shouldRecord({ ...now, onHold: true })).toBe(false);
    expect(captureNow({ ...now, onHold: true })).toBe('paused');
  });
  it('stays paused after a hold if somebody paused it', () => {
    expect(captureNow({ ...now, capture: 'paused' })).toBe('paused');
    expect(shouldRecord({ ...now, capture: 'paused' })).toBe(false);
  });
  it('never records a person who is excluded', () => {
    expect(shouldRecord({ ...now, neverRecord: true })).toBe(false);
    expect(captureNow({ ...now, neverRecord: true })).toBe('none');
  });
  it('a refusal wins', () =>
    expect(captureNow({ ...now, capture: 'refused', neverRecord: true })).toBe('refused'));
  it('waits until told', () => expect(shouldRecord({ ...now, capture: 'eligible' })).toBe(false));
  it('waits for somebody to talk to', () => expect(shouldRecord({ ...now, talking: false })).toBe(false));
});
