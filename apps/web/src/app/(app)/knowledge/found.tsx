/** Text of a search result. The server puts the words it found between \u0001 and \u0002. */
export function Found({ text }: { text: string }) {
  return text.split('\u0001').map((part, i) => {
    if (i === 0) return part;
    const [word, rest] = part.split('\u0002');
    return (
      <span key={i}>
        <mark className="bg-select px-0.5 font-semibold text-ink">{word}</mark>
        {rest}
      </span>
    );
  });
}
