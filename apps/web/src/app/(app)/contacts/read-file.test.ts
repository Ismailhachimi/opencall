import { describe, expect, it } from 'vitest';
import { batches, decode, guess, readPeople, readSheet } from './read-file';

const read = (text: string) => {
  const sheet = readSheet(text)!;
  return readPeople(sheet, guess(sheet.columns), 'FR');
};

describe('a file of contacts', () => {
  it('reads what Excel saves in French, accents and quotes included', () => {
    const text =
      'Prénom;Nom;Société;Téléphone;E-mail\r\nZoé;Hébert;"Bois; ""& fils""";06 39 98 12 34;zoe@x.fr\r\n';
    const windows = Uint8Array.from([...text].map((c) => c.charCodeAt(0))).buffer;
    expect(read(decode(windows)).people).toEqual([
      {
        firstName: 'Zoé',
        lastName: 'Hébert',
        company: 'Bois; "& fils"',
        email: 'zoe@x.fr',
        notes: '',
        phones: ['+33639981234'],
      },
    ]);
  });

  it('reads the columns of Google: several numbers, and titles that look like others', () => {
    const { people } = read(
      'First Name,Phonetic First Name,Last Name,Organization Name,Organization Title,E-mail 1 - Label,E-mail 1 - Value,Phone 1 - Label,Phone 1 - Value,Phone 2 - Label,Phone 2 - Value\n' +
        'Paul,,Roche,Studio,Boss,Work,not an address,Mobile,+33 6 39 98 00 01 ::: 01 99 00 11 22,Work,0044 20 7946 0958\n',
    );
    expect(people).toEqual([
      {
        firstName: 'Paul',
        lastName: 'Roche',
        company: 'Studio',
        email: '',
        notes: '',
        phones: ['+33639980001', '+33199001122', '+442079460958'],
      },
    ]);
  });

  it('gets back a number that a spreadsheet has damaged, and says which ones are lost', () => {
    const { people, unread } = read(
      'Nom,Mobile\nSans zéro,639980002\nSans plus,33639980003\nPerdu,3.36E+10\nVide,\nDeux fois,06 39 98 00 02\n',
    );
    expect(people.map((p) => [p.lastName, p.phones[0]])).toEqual([
      ['Sans zéro', '+33639980002'],
      ['Sans plus', '+33639980003'],
    ]);
    expect(unread).toEqual([
      { name: 'Perdu', phone: '3.36E+10' },
      { name: 'Vide', phone: '' },
    ]);
  });

  it('reads the cards of a phone, old and new', () => {
    const { people } = read(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'N:Faure;Jean\\, Paul;;;',
        'FN:Jean, Paul Faure',
        'ORG:Atelier\\; Nord;Sales',
        'item1.TEL;type=pref:06 39 98 00 04',
        'TEL;VALUE=uri:tel:+33199001133',
        'NOTE:A long',
        '  note\\non two lines',
        'END:VCARD',
        'BEGIN:VCARD',
        'VERSION:2.1',
        'N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=4C=C3=A9ger;=C3=89=',
        'lise;;;',
        'TEL;CELL:0639980005',
        'END:VCARD',
        'BEGIN:VCARD',
        'FN:Mairie',
        'ORG:Mairie',
        'TEL:0199001144',
        'END:VCARD',
      ].join('\r\n'),
    );
    expect(people).toMatchObject([
      {
        firstName: 'Jean, Paul',
        lastName: 'Faure',
        company: 'Atelier; Nord',
        notes: 'A long note\non two lines',
        phones: ['+33639980004', '+33199001133'],
      },
      { firstName: 'Élise', lastName: 'Léger', phones: ['+33639980005'] },
      { firstName: '', lastName: '', company: 'Mairie', phones: ['+33199001144'] },
    ]);
  });

  it('refuses what is not a list', () => {
    expect(readSheet('PK\u0003\u0004\0\0')).toBeNull();
    expect(readSheet('hello')).toBeNull();
    expect(readSheet('Name;Phone\n')).toBeNull();
  });

  it('sends large files in parts that the server accepts', () => {
    const person = (i: number, notes = '') => ({
      firstName: '',
      lastName: `P${i}`,
      company: '',
      email: '',
      notes,
      phones: [`+3363998${String(i).padStart(4, '0')}`],
    });
    expect(batches(Array.from({ length: 1201 }, (_, i) => person(i))).map((b) => b.length)).toEqual([
      500, 500, 201,
    ]);
    const heavy = batches(Array.from({ length: 300 }, (_, i) => person(i, 'é'.repeat(4000))));
    for (const b of heavy) expect(Buffer.byteLength(JSON.stringify({ contacts: b }))).toBeLessThan(1_000_000);
    expect(heavy.flat()).toHaveLength(300);
  });
});
