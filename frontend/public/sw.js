const CACHE_NAME = 'squadlogic-pwa-v4';
const APP_SHELL = [
  '/trailhead',
  '/schedule',
  '/race-day/lap-tapper',
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
];

const TEAM_TRAILHEAD_ROUTE = /^\/teams\/[^/]+\/trailhead(?:\/|$)/;
const TEAM_LAP_TAPPER_ROUTE = /^\/teams\/[^/]+\/race-day\/lap-tapper(?:\/|$)/;
const TEAM_TRAILHEAD_SHELL_KEY = '/__shell__/teams-trailhead';
const TEAM_LAP_TAPPER_SHELL_KEY = '/__shell__/teams-lap-tapper';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(APP_SHELL.map((url) => cache.add(url))),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API responses or medical payloads in CacheStorage
  if (url.pathname.startsWith('/api/')) return;

  // Cache-first for immutable Next.js static assets and PWA icons
  if (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icons/')
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }

  // Network-first with cache fallback for manifest
  if (url.pathname === '/manifest.json') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(() => caches.match(request)),
    );
    return;
  }

  // Network-first with offline cache fallback for pages, including
  // team-scoped /teams/*/trailhead and /teams/*/race-day/lap-tapper shells.
  if (request.mode === 'navigate') {
    const isTeamTrailhead = TEAM_TRAILHEAD_ROUTE.test(url.pathname);
    const isTeamLapTapper = TEAM_LAP_TAPPER_ROUTE.test(url.pathname);
    const isLegacyLapTapper = url.pathname.startsWith('/race-day/lap-tapper');

    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            const shellCopy = isTeamTrailhead || isTeamLapTapper ? res.clone() : null;
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(request, copy);
              if (shellCopy && isTeamTrailhead) {
                cache.put(TEAM_TRAILHEAD_SHELL_KEY, shellCopy);
              } else if (shellCopy && isTeamLapTapper) {
                cache.put(TEAM_LAP_TAPPER_SHELL_KEY, shellCopy);
              }
            });
          }
          return res;
        })
        .catch(() =>
          caches
            .match(request)
            .then((m) => m || caches.match(request, { ignoreSearch: true }))
            .then((m) => {
              if (m) return m;
              if (isTeamLapTapper) {
                return caches
                  .match(TEAM_LAP_TAPPER_SHELL_KEY)
                  .then((shell) => shell || caches.match('/race-day/lap-tapper'))
                  .then((shell) => shell || caches.match('/trailhead'));
              }
              if (isLegacyLapTapper) {
                return caches
                  .match('/race-day/lap-tapper')
                  .then((shell) => shell || caches.match(TEAM_LAP_TAPPER_SHELL_KEY))
                  .then((shell) => shell || caches.match('/trailhead'));
              }
              if (isTeamTrailhead) {
                return caches
                  .match(TEAM_TRAILHEAD_SHELL_KEY)
                  .then((shell) => shell || caches.match('/trailhead'));
              }
              return caches.match('/trailhead');
            }),
        ),
    );
  }
});
