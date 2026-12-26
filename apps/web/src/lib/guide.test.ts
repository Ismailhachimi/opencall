import { expect, test } from 'vitest';
import { pointsOf } from './guide';

test('takes the task list of a page, and leaves its other bullets', () => {
  expect(pointsOf('# Quote\n- colour\n- [ ] **Budget**\n- [x] Who signs, see [prices](/x)\nText')).toEqual([
    'Budget',
    'Who signs, see prices',
  ]);
});
test('takes the bullets when there is no task list', () => {
  expect(pointsOf('Intro\n\n- Seats\n- Date of delivery\n')).toEqual(['Seats', 'Date of delivery']);
  expect(pointsOf('1. **Name** first\n2) The need\n   detail\n- Next step')).toEqual([
    'Name first',
    'The need',
    'Next step',
  ]);
  expect(pointsOf('Only text, with a 3 - 4 day delay')).toEqual([]);
});
