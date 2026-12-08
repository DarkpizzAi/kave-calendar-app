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

const isPlain = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/* The pure half: push a {places, extra} pair into the places map and the
   category icons. It is total: a part of the wrong shape is skipped and the
   state it would have changed stays as it was, so applying {} or junk is a
   safe no-op. */
export function applyCatalogue(data) {
  const { places, extra } = isPlain(data) ? data : {};
  if (places && isPlain(places.cities)) setPlaces(places.cities);
  if (extra && Array.isArray(extra.added)) setExtraIcons(extra.added);
}

/* Shape the synced files into the only form that is stored and applied:
   plain objects and arrays, string values, and nothing else. Anything the
   hub sends that does not fit is dropped here, before it is saved. */
export function normaliseCatalogue(raw) {
  const r = isPlain(raw) ? raw : {};
  /* a city slug of "__proto__" would reach the prototype; the null-prototype
     object and the skip below keep it a plain key */
  const cities = Object.create(null);
  const rawCities = r.places && isPlain(r.places) && isPlain(r.places.cities) ? r.places.cities : {};
  for (const [slug, code] of Object.entries(rawCities)) {
    if (slug !== "__proto__" && typeof code === "string") cities[slug] = code;
  }
  const rawExtra = isPlain(r.extra) ? r.extra : {};
  const isEmoji = (a) => isPlain(a) && typeof a.type === "string" && typeof a.icon === "string";
  const added = (Array.isArray(rawExtra.added) ? rawExtra.added : [])
    .filter(isEmoji)
    .map((a) => ({ type: a.type, icon: a.icon, note: typeof a.note === "string" ? a.note : "" }));
  /* the hub writes "never" as {type, icon} objects; anything else is dropped */
  const never = (Array.isArray(rawExtra.never) ? rawExtra.never : [])
    .filter(isEmoji)
    .map((a) => ({ type: a.type, icon: a.icon }));
  return { places: { cities }, extra: { added, never } };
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
  const data = normaliseCatalogue({ places, extra });
  try { localStorage.setItem(LS_CATALOGUE, JSON.stringify(data)); }
  catch { /* storage full or blocked: the flags still apply for this session */ }
  applyCatalogue(data);
}
