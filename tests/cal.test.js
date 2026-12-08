import { makeFling } from "../js/sheet-swipe.js";
import { test, eq, ok } from "./run.js";
import { indexByDay, eventsOn, isMidStay, stayRole, stayLabel, pickDayIcon, isAway,
  shouldLoadMore, nextCount, iconsOf, searchEvents, todaysCount, fullPastWeeks, fullPastMonths,
  tripCityFor, defaultCity, hideCancelled,
  hasOpenTodos, guestsExcludingViewer, rowLinks, shownStatus, gridDots, DAY_PRIORITY } from "../js/cal-model.js";

const ev = (id, start, extra = {}) => ({ id, title: id, start, end: null, owner: "shared", status: "planned", activities: [], ...extra });
const act = (type, icon) => ({ type, icon });

test("cal: F35 -- a cancelled event is hidden in Grid, kept (for a struck-through title) in Agenda", () => {
  const list = [ev("live", "2026-10-01"), ev("dead", "2026-10-01", { status: "cancelled" })];
  eq(hideCancelled(list, "grid").map((e) => e.id), ["live"]);
  eq(hideCancelled(list, "agenda").map((e) => e.id), ["live", "dead"]);
});
test("cal: indexByDay spans multi-day events and skips deleted ones", () => {
  const idx = indexByDay([ev("trip", "2026-10-30", { end: "2026-11-01" }), ev("gone", "2026-10-30", { deleted: true })]);
  eq([...idx.keys()], ["2026-10-30", "2026-10-31", "2026-11-01"]);
  eq(idx.get("2026-10-31").map((e) => e.id), ["trip"]);
});
test("cal: a day lists all-day and untimed first, then by start time", () => {
  const idx = indexByDay([
    ev("train", "2026-10-16", { startTime: "19:33" }), ev("fisio", "2026-10-16", { startTime: "09:00" }),
    ev("bday", "2026-10-16"), ev("hotel", "2026-10-15", { end: "2026-10-18", startTime: "19:00" }),
  ]);
  eq(idx.get("2026-10-16").map((e) => e.id), ["hotel", "bday", "fisio", "train"]);
});
test("cal: a span's start time belongs to its first day only", () => {
  const idx = indexByDay([ev("late", "2026-10-16", { end: "2026-10-17", startTime: "23:00" }), ev("morning", "2026-10-17", { startTime: "08:00" })]);
  eq(idx.get("2026-10-16").map((e) => e.id), ["late"]);
  eq(idx.get("2026-10-17").map((e) => e.id), ["late", "morning"]);
});
test("cal: ties keep a stable order whatever order the events arrive in", () => {
  const a = ev("a", "2026-10-16", { startTime: "10:00" }), b = ev("b", "2026-10-16", { startTime: "10:00" });
  eq(indexByDay([b, a]).get("2026-10-16").map((e) => e.id), ["a", "b"]);
});
test("cal: an accommodation shows on check-in and check-out only", () => {
  const stay = ev("stay", "2026-10-16", { end: "2026-10-18", activities: [act("accommodation", "🏨")] });
  eq(["2026-10-16", "2026-10-17", "2026-10-18"].map((d) => isMidStay(stay, d)), [false, true, false]);
  eq(isMidStay(ev("night", "2026-10-16", { end: "2026-10-17", activities: [act("accommodation", "🏨")] }), "2026-10-17"), false);
  eq(isMidStay(ev("one", "2026-10-16", { activities: [act("accommodation", "🏨")] }), "2026-10-16"), false);
  eq(isMidStay(ev("trip", "2026-10-16", { end: "2026-10-18", activities: [act("transport", "🚆")] }), "2026-10-17"), false);
});
test("cal: a stay is in on its first day, out on its last, mid between; only an accommodation is a stay", () => {
  const stay = ev("stay", "2026-10-16", { end: "2026-10-18", activities: [act("accommodation", "🏨")] });
  eq(["2026-10-16", "2026-10-17", "2026-10-18"].map((d) => stayRole(stay, d)), ["in", "mid", "out"]);
  eq(["2026-10-16", "2026-10-17", "2026-10-18"].map((d) => stayLabel(stay, d)), ["Check in", "", "Check out"]);
  const one = ev("one", "2026-10-16", { activities: [act("accommodation", "🏨")] });
  eq([stayRole(one, "2026-10-16"), stayLabel(one, "2026-10-16")], ["in", ""]);
  eq(stayRole(ev("t", "2026-10-16", { end: "2026-10-18", activities: [act("transport", "🚆")] }), "2026-10-17"), null);
});
test("cal: the Grid emoji of a day: a visit's first day tops everything, then travel, then the rest", () => {
  const pick = (evs, d) => { const b = pickDayIcon(evs, d); return b && b.e.id; };
  const visit = ev("visit", "2026-10-28", { end: "2026-11-01", activities: [act("visitor", "🏠")] });
  const flight = ev("flight", "2026-10-28", { activities: [act("transport", "✈️")] });
  const stay = ev("stay", "2026-10-28", { end: "2026-10-30", activities: [act("accommodation", "🏨")] });
  const dinner = ev("dinner", "2026-10-29", { activities: [act("eating", "🍴")] });
  eq(pick([flight, stay, visit], "2026-10-28"), "visit");
  eq(pick([stay, flight], "2026-10-28"), "flight");
  eq(pick([stay, dinner], "2026-10-29"), "dinner");
  eq(pick([stay], "2026-10-30"), "stay");
  eq(pick([stay, ev("lunch", "2026-10-30", { activities: [act("eating", "🍴")] })], "2026-10-30"), "lunch");
  eq(pick([visit, dinner], "2026-10-29"), "dinner");
  eq(pick([ev("plain", "2026-10-29")], "2026-10-29"), "plain");
  eq(pick([], "2026-10-29"), null);
});
test("cal: the Grid emoji order decides inside a group; mine and shared outrank the other person's", () => {
  const pick = (evs, d, opts) => { const b = pickDayIcon(evs, d, opts); return b && b.e.id; };
  const d = "2026-10-29";
  const mineEat = ev("mineEat", d, { owner: "isa", activities: [act("eating", "🍴")] });
  const hugoFlight = ev("hugoFlight", d, { owner: "hugo", activities: [act("transport", "✈️")] });
  const hugoMusic = ev("hugoMusic", d, { owner: "hugo", activities: [act("live-music", "🎶")] });
  const shared = ev("shared", d, { owner: "shared", activities: [act("drinks", "🍺")] });
  const order = ["transport", "accommodation", "live-music", ...DAY_PRIORITY.filter((t) => !["transport", "accommodation", "live-music"].includes(t))];
  eq(pick([hugoFlight, mineEat], d, { order, me: "isa" }), "mineEat", "my dinner beats Hugo's flight");
  eq(pick([hugoFlight, hugoMusic], d, { order, me: "isa" }), "hugoFlight", "only his: his flight shows");
  eq(pick([hugoFlight, hugoMusic], d, { order: ["live-music", ...order.filter((t) => t !== "live-music")], me: "isa" }), "hugoMusic", "my order decides inside his group");
  eq(pick([hugoFlight, shared], d, { order, me: "isa" }), "shared", "shared counts as mine");
  eq(pick([hugoFlight, mineEat], d, { order, me: "hugo" }), "hugoFlight", "Hugo's own grid is the other way round");
  eq(pick([mineEat, hugoMusic], d, { order: [...DAY_PRIORITY].reverse(), me: "isa" }), "mineEat");
});
test("cal: the fixed rules hold inside each group whatever the order", () => {
  const pick = (evs, d, opts) => { const b = pickDayIcon(evs, d, opts); return b && b.e.id; };
  const bottom = ["none", ...DAY_PRIORITY.filter((t) => t !== "none")];
  const visit = ev("visit", "2026-10-28", { end: "2026-11-01", owner: "isa", activities: [act("visitor", "🏠")] });
  const flight = ev("flight", "2026-10-28", { owner: "isa", activities: [act("transport", "✈️")] });
  eq(pick([flight, visit], "2026-10-28", { order: bottom, me: "isa" }), "visit", "arrival first");
  const stay = ev("stay", "2026-10-28", { end: "2026-10-30", owner: "isa", activities: [act("accommodation", "🏨")] });
  const lunch = ev("lunch", "2026-10-30", { owner: "isa", activities: [act("none", "📌")] });
  eq(pick([stay, lunch], "2026-10-30", { order: ["accommodation", ...DAY_PRIORITY.filter((t) => t !== "accommodation")], me: "isa" }), "lunch", "check-out ranks below everything");
});
test("review: eventsOn gives one day's events in day order, spans and cancelled included, deleted not", () => {
  const evs = [ev("late", "2026-10-16", { startTime: "21:00" }), ev("trip", "2026-10-14", { end: "2026-10-18" }),
    ev("off", "2026-10-16", { status: "cancelled" }), ev("gone", "2026-10-16", { deleted: true }), ev("other", "2026-10-17")];
  eq(eventsOn(evs, "2026-10-16").map((e) => e.id), ["trip", "off", "late"]);
  eq(eventsOn(evs, "2026-10-20"), []);
});
test("cal: away", () => {
  const flight = ev("f", "2026-10-01", { activities: [act("transport")] });
  const visit = ev("v", "2026-10-01", { activities: [act("visitor")] });
  const dinner = ev("d", "2026-10-01", { activities: [act("eating")] });
  eq([isAway(flight), isAway(visit), isAway(dinner)], [true, false, false]);
});
test("cal: load more only on a real scroll near the bottom, under the cap", () => {
  const box = { scrollHeight: 3000, clientHeight: 800, scrollTop: 1900 };
  const s = { count: 10, cap: 40, pending: false, searching: false };
  ok(shouldLoadMore(box, s), "near the bottom");
  eq(shouldLoadMore({ scrollHeight: 800, clientHeight: 800, scrollTop: 0 }, s), false, "does not scroll (a tall host)");
  eq(shouldLoadMore({ ...box, scrollTop: 100 }, s), false, "far from the bottom");
  eq(shouldLoadMore(box, { ...s, pending: true }), false, "pending");
  eq(shouldLoadMore(box, { ...s, searching: true }), false, "searching");
  eq(shouldLoadMore(box, { ...s, count: 40 }), false, "at the cap");
});
test("cal: nextCount grows by a step and stops at the cap", () => {
  eq([nextCount(10, 8, 40), nextCount(36, 8, 40)], [18, 40]);
});
test("cal: icons: a dated idea shows a question mark, people follow the viewer", () => {
  eq(iconsOf(ev("i", "2026-10-01", { status: "idea", activities: [act("eating")] }), "isa"), ["❔"]);
  const run = ev("r", "2026-10-01", { activities: [act("sport", "running"), act("drinks", "🍺")] });
  eq(iconsOf(run, "hugo"), ["🏃‍♂️", "🍺"]);
  eq(iconsOf(ev("n", "2026-10-01"), "isa"), ["📌"]);
});
test("cal: search ignores accents and case, across title, venue, city, guests", () => {
  const evs = [ev("Mercè fireworks", "2026-09-24"), ev("Dinner", "2026-10-02", { guests: "Jordi" }), ev("Gig", "2026-10-03", { venue: "Razzmatazz" })];
  eq(searchEvents(evs, "merce").map((e) => e.id), ["Mercè fireworks"]);
  eq(searchEvents(evs, "JORDI").map((e) => e.id), ["Dinner"]);
  eq(searchEvents(evs, "razz").map((e) => e.id), ["Gig"]);
  eq(searchEvents(evs, "  ").length, 0);
});

