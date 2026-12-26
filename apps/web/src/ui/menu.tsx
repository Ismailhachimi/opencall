'use client';
import { Ellipsis, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { moveInGroup, Tooltip } from './kit';

export interface MenuAction {
  label: string;
  icon: LucideIcon;
  danger?: boolean;
  /** An address, or something to do. */
  href?: string;
  download?: boolean;
  onSelect?: () => void;
}

/** The actions that are too rare to have their own button. Drawn above everything, so that a list never cuts it. */
export function ActionsMenu({
  label,
  items,
  children,
  className = '',
  tabIndex,
}: {
  label: string;
  items: (MenuAction | false)[];
  children?: ReactNode;
  className?: string;
  tabIndex?: number;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const close = (focus = true) => {
    setOpen(false);
    if (focus) button.current?.focus();
  };
  useEffect(() => {
    const own = menu.current;
    const from = button.current?.getBoundingClientRect();
    if (!open || !own || !from) return;
    own.style.left = `${Math.max(8, Math.min(from.right - own.offsetWidth, window.innerWidth - own.offsetWidth - 8))}px`;
    const below = from.bottom + 4;
    own.style.top = `${below + own.offsetHeight > window.innerHeight ? Math.max(8, from.top - own.offsetHeight - 4) : below}px`;
    own.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    const outside = (e: Event) => {
      const target = e.target as Node;
      if (!own.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    window.addEventListener('scroll', outside, true);
    window.addEventListener('resize', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      window.removeEventListener('scroll', outside, true);
      window.removeEventListener('resize', outside);
    };
  }, [open]);
  const shown = items.filter((item) => !!item);
  if (!shown.length) return null;
  const look = (item: MenuAction) =>
    `flex h-9 w-full items-center gap-2.5 px-3 text-left max-lg:h-11 hover:bg-well ${item.danger ? 'text-stop' : ''}`;
  return (
    <>
      <Tooltip label={label}>
        <button
          ref={button}
          type="button"
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={open}
          tabIndex={tabIndex}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setOpen(!open);
          }}
          className={`grid size-8 shrink-0 place-items-center rounded-md hover:bg-well max-lg:size-11 ${className}`}
        >
          {children ?? <Ellipsis size={16} />}
        </button>
      </Tooltip>
      {open &&
        createPortal(
          <div
            ref={menu}
            role="menu"
            tabIndex={-1}
            aria-label={label}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape' || e.key === 'Tab') {
                e.preventDefault();
                close();
              } else moveInGroup(e, '[role=menuitem]');
            }}
            className="focus-inset fixed left-0 top-0 z-40 min-w-52 rounded-md border border-field bg-paper py-1 text-ink"
          >
            {shown.map((item) => {
              const inside = (
                <>
                  <item.icon size={16} /> {item.label}
                </>
              );
              const act = () => {
                close(!item.href);
                item.onSelect?.();
              };
              if (!item.href)
                return (
                  <button key={item.label} type="button" role="menuitem" onClick={act} className={look(item)}>
                    {inside}
                  </button>
                );
              return item.download ? (
                <a
                  key={item.label}
                  role="menuitem"
                  href={item.href}
                  download
                  onClick={act}
                  className={look(item)}
                >
                  {inside}
                </a>
              ) : (
                <Link key={item.label} role="menuitem" href={item.href} onClick={act} className={look(item)}>
                  {inside}
                </Link>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
}
