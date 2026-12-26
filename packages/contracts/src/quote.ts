const FRENCH =
  /(?<![\p{L}])(?:le|la|les|des|une|est|vous|nous|pour|dans|avec|sur|qui|que|pas|du|au)(?![\p{L}])/giu;
const ENGLISH =
  /(?<![\p{L}])(?:the|and|is|are|you|we|for|in|with|on|that|not|of|to|our|your|it)(?![\p{L}])/giu;
/** Null when the text is too short to tell. */
export function languageOf(text: string): 'fr' | 'en' | null {
  const [fr, en] = [FRENCH, ENGLISH].map((words) => text.match(words)?.length ?? 0) as [number, number];
  if (fr === en) return null;
  return fr > en ? 'fr' : 'en';
}

/** What a comparison ignores: Markdown signs, kinds of quotes and spaces, capitals. */
const plain = (text: string) =>
  text
    .normalize('NFKC')
    .replace(/[*_`#|>\\"“”«»„]/g, ' ')
    .replace(/[‘’‛]/g, "'")
    .replace(/[‐‑‒–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/**
 * Whether a page really holds this quote. "9 €" is not in "99 €", and a scrap such as "de la" proves nothing.
 */
export function holdsQuote(page: string, quote: string): boolean {
  const words = plain(quote).replace(/^['. ]+|['. ]+$/g, '');
  if (words.length < 12 && !/\d/.test(words)) return false;
  const text = plain(page);
  const letter = /[\p{L}\p{N}]/u;
  for (let at = text.indexOf(words); at >= 0; at = text.indexOf(words, at + 1)) {
    const cut = (inside: string | undefined, outside: string | undefined) =>
      !!inside && !!outside && letter.test(inside) && letter.test(outside);
    if (!cut(words[0], text[at - 1]) && !cut(words.at(-1), text[at + words.length])) return true;
  }
  return false;
}