/* ---- older years on demand (Isa, 2026-09-24: 2024 and 2025 reachable) ---- */
import { pastMonths } from "../js/cal-model.js";
test("cal: Grid's past months run across years, oldest first", () => {
  eq(pastMonths("2026-03-10", "2025", 4), ["2025-11", "2025-12", "2026-01", "2026-02"]);
  eq(pastMonths("2026-03-10", "2026", 12), ["2026-01", "2026-02"]);
  eq(pastMonths("2026-03-10", "2025", 0), []);
});

import { refreshable } from "../js/sheet.js";
test("review I2: a sync never redraws an open form (the keyboard would close)", () => {
  eq([refreshable({ kind: "edit" }), refreshable({ kind: "new" }), refreshable({ kind: "event" }), refreshable(null)], [false, false, true, false]);
});

import { gesture } from "../js/cal-model.js";
test("review I6: one gesture rule for mouse and touch (swipe sideways, pull at the top)", () => {
  eq(gesture({ dx: -120, dy: 10, top: false, searching: false }), "next");
  eq(gesture({ dx: 120, dy: -10, top: true, searching: false }), "prev");
  eq(gesture({ dx: 5, dy: 90, top: true, searching: false }), "pull");
  eq(gesture({ dx: 5, dy: 90, top: false, searching: false }), null, "a pull away from the top is a scroll");
  eq(gesture({ dx: -120, dy: 10, top: false, searching: true }), null, "no swipes while searching");
  eq(gesture({ dx: 80, dy: 70, top: false, searching: false }), null, "diagonal is a scroll");
});

