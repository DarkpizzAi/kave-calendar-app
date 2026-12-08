/* Compass: the two scales the Calendar engine draws (calendar.js). Week works
   in days, Year in months; the pin line, the box, the glide and the snap are
   the same for both, and only the row keys, the headings and the heading
   grouping differ. Pure: no DOM, no storage, so the test page can import it.

   The Year tab is the same engine on a month scale, not a second calendar. */
"use strict";

import { agendaDays, agendaMonths } from "./cal-model.js";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthName = (ym) => MONTHS[Number(ym.slice(5, 7)) - 1];

/* Week: one row per day. Headings group the days by month. */
export const DAY = {
  view: "calendar",
  rows: (from, to) => agendaDays(from, to),
  /* the key a heading groups by: a day's month */
  headKey: (key) => key.slice(0, 7),
  heading: (key) => `${monthName(key)} ${key.slice(0, 4)}`,
};

/* Year: one row per month. Headings group the months by year. */
export const YEAR = {
  view: "year",
  rows: (from, to) => agendaMonths(from.slice(0, 7), to.slice(0, 7)),
  headKey: (key) => key.slice(0, 4),
  heading: (key) => key.slice(0, 4),
};

/* The scale for a tab. Anything that is not the Year tab draws Week. */
export function scaleOf(view) {
  return view === "year" ? YEAR : DAY;
}
