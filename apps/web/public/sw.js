// Runs when OpenCall is closed. A push carries nothing about the caller: this asks our own server who is calling.
const french = new URL(self.location.href).searchParams.get('lang') === 'fr';
const t = (en, fr) => (french ? fr : en);
/** A phone makes one sound for each notification: repeated, it rings. */
const EVERY_MS = 4000;
/** Browsers stop us soon after. */
const LONGEST_MS = 28_000;
const TAG = 'call';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('push', (event) => event.waitUntil(ring()));
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(open());
});

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const windows = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });

async function ringing() {
  const answer = await fetch('/api/calls/live').catch(() => null);
  return answer?.ok ? (await answer.json()).ringing[0] : undefined;
}
async function silence() {
  for (const note of await self.registration.getNotifications({ tag: TAG })) note.close();
}

async function ring() {
  const end = Date.now() + LONGEST_MS;
  let rung = false;
  while (Date.now() < end) {
    const call = await ringing();
    if (!call && rung) return silence();
    // Every push has to show something, or the browser takes the permission back.
    await show(call);
    // The page that somebody looks at rings by itself.
    if ((await windows()).some((w) => w.visibilityState === 'visible')) return silence();
    if (!call) return;
    rung = true;
    await wait(EVERY_MS);
  }
  // Still ringing, and we must stop: what stays on the screen has to be true later too.
  const call = await ringing();
  await (call ? show(call, true) : silence());
}

/** `over`: said once, quietly, and in the past. */
function show(call, over = false) {
  const who =
    call?.contact?.name ??
    (call?.remote === 'anonymous' ? t('Withheld number', 'Numéro masqué') : call?.remote);
  return self.registration.showNotification(
    !who
      ? t('Somebody called', 'Quelqu’un a appelé')
      : over
        ? t(`${who} called`, `${who} a appelé`)
        : t(`${who} is calling`, `${who} appelle`),
    {
      body: call
        ? [call.contact?.company, call.number?.label].filter(Boolean).join(' · ')
        : t('Open OpenCall to see who.', 'Ouvrez OpenCall pour voir qui.'),
      tag: TAG,
      renotify: !over,
      silent: over,
      requireInteraction: !!call && !over,
      icon: '/icon-192.png',
      vibrate: over ? undefined : [500, 250, 500],
    },
  );
}

async function open() {
  const [page] = await windows();
  if (page) return page.focus();
  return self.clients.openWindow('/inbox');
}