/* ---- deferred minors from the final review ---- */
import { lastEventDay } from "../js/cal-model.js";
test("M1: a typo'd far end date does not stretch the range", () => {
  const typo = { id: "t", title: "Anglet", owner: "hugo", start: "2026-10-16", end: "2099-01-01" };
  eq(lastEventDay([typo, { id: "b", start: "2026-11-01", end: null }]), "2026-12-16", "62 days from the start at most");
});
import { createPopGate } from "../js/sheet.js";
test("M3: Back events are ignored one by one, never more than were caused", () => {
  const gate = createPopGate();
  gate.expect(2);
  eq([gate.take(), gate.take(), gate.take()], [true, true, false]);
});

/* ---- F3: today's-event-count badge, filtered by detail level ---- */
test("cal: todaysCount counts only mine and shared, never the other person's", () => {
  const evs = [
    ev("mine", "2026-09-25", { owner: "isa" }),
    ev("shared", "2026-09-25", { owner: "shared" }),
    ev("theirs", "2026-09-25", { owner: "hugo" }),
    ev("gone", "2026-09-25", { owner: "hugo", deleted: true }),
  ];
  const D = "2026-09-25";
  eq(todaysCount(evs, "isa", D), 2, "only mine and shared");
  eq(todaysCount(evs, "hugo", D), 2, "his and shared");
  eq(todaysCount([], "isa", D), 0);
});
test("review: the badge counts what the views show -- no cancelled event, no middle night of a stay", () => {
  const stay = ev("stay", "2026-09-24", { end: "2026-09-26", activities: [act("accommodation", "🏨")] });
  const evs = [ev("on", "2026-09-25"), ev("off", "2026-09-25", { status: "cancelled" }), stay];
  eq(todaysCount(evs, "isa", "2026-09-25"), 1, "the stay's middle night and the cancelled event are left out");
  eq(todaysCount([stay], "isa", "2026-09-26"), 1, "check-out day counts");
});

/* ---- F7: "load older" jumps straight to 1 January of the floor year, and
   "Back to today" discards whatever it loaded ---- */
