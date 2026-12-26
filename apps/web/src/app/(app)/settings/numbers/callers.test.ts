import type { MemberView, NumberView, TeamView } from '@opencall/contracts';
import { expect, it } from 'vitest';
import type { T } from '@/lib/i18n';
import { reach, speaksFirst, whatCallersGet, whereNumbersStand } from './callers';

const en: T = (text) => text;
const monday = new Date('2026-12-21T10:00:00Z');
const person = (id: string, presence: MemberView['presence']) => ({ id, name: id, presence }) as MemberView;
const prompts = (...kinds: string[]) => kinds.map((kind) => ({ kind })) as NumberView['prompts'];
const number = (more: Partial<NumberView> = {}) =>
  ({
    timezone: 'Europe/London',
    businessHours: null,
    voicemailEnabled: true,
    recordMode: 'off',
    menu: null,
    memberIds: ['ana'],
    teamIds: [],
    prompts: prompts('voicemail'),
    ...more,
  }) as NumberView;
const teams: TeamView[] = [
  { id: 'sales', name: 'Sales', memberIds: ['sam'] },
  { id: 'orders', name: 'Orders', memberIds: [] },
];
const menu = [{ digit: '1', label: 'Sales', teamId: 'sales' }];

it.each([
  ['somebody is there', {}, 'available', 'rings'],
  ['everybody is away', {}, 'away', 'away'],
  ['everybody is on a call', {}, 'on_call', 'busy'],
  ['nobody is chosen', { memberIds: [] }, 'available', 'empty'],
  ['the only team is empty', { memberIds: [], teamIds: ['orders'] }, 'available', 'empty'],
  ['it is night', { businessHours: { '1': [['12:00', '18:00']] } }, 'available', 'closed'],
] as const)('when %s', (_, more, presence, state) => {
  const n = number(more as Partial<NumberView>);
  expect(reach(n, [person('ana', presence)], teams, { now: monday }).state).toBe(state);
});

it('counts the people behind a menu, unless nobody presses a key', () => {
  const people = [person('ana', 'offline'), person('sam', 'available')];
  const n = number({ menu, prompts: prompts('menu') });
  expect(reach(n, people, teams)).toEqual({ state: 'rings', ids: ['sam'] });
  expect(reach(n, people, teams, { keys: false }).state).toBe('away');
  // Without its message, a menu is not played.
  expect(reach(number({ menu }), people, teams).state).toBe('away');
  expect([speaksFirst(n), speaksFirst(number({ menu }))]).toEqual([true, false]);
});

it('says what callers really get', () => {
  const get = (more: Partial<NumberView>, state: 'closed' | 'away') =>
    whatCallersGet(number(more), { state }, en);
  expect(get({}, 'closed')).toBe('Closed now. Callers hear your message and can leave one.');
  expect(get({ prompts: [] }, 'away')).toBe(
    'Nobody is available to answer. Callers hear a tone and can leave a message.',
  );
  // The message for closing time is only played when closed.
  const silent = { voicemailEnabled: false, prompts: prompts('closed') };
  expect(get(silent, 'closed')).toBe('Closed now. Callers hear your message, then the call ends.');
  expect(get(silent, 'away')).toBe('Nobody is available to answer. The call ends at once.');
  expect(whatCallersGet(number(), { state: 'rings', ids: ['ana'] }, en)).toBe('1 person can answer now.');
});

it('sums up where the numbers stand', () => {
  expect(whereNumbersStand(['away'], en)).toBe('Open, but nobody can answer now.');
  expect(whereNumbersStand(['closed', 'closed'], en)).toBe('All closed now.');
  expect(whereNumbersStand(['closed', 'empty'], en)).toBe('Nobody can answer now.');
  expect(whereNumbersStand(['rings', 'empty'], en)).toBe('Somebody can answer on 1 of 2 now.');
});
