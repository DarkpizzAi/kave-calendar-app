/* Compass: the one path that answers a suggested trip, for Year and
   Insights alike (answered in one place, gone from both). The model stays
   pure (trip-model.js); this module reads the current records from the data
   instance and writes through it. */
"use strict";

import { acceptWrites, declineTrip, tripOf } from "./trip-model.js";

const byId = (list, id) => (list || []).find((x) => x && x.id === id) || null;

/* [prev, next] pairs for data.saveAll from a write helper's result
   ({trip, gone?, events}): prev is the record as it is stored now, null for
   a new one. */
export function pairsFor(writes, data) {
  const trips = data.trips(), events = data.events();
  const out = [writes.trip, writes.gone].filter(Boolean);
  return {
    trips: out.map((t) => [byId(trips, t.id), t]),
    events: (writes.events || []).map((e) => [byId(events, e.id), e]),
  };
}

/* Make it a trip (yes) or Not a trip (no). Yes tags the proposed events with
   the trip in one saveAll, but leaves alone an event that is already in
   another accepted trip. No stores the trip as declined; its events are
   untouched. Returns what data.saveAll or data.saveTrip returns. */
export function answerSuggestion(data, trip, yes, { me, now }) {
  const trips = data.trips();
  const current = byId(trips, trip.id) || trip;
  if (!yes) return data.saveTrip(byId(trips, trip.id), declineTrip(current, me, now));
  const events = data.events();
  const w = acceptWrites(current, events, me, now);
  w.events = w.events.filter((e) => {
    const other = tripOf(byId(events, e.id), trips);
    return !other || other.id === current.id;
  });
  return data.saveAll(pairsFor(w, data));
}