test("cal: fullPastWeeks and fullPastMonths reach exactly 1 January of the floor year", () => {
  eq(fullPastWeeks("2026-09-21", "2026"), 38, "38 Mondays from the first week of 2026 to late September");
  eq(fullPastWeeks("2026-01-05", "2026"), 1);
  eq(fullPastMonths("2026-09-24", "2025"), 20, "January 2025 to August 2026");
});

/* ---- F22: default city, trip-aware -- reuses isAway (Agenda's "away"
   test), never a second definition of "trip". ---- */
test("cal: tripCityFor finds the trip covering a date, city and all", () => {
  const flight = ev("f", "2026-10-01", { activities: [act("transport")], end: "2026-10-05", city: "porto" });
  eq(tripCityFor([flight], "2026-10-03"), "porto", "inside the span");
  eq(tripCityFor([flight], "2026-10-01"), "porto", "the first day");
  eq(tripCityFor([flight], "2026-10-05"), "porto", "the last day");
  eq(tripCityFor([flight], "2026-10-06"), null, "outside the span");
  eq(tripCityFor([flight], "2026-09-30"), null, "before the span");
});
test("cal: tripCityFor ignores a non-trip activity, a deleted event, and a trip with no city", () => {
  const dinner = ev("d", "2026-10-01", { activities: [act("eating")], city: "madrid" });
  const gone = ev("g", "2026-10-01", { activities: [act("transport")], city: "rome", deleted: true });
  const noCity = ev("n", "2026-10-01", { activities: [act("accommodation")] });
  eq(tripCityFor([dinner, gone, noCity], "2026-10-01"), null);
});
test("cal: F22 -- a blank new event defaults to Barcelona; one dated inside a trip takes that trip's city", () => {
  const trip = ev("t", "2026-11-10", { activities: [act("accommodation")], end: "2026-11-14", city: "lisbon" });
  eq(defaultCity([], "2026-09-25"), "barcelona", "nothing on the calendar");
  eq(defaultCity([trip], "2026-09-25"), "barcelona", "that day is not inside any trip");
  eq(defaultCity([trip], "2026-11-12"), "lisbon", "that day is inside the trip");
});

/* ---- F37: guests text with the viewer's own name filtered out ---- */
test("cal: guestsExcludingViewer drops the viewer's own name, case-insensitively", () => {
  eq(guestsExcludingViewer("Isa, Apu, Jordi", "Isa"), "Apu, Jordi");
  eq(guestsExcludingViewer("isa, Apu, Jordi", "Isa"), "Apu, Jordi", "case-insensitive match");
  eq(guestsExcludingViewer("Apu, Jordi", "Isa"), "Apu, Jordi", "unaffected when the viewer isn't listed");
  eq(guestsExcludingViewer("Isa", "Isa"), "", "the viewer alone leaves nothing");
  eq(guestsExcludingViewer("", "Isa"), "");
  eq(guestsExcludingViewer(null, "Isa"), "");
  eq(guestsExcludingViewer("Apu,  Jordi ,Isa", "Isa"), "Apu, Jordi", "extra whitespace around names is trimmed");
});

/* ---- F38: does this event have at least one open to-do ---- */
test("cal: hasOpenTodos", () => {
  eq(hasOpenTodos(ev("a", "2026-10-01")), false, "no checklist at all");
  eq(hasOpenTodos(ev("b", "2026-10-01", { checklist: [] })), false);
  eq(hasOpenTodos(ev("c", "2026-10-01", { checklist: [{ id: "1", text: "x", done: true }] })), false, "every item done");
  eq(hasOpenTodos(ev("d", "2026-10-01", { checklist: [{ id: "1", text: "x", done: true }, { id: "2", text: "y", done: false }] })), true);
});

test("cal: rowLinks shows only the best tier, 3 in full or 2 plus a count", () => {
  const L = (label) => ({ label, url: "https://x.test/" + label });
  const labels = (r) => r.shown.map((l) => l.label);
  let r = rowLinks([L("Official website"), L("Hotel app"), L("Voucher")]);
  eq(labels(r), ["Voucher"], "a ticket hides the app and the website"); eq(r.more, 2, "both counted");
  r = rowLinks([L("Ticket A"), L("Ticket B"), L("Ticket C"), L("Hotel app")]);
  eq(labels(r), ["Ticket A", "Ticket B", "Ticket C"], "3 tickets all show"); eq(r.more, 1);
  r = rowLinks([L("Ticket A"), L("Ticket B"), L("Ticket C"), L("Ticket D"), L("Ticket E")]);
  eq(labels(r), ["Ticket A", "Ticket B"], "4 or more: first 2"); eq(r.more, 3);
  r = rowLinks([L("Official website"), L("Open the DICE app")]);
  eq(labels(r), ["Open the DICE app"], "no ticket: the app wins"); eq(r.more, 1);
  r = rowLinks([L("Official website")]); eq(r.more, 0, "only a website: nothing more");
  eq(rowLinks([]).shown, []); eq(rowLinks(null).more, 0);
});

