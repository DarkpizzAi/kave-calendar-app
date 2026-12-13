/* Compass: trips. A trip groups one place's transport, stays and events for
   a person (or both). Pure functions: no DOM, no storage. The trip record
   is {id, name, stops: [{city, country}], start, end, status, state, who,
   owner, proposed, removed, checklist, links, notes, source, updated,
   deleted}. An event joins a trip through e.trip (the trip id). */
"use strict";

import { touch, PEOPLE } from "./model.js";
import { countryOf, flagOf, HOME_COUNTRY, citySlug } from "./places.js";
import { activitiesOf, iconFor } from "./icons.js";
import { stayRole } from "./cal-model.js";
import { addDays, daysOf, isValidDate, precision } from "./dates.js";

const STATUSES = ["idea", "planned", "booked", "cancelled"];
const STATES = ["suggested", "trip", "declined"];

const live = (e) => !!e && !e.deleted;
const firstType = (e) => { const a = activitiesOf(e)[0]; return a ? a.type : ""; };

function hex8() {
  const b = new Uint8Array(4);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export function newTrip(fields, { me, now }) {
  const owner = fields.owner || me;
  const t = {
    id: "tr_" + hex8(),
    name: String(fields.name || "").trim(),
    stops: (fields.stops || []).map((s) => ({ city: s.city, country: s.country || "" })),
    start: fields.start, end: fields.end || fields.start,
    status: fields.status || "planned",
    state: "trip",
    who: fields.who || (owner === "shared" ? ["isa", "hugo"] : [me]),
    owner,
    proposed: [], removed: [],
    checklist: fields.checklist || [], links: fields.links || [], notes: fields.notes || "",
    source: { kind: "app" },
    deleted: false,
  };
  return touch(t, me, now);
}

export function validateTrip(t) {
  const errors = [];
  if (!t || typeof t !== "object") return ["trip missing"];
  if (!String(t.name || "").trim()) errors.push("name required");
  if (!isValidDate(t.start) || precision(t.start) !== "day") errors.push("start must be a day");
  if (!isValidDate(t.end) || precision(t.end) !== "day") errors.push("end must be a day");
  else if (isValidDate(t.start) && t.end < t.start) errors.push("end before start");
  if (!Array.isArray(t.stops)) errors.push("stops must be a list");
  if (!STATUSES.includes(t.status)) errors.push("bad status");
  if (!STATES.includes(t.state)) errors.push("bad state");
  if (!Array.isArray(t.who) || !t.who.length || !t.who.every((p) => PEOPLE.includes(p))) errors.push("bad who");
  if (!PEOPLE.includes(t.owner) && t.owner !== "shared") errors.push("bad owner");
  return errors;
}

export const isLive = (t) => !!t && !t.deleted && t.state === "trip";

const byStart = (a, b) => (a.start !== b.start ? (a.start < b.start ? -1 : 1)
  : (a.startTime || "") !== (b.startTime || "") ? ((a.startTime || "") < (b.startTime || "") ? -1 : 1)
  : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function membersOf(trip, events) {
  return events.filter((e) => live(e) && e.trip === trip.id).sort(byStart);
}

export function tripOf(e, trips) {
  if (!e || !e.trip) return null;
  const t = (trips || []).find((x) => x.id === e.trip);
  return t && isLive(t) ? t : null;
}

export function tripCounts(members) {
  const c = { transport: 0, stay: 0, things: 0, todos: 0 };
  for (const e of members) {
    const type = firstType(e);
    if (type === "transport") c.transport++;
    else if (type === "accommodation" || type === "business-trip") c.stay++;
    else c.things++;
    c.todos += (e.checklist || []).filter((i) => !i.done).length;
  }
  return c;
}

/* Open items on the trip's own checklist count too; kept apart so the plain
   members-only tripCounts stays the contract the brief states. */
export const tripTodos = (trip, members) =>
  tripCounts(members).todos + (trip.checklist || []).filter((i) => !i.done).length;

export function tripFlags(trip) {
  const out = [];
  for (const s of trip.stops || []) {
    const code = s.country || countryOf(s.city);
    if (!code || code === HOME_COUNTRY) continue;
    const f = flagOf(code);
    if (f && !out.includes(f)) out.push(f);
  }
  return out;
}

export function tripEmoji(trip, members, viewer) {
  const flags = tripFlags(trip);
  if (flags.length) return flags.join("");
  const m = members && members[0];
  const a = m && activitiesOf(m)[0];
  return a ? iconFor(a, m, viewer) : "✈️";
}

const dayNum = (d) => { const [y, m, x] = d.split("-").map(Number); return Date.UTC(y, m - 1, x) / 86400000; };

export const tripLength = (trip) => dayNum(trip.end) - dayNum(trip.start) + 1;

export function countdown(trip, today) {
  if (today > trip.end) return "";
  if (today >= trip.start) return "now";
  const n = dayNum(trip.start) - dayNum(today);
  return n === 1 ? "tomorrow" : `in ${n} days`;
}

export function tripDays(trip, members, trips) {
  const out = [];
  /* two trips starting on the end day: the earliest start, then the id */
  const others = (trips || []).filter((t) => t.id !== trip.id && isLive(t))
    .sort((a, b) => (a.start !== b.start ? (a.start < b.start ? -1 : 1) : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (let d = trip.start; d <= trip.end && out.length < 400; d = addDays(d, 1)) {
    const rows = [];
    for (const e of members) {
      if (!daysOf(e).includes(d)) continue;
      const r = stayRole(e, d);
      rows.push({ e, role: r === "in" ? "check in" : r === "out" ? "check out" : "" });
    }
    const day = { day: d, rows };
    if (d === trip.end) {
      const next = others.find((t) => t.start === d);
      if (next) day.next = next;
    }
    out.push(day);
  }
  return out;
}

export function acceptWrites(trip, events, me, now) {
  const ids = new Set(trip.proposed || []);
  const t = touch({ ...trip, state: "trip", proposed: [] }, me, now);
  const evs = events.filter((e) => live(e) && ids.has(e.id)).map((e) => touch({ ...e, trip: trip.id }, me, now));
  return { trip: t, events: evs };
}

export const declineTrip = (trip, me, now) => touch({ ...trip, state: "declined" }, me, now);

export function addToTrip(e, trip, me, now) {
  return {
    event: touch({ ...e, trip: trip.id }, me, now),
    trip: touch({ ...trip, removed: (trip.removed || []).filter((id) => id !== e.id) }, me, now),
  };
}

export function removeFromTrip(e, trip, me, now) {
  const removed = (trip.removed || []).includes(e.id) ? trip.removed : [...(trip.removed || []), e.id];
  return { event: touch({ ...e, trip: null }, me, now), trip: touch({ ...trip, removed }, me, now) };
}

const union = (a, b) => [...(a || []), ...(b || []).filter((x) => !(a || []).includes(x))];

export function mergeTrips(into, from, events, me, now) {
  const stops = [...(into.stops || [])];
  for (const s of from.stops || []) if (!stops.some((x) => x.city === s.city)) stops.push(s);
  const trip = touch({
    ...into, stops,
    start: from.start < into.start ? from.start : into.start,
    end: from.end > into.end ? from.end : into.end,
    who: union(into.who, from.who),
    proposed: union(into.proposed, from.proposed),
    removed: union(into.removed, from.removed),
    checklist: [...(into.checklist || []), ...(from.checklist || [])],
    links: union(into.links, from.links),
  }, me, now);
  const moved = events.filter((e) => live(e) && e.trip === from.id).map((e) => touch({ ...e, trip: into.id }, me, now));
  const gone = touch({ ...from, deleted: true }, me, now);
  return { trip, gone, events: moved };
}

/* The tombstone keeps the former members in `proposed`, so the sweep treats
   the group as declined and does not suggest it again straight away. */
export function deleteTripWrites(trip, events, me, now) {
  const members = events.filter((e) => live(e) && e.trip === trip.id);
  return {
    trip: touch({ ...trip, deleted: true, proposed: union(trip.proposed, members.map((e) => e.id)) }, me, now),
    events: members.map((e) => touch({ ...e, trip: null }, me, now)),
  };
}

export function tripsInMonth(trips, ym) {
  return (trips || []).filter((t) => {
    if (t.deleted || t.state === "declined") return false;
    const s = t.start.slice(0, 7), en = t.end.slice(0, 7);
    if (t.state === "suggested") return !(t.source && t.source.backfill) && s === ym;
    return t.state === "trip" && s <= ym && ym <= en;
  });
}

/* With `trips`, an event is taken only when the trip it points at is live
   (a missing, deleted or declined one leaves it free); without, any other
   trip id takes it (the first contract). */
export function claimOnCreate(trip, events, trips) {
  const cities = new Set((trip.stops || []).map((s) => citySlug(s.city)));
  const taken = (e) => !!e.trip && e.trip !== trip.id && (trips ? !!tripOf(e, trips) : true);
  return events.filter((e) => live(e) && cities.has(citySlug(e.city)) && e.start >= trip.start && e.start <= trip.end && !taken(e));
}
