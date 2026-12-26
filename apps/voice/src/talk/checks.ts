import type { RequestNote } from '@opencall/contracts';

/**
 * What a model writes is checked before anybody hears it. This cannot prove that a sentence is true. It stops what
 * would commit the company: a price, a date or a promise that no page holds. When in doubt, it refuses: the caller
 * then hears that we do not know, which is never a lie.
 */
const fold = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘]/g, "'").toLowerCase();

const MOMENTS: [string, RegExp][] = [
  ['monday', /\b(lundi|monday)s?\b/],
  ['tuesday', /\b(mardi|tuesday)s?\b/],
  ['wednesday', /\b(mercredi|wednesday)s?\b/],
  ['thursday', /\b(jeudi|thursday)s?\b/],
  ['friday', /\b(vendredi|friday)s?\b/],
  ['saturday', /\b(samedi|saturday)s?\b/],
  ['sunday', /\b(dimanche|sunday)s?\b/],
  ['january', /\b(janvier|january)\b/],
  ['february', /\b(fevrier|february)\b/],
  ['march', /\b(mars|march)\b/],
  ['april', /\b(avril|april)\b/],
  ['may', /\b(mai|in may|of may)\b/],
  ['june', /\b(juin|june)\b/],
  ['july', /\b(juillet|july)\b/],
  ['august', /\b(aout|august)\b/],
  ['september', /\b(septembre|september)\b/],
  ['october', /\b(octobre|october)\b/],
  ['november', /\b(novembre|november)\b/],
  ['december', /\b(decembre|december)\b/],
  ['today', /\b(aujourd'hui|today)\b/],
  ['tonight', /\b(ce soir|tonight)\b/],
  ['tomorrow', /\b(demain|tomorrow)\b/],
  ['noon', /\b(midi|noon)\b/],
];
const momentsOf = (text: string) => MOMENTS.filter(([, words]) => words.test(text)).map(([name]) => name);
const numbersOf = (text: string): string[] => text.match(/\d+/g) ?? [];
/** Said in full, a figure escapes `numbersOf`. */
const NUMBER_WORDS =
  /\b(zero|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingt|trente|quarante|cinquante|soixante|cent|mille|two|three|four|five|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)\b/g;

const PRICE =
  /€|\$|£|\b(euros?|dollars?|pounds?|centimes?|gratuit\w*|offerte?s?|free of charge|for free|sans frais|remise|reduction|discount)\b/;
/** Not a promise: the opposite of one. */
const DENIED =
  /\b(rien n'est|ce n'est|n'est|ne sont|nothing is|it is not|it's not|isn't|not)( (pas|encore|yet))*( confirmee?s?| reservee?s?| confirmed| booked)/g;
const PROMISE = [
  /\b(confirmee?s?|garantie?s?|promis|promets|promettons|reservee?s?|remboursee?s?|remboursons|remboursera|accordee?s?|valide[e]?s?)\b/,
  /\b(nous|on|un technicien|une? \w+|quelqu'un) (vien(t|dra|drons)|pass(e|era|erons)|arriv(e|era|erons)|livr(e|era|erons|ons)|ser(a|ons) (la|chez))\b/,
  /\b(confirmed|guaranteed?s?|promised?s?|booked|refund(ed)?|approved)\b/,
  /\b(we|someone|a technician) (will|'ll|shall) (come|be there|arrive|deliver|visit)\b/,
];
const CALLBACK = /\b(rappel\w+|call(s|ing)? you( back)?|call back)\b/;
const NEGATION = /\b(ne|n'\w+|pas|aucune?|jamais|sans|sauf|not|no|never|without|except|\w+n't)\b/;

const promises = (text: string) => PROMISE.some((p) => p.test(text));

/** May this be said without any page behind it? `heard`: everything the caller said. */
export function maySay(sentence: string, heard: string): boolean {
  const text = fold(sentence).replace(DENIED, '');
  const known = fold(heard);
  if (PRICE.test(text) || promises(text)) return false;
  const digits = known.replace(/\D/g, '');
  if (numbersOf(text).some((n) => !digits.includes(n))) return false;
  const moments = momentsOf(text);
  // "We will call you back on Thursday" commits us, even if Thursday came from the caller.
  if (moments.length && CALLBACK.test(text)) return false;
  const theirs = momentsOf(known);
  return moments.every((m) => theirs.includes(m));
}

/** May this be said, with this quote of a page behind it? The quote itself is checked with `holdsQuote`. */
export function followsQuote(sentence: string, quote: string): boolean {
  const [text, proof] = [fold(sentence), fold(quote)];
  const known = numbersOf(proof);
  if (numbersOf(text).some((n) => !known.includes(n))) return false;
  if (PRICE.test(text) && (!PRICE.test(proof) || !sameNumberWords(text, proof))) return false;
  if (promises(text) && !promises(proof)) return false;
  const moments = momentsOf(proof);
  if (momentsOf(text).some((m) => !moments.includes(m))) return false;
  return NEGATION.test(text) === NEGATION.test(proof);
}
const sameNumberWords = (text: string, proof: string) =>
  (text.match(NUMBER_WORDS) ?? []).every((w) => proof.includes(w));

/** Keeps in a request only what the caller really said. */
export function onlyHeard(note: RequestNote, heard: string, firstWords: string): RequestNote {
  const known = fold(heard);
  const digits = known.replace(/\D/g, '');
  const moments = momentsOf(known);
  const said = (text: string) =>
    numbersOf(text).every((n) => digits.includes(n)) &&
    momentsOf(fold(text)).every((m) => moments.includes(m));
  const words = (text: string, length: number) =>
    fold(text)
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length >= length);
  const kept = (text: string | null | undefined, length = 2) =>
    text && said(text) && words(text, length).some((w) => known.includes(w)) ? text : undefined;
  const phone = note.phone?.replace(/\D/g, '');
  // A long number is often written down in words. We read it back anyway.
  const spelled = (known.match(NUMBER_WORDS) ?? []).length >= 4;
  return {
    want: (!promises(fold(note.want)) && kept(note.want, 4)) || firstWords.slice(0, 200),
    name: kept(note.name),
    when: kept(note.when, 3),
    phone: phone && phone.length >= 6 && (digits.includes(phone) || spelled) ? note.phone : undefined,
    address: kept(note.address),
  };
}

const DANGER =
  /\b(odeur|sens|sent|fuite|leak|smell\w*)\b.{0,25}\b(gaz|gas)\b|\bgas leak\b|\bincendie\b|\b(en|au) feu\b|\bon fire\b|\bfumee\b|\bsmoke\b|\bmonoxyde\b|\bmonoxide\b|\bblesse\w*|\b(is|are|badly) (hurt|injured)\b|\binjured\b|\binconscient\w*|\bunconscious\b|\brespire (plus|pas|mal)\b|\bnot breathing\b|\belectrocut\w*|\bexplos\w+/;
export const soundsDangerous = (text: string) => DANGER.test(fold(text));

const YES =
  /\b(oui|ouais|c'est (ca|juste|bon|exact|parfait|correct)|exact\w*|parfait|tout a fait|d'accord|absolument|ok|okay|yes|yeah|yep|that's (right|it|correct|fine)|correct|perfect)\b/;
const BUT = /\b(non|mais|pas|plutot|sauf|attendez|no|not|but|except|rather|actually|wait)\b/;
/** A plain yes. Anything more is for the model to read. */
export const agrees = (text: string) => {
  const words = fold(text);
  return YES.test(words) && !BUT.test(words) && words.split(/\s+/).length <= 8;
};

/** The person has stopped, but not finished: they are looking for a word, or saying a number bit by bit. */
export const unfinished = (text: string) =>
  /(^|\s)(et|ou|mais|donc|euh|heu|alors|je|le|la|les|de|du|des|un|une|mon|ma|mes|pour|que|qui|avec|a|au|c'est|and|or|but|so|um|uh|the|an|my|for|with|to|of|it's|\d+)[\s.,…]*$/.test(
    fold(text),
  );