test("cal: shownStatus makes an event with a ticket link booked, except cancelled", () => {
  const t = [{ label: "Ticket A", url: "https://x.test/a" }], w = [{ label: "Official website", url: "https://x.test/w" }];
  eq(shownStatus({ status: "planned", links: t }), "booked", "a ticket books it");
  eq(shownStatus({ status: "idea", links: t }), "booked");
  eq(shownStatus({ status: "cancelled", links: t }), "cancelled", "cancelled stays cancelled");
  eq(shownStatus({ status: "planned", links: w }), "planned", "a website alone does not");
  eq(shownStatus({ status: "idea" }), "idea", "no links at all");
  eq(shownStatus({ status: "done" }), "planned", "a stray stored done reads as planned: there is no done status");
  eq(shownStatus({ status: "done", links: t }), "booked", "and a ticket still books it");
});

test("cal: gridDots fits the top edge: up to 3 dots, past that 2 and a plus", () => {
  eq(gridDots(0), { dots: 0, plus: false }, "one event: nothing");
  eq(gridDots(2), { dots: 2, plus: false });
  eq(gridDots(3), { dots: 3, plus: false }, "three fit");
  eq(gridDots(4), { dots: 2, plus: true }, "past three: two and a plus");
});

/* ---- Task 3: the Interactive calendar (week strip, month, agenda) ---- */
import { agendaDays, stripWeek, monthCells, pinPick, clampDay, clampMonth, addMonths,
  categoryGroup, stripGesture, rowMeta, GROUP_OF } from "../js/cal-model.js";
import { addDays as addDays_ } from "../js/dates.js";
import { CATEGORIES } from "../js/icons.js";

test("strip week runs Monday to Sunday", () => {
  eq(stripWeek("2026-10-29"), ["2026-10-26","2026-10-27","2026-10-28","2026-10-29","2026-10-30","2026-10-31","2026-11-01"]);
  eq(stripWeek("2026-10-26")[0], "2026-10-26", "a Monday opens its own week");
  eq(stripWeek("2026-11-01")[0], "2026-10-26", "a Sunday closes it");
});
test("month cells: October 2026 starts on Thursday the 1st, five rows", () => {
  const c = monthCells("2026-10");
  eq([c.length, c[0].day, c[0].inMonth, c[3].day, c[3].inMonth], [35, "2026-09-28", false, "2026-10-01", true]);
});
test("month cells: a month that needs six rows gets six", () => {
  const c = monthCells("2026-08");
  eq([c.length, c[0].day, c[41].day], [42, "2026-07-27", "2026-09-06"]);
  eq(monthCells("2027-02").length, 35, "February 2027 would fit four rows, but a month is five at least");
});
test("agenda keeps the empty days", () => {
  eq(agendaDays("2026-10-30", "2026-11-02").length, 4);
  eq(agendaDays("2026-10-30", "2026-11-02"), ["2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02"]);
  eq(agendaDays("2026-11-02", "2026-10-30"), [], "a backwards range is empty");
});
test("pinPick: the box belongs to the day nearest the line, handing over halfway", () => {
  /* a: 200 tall, b: 50, c: 120 */
  const rows = [{ day: "a", top: 0, h: 200 }, { day: "b", top: 200, h: 50 }, { day: "c", top: 250, h: 120 }];
  eq(pinPick(rows, 0), { day: "a", vis: 200, i: 0 }, "a at the line");
  eq(pinPick(rows, 100), { day: "a", vis: 200, i: 0 }, "halfway through a: a still has it (a tie stays)");
  eq(pinPick(rows, 101), { day: "b", vis: 50, i: 1 }, "past halfway: b's top is nearer");
  eq(pinPick(rows, 225), { day: "b", vis: 50, i: 1 });
  eq(pinPick(rows, 226), { day: "c", vis: 120, i: 2 });
  eq(pinPick(rows, -40), { day: "a", vis: 200, i: 0 }, "above the first row: the first row");
  eq(pinPick(rows, 400), { day: "c", vis: 120, i: 2 }, "past the last row: the last row");
  eq(pinPick([], 10), null);
  /* same heights: the box never changes size, only its day */
  const same = [{ day: "x", top: 0, h: 60 }, { day: "y", top: 60, h: 60 }];
  eq([pinPick(same, 30).vis, pinPick(same, 31).vis, pinPick(same, 31).day], [60, 60, "y"]);
  /* a month header (40px) between a and b: b's top counts from where it really is */
  const hdr = [{ day: "a", top: 0, h: 100 }, { day: "b", top: 140, h: 60 }];
  eq(pinPick(hdr, 70).day, "a", "70 from a, 70 to b: a tie stays");
  eq(pinPick(hdr, 71).day, "b");
  /* a day taller than the room (avail 300): it holds the box anywhere inside, capped */
  const tall = [{ day: "t", top: 0, h: 900 }, { day: "u", top: 900, h: 60 }];
  eq(pinPick(tall, 550, 300), { day: "t", vis: 300, i: 0 }, "inside the tall day");
  eq(pinPick(tall, 750, 300).day, "t", "its end in view: 150 from its resting stretch, 150 to u");
  eq(pinPick(tall, 751, 300).day, "u");
});
test("clamping", () => {
  eq(clampDay("2028-11-01", "2025-10-26", "2028-10-26"), "2028-10-26");
  eq(clampDay("2025-01-01", "2025-10-26", "2028-10-26"), "2025-10-26");
  eq(clampDay("2026-10-26", "2025-10-26", "2028-10-26"), "2026-10-26");
  eq(clampMonth("2028-11", "2025-10-26", "2028-10-26"), "2028-10", "no empty month past the end");
  eq(clampMonth("2025-09", "2025-10-26", "2028-10-26"), "2025-10", "none before the start");
  eq(addMonths("2026-12", 1), "2027-01");
  eq(addMonths("2026-01", -1), "2025-12");
});
test("review focus 3: at the ends of the range, arrows and swipes stop", () => {
  const min = "2025-10-26", max = "2028-10-26";
  eq(clampDay(addDays_("2028-10-26", 7), min, max), "2028-10-26", "next week at the end");
  eq(clampDay(addDays_("2025-10-26", -7), min, max), "2025-10-26", "previous week at the start");
  eq(clampMonth(addMonths("2028-10", 1), min, max), "2028-10", "next month at the end");
  eq(clampMonth(addMonths("2025-10", -1), min, max), "2025-10", "previous month at the start");
});

