'use client';
import type { KbTreeItem } from '@opencall/contracts';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { useDesk } from '@/lib/media';
import { useCan } from '@/lib/queries';
import { Failure, Skeleton } from '@/ui/kit';
import { Dialogs } from './actions';
import { Bin } from './bin';
import { at, useTree, type View } from './data';
import { EditPage, NewPage } from './editor';
import { Finder } from './finder';
import { FirstPages, Home } from './home';
import { ImportPages } from './import';
import { Questions } from './questions';
import { Reading } from './reading';
import { Versions } from './versions';

export default function KnowledgePage() {
  return (
    <Suspense>
      <Knowledge />
    </Suspense>
  );
}

/** Folders on the left, and one thing at a time beside them. On a small screen, one or the other. */
function Knowledge() {
  const router = useRouter();
  const params = useSearchParams();
  const desk = useDesk();
  const { data: items, isPending, refetch } = useTree();
  const page = params.get('page');
  const view = params.get('view') as View | null;
  if (isPending) return <Skeleton rows={8} />;
  if (!items) return <Failure onRetry={refetch} />;
  const alone = !page && !view;
  if (!items.length && alone) return <FirstPages />;
  return (
    <div className="grid h-full grid-rows-[minmax(0,1fr)] lg:grid-cols-[264px_minmax(0,1fr)] xl:grid-cols-[304px_minmax(0,1fr)]">
      {(desk || alone) && <Finder items={items} current={page} />}
      {(desk || !alone) && <Subject items={items} page={page} view={view} />}
      <Dialogs
        onDeleted={(gone) => {
          if (items.some((p) => p.id === page && gone(p))) router.replace(at.home, { scroll: false });
        }}
      />
    </div>
  );
}

function Subject({ items, page, view }: { items: KbTreeItem[]; page: string | null; view: View | null }) {
  const params = useSearchParams();
  const writes = useCan('supervisor');
  if (page) {
    if (view === 'edit' && writes) return <EditPage key={page} id={page} items={items} />;
    if (view === 'versions') return <Versions key={page} id={page} />;
    return <Reading id={page} items={items} />;
  }
  if (writes) {
    if (view === 'new')
      return (
        <NewPage
          key={params.toString()}
          folder={params.get('folder') ?? ''}
          gapId={params.get('gap')}
          items={items}
        />
      );
    if (view === 'import') return <ImportPages items={items} from={params.get('from')} />;
    if (view === 'bin') return <Bin />;
    if (view === 'questions') return <Questions items={items} />;
  }
  return <Home items={items} />;
}
