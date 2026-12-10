/* Compass: free long weekends for the Year tab, worked out from the bank
   holidays. Pure: no DOM, no storage.

   A free day is a Saturday, a Sunday or a bank holiday. A run of three or more
   free days that holds a holiday is a long weekend as it stands. A run of one or
   two that holds a holiday becomes four or more days if one working day beside
   it is taken off: that is offered as "take Fri off". It is dropped when it would
   swallow a plain long weekend (joining Tue 7 Dec 2027 would take in the free
   4-6 Dec weekend, so it is not offered). A weekend with no holiday is never one. */
"use strict";

import { HOLIDAYS } from "./holidays.js";
import { addDays, dayOfWeek, daysOf } from "./dates.js";
import { showsInYear } from "./icons.js";
import { isLive } from "./trip-model.js";

// Runs are found this far beyond the asked range, so a run cut off at an edge
// is never mistaken for a short one.
const PAD_DAYS = 10;
const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const isFree = (day, holidays) => dayOfWeek(day) >= 5 || Boolean(holidays[day]);

// The maximal runs of free days from lo to hi, each with its day count.
function freeRuns(lo, hi, holidays) {
  const runs = [];
  let run = null;
  for (let d = lo; d <= hi; d = addDays(d, 1)) {
    if (!isFree(d, holidays)) { run = null; continue; }
    if (!run) { run = { start: d, end: d, days: 0 }; runs.push(run); }
    run.end = d;
    run.days += 1;
  }
  return runs;
}

// The first holiday's name between two days, or null: the one the entry is named for.
function firstHoliday(start, end, holidays) {
  for (let d = start; d <= end; d = addDays(d, 1)) if (holidays[d]) return holidays[d];
  return null;
}

export function longWeekends(fromDay, toDay, holidays = HOLIDAYS) {
  const runs = freeRuns(addDays(fromDay, -PAD_DAYS), addDays(toDay, PAD_DAYS), holidays);
  const entry = (start, end, days, takeOff) => ({ start, end, days, holiday: firstHoliday(start, end, holidays), takeOff });

  const plain = runs
    .filter((r) => r.days >= 3 && firstHoliday(r.start, r.end, holidays))
    .map((r) => entry(r.start, r.end, r.days, null));

  // A short run with a holiday, joined to the working day on either side and
  // whatever free run lies beyond that day.
  const offers = [];
  for (const r of runs) {
    if (r.days > 2 || !firstHoliday(r.start, r.end, holidays)) continue;
    const before = addDays(r.start, -1);
    const beyondBefore = runs.find((x) => x.end === addDays(before, -1));
    offers.push(entry(
      beyondBefore ? beyondBefore.start : before, r.end,
      r.days + 1 + (beyondBefore ? beyondBefore.days : 0), before,
    ));
    const after = addDays(r.end, 1);
    const beyondAfter = runs.find((x) => x.start === addDays(after, 1));
    offers.push(entry(
      r.start, beyondAfter ? beyondAfter.end : after,
      r.days + 1 + (beyondAfter ? beyondAfter.days : 0), after,
    ));
  }
  const takeOffs = offers.filter((t) => t.days >= 4 && !plain.some((p) => t.start <= p.end && p.start <= t.end));

  return [...plain, ...takeOffs]
    .filter((x) => x.start <= toDay && x.end >= fromDay)
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
}

// Drops the weekends that are over, and the ones a trip already takes: a live
// event of this person's (or a shared one) that is shown in Year and lands on
// the weekend. A cancelled or deleted event takes nothing. An accepted trip
// (or trip idea) the reader is in (`who`) takes the weekends its days cover,
// booked or not; the other person's trip takes none of the reader's.
export function freeLongWeekends(list, events, me, today, trips = []) {
  const mine = trips.filter((t) => isLive(t) && t.status !== "cancelled" && (t.who || []).includes(me));
  const taken = (x) => events.some((e) => e && !e.deleted && e.status !== "cancelled" && showsInYear(e)
    && (e.owner === me || e.owner === "shared")
    && daysOf(e).some((d) => d >= x.start && d <= x.end))
    || mine.some((t) => t.start <= x.end && t.end >= x.start);
  return list.filter((x) => x.end >= today && !taken(x));
}

export function longWeekendTitle(lw) {
  if (lw.takeOff) return `Long weekend if you take ${DAY_NAMES[dayOfWeek(lw.takeOff)]} off`;
  return lw.days >= 4 ? `Long weekend · ${lw.days} days` : "Long weekend";
}