test("categories map to the seven colour groups (spec section 2)", () => {
  const want = {
    food: ["eating", "drinks"], nights: ["live-music", "clubbing", "birthday", "at-ours", "at-theirs", "celebration", "hangout"], culture: ["cinema", "activity"],
    outdoors: ["beach", "sport", "hike"], travel: ["transport", "accommodation", "business-trip"],
    life: ["work", "visitor", "health", "home"], other: ["none"],
  };
  for (const [g, types] of Object.entries(want)) for (const t of types) eq(categoryGroup(t), g, t);
  eq(categoryGroup("something-new"), "other", "an unlisted category falls to Other");
  eq(categoryGroup(undefined), "other");
  eq(Object.keys(GROUP_OF).sort(), Object.values(want).flat().filter((t) => t !== "none").sort(), "every listed category is mapped, once");
});
test("categories: every catalogue category lands in a group", () => {
  for (const c of CATEGORIES) ok(["food", "nights", "culture", "outdoors", "travel", "life", "other"].includes(categoryGroup(c.type)), c.type);
});

test("strip gestures: sideways moves, down opens, up closes, small movement is a tap", () => {
  eq(stripGesture({ dx: -60, dy: 5 }), "next");
  eq(stripGesture({ dx: 60, dy: -5 }), "prev");
  eq(stripGesture({ dx: 3, dy: 55 }), "open");
  eq(stripGesture({ dx: -3, dy: -55 }), "close");
  eq(stripGesture({ dx: 20, dy: 15 }), null, "a tap that wobbled");
  eq(stripGesture({ dx: 50, dy: 49 }), "prev", "the longer axis wins");
  eq(stripGesture({ dx: 2, dy: 28 }), "open", "a short swipe is enough (Pixel quick settings)");
  eq(stripGesture({ dx: 2, dy: -28 }), "close");
});

test("a sheet closes on a short pull or a light flick, as the Pixel's quick settings", () => {
  const f = makeFling();
  f.reset();
  eq(f.closes(50, 800), true, "50px on a tall sheet closes (it used to need 200)");
  eq(f.closes(40, 800), false, "40px slowly springs back");
  eq(f.closes(30, 100), true, "a quarter of a short sheet");
  f.reset(); f.add(0);
  const t0 = performance.now(); while (performance.now() - t0 < 20) { /* wait */ }
  f.add(12);
  eq(f.closes(12, 800), true, "a light flick down closes whatever the distance");
});

test("review focus 1: a day with three events has one strip emoji and three agenda cards", () => {
  const d = "2026-10-29";
  const evs = [ev("a", d, { activities: [act("eating")] }), ev("b", d, { activities: [act("transport")] }), ev("c", d, { activities: [act("cinema")] })];
  eq(indexByDay(evs).get(d).length, 3, "the agenda lists all three");
  const best = pickDayIcon(indexByDay(evs).get(d), d, { order: DAY_PRIORITY, me: "isa" });
  eq(best.a.type, "transport", "the Grid emoji order's winner is the one emoji the strip shows");
});
test("review focus 2: no time reads All day, a week-long stay reads on each day, the strip keeps its emoji", () => {
  const stay = ev("s", "2026-11-02", { end: "2026-11-08", activities: [act("accommodation")] });
  const idx = indexByDay([stay]);
  eq([...idx.keys()].length, 7, "the stay is on seven days");
  eq(rowMeta(stay, "2026-11-02"), "Check in");
  eq(rowMeta(stay, "2026-11-05"), "All day", "a middle night reads All day");
  eq(rowMeta(stay, "2026-11-08"), "Check out");
  const mid = pickDayIcon(idx.get("2026-11-05"), "2026-11-05", { order: DAY_PRIORITY, me: "isa" });
  ok(mid && mid.a.type === "accommodation", "a middle night still has its emoji in the strip");
  eq(rowMeta(ev("n", "2026-11-02"), "2026-11-02"), "All day", "no time");
  eq(rowMeta(ev("t", "2026-11-02", { startTime: "20:30" }), "2026-11-02"), "20:30");
  eq(rowMeta(ev("t", "2026-11-02", { startTime: "20:30", endTime: "22:00" }), "2026-11-02"), "20:30 to 22:00");
  eq(rowMeta(ev("m", "2026-11-02", { end: "2026-11-04", startTime: "20:30" }), "2026-11-03"), "All day", "a span's later days are all-day");
});

