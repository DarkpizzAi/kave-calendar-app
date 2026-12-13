/* Compass: the one path that answers a suggested trip, for Year and
   Insights alike (answered in one place, gone from both). The model stays
   pure (trip-model.js); this module reads the current records from the data
   instance and writes through it. */
"use strict";

import { acceptWrites, declineTrip, tripOf, isLive, newTrip, validateTrip, claimOnCreate, addToTrip, removeFromTrip,
  mergeTrips, deleteTripWrites } from "./trip-model.js";
import { touch } from "./model.js";
import { countryOf, citySlug } from "./places.js";
import { daysOf } from "./dates.js";
import { escapeHtml as esc } from "./util.js";

const byId = (list, id) => (list || []).find((x) => x && x.id === id) || null;

/* [prev, next] pairs for data.saveAll from a write helper's result
   ({trip, gone?, events} or {trips: [...], events}): prev is the record as it
   is stored now, null for a new one. */
export function pairsFor(writes, data) {
  const trips = data.trips(), events = data.events();
  const out = writes.trips || [writes.trip, writes.gone].filter(Boolean);
  return {
    trips: out.map((t) => [byId(trips, t.id), t]),
    events: (writes.events || []).map((e) => [byId(events, e.id), e]),
  };
}

/* The writes of a yes: the trip and its proposed events, leaving alone an
   event already in another accepted trip (or in `taken`, ids claimed by an
   earlier trip of the same batch). */
function yesWrites(data, trip, { me, now }, taken) {
  const trips = data.trips(), events = data.events();
  const current = byId(trips, trip.id) || trip;
  const w = acceptWrites(current, events, me, now);
  w.events = w.events.filter((e) => {
    const other = tripOf(byId(events, e.id), trips);
    return (!other || other.id === current.id) && !(taken && taken.has(e.id));
  });
  if (taken) for (const e of w.events) taken.add(e.id);
  return w;
}

/* Make it a trip (yes) or Not a trip (no). Yes tags the proposed events with
   the trip in one saveAll, but leaves alone an event that is already in
   another accepted trip. No stores the trip as declined; its events are
   untouched. Returns what data.saveAll or data.saveTrip returns. */
export function answerSuggestion(data, trip, yes, { me, now }) {
  if (!yes) {
    const current = byId(data.trips(), trip.id) || trip;
    return data.saveTrip(byId(data.trips(), trip.id), declineTrip(current, me, now));
  }
  return data.saveAll(pairsFor(yesWrites(data, trip, { me, now }), data));
}

/* Accept all (Insights, Past trips): every given suggestion made a trip in
   one saveAll. An event two of them propose goes to the first. */
export function answerAllSuggestions(data, list, { me, now }) {
  const taken = new Set();
  const ws = list.map((t) => yesWrites(data, t, { me, now }, taken));
  return data.saveAll(pairsFor({ trips: ws.map((w) => w.trip), events: ws.flatMap((w) => w.events) }, data));
}

/* The two answer buttons, the same markup in Year and in Insights. */
export const suggestionActsHtml = (id) => '<div class="sug-acts">'
  + `<button type="button" class="m3-btn m3-btn--text m3-btn--small" data-act="trip-no" data-id="${esc(id)}">Not a trip</button>`
  + `<button type="button" class="m3-btn m3-btn--filled m3-btn--small" data-act="trip-yes" data-id="${esc(id)}">Make it a trip</button></div>`;

/* ---------- the trip page's writes (Task 4) ----------
   Each takes the data instance and the records as the page last drew them,
   reads the current ones by id, and writes once. A string back is an error
   for the dialog to show; anything else worked. */
const dayNum = (d) => { const [y, m, x] = d.split("-").map(Number); return Date.UTC(y, m - 1, x) / 86400000; };
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");
/* a stop slug for people: "new-york" reads "New York" */
const cityName = (slug) => String(slug || "").split("-").filter(Boolean).map(cap).join(" ");
const firstError = (errs) => (errs.length ? errs[0][0].toUpperCase() + errs[0].slice(1) + "." : undefined);
export const WHO_CHOICES = [["isa", "Isa"], ["hugo", "Hugo"], ["both", "Both"]];
/* nobody chosen stays nobody: no default to Isa, and only what was chosen is saved */
export const whoValue = (who) => ((who || []).length > 1 ? "both" : (who || [])[0] || "");
const whoList = (v) => (v === "both" ? ["isa", "hugo"] : v ? [v] : []);

