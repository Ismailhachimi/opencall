'use client';
import type { KbDocumentView } from '@opencall/contracts';
import { when } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { Button, SectionTitle } from '@/ui/kit';
import { Difference, DifferenceKey } from './difference';
import { textOf } from './editor';
import type { FieldName, Text } from './merge';
import { folderTrail } from './tree';

/**
 * Somebody saved the same page meanwhile. Both texts stay on the screen until the person has chosen and saved, and
 * the text of the other person stays in the versions whatever is chosen.
 */
export function Conflict({
  theirs,
  mine,
  clashes,
  taken,
  text,
  onChoose,
}: {
  theirs: KbDocumentView;
  mine: Text;
  clashes: FieldName[];
  taken: FieldName[];
  /** What is in the form now. */
  text: Text;
  onChoose: (patch: Partial<Text>) => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  const who = theirs.updatedBy ?? t('Somebody', 'Quelqu’un');
  const other = textOf(theirs);
  const names: Record<FieldName, string> = {
    title: t('Title', 'Titre'),
    folder: t('Folder', 'Dossier'),
    say: t('To say on the phone', 'À dire au téléphone'),
    body: t('The page', 'La page'),
    questions: t('Ways customers ask', 'Façons dont les clients le demandent'),
    kind: t('Method page', 'Page de méthode'),
    internal: t('Internal page', 'Page interne'),
  };
  const read = (value: Text[FieldName], name: FieldName) => {
    if (name === 'folder') return folderTrail(String(value)) || t('No folder', 'Sans dossier');
    if (name === 'kind') return value === 'method' ? t('Yes', 'Oui') : t('No', 'Non');
    if (typeof value === 'boolean') return value ? t('Yes', 'Oui') : t('No', 'Non');
    return value;
  };
  return (
    <section role="alert" className="grid gap-4 border border-ink px-4 py-3">
      <div>
        <h2 className="text-md">
          {t(
            `${who} saved this page while you were writing (${when(theirs.updatedAt, language)}).`,
            `${who} a enregistré cette page pendant que vous écriviez (${when(theirs.updatedAt, language)}).`,
          )}
        </h2>
        <p className="mt-0.5">
          {clashes.length
            ? t(
                'Nothing is lost: your text is still below. Compare, choose, then save.',
                'Rien n’est perdu : votre texte est toujours ci-dessous. Comparez, choisissez, puis enregistrez.',
              )
            : t(
                'You did not change the same things: both changes are kept. Read, then save.',
                'Vous n’avez pas modifié la même chose : les deux changements sont gardés. Relisez, puis enregistrez.',
              )}
        </p>
        {taken.length > 0 && (
          <p className="mt-0.5 text-soft">
            {t(
              `Taken from ${who}: ${taken.map((name) => names[name].toLowerCase()).join(', ')}.`,
              `Repris de ${who} : ${taken.map((name) => names[name].toLowerCase()).join(', ')}.`,
            )}
          </p>
        )}
      </div>
      {clashes.map((name) => (
        <div key={name}>
          <SectionTitle level="h3" note={<DifferenceKey />}>
            {t(`${names[name]}: from ${who}’s text to yours`, `${names[name]} : du texte de ${who} au vôtre`)}
          </SectionTitle>
          <div className="mt-1.5 max-h-80 overflow-y-auto">
            <Difference before={String(read(other[name], name))} after={String(read(mine[name], name))} />
          </div>
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label={names[name]}>
            {(
              [
                [mine, t('Keep mine', 'Garder le mien')],
                [other, t(`Take ${who}’s`, `Prendre celui de ${who}`)],
              ] as const
            ).map(([source, label]) => (
              <Button
                key={label}
                size="sm"
                variant={text[name] === source[name] ? 'primary' : 'secondary'}
                aria-pressed={text[name] === source[name]}
                onClick={() => onChoose({ [name]: source[name] })}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
      ))}
      <p className="text-sm text-soft">
        {t(
          `${who}’s text also stays in the versions of this page.`,
          `Le texte de ${who} reste aussi dans les versions de cette page.`,
        )}
      </p>
    </section>
  );
}