import { wheelNotch, wheelTarget } from "../js/cal-model.js";
import { tick, brrr, calm, brrrPattern, TICK_MS, todayPattern, toToday, LAND_MS } from "../js/haptics.js";
import { CATEGORIES as ICON_CATEGORIES, onlyIcon, categoryOf } from "../js/icons.js";

test("wheel: a classic notch is one step, whatever the lines setting; a trackpad is none", () => {
  eq(wheelNotch({ deltaY: 100, wheelDeltaY: -120 }), 1, "Chrome, 3 lines");
  eq(wheelNotch({ deltaY: 300, wheelDeltaY: -360 }), 1, "Chrome, 9 lines: still one step");
  eq(wheelNotch({ deltaY: -100, wheelDeltaY: 120 }), -1, "up");
  eq(wheelNotch({ deltaY: 3, deltaMode: 1 }), 1, "Firefox reports lines");
  eq(wheelNotch({ deltaY: 7, wheelDeltaY: -7 }), 0, "a trackpad pixel scroll");
  eq(wheelNotch({ deltaY: 53.5, wheelDeltaY: -161 }), 0, "a trackpad flight");
  eq(wheelNotch({ deltaY: 100, wheelDeltaY: -120, ctrlKey: true }), 0, "pinch zoom");
  eq(wheelNotch({ deltaY: 10, deltaX: 100, wheelDeltaY: -120 }), 0, "a sideways scroll");
  eq(wheelNotch({ deltaY: 0 }), 0);
  eq(wheelNotch(null), 0);
});
test("wheel: steps count from the pending target, clamped to the list", () => {
  eq(wheelTarget({ dir: 1, count: 10, current: 3, pending: null }), 4, "one from the row shown");
  eq(wheelTarget({ dir: 1, count: 10, current: 3, pending: 6 }), 7, "a quick spin counts from where the last click went");
  eq(wheelTarget({ dir: -1, count: 10, current: 0, pending: null }), 0, "never before the first");
  eq(wheelTarget({ dir: 1, count: 10, current: 9, pending: null }), 9, "never past the last");
  eq(wheelTarget({ dir: 1, count: 10, current: -1, pending: null }), 1, "no row shown yet counts as the first");
});
test("haptics: a tick, a long buzz, a stop; nothing where vibrate is missing", () => {
  const got = []; const nav = { vibrate: (p) => { got.push(p); return true; } };
  ok(tick(nav)); eq(got[0], TICK_MS);
  ok(brrr(nav)); ok(Array.isArray(got[1]) && got[1].length > 20 && got[1].every((n) => n > 0));
  ok(calm(nav)); eq(got[2], 0);
  eq(tick({}), false); eq(brrr(null), false); eq(calm({}), false);
  eq(tick({ vibrate() { throw new Error("blocked"); } }), false, "a throwing vibrate is swallowed");
  eq(brrrPattern(100, 14, 10), [14, 10, 14, 10, 14, 10, 14, 10, 14, 10]);
});
test("haptics, Today (Isa 08/12/2026): a buzz for the glide, then one firmer tick on landing", () => {
  eq(todayPattern(100), [14, 10, 14, 10, 14, 10, 14, 10, 14, 40, LAND_MS], "the buzz, a short pause, the landing");
  eq(todayPattern(0), TICK_MS, "already there or no motion: a single tick");
  const got = []; const nav = { vibrate: (p) => { got.push(p); return true; } };
  ok(toToday(300, nav)); eq(got[0], todayPattern(300));
  ok(toToday(0, nav)); eq(got[1], TICK_MS);
  eq(toToday(300, {}), false, "nothing where vibrate is missing");
});
test("categories 23/11/2026: At ours, At a friend's, Hangout", () => {
  eq(categoryOf("at-ours").label, "At ours");
  eq(categoryOf("at-theirs").label, "At a friend's");
  eq(categoryOf("hangout").label, "Hangout");
  eq(categoryOf("hangout").icons.map((i) => i.icon), ["🧑‍🤝‍🧑", "🌳", "☀️", "🧺"], "the park icons moved in");
  eq(categoryOf("at-ours").icons.map((i) => i.icon), ["🛋️", "🍽️", "🎲", "🎬", "📺", "🎮"]);
  eq(categoryOf("at-theirs").icons.map((i) => i.icon), ["🚪", "🍽️", "🎲", "🎬", "📺", "🎮"], "a door, then the same alternatives as At ours");
  ok(!ICON_CATEGORIES.some((c) => ["hangout-ours", "dinner-ours", "eating-theirs", "tournament"].includes(c.type)), "the interim categories are gone");
  eq(new Set(ICON_CATEGORIES.map((c) => c.type)).size, ICON_CATEGORIES.length, "every type once");
});
test("categories 23/11/2026: At ours keeps its icons to itself; other changes", () => {
  const owner = new Map();
  for (const c of ICON_CATEGORIES) for (const i of c.icons) { const k = i.icon; owner.set(k, [...(owner.get(k) || []), c.type]); }
  for (const i of categoryOf("at-ours").icons) eq(owner.get(i.icon), i.icon === "🛋️" ? ["at-ours"] : ["at-ours", "at-theirs"], i.icon + " is used by another category");
  eq(categoryOf("cinema").icons.map((i) => i.icon), ["🍿"], "cinema is popcorn only");
  eq(categoryOf("games").type, "none", "Games is gone: an old type reads as Other until its events are migrated");
  ok(!ICON_CATEGORIES.some((c) => ["games", "park"].includes(c.type)), "Games and Park folded into At ours and Hangout");
  ok(categoryOf("health").icons.some((i) => i.icon === "🩻"), "x-ray");
  ok(categoryOf("activity").icons.some((i) => i.icon === "🏆"), "trophy, for a tournament to watch");
});

