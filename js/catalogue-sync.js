/* The two hub files the app reads: places.json (city slug to ISO country,
   which draws the trip flags) and catalogue-extra.json (custom emoji added to
   the categories). Both live in the private hub repo, so they travel with the
   rest of the Compass data and every phone gets the same flags and icons.

   The last good copy is kept in localStorage, so an offline start shows the
   flags and icons it had before; loadCatalogueLocal runs at boot, before the
   first render. */
import { github } from "../github.js";
import { store } from "./store.js";
import { setExtraIcons } from "./icons.js";
import { setPlaces } from "./places.js";

export const PLACES_PATH = "calendar/data/compass/places.json";
export const EXTRA_PATH = "calendar/data/compass/catalogue-extra.json";
const LS_CATALOGUE = "compass.catalogue";

/* The pure half: push a {places, extra} pair into the places map and the
   category icons. A missing or bad part means nothing is known from it, so
   applying {} is a safe no-op. */
export function applyCatalogue(data) {
  const { places, extra } = data || {};
  setPlaces(places && places.cities);
  setExtraIcons(extra && extra.added);
}

/* Apply the stored copy from the last good sync. Bad or missing storage is
   ignored: the app then starts without flags until the first sync. */
export function loadCatalogueLocal() {
  try {
    const c = JSON.parse(localStorage.getItem(LS_CATALOGUE));
    if (c && typeof c === "object") applyCatalogue(c);
  } catch { /* no stored copy, or it is unreadable: the next sync brings it back */ }
}

/* A file the hub does not have yet is empty, not an error. Any other failure
   (offline, rate limited) throws, so the stored copy is kept as it was. */
async function fetchOrEmpty(path, empty) {
  try {
    return (await github.getFile(path)).json;
  } catch (e) {
    if (e && e.gh === "notFound") return empty;
    throw e;
  }
}

/* Fetch both files, store them, and apply them. The caller re-renders after
   it resolves, through the same render callback as the other syncs. Skipped
   with no token, as the other syncs are. */
export async function syncCatalogue() {
  if (!store.state.settings.token) return;
  const places = await fetchOrEmpty(PLACES_PATH, { cities: {} });
  const extra = await fetchOrEmpty(EXTRA_PATH, { added: [], never: [] });
  const data = { places, extra };
  try { localStorage.setItem(LS_CATALOGUE, JSON.stringify(data)); }
  catch { /* storage full or blocked: the flags still apply for this session */ }
  applyCatalogue(data);
}
