import { randomInt } from 'node:crypto';
import type { ContactView, PhoneRuleView } from '@opencall/contracts';
import { expect, ok, test } from './helpers';

const phone = () => `+3363998${String(randomInt(1e4)).padStart(4, '0')}`;

test('a contact is written, corrected, marked and deleted', async ({ world }) => {
  await world.addNumber();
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
  await page.getByRole('button', { name: 'New call' }).click();
  const field = page.getByLabel('Number to call');
  await field.fill('eluard elise');
  await expect(page.getByRole('option', { name: /Élise Éluard/, selected: true })).toBeVisible();
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(1);
  // Part of a number, and somebody has it: both are said, and Enter calls nobody.
  await field.fill('0639');
  await expect(page.getByText('This number is not complete yet.')).toBeVisible();
  await expect(page.getByRole('option', { name: /Éluard/ })).toBeVisible();
  await expect(page.getByRole('option', { selected: true, name: /06 39/ })).toHaveCount(0);
  await field.press('Enter');
  await expect(field).toHaveValue('0639');
  await field.fill('elise martin');
  await expect(page.getByText('No contact with this name.')).toBeVisible();
  // Escape empties the field, then closes.
  await field.press('Escape');
  await expect(field).toHaveValue('');
  await field.press('Escape');
  await expect(field).toBeHidden();

  // An agent notes it. Only a supervisor goes back on it.
  await page.getByRole('switch', { name: /Do not call/ }).click();
  await expect(page.getByTestId('contact-row').filter({ hasText: 'Éluard' })).toContainText('do not call');
  await expect(page.getByRole('switch', { name: /Do not call/ })).toBeDisabled();
  await page.getByRole('button', { name: 'New call' }).click();
  await field.fill('eluard');
  const marked = page.getByRole('option', { name: /Éluard.*do not call/ });
  await expect(marked).toBeVisible();
  await field.press('Enter');
  await expect(marked, 'nobody is called').toBeVisible();
  await field.fill(first);
  await expect(
    page.getByRole('dialog', { name: 'New call' }).getByText('This person asked not to be called.'),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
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

test('a file brings the contacts, and nobody twice', async ({ world }) => {
  await world.addNumber();
  const [known, ann, tom] = [phone(), phone(), phone()];
  await ok(
    world.owner.api.post('/api/contacts', {
      data: { lastName: 'Untouched', phones: [known], notes: 'Ours' },
    }),
  );
  const callId = await world.call(world.owner, ann);
  await ok(world.owner.api.post(`/api/calls/${callId}/hangup`));
  const national = (e164: string) => e164.replace('+33', '0');
  const file = {
    name: 'customers.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      `First name;Surname;Company;Line\r\nAnn;Archer;Archer & Co;${national(ann)}\r\nTom;Tailor;;${national(tom)}\r\nLost;Person;;12\r\nOther;Name;;${national(known)}\r\n`,
    ),
  };
  const page = await world.sit(world.owner, '/contacts');
  await page.getByRole('button', { name: 'Import contacts' }).click();
  const dialog = page.getByRole('dialog', { name: 'Import contacts' });
  await dialog
    .getByLabel('File of contacts')
    .setInputFiles({ name: 'a.xlsx', mimeType: 'application/zip', buffer: Buffer.from('PK\u0003\u0004\0') });
  await expect(dialog.getByRole('alert')).toContainText('save it as CSV');
  await dialog.getByLabel('File of contacts').setInputFiles(file);
  // The title of the column says nothing: the person does.
  await expect(dialog.getByText('Say above which column holds the phone number.')).toBeVisible();
  await dialog.getByLabel('What “Line” holds').selectOption({ label: 'Phone number' });
  await expect(dialog.getByText('1 is left out: no readable number')).toBeVisible();
  await dialog.getByRole('button', { name: 'Add 3 contacts' }).click();
  await expect(dialog.getByRole('status')).toHaveText('2 contacts added.');
  await expect(dialog).toContainText('1 was already here and has not changed.');
  await dialog.getByRole('button', { name: 'See the contacts' }).click();
  await expect(page.getByTestId('contact-row')).toHaveText([/Ann Archer/, /Tom Tailor/, /Untouched/]);
  const call = await ok(world.owner.api.get(`/api/calls/${callId}`));
  expect(call.contact, 'a past call finds its name').toMatchObject({ name: 'Ann Archer' });

  const agent = await world.hire('Adam Agent');
  const refused = await agent.api.post('/api/contacts/import', {
    data: { contacts: [{ lastName: 'X', phones: [phone()] }] },
  });
  expect(refused.status()).toBe(403);
});
