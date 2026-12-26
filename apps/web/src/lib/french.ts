/** Thin, and never at the end of a line. The colon takes a full one. */
const THIN = '\u202f';
const FULL = '\u00a0';

/** The spaces that French needs around its punctuation, so that nobody has to type them in the code. */
export const french = (text: string) =>
  text
    .replace(/[ \u00a0]+([;?!%»])/g, `${THIN}$1`)
    .replace(/[ \u00a0]+:/g, `${FULL}:`)
    .replace(/«[ \u00a0]+/g, `«${THIN}`);
