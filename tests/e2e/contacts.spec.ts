import { randomInt } from 'node:crypto';
import type { ContactView, PhoneRuleView } from '@opencall/contracts';
import { expect, ok, test } from './helpers';

const phone = () => `+3363998${String(randomInt(1e4)).padStart(4, '0')}`;

test('a contact is written, corrected, marked and deleted', async ({ world }) => {
  const agent = await world.hire('Adam Agent');
  const [first, second] = [phone(), phone()];
  await ok(
    world.owner.api.post('/api/contacts', {
      data: { firstName: 'Paul', lastName: 'Martin', phones: [second] },
    }),
  );
  const page = await world.sit(agent, '/contacts');
  await page.getByRole('button', { name: 'New contact' }).click();
  const form = page.getByRole('dialog', { name: 'New contact' });
  await form.getByLabel('First name').fill('Élise');
  await form.getByLabel('Last name').fill('Éluard');
  await form.getByLabel('Phone number 1').fill(second);
  await form.getByRole('button', { name: 'Save contact' }).click();
  await expect(form.getByRole('alert')).toContainText('already on another contact');
  await form.getByLabel('Phone number 1').fill(first);
  await form.getByRole('button', { name: 'Save contact' }).click();
  await expect(page.getByRole('heading', { name: 'Élise Éluard' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'E', exact: true })).toContainText('Élise Éluard');

  const note = page.getByLabel('Notes about this person');
  await note.fill('Call in the morning.');
  await page.getByTestId('contact-row').filter({ hasText: 'Martin' }).click();
  await expect(page.getByRole('dialog', { name: 'This note is not saved' })).toBeVisible();
  await page.getByRole('button', { name: 'Keep writing' }).click();
  await page.getByRole('button', { name: 'Save the note' }).click();
  await expect(page.getByRole('button', { name: 'Save the note' })).toBeHidden();
  const [saved]: ContactView[] = await ok(
    world.owner.api.get('/api/contacts?search=Eluard'.replace('E', '%C3%89')),
  );
  expect(saved).toMatchObject({ notes: 'Call in the morning.', phones: [first] });

  // Without the accents, in the other order, here and in the field to call.
  await page.getByLabel('Search contacts').fill('eluard elise');
  await expect(page.getByTestId('contact-row')).toHaveCount(1);
  await page.getByLabel('Search contacts').fill('');
  const field = page.getByLabel('Number to call');
  await field.fill('eluard elise');
  await expect(page.getByRole('option')).toContainText('Élise Éluard');
  // Part of a number, and somebody has it: both are said.
  await field.fill('0639');
  await page.getByRole('button', { name: 'Call', exact: true }).first().click();
  await expect(page.getByText('This number is not complete. Did you mean:')).toBeVisible();
  await field.fill('elise martin');
  await expect(page.getByText('No contact with this name.')).toBeVisible();
  await field.fill('');

  // An agent notes it. Only a supervisor goes back on it.
  await page.getByRole('switch', { name: /Do not call/ }).click();
  await expect(page.getByTestId('contact-row').filter({ hasText: 'Éluard' })).toContainText('do not call');
  await expect(page.getByRole('switch', { name: /Do not call/ })).toBeDisabled();
  await expect(
    page.getByRole('region', { name: 'Élise Éluard' }).getByRole('button', { name: 'Call', exact: true }),
  ).toHaveCount(0);
  const rules: PhoneRuleView[] = await ok(world.owner.api.get('/api/phone-rules'));
  expect(rules).toMatchObject([{ e164: first, doNotCall: true, by: 'Adam Agent' }]);
  const boss = await world.sit(world.owner, `/contacts?contact=${saved!.id}`);
  await boss.getByRole('switch', { name: /Do not call/ }).click();
  await expect(page.getByRole('switch', { name: /Do not call/ })).not.toBeChecked();

  await page.getByRole('button', { name: 'More actions' }).click();
  await expect(page.getByRole('menuitem', { name: /Erase everything/ })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Delete the contact' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete the contact' }).click();
  await expect(page.getByTestId('contact-row')).toHaveCount(1);
});

test('a contact shows its calls, and an admin erases the person', async ({ world }) => {
  await world.addNumber();
  const to = `+33199${String(randomInt(1e4)).padStart(4, '0')}00`;
  const { id } = await ok(
    world.owner.api.post('/api/contacts', { data: { lastName: 'Lenoir', phones: [to] } }),
  );
  const callId = await world.call(world.owner, to);
  await ok(world.owner.api.post(`/api/calls/${callId}/notes`, { data: { body: 'Wants a quote.' } }));
  await ok(world.owner.api.post(`/api/calls/${callId}/hangup`));
  await world.lastCall((call) => !!call.endedAt);
  const page = await world.sit(world.owner, `/contacts?contact=${id}`);
  await expect(page.getByRole('link', { name: /Wants a quote/ })).toHaveAttribute('href', `/calls/${callId}`);

  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: /Erase everything/ }).click();
  const question = page.getByRole('dialog', { name: 'Erase everything about Lenoir?' });
  await expect(question.getByText('Calls', { exact: true }).locator('xpath=..')).toContainText('1');
  await question.getByRole('button', { name: 'Erase for good' }).click();
  await expect(page.getByText('No contact yet')).toBeVisible();
  const call = await ok(world.owner.api.get(`/api/calls/${callId}`));
  expect(call).toMatchObject({ contact: null, notes: [] });
  expect(call.remote).not.toContain('+');
});
