import { constants, deflateRawSync } from 'node:zlib';
import type { Db } from '@opencall/db';
import { describe, expect, it } from 'vitest';
import type { Config } from '../common/config.js';
import { convert } from './convert.js';
import { Imports } from './imports.js';
import type { Pages } from './pages.js';
import { readZip, writeZip, ZipError } from './zip.js';

const at = new Date('2026-05-04T10:20:30Z');
const present = [{ path: 'tarifs/prix.md' }];
const imports = new Imports(
  null as unknown as Db,
  {} as Config,
  { tree: async () => present } as unknown as Pages,
);
const file = (name: string, content: Buffer | string) => imports.file('w', name, Buffer.from(content));
const limits = { maxBytes: 1000, maxFiles: 10 };

describe('zip', () => {
  it('gives back what it was given', async () => {
    const zip = await writeZip([
      { name: 'été/à lire.md', text: 'Café', at },
      { name: 'vide.md', text: '', at },
    ]);
    const files = await readZip(zip, limits);
    expect(files.map((f) => [f.name, f.data.toString()])).toEqual([
      ['été/à lire.md', 'Café'],
      ['vide.md', ''],
    ]);
  });

  it('stops a bomb while it opens, whatever size it claims', async () => {
    const zip = await writeZip([{ name: 'a.md', text: 'x'.repeat(50_000), at }]);
    await expect(readZip(zip, limits)).rejects.toThrow('too much text');
    const lying = Buffer.from(zip);
    lying.writeUInt32LE(5, lying.indexOf('PK\u0001\u0002') + 24);
    await expect(readZip(lying, limits)).rejects.toThrow('too much text');
    // Small files that are too many together.
    const many = await writeZip(
      Array.from({ length: 5 }, (_, i) => ({ name: `${i}`, text: 'x'.repeat(300), at })),
    );
    await expect(readZip(many, limits)).rejects.toThrow('too much text');
    const crowd = await writeZip(Array.from({ length: 11 }, (_, i) => ({ name: `${i}`, text: '', at })));
    await expect(readZip(crowd, limits)).rejects.toThrow('More than 10');
  });

  it('refuses damaged files without crashing', async () => {
    const zip = await writeZip([{ name: 'a.md', text: 'Bonjour à tous', at }]);
    await expect(readZip(Buffer.from('no'), limits)).rejects.toThrow(ZipError);
    for (let i = 0; i < zip.length; i++) {
      const broken = Buffer.from(zip);
      broken[i] = broken[i]! ^ 0xff;
      await readZip(broken, limits).catch((error) => expect(error).toBeInstanceOf(ZipError));
      await readZip(zip.subarray(0, i), limits).catch((error) => expect(error).toBeInstanceOf(ZipError));
    }
  });
});

