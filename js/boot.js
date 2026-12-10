/* Compass: entry point.

   Loaded as <script type="module">, which is deferred, so the DOM is parsed
   by the time this runs. Do not add anything here that depends on running
   before parse - that is what the inline #theme-preload script in index.html
   is for, and it is inline precisely because a deferred module is too late to
   prevent a flash of the wrong palette. */
"use strict";

import { sizeClass } from "../m3/kave-m3.js";
import { initTheme } from "./theme.js";
import { render, isCalendar, isYear, dataSync, actions, currentView } from "./render.js";
import { wire, showBanner, initStatusUi } from "./wire.js";
import { appData } from "./data.js";
import { store } from "./store.js";
import { initCalendar, closeMenus } from "./calendar.js";
import { initSheet, back, sheetOpen, refreshSheet, setDayAdd } from "./sheet.js";
import { initEvent, newEventForm } from "./view-event.js";
import { initTrip, newTripDialog } from "./view-trip.js";
import { initInsights, syncCleanup } from "./view-insights.js";
import { syncCatalogue, loadCatalogueLocal } from "./catalogue-sync.js";
import { initTicketView } from "./ticket-view.js";
import { keepTickets } from "./tickets.js";
import { github } from "../github.js";
import { initSearch } from "./search.js";
import { watchRegistration, watchTakeover } from "./updates.js";

initTheme();
/* the kit's layout rules key off <html data-size>, so it follows the window */
const stampSize = () => { document.documentElement.dataset.size = sizeClass(innerWidth); };
stampSize();
addEventListener("resize", stampSize);
wire();

loadCatalogueLocal(); // the flags and added emoji from the last good sync, before the first render
const data = await appData();
data.subscribe(render);

/* Sync on open and whenever the app comes back into view. The status goes
   to Settings only; the Calendar never shows it. */
/* opts.manual: the person asked (pull, Sync now, Retry); opts.bar: Sync now's
   progress bar. Anything else is background. A background sync does not start
   offline: the app opens, shows what is stored, and asks for nothing until a
   pull (final rule of the offline start). */
async function syncNow(opts) {
  const manual = !!(opts && opts.manual === true), bar = !!(opts && opts.bar === true);
  if (!store.state.settings.token) return;
  if (!manual && navigator.onLine === false) return;
  dataSync.state = "working"; dataSync.message = "Syncing...";
  const r = await data.sync([...new Set([...data.syncYears(), String(new Date().getFullYear()), String(new Date().getFullYear() + 1)])], { manual, bar });
  const kind = r.error && r.error.gh;
  Object.assign(dataSync, r.ok ? { state: "ok", message: "Synced" }
    : { state: kind === "offline" ? "offline" : "failed",
        message: kind === "offline" ? "Offline. Your edits are kept and sent when you are back online."
          : kind === "unauthorized" ? "Sync failed: the token was rejected. Check it in Settings."
          : kind === "rateLimited" ? "Sync failed: rate limited by GitHub. It retries on its own."
          : "Sync failed: " + ((r.error && r.error.message) || "unknown error") }, { at: Date.now() });
  render();
  /* the clean-up queue, the log and the answer outbox ride on every sync */
  /* every future ticket on the phone: only after a good sync, so a failed one
     can never look like "no future events" and empty the cache */
  if (r.ok) keepTickets(data.events(), github, data.loadedYears()).catch(() => { /* offline or no cache: next sync */ });
  if (!(r.error && r.error.gh === "offline")) syncCleanup().catch(() => { /* the cache and the outbox stay as they are */ });
  /* the hub's places and added emoji: re-render once they are in, so a new flag or icon shows at once */
  if (!(r.error && r.error.gh === "offline")) syncCatalogue().then(() => render(), () => { /* the stored copy stays */ });
}

actions.sync = syncNow;
actions.add = () => newEventForm();
initSheet();
initEvent({ data, refresh: refreshSheet });
initTrip({ data });
initInsights({ data, render, view: currentView, banner: showBanner });
initTicketView({ data, banner: showBanner });
initSearch({ data });
initStatusUi();
setDayAdd(newEventForm); // F21: the day-level sheet's own "+"
initCalendar({ data, render, isCalendar, isYear, sync: syncNow, add: newEventForm, newTrip: newTripDialog });
render();
syncNow();
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") syncNow(); });
window.addEventListener("online", () => syncNow());

/* Backspace = Back on a computer (except while typing), like the phone's
   Back; Escape too. Up one sheet level, else close a menu or search. */
document.addEventListener("keydown", (e) => {
  const typing = e.target.closest && e.target.closest("input, textarea, [contenteditable]");
  if (e.key === "Escape" || (e.key === "Backspace" && !typing)) {
    if (sheetOpen()) { e.preventDefault(); back(); }
    else if (e.key === "Escape" && closeMenus()) e.preventDefault();
  }
  /* day cards and squares, in the Calendar and in the Archive alike */
  if ((e.key === "Enter" || e.key === " ") && !typing && e.target.matches && e.target.matches("#view [data-act][role=button], #archiveRoot [data-act][role=button]")) {
    e.preventDefault(); e.target.click();
  }
});

/* ---------- service worker ---------- */

/* Never register on localhost. The dev server sends no-store, but a worker
   registered once would go on serving a cached shell from a previous run and
   the symptom looks like "my edit did nothing". service-worker.js also tears
   itself down on localhost, because this guard is unreachable the moment an
   old worker is already serving a stale copy of this file. */
const IS_LOCAL_DEV = ["localhost", "127.0.0.1"].includes(location.hostname);

/* Ported from Spoon (js/boot.js): register at module eval time, not on
   window "load". The load-wrapper Compass had here left a window where
   Settings > Advanced > Check for updates could run getRegistration()
   before the registration promise had settled, which reads as "no service
   worker found" even though one is about to exist -- and looks identical
   to a genuine registration failure, so reopening the app doesn't fix it
   when the same race just happens again. updateViaCache: "none" matches
   Spoon too: without it, Check for updates can be served the *old*
   service-worker.js straight out of the HTTP cache and never see a new
   version to install. */
if ("serviceWorker" in navigator && !IS_LOCAL_DEV) {
  watchTakeover();
  navigator.serviceWorker
    .register("service-worker.js", { updateViaCache: "none" })
    .then((reg) => {
      /* An update (a worker waiting, installing or just taken over) offers the
         sticky "A new version is ready" snackbar; a first install offers
         nothing (updates.js). */
      watchRegistration(reg);
    }).catch(() => { /* registration is an enhancement, never a hard failure */ });
}
