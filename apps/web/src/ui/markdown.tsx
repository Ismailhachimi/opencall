import { lexer, type Token, type Tokens } from 'marked';
import Link from 'next/link';
import { Fragment, type ReactNode } from 'react';

/** Where a link between two pages leads. Null: that page does not exist. */
export type Resolve = (href: string) => string | null;

/**
 * Markdown as React elements, never as HTML: a tag written in a page shows as text, and a link opens the web or
 * another page, never a script. Pictures are links, so that reading a page tells nobody that it was read.
 */
export function Markdown({ text, resolve = () => null }: { text: string; resolve?: Resolve }) {
  let tokens: Token[];
  try {
    tokens = lexer(text);
  } catch {
    return <p className="whitespace-pre-wrap break-words">{text}</p>;
  }
  return <div className="markdown">{blocks(tokens, resolve, 0)}</div>;
}

const DEEPEST = 12;
const blocks = (tokens: Token[] = [], resolve: Resolve, depth: number): ReactNode =>
  tokens.map((token, i) => <Fragment key={i}>{one(token as Tokens.Generic, resolve, depth + 1)}</Fragment>);

function one(token: Tokens.Generic, resolve: Resolve, depth: number): ReactNode {
  if (depth > DEEPEST) return token.raw;
  const inside = () => blocks(token.tokens, resolve, depth);
  switch (token.type) {
    case 'space':
    case 'def':
    // Drawn with its item.
    case 'checkbox':
      return null;
    case 'heading': {
      // The title of the page is the only h1.
      const Heading = token.depth <= 2 ? 'h2' : token.depth === 3 ? 'h3' : 'h4';
      return <Heading>{inside()}</Heading>;
    }
    case 'paragraph':
      return <p>{inside()}</p>;
    case 'text':
      return token.tokens ? inside() : plain(token.text);
    case 'strong':
      return <strong>{inside()}</strong>;
    case 'em':
      return <em>{inside()}</em>;
    case 'del':
      return <del>{inside()}</del>;
    case 'codespan':
      return <code>{token.text}</code>;
    case 'code':
      return (
        <pre>
          <code>{token.text}</code>
        </pre>
      );
    case 'br':
      return <br />;
    case 'hr':
      return <hr />;
    case 'blockquote':
      return <blockquote>{inside()}</blockquote>;
    case 'list': {
      const { ordered, start, items } = token as Tokens.List;
      const List = ordered ? 'ol' : 'ul';
      return (
        <List start={ordered && start !== 1 ? Number(start) : undefined}>
          {items.map((item, i) => (
            <li key={i} className={item.task ? 'task' : undefined}>
              {item.task && <input type="checkbox" checked={!!item.checked} disabled readOnly />}
              {blocks(item.tokens, resolve, depth)}
            </li>
          ))}
        </List>
      );
    }
    case 'table': {
      const { header, rows } = token as Tokens.Table;
      const cell = (c: Tokens.TableCell) => blocks(c.tokens, resolve, depth);
      const align = (c: Tokens.TableCell) => ({ textAlign: c.align ?? undefined });
      return (
        <div className="overflow-x-auto">
          <table>
            <thead>
              <tr>
                {header.map((c, i) => (
                  <th key={i} scope="col" style={align(c)}>
                    {cell(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i}>
                  {row.map((c, j) => (
                    <td key={j} style={align(c)}>
                      {cell(c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    case 'link':
    case 'image': {
      const label = token.type === 'image' ? plain(token.text) || token.href : inside();
      const href = safeAddress(token.href);
      if (href) {
        return (
          <a href={href} target="_blank" rel="noopener noreferrer" className="link">
            {label}
          </a>
        );
      }
      const page = resolve(token.href);
      return page ? (
        <Link href={page} className="link">
          {label}
        </Link>
      ) : (
        label
      );
    }
    case 'html':
      // Converted documents often leave this one inside tables.
      return /^<br\s*\/?>$/i.test(token.raw.trim()) ? <br /> : token.raw;
    default:
      return token.tokens ? inside() : plain(token.text ?? token.raw);
  }
}

/** The address when it leads to the web or to a mail, else null: scripts, files and data are refused. */
export function safeAddress(href: string): string | null {
  try {
    const { protocol } = new URL(href);
    return ['http:', 'https:', 'mailto:'].includes(protocol) ? href : null;
  } catch {
    return null;
  }
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  '#39': "'",
  nbsp: '\u00a0',
};
const plain = (text: string) =>
  text.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name: string) => ENTITIES[name]!);
