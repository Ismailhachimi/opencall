'use client';
import type { ContactsImported } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FileUp } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { post } from '@/lib/api';
import { type T, useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';
import { Button, Dialog, SectionTitle, Select } from '@/ui/kit';
import { refusal } from './contact-form';
import { batches, decode, guess, type Meaning, readPeople, readSheet, type Sheet } from './read-file';

const MOST_BYTES = 20_000_000;
interface File_ {
  name: string;
  sheet: Sheet;
  meanings: (Meaning | null)[];
}

/** Everybody one knows, from a file: the first thing to bring when a team changes its phone system. */
export function ImportContacts({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  return (
    <Dialog open={open} onClose={onClose} large title={t('Import contacts', 'Importer des contacts')}>
      <Import onClose={onClose} />
    </Dialog>
  );
}

function Import({ onClose }: { onClose: () => void }) {
  const t = useT();
  const queries = useQueryClient();
  const country = useMe().data?.workspace?.country ?? 'FR';
  const [file, setFile] = useState<File_>();
  const [problem, setProblem] = useState<string>();
  const [sent, setSent] = useState(0);
  const reading = useMemo(() => file && readPeople(file.sheet, file.meanings, country), [file, country]);
  const send = useMutation({
    meta: { shown: true },
    mutationFn: async () => {
      const total: ContactsImported = { added: 0, known: 0 };
      setSent(0);
      for (const contacts of batches(reading!.people)) {
        const { added, known } = await post<ContactsImported>('/contacts/import', { contacts });
        total.added += added;
        total.known += known;
        setSent((n) => n + contacts.length);
      }
      return total;
    },
    // Also after a failure: the first parts are saved.
    onSettled: () =>
      Promise.all(['contacts', 'calls'].map((key) => queries.invalidateQueries({ queryKey: [key] }))),
  });
  const choose = async (chosen: File) => {
    send.reset();
    setProblem(undefined);
    setFile(undefined);
    const sheet = chosen.size <= MOST_BYTES && readSheet(decode(await chosen.arrayBuffer()));
    if (sheet) setFile({ name: chosen.name, sheet, meanings: guess(sheet.columns) });
    else setProblem(whyNot(chosen, t));
  };

  if (send.data) {
    const { added, known } = send.data;
    return (
      <div className="grid gap-4">
        <p role="status" className="text-lg font-semibold">
          {added === 1
            ? t('1 contact added.', '1 contact ajouté.')
            : t(`${added} contacts added.`, `${added} contacts ajoutés.`)}
        </p>
        {known > 0 && (
          <p>
            {known === 1
              ? t('1 was already here and has not changed.', '1 était déjà là et n’a pas changé.')
              : t(
                  `${known} were already here and have not changed.`,
                  `${known} étaient déjà là et n’ont pas changé.`,
                )}
          </p>
        )}
        <p className="text-soft">
          {t(
            'Their name shows when they call, and on their past calls.',
            'Leur nom s’affiche quand ils appellent, et sur leurs appels passés.',
          )}
        </p>
        <div className="flex justify-end">
          <Button onClick={onClose}>{t('See the contacts', 'Voir les contacts')}</Button>
        </div>
      </div>
    );
  }
  if (!file || !reading) return <Choose problem={problem} onFile={choose} />;

  const { people, unread } = reading;
  const count = people.length;
  const hasPhones = file.meanings.includes('phone');
  return (
    <div className="grid gap-6">
      <div>
        <p className="text-lg font-semibold">
          {count === 1
            ? t('1 person can be added.', '1 personne peut être ajoutée.')
            : t(`${count} people can be added.`, `${count} personnes peuvent être ajoutées.`)}
        </p>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-3 text-soft">
          <span className="min-w-0 break-words">{file.name}</span>
          <button type="button" onClick={() => setFile(undefined)} className="link text-ink max-lg:h-11">
            {t('Choose another file', 'Choisir un autre fichier')}
          </button>
        </p>
        {hasPhones && unread.length > 0 && <Unread people={unread} />}
      </div>
      <Columns
        file={file}
        onChange={(meanings) => {
          send.reset();
          setFile({ ...file, meanings });
        }}
      />
      {send.isError && (
        <p role="alert" className="font-semibold text-stop">
          {sent > 0
            ? t(
                'It stopped on the way. Press again: nobody is added twice.',
                'L’ajout s’est arrêté en route. Appuyez à nouveau : personne n’est ajouté deux fois.',
              )
            : refusal(send.error, t, country)}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-3">
        {count ? (
          <Button busy={send.isPending} onClick={() => send.mutate()}>
            {count === 1
              ? t('Add 1 contact', 'Ajouter 1 contact')
              : t(`Add ${count} contacts`, `Ajouter ${count} contacts`)}
          </Button>
        ) : (
          <p className="font-semibold">
            {hasPhones
              ? t('No phone number can be read in this file.', 'Aucun numéro n’est lisible dans ce fichier.')
              : t(
                  'Say above which column holds the phone number.',
                  'Dites plus haut quelle colonne contient le numéro de téléphone.',
                )}
          </p>
        )}
      </div>
    </div>
  );
}

function whyNot(file: File, t: T): string {
  if (file.size > MOST_BYTES)
    return t('This file is over 20 MB. Cut it in two.', 'Ce fichier dépasse 20 Mo. Coupez-le en deux.');
  if (/\.(xlsx?|numbers|ods)$/i.test(file.name))
    return t(
      'This is a spreadsheet file. Open it, save it as CSV, and choose the new file.',
      'C’est un fichier de tableur. Ouvrez-le, enregistrez-le au format CSV, puis choisissez le nouveau fichier.',
    );
  return t(
    'This file is not a list of contacts: it needs a first line with the title of each column.',
    'Ce fichier n’est pas une liste de contacts : il faut une première ligne avec le titre de chaque colonne.',
  );
}

function Choose({ problem, onFile }: { problem?: string; onFile: (file: File) => void }) {
  const t = useT();
  const picker = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a shortcut for the button inside it
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const [file] = e.dataTransfer.files;
        if (file) onFile(file);
      }}
      className={`grid justify-items-start gap-3 border border-dashed p-4 ${over ? 'border-ink bg-well' : 'border-field'}`}
    >
      <p>
        {t(
          'A CSV file, which Google Contacts, Excel, a customer base or another phone system can save. Or the contact cards of a phone (.vcf).',
          'Un fichier CSV, que savent enregistrer Google Contacts, Excel, un logiciel client ou un autre standard. Ou les fiches d’un téléphone (.vcf).',
        )}
      </p>
      <p className="text-soft">
        {t(
          'You check everything before it is added. Contacts already here do not change.',
          'Vous vérifiez tout avant l’ajout. Les contacts déjà là ne changent pas.',
        )}
      </p>
      <input
        ref={picker}
        type="file"
        accept=".csv,.tsv,.txt,.vcf,text/csv,text/vcard"
        aria-label={t('File of contacts', 'Fichier de contacts')}
        tabIndex={-1}
        className="sr-only"
        onChange={(e) => {
          const chosen = e.target.files?.[0];
          e.target.value = '';
          if (chosen) onFile(chosen);
        }}
      />
      <Button data-first onClick={() => picker.current?.click()}>
        <FileUp size={16} /> {t('Choose a file', 'Choisir un fichier')}
      </Button>
      {problem && (
        <p role="alert" className="font-semibold text-stop">
          {problem}
        </p>
      )}
    </div>
  );
}

function Unread({ people }: { people: { name: string; phone: string }[] }) {
  const t = useT();
  const shown = people.slice(0, 50);
  return (
    <details className="mt-2">
      <summary className="cursor-pointer max-lg:py-2.5">
        {people.length === 1
          ? t('1 is left out: no readable number', '1 est laissée de côté : pas de numéro lisible')
          : t(
              `${people.length} are left out: no readable number`,
              `${people.length} sont laissées de côté : pas de numéro lisible`,
            )}
      </summary>
      <ul className="num mt-1 max-h-40 overflow-y-auto border-t border-rule text-soft">
        {shown.map(({ name, phone }, i) => (
          <li key={i} className="flex justify-between gap-4 border-b border-rule py-1">
            <span className="min-w-0 truncate">{name || t('No name', 'Sans nom')}</span>
            <span className="min-w-0 truncate">{phone || t('no number', 'aucun numéro')}</span>
          </li>
        ))}
        {people.length > shown.length && (
          <li className="py-1">
            {t(`and ${people.length - shown.length} more`, `et ${people.length - shown.length} autres`)}
          </li>
        )}
      </ul>
    </details>
  );
}

function Columns({
  file: { sheet, meanings },
  onChange,
}: {
  file: File_;
  onChange: (meanings: (Meaning | null)[]) => void;
}) {
  const t = useT();
  const names: Record<Meaning, string> = {
    firstName: t('First name', 'Prénom'),
    lastName: t('Last name, or whole name', 'Nom, ou nom complet'),
    company: t('Company', 'Entreprise'),
    phone: t('Phone number', 'Numéro de téléphone'),
    email: t('Email', 'E-mail'),
    notes: t('Notes', 'Notes'),
  };
  const examples = useMemo(
    () => sheet.columns.map((_, i) => sheet.rows.find((row) => row[i]?.trim())?.[i]?.trim()),
    [sheet],
  );
  const set = (at: number, meaning: Meaning | null) =>
    onChange(
      // Only numbers can come from several columns.
      meanings.map((m, i) => (i === at ? meaning : m === meaning && m !== 'phone' ? null : m)),
    );
  return (
    <section>
      <SectionTitle level="h3" under>
        {t('What each column holds', 'Ce que contient chaque colonne')}
      </SectionTitle>
      <ul className="max-h-80 overflow-y-auto">
        {sheet.columns.map((title, i) => {
          const example = examples[i];
          if (!example) return null;
          return (
            <li
              key={i}
              className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-4 border-b border-rule py-1.5"
            >
              <span className="min-w-0">
                <span className="block truncate font-semibold">
                  {title || t(`Column ${i + 1}`, `Colonne ${i + 1}`)}
                </span>
                <span className="num block truncate text-sm text-soft">{example}</span>
              </span>
              <Select
                aria-label={t(`What “${title}” holds`, `Ce que contient « ${title} »`)}
                value={meanings[i] ?? ''}
                onChange={(e) => set(i, (e.target.value || null) as Meaning | null)}
              >
                <option value="">{t('Not imported', 'Pas importé')}</option>
                {Object.entries(names).map(([value, name]) => (
                  <option key={value} value={value}>
                    {name}
                  </option>
                ))}
              </Select>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
