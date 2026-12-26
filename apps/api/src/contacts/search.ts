import { type Db, schema } from '@opencall/db';
import { and, eq, inArray, or, type SQL, sql } from 'drizzle-orm';

const { contacts, contactPhones } = schema;
const words = (text: string) => text.split(/[\s-]+/).filter(Boolean);
const escaped = (word: string) => `%${word.replace(/[\\%_]/g, '\\$&')}%`;

/**
 * The contacts somebody means: every word they typed is there, in any order, without a care for accents or capitals.
 * People type local numbers: 06 12 34 finds +33612 34 without its leading zero. Undefined: nothing to look for.
 */
export function namedOrNumbered(db: Db, workspaceId: string, typed: string): SQL | undefined {
  const text = typed.trim().slice(0, 80);
  const has = (digits: string) =>
    inArray(
      contacts.id,
      db
        .select({ id: contactPhones.contactId })
        .from(contactPhones)
        .where(
          and(eq(contactPhones.workspaceId, workspaceId), sql`${contactPhones.e164} like ${`%${digits}%`}`),
        ),
    );
  const digitsOf = (part: string) => part.replace(/\D/g, '').replace(/^0+/, '');
  const known = sql`public.unaccent(lower(${contacts.firstName} || ' ' || ${contacts.lastName} || ' ' || ${contacts.company} || ' ' || ${contacts.email}))`;
  // In a subquery, what was typed is prepared once and not for each contact.
  const says = (list: string[]) =>
    sql`${known} like all (array[${sql.join(
      list.map((word) => sql`(select public.unaccent(lower(${escaped(word)}::text)))`),
      sql`, `,
    )}])`;
  const isNumber = (part: string) => /^[\d\s().+/-]+$/.test(part) && digitsOf(part).length >= 3;
  const [numbers, names] = [words(text).filter(isNumber), words(text).filter((w) => !isNumber(w))];
  if (!numbers.length && !names.length) return undefined;
  if (isNumber(text) && /\s/.test(text)) return has(digitsOf(text));
  return and(
    names.length ? says(names) : undefined,
    ...numbers.map((part) => or(says([part]), has(digitsOf(part)))),
  );
}
