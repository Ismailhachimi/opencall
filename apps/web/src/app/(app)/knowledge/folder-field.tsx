'use client';
import { useMemo, useState } from 'react';
import { useT } from '@/lib/i18n';
import { Input, Select } from '@/ui/kit';
import { useTree } from './data';
import { allFolders, buildTree, cleanFolder, folderTrail } from './tree';

const NEW = '/new';

/** A folder that exists, or the name of a new one. */
export function FolderField({
  id,
  value,
  onChange,
  without,
}: {
  id: string;
  value: string;
  onChange: (folder: string) => void;
  /** A folder that moves cannot go into itself. */
  without?: string;
}) {
  const t = useT();
  const { data: items } = useTree();
  const folders = useMemo(() => allFolders(buildTree(items ?? [])).map((f) => f.path), [items]);
  const known = folders.find((f) => f.toLowerCase() === value.toLowerCase());
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const own = value && known === undefined ? value : null;
  const inside = (f: string) => without && `${f.toLowerCase()}/`.startsWith(`${without.toLowerCase()}/`);
  return (
    <div className="grid gap-2">
      <Select
        id={id}
        value={adding ? NEW : (known ?? value)}
        onChange={(e) => {
          const chosen = e.target.value;
          setAdding(chosen === NEW);
          onChange(chosen === NEW ? cleanFolder(name) : chosen);
        }}
      >
        <option value="">{t('No folder', 'Sans dossier')}</option>
        {own && !adding && <option value={own}>{folderTrail(own)}</option>}
        {folders
          .filter((f) => !inside(f))
          .map((f) => (
            <option key={f} value={f}>
              {folderTrail(f)}
            </option>
          ))}
        <option value={NEW}>{t('New folder…', 'Nouveau dossier…')}</option>
      </Select>
      {adding && (
        <Input
          autoFocus
          aria-label={t('Name of the new folder', 'Nom du nouveau dossier')}
          placeholder={t('Name of the new folder', 'Nom du nouveau dossier')}
          maxLength={100}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            onChange(cleanFolder(e.target.value));
          }}
        />
      )}
    </div>
  );
}