import { guessCategory, suggestFor } from "../js/guess-category.js";
const g = (t) => { const r = guessCategory(t); return r ? [r.type, r.icon] : null; };
test("guess: real titles from the calendar land in the right category", () => {
  eq(g("Afterwork with Iván"), ["drinks", "🍺"]);
  eq(g("Ramen"), ["eating", "🍴"]);
  eq(g("Brunch Eletronik"), ["eating", "🥞"]);
  eq(g("Tame Impala concert"), ["live-music", "🎶"]);
  eq(g("Aniversário André"), ["birthday", "🎂"]);
  eq(g("Isa's birthday dinner"), ["birthday", "🎂"], "the more specific rule wins");
  eq(g("MongoDB EMEA Offsite"), ["work", "💼"]);
  eq(g("Business trip to Rouen"), ["business-trip", "💼"]);
  eq(g("10K at Roland Garros"), ["sport", "running"]);
  eq(g("Roland Garros semi-final"), ["activity", "🏆"]);
  eq(g("Flight to Porto"), ["transport", "✈️"]);
  eq(g("Train to Madrid"), ["transport", "🚄"]);
  eq(g("Dentista"), ["health", "🦷"]);
  eq(g("Movie night at ours"), ["at-ours", "🛋️"], "At ours: its own default icon");
  eq(g("Picnic in Ciutadella"), ["hangout", "🧺"]);
  eq(g("Cinema Phenomena"), ["cinema", "🍿"]);
});
test("guess: whole words only, accents and case folded, short or empty titles say nothing", () => {
  eq(g("Barcelona"), null, "bar is not inside barcelona");
  eq(g("Wedding de Léa"), ["celebration", "🎉"]);
  eq(g("CUMPLEAÑOS de Sara"), ["birthday", "🎂"]);
  eq(g("Isa's Dirty Thirty"), null);
  eq(g("ab"), null);
  eq(g(""), null);
  eq(g(null), null);
});
test("guess: the form suggests until a person picks or removes a category by hand", () => {
  const eat = { type: "eating", icon: "🍴" };
  eq(suggestFor({ manual: false, title: "Dinner with Sara", current: null }), eat);
  eq(suggestFor({ manual: false, title: "Dinner with Sara", current: eat }), undefined, "nothing to change");
  eq(suggestFor({ manual: false, title: "Concert", current: eat }), { type: "live-music", icon: "🎶" }, "the title changed its mind");
  eq(suggestFor({ manual: false, title: "Hmm", current: eat }), null, "no longer says anything: the suggestion goes");
  eq(suggestFor({ manual: true, title: "Concert", current: eat }), undefined, "picked by hand: never again");
  eq(suggestFor({ manual: true, title: "Concert", current: null }), undefined, "removed by hand: stays empty");
});

import { activitiesOf } from "../js/icons.js";
test("one category per event: category is read first, an old activities list still reads whole", () => {
  eq(activitiesOf({ category: { type: "eating", icon: "🍴" }, activities: [{ type: "drinks" }] }), [{ type: "eating", icon: "🍴" }]);
  eq(activitiesOf({ activities: [{ type: "live-music" }, { type: "transport" }] }).map((a) => a.type), ["live-music", "transport"]);
  eq(activitiesOf({}), []);
  eq(activitiesOf(null), []);
});
test("one category per event: Grid, icons and away read the single category", () => {
  const e = { id: "e1", title: "Dinner", owner: "isa", start: "2026-05-01", category: { type: "eating", icon: "🍴" }, links: [], checklist: [] };
  eq(iconsOf(e, "isa"), ["🍴"]);
  const trip = { ...e, id: "e2", title: "Travel", category: { type: "transport", icon: "🛫" } };
  ok(isAway(trip) && !isAway(e));
  eq(pickDayIcon([e, trip], "2026-05-01", { me: "isa" }).e.id, "e2", "the away category outranks eating");
});
