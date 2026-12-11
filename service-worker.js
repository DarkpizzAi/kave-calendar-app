/* Kave Compass service worker.

   Caches the static shell so the app installs and opens offline. Data
   (api.github.com) always hits the network. Bump VERSION on every deploy so
   the old cache is cleared and the "new version" banner fires.

   On the local dev server this file is a kill switch instead: it wipes every
   cache and unregisters itself. boot.js also refuses to register on
   localhost, but that guard is unreachable once an old worker is serving a
   stale boot.js - the browser always re-fetches THIS file from the network,
   so the teardown has to live here to be able to break out of a stale shell.
*/

const VERSION = "v2.23";
const CACHE = `kave-compass-${VERSION}`;

/* The phone's ticket files (CACHE_NAME in js/tickets.js). Not versioned: a
   VERSION bump must never delete tickets the phone cannot re-download
   without signal, so the cleanups below leave it alone. */
const TICKET_CACHE = "compass-tickets";

const IS_LOCAL_DEV = ["localhost", "127.0.0.1"].includes(self.location.hostname);

if (IS_LOCAL_DEV) {
  self.addEventListener("install", () => self.skipWaiting());
  self.addEventListener("activate", (e) => {
    e.waitUntil(
      caches.keys()
        .then((keys) => Promise.all(keys.filter((k) => k !== TICKET_CACHE).map((k) => caches.delete(k))))
        .then(() => self.registration.unregister())
        .then(() => self.clients.matchAll({ type: "window" }))
        .then((cs) => cs.forEach((c) => c.navigate(c.url)))
    );
  });
} else {

/* EVERY module file has to be listed. A module missing here is a module the
   app cannot load offline, and nothing says so until someone opens Compass
   with no signal. Adding a file under js/ means adding it here in the same
   change. */
const SHELL = [
  "./",
  "index.html",
  "m3/kave-m3-tokens.css",
  "m3/kave-m3.css",
  "m3/kave-m3.js",
  "styles.css",
  "manifest.json",
  "github.js",
  "js/util.js",
  "js/dates.js",
  "js/money.js",
  "js/merge.js",
  "js/local.js",
  "js/model.js",
  "js/holidays.js",
  "js/icons.js",
  "js/guess-category.js",
  "js/haptics.js",
  "js/filter.js",
  "js/views.js",
  "js/data.js",
  "js/cal-model.js",
  "js/scale.js",
  "js/places.js",
  "js/catalogue-sync.js",
  "js/long-weekends.js",
  "js/insights-data.js",
  "js/cleanup.js",
  "js/prefs.js",
  "js/event-form.js",
  "js/tickets.js",
  "js/ticket-view.js",
  "js/view-event.js",
  "js/chrome-icons.js",
  "js/calendar.js",
  "js/view-insights.js",
  "js/trip-model.js",
  "js/trip-actions.js",
  "js/view-trip.js",
  "js/view-roadmap.js",
  "js/pickers.js",
  "js/search.js",
  "js/sheet.js",
  "js/sheet-swipe.js",
  "js/top-bar.js",
  "js/store.js",
  "js/theme.js",
  "js/sync.js",
  "js/updates.js",
  "js/gate.js",
  "js/render.js",
  "js/wire.js",
  "js/boot.js",
  "icon-192.png",
  "icon-512.png",
  "icon-512-maskable.png",
  "icon-512-monochrome.png",
  "apple-touch-icon.png",
  "favicon.svg",
  "favicon-32.png",
];

const FONT_HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com"];

/* how long an open waits for the network before the stored shell opens */
const NAV_MS = 3000;

self.addEventListener("message", (e) => {
  const d = e.data || {};
  if (d.type === "version" && e.ports && e.ports[0]) {
    e.ports[0].postMessage({ version: VERSION });
  }
  if (d.type === "skipWaiting") self.skipWaiting();
});

/* Precache with cache: "reload" on every request. c.addAll() goes through the
   browser's HTTP cache, and Pages serves the shell with a 10 minute max-age,
   so a VERSION bump right after a deploy can fill the brand new cache with
   the files it was meant to replace. That really happened to Spoon on its v6
   deploy: index.html and app.js came through fresh, styles.css did not. */
self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.all(
        SHELL.map((u) => fetch(new Request(u, { cache: "reload" }))
          .then((res) => {
            if (!res || !res.ok) throw new Error(`precache ${u}: ${res && res.status}`);
            return c.put(u, res);
          }))
      ))
      .then(() => self.skipWaiting())
  );
});

/* Claim BEFORE deleting old caches, not after. The outgoing worker keeps
   handling fetches until this one claims its clients, and its
   stale-while-revalidate does caches.open(<its own CACHE>), which recreates
   the cache just deleted. Spoon watched kave-food-v7 come back from the dead
   moments after activate cleaned it up. */
/* Only Compass's own old shells: Cache Storage is shared with the food app and
   the hub on this origin, so deleting "everything else" would wipe theirs. */
self.addEventListener("activate", (e) => {
  e.waitUntil(
    self.clients.claim()
      .then(() => caches.keys())
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("kave-compass-") && k !== CACHE && k !== TICKET_CACHE).map((k) => caches.delete(k))))
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // GitHub API and any other host: straight to the network, never cached.
  // Deliberate: a cached API response would be a cached Authorization result.
  if (url.origin !== self.location.origin && !FONT_HOSTS.includes(url.hostname)) return;

  // navigation: network first so a new shell always wins, cache as the
  // offline fallback. Cache-only here strands the browser on an old
  // index.html that no amount of reloading can replace.
  //
  // With a time limit (08/12/2026): on a plane's Wi-Fi the phone is "online"
  // but nothing answers, and a network-first open with no limit sat on a
  // blank screen. Past NAV_MS the stored shell opens; the network answer, if
  // it ever comes, still refreshes the cache for the next open.
  if (req.mode === "navigate") {
    const cached = () => caches.match(req).then((c) => c || caches.match("index.html"));
    const net = fetch(req).then((res) => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put("index.html", copy));
      }
      return res;
    });
    e.waitUntil(net.catch(() => {}));
    e.respondWith(new Promise((resolve) => {
      let done = false;
      const fallback = () => cached().then((c) => { if (c && !done) { done = true; resolve(c); } return c; });
      const timer = setTimeout(fallback, NAV_MS);
      net.then((res) => { if (!done) { done = true; clearTimeout(timer); resolve(res); } })
        .catch(() => { clearTimeout(timer); fallback().then((c) => { if (!c && !done) { done = true; resolve(Response.error()); } }); });
    }));
    return;
  }

  // shell assets + fonts: stale-while-revalidate
  e.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      }).catch(() => hit);
      return hit || net;
    })
  );
});

}