describe('import', () => {
  it('keeps folders, ignores what is not text, and never leaves the base', async () => {
    const zip = await writeZip(
      [
        'tarifs/Prix.md',
        'notes.TXT',
        '../../etc/passwd.md',
        'a/../../b.md',
        '/racine.md',
        'win\\dossier\\page.md',
        'photo.png',
        '__MACOSX/tarifs/._prix.md',
        'double.md',
        'Double.md',
      ].map((name) => ({ name, text: 'Texte', at })),
    );
    const { drafts, skipped } = await file('base.zip', zip);
    expect(drafts.map((d) => d.path)).toEqual([
      'tarifs/Prix.md',
      'notes.md',
      'racine.md',
      'win/dossier/page.md',
      'double.md',
      'Double-2.md',
    ]);
    expect(drafts.map((d) => d.exists)).toEqual([true, false, false, false, false, false]);
    expect(skipped.map((s) => s.name).sort()).toEqual(['../../etc/passwd.md', 'a/../../b.md', 'photo.png']);
  });

  it('reads a text file, and proposes several pages when it is long', async () => {
    expect((await file('../nos-prix.txt', 'Pro : 99 €')).drafts).toMatchObject([
      { path: 'nos-prix.md', title: 'Nos prix', body: 'Pro : 99 €', source: { kind: 'file' } },
    ]);
    const long = ['Un', 'Deux'].map((t) => `# ${t}\n\n${'Texte. '.repeat(900)}`).join('\n\n');
    expect((await file('guide.md', long)).drafts.map((d) => d.path)).toEqual([
      'guide/un.md',
      'guide/deux.md',
    ]);
  });

  it('reads a Word file: headings, lists and tables', async () => {
    const p = (text: string, style = '') =>
      `<w:p>${style && `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>`}<w:r><w:t>${text}</w:t></w:r></w:p>`;
    const cell = (text: string) => `<w:tc>${p(text)}</w:tc>`;
    const docx = await word(
      `<w:body>${p('Les prix', 'Heading1')}${p('La formule Pro.')}<w:tbl><w:tr>${cell('Formule')}${cell('Prix')}</w:tr><w:tr>${cell('Pro')}${cell('99 €')}</w:tr></w:tbl></w:body>`,
    );
    const { drafts } = await file('Nos-prix.docx', docx);
    expect(drafts).toMatchObject([{ path: 'Nos-prix.md', title: 'Nos prix' }]);
    expect(drafts[0]!.body).toBe(
      '# Les prix\n\nLa formule Pro.\n\n| Formule | Prix |\n| --- | --- |\n| Pro | 99 € |',
    );
  });

  it('reads a PDF, and says when it holds no text', async () => {
    const { drafts } = await file('tarifs.pdf', pdf('BT /F1 12 Tf 50 700 Td (La formule Pro) Tj ET'));
    expect(drafts).toMatchObject([{ path: 'tarifs.md', title: 'Tarifs', body: 'La formule Pro' }]);
    await expect(file('scan.pdf', pdf(''))).rejects.toThrow('No text found');
  });

  it('converts only what was measured of a Word file', async () => {
    const docx = await word('<w:body><w:p><w:r><w:t>Bonjour</w:t></w:r></w:p></w:body>');
    expect((await file('a.docx', docx)).drafts[0]!.body).toBe('Bonjour');
    // Its end now says that the file is empty. Other readers find the document all the same, whatever its size.
    docx.writeUInt32LE(0, docx.length - 14);
    await expect(file('a.docx', docx)).rejects.toThrow('cannot be read');
  });

  it('stops a small PDF that fills the memory, and goes on with the next one', async () => {
    const mega = deflateRawSync(Buffer.alloc(1024 * 1024, ' '), { finishFlush: constants.Z_FULL_FLUSH });
    // 200 MB with a limit of 100: enough to see it, not enough to hurt whoever runs this test.
    const bomb = Buffer.concat([Buffer.from([0x78, 0x9c]), ...Array(200).fill(mega), Buffer.from([3, 0])]);
    expect(bomb.length).toBeLessThan(300_000);
    for (const _ of [1, 2]) {
      const bytes = new Uint8Array(pdf(bomb, '/Filter/FlateDecode'));
      await expect(convert({ kind: 'pdf', bytes }, 100 * 1024 * 1024)).rejects.toThrow('too much memory');
    }
    expect((await file('b.pdf', pdf('BT /F1 12 Tf 50 700 Td (Bonjour) Tj ET'))).drafts).toHaveLength(1);
  }, 30_000);

  it('refuses what it cannot read', async () => {
    await expect(file('a.exe', 'MZ')).rejects.toThrow('We read .md');
    await expect(file('a.zip', 'hello')).rejects.toThrow('not a zip');
    await expect(file('a.docx', 'hello')).rejects.toThrow('not a zip');
    await expect(file('a.docx', await writeZip([]))).rejects.toThrow('cannot be read');
    await expect(file('a.pdf', 'hello')).rejects.toThrow('cannot be read');
    const bomb = await writeZip([{ name: 'word/document.xml', text: ' '.repeat(60 * 1024 * 1024), at }]);
    expect(bomb.length).toBeLessThan(100_000);
    await expect(file('a.docx', bomb)).rejects.toThrow('too much text');
  });
});

/** The smallest Word file around these words. */
function word(body: string): Promise<Buffer> {
  return writeZip([
    {
      name: '[Content_Types].xml',
      at,
      text: '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    },
    {
      name: '_rels/.rels',
      at,
      text: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    },
    {
      name: 'word/document.xml',
      at,
      text: `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${body}</w:document>`,
    },
  ]);
}

/** The smallest PDF with one page. Readers repair the missing table of contents. */
function pdf(content: string | Buffer, how = ''): Buffer {
  const [head, tail] = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length ${content.length}${how}>>stream
@
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
%%EOF`.split('@');
  return Buffer.concat([Buffer.from(head!), Buffer.from(content), Buffer.from(tail!)]);
}