/* "London, Porto": one stop per city, keeping a known stop's country */
export function parseStops(text, old = []) {
  const out = [];
  for (const part of String(text || "").split(",")) {
    const city = citySlug(part);
    if (!city || out.some((s) => s.city === city)) continue;
    const had = old.find((s) => s.city === city);
    out.push({ city, country: had ? had.country || "" : countryOf(city) || "" });
  }
  return out;
}
export const stopsText = (trip) => (trip.stops || []).map((s) => cityName(s.city)).join(", ");

export function saveTripEdit(data, trip, s, { me, now }) {
  const cur = byId(data.trips(), trip.id);
  if (!cur) return "This trip is no longer here.";
  const next = { ...cur, name: String(s.name || "").trim(), start: s.start, end: s.end, status: s.status,
    who: whoList(s.who), stops: parseStops(s.stops, cur.stops) };
  const err = firstError(validateTrip(next));
  if (err) return err;
  data.saveTrip(cur, touch(next, me, now));
  return undefined;
}

const writeOne = (data, w) => data.saveAll(pairsFor({ trip: w.trip, events: [w.event] }, data));

export function removeMember(data, trip, e, { me, now }) {
  const t = byId(data.trips(), trip.id), cur = byId(data.events(), e.id);
  if (!t || !cur) return "This is no longer here.";
  return writeOne(data, removeFromTrip(cur, t, me, now));
}

export function addMember(data, trip, e, { me, now }) {
  const t = byId(data.trips(), trip.id), cur = byId(data.events(), e.id);
  if (!t || !cur) return "This is no longer here.";
  return writeOne(data, addToTrip(cur, t, me, now));
}

/* New trip: a name (or the city's), one stop, the dates and a status. It
   takes the events already in its city and dates at once (the person making
   it is the yes), leaving those in another live trip alone. */
export function createTrip(data, s, { me, now }) {
  /* New trip is "a city and dates" (spec): the city is asked for, never guessed from the name */
  const city = citySlug(s.city);
  if (!city) return "Add the city.";
  const name = String(s.name || "").trim() || cap(String(s.city).trim());
  const trip = newTrip({ name, stops: city ? [{ city, country: countryOf(city) || "" }] : [], start: s.start, end: s.end,
    status: s.status || "idea" }, { me, now });
  const err = firstError(validateTrip(trip));
  if (err) return err;
  const trips = data.trips();
  const events = claimOnCreate(trip, data.events(), trips).map((e) => touch({ ...e, trip: trip.id }, me, now));
  data.saveAll(pairsFor({ trip, events }, data));
  return { trip };
}

/* Live trips that end or start within a day of this one (a road trip's legs). */
export function mergeChoices(trip, trips) {
  const near = (a, b) => Math.abs(dayNum(a) - dayNum(b)) <= 1;
  return (trips || []).filter((t) => t.id !== trip.id && isLive(t) && (near(t.end, trip.start) || near(t.start, trip.end)))
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.id < b.id ? -1 : 1));
}

export function mergeTripsInto(data, trip, other, { me, now }) {
  const into = byId(data.trips(), trip.id), from = byId(data.trips(), other.id);
  if (!into || !from) return "This trip is no longer here.";
  return data.saveAll(pairsFor(mergeTrips(into, from, data.events(), me, now), data));
}

export function deleteTrip(data, trip, { me, now }) {
  const cur = byId(data.trips(), trip.id);
  if (!cur) return "This trip is no longer here.";
  return data.saveAll(pairsFor(deleteTripWrites(cur, data.events(), me, now), data));
}

/* Add to a trip (the event page): the live trips whose dates cover the event's start. */
export const tripChoicesFor = (e, trips) => (trips || []).filter((t) => isLive(t) && t.start <= e.start && e.start <= t.end);

/* Add to this trip: events with a day in its dates that are in no live trip. */
export function addChoices(trip, events, trips) {
  return (events || []).filter((e) => e && !e.deleted && e.trip !== trip.id && !tripOf(e, trips)
    && daysOf(e).some((d) => d >= trip.start && d <= trip.end))
    .sort((a, b) => [a.start, a.startTime || "", a.id].join("|").localeCompare([b.start, b.startTime || "", b.id].join("|")));
}