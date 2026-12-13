/* Compass: where an away event is, and the flag to show for it on the Year
   strip. Pure: no DOM, no storage. The city-to-country
   map is set by the app from the event data (setPlaces), so a test can give
   its own and nothing is hard-wired to one trip.

   AWAY lives here, not in cal-model.js, so cal-model.js can import this file
   without a cycle. cal-model.js re-exports it, so nothing that already
   imports AWAY from there changes. */
"use strict";

import { activitiesOf } from "./icons.js";

/* The "who is away" categories. Exported: Grid ranks a day's emoji by it. */
export const AWAY = ["transport", "accommodation", "business-trip"];

/* Home is Barcelona in Spain. A flight to Barcelona is coming home, not a trip,
   so it never gets a flag. */
export const HOME_CITY = "barcelona";
export const HOME_COUNTRY = "ES";

let placeCountry = {};

/* Replace the city-to-country map. A missing or bad map means no places are
   known, so every city resolves to null and no flag is drawn. */
export function setPlaces(map) {
  placeCountry = map && typeof map === "object" ? { ...map } : {};
}

/* A copy of the current city-to-country map, so a caller can put it back. */
export function getPlaces() {
  return { ...placeCountry };
}

/* A city as the hub spells it (calendar/tools/trips.py city_slug): accents
   folded, lower case, anything not a letter a hyphen. "New York" is
   "new-york", "Málaga" is "malaga". For trip stops; events keep their own. */
export function citySlug(name) {
  return String(name == null ? "" : name).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z]+/g, "-").replace(/^-+|-+$/g, "");
}

/* The country code a city slug was set to, or null when it is not known. */
export function countryOf(city) {
  if (typeof city !== "string" || !Object.prototype.hasOwnProperty.call(placeCountry, city)) return null;
  const code = placeCountry[city];
  return typeof code === "string" ? code : null;
}

/* Two regional indicator symbols make a flag. Only a two-letter capital code
   is turned into one; anything else is null, so nothing odd reaches the DOM. */
export function flagOf(code) {
  if (typeof code !== "string" || !/^[A-Z]{2}$/.test(code)) return null;
  const base = 0x1f1e6;
  return String.fromCodePoint(base + code.charCodeAt(0) - 65, base + code.charCodeAt(1) - 65);
}

/* A transport event whose city is home: the way back. */
export function isHomeward(e) {
  if (!e) return false;
  const first = activitiesOf(e)[0];
  return !!first && first.type === "transport" && e.city === HOME_CITY;
}

/* The flag for an away event in a country other than home, or null. Homeward
   flights, Spain, unknown cities and events that are not away all get null. */
export function tripFlag(e) {
  if (!e) return null;
  const first = activitiesOf(e)[0];
  if (!first || !AWAY.includes(first.type)) return null;
  if (isHomeward(e)) return null;
  const country = countryOf(e.city);
  if (!country || country === HOME_COUNTRY) return null;
  return flagOf(country);
}
