import { test, eq, ok } from "./run.js";
import { setPlaces, getPlaces } from "../js/places.js";
import * as T from "../js/trip-model.js";

const me = "isa", now = new Date("2026-12-01T10:00:00Z");
const ev = (id, o) => ({ id, title: id, owner: "isa", start: "2026-12-11", end: null, startTime: "", status: "planned",
  category: { type: "none", icon: "📌" }, city: "london", checklist: [], trip: null, deleted: false, ...o });
const flight = (id, o) => ev(id, { category: { type: "transport", icon: "✈️" }, ...o });
const stay = (id, o) => ev(id, { category: { type: "accommodation", icon: "🏨" }, ...o });
const trip = (id, o) => ({ id, name: "London", stops: [{ city: "london", country: "GB" }], start: "2026-12-11", end: "2026-12-14",
  status: "planned", state: "trip", who: ["isa"], owner: "isa", proposed: [], removed: [], checklist: [], links: [], notes: "",
  source: { kind: "app" }, deleted: false, ...o });

function fixture() {
  const london = trip("tr_aaaaaaaa", { proposed: ["f1", "s1", "a1", "a2"] });
  const porto = trip("tr_bbbbbbbb", { name: "Porto", stops: [{ city: "porto", country: "PT" }], start: "2026-12-14", end: "2026-12-27" });
  const events = [
    flight("f1", { start: "2026-12-11", startTime: "08:00" }),
    stay("s1", { start: "2026-12-11", end: "2026-12-14" }),
    ev("a1", { start: "2026-12-12" }), ev("a2", { start: "2026-12-13" }),
    flight("hop", { start: "2026-12-14", city: "porto", trip: porto.id }),
    flight("home", { start: "2026-12-27", city: "barcelona", trip: porto.id }),
  ];
  return { london, porto, events };
}
const withPlaces = (fn) => () => { const old = getPlaces(); setPlaces({ london: "GB", porto: "PT", barcelona: "ES" }); try { fn(); } finally { setPlaces(old); } };

test("trips: newTrip shape and validation", withPlaces(() => {
  const t = T.newTrip({ name: " Weekend ", start: "2026-12-11", end: "2026-12-12", stops: [{ city: "london", country: "GB" }] }, { me, now });
  ok(/^tr_[0-9a-f]{8}$/.test(t.id)); eq(t.state, "trip"); eq(t.source, { kind: "app" }); eq(t.who, ["isa"]); eq(t.name, "Weekend");
  eq(T.validateTrip(t), []);
  eq(T.newTrip({ name: "x", owner: "shared", start: "2026-12-11" }, { me, now }).who, ["isa", "hugo"]);
  ok(T.validateTrip({ ...t, name: "", end: "2026-12-01" }).length >= 2);
}));

test("trips: acceptWrites tags exactly the proposed events", withPlaces(() => {
  const { london, events } = fixture();
  const r = T.acceptWrites(london, events, me, now);
  eq(r.trip.state, "trip"); eq(r.trip.proposed, []);
  eq(r.events.map((e) => e.id), ["f1", "s1", "a1", "a2"]);
  ok(r.events.every((e) => e.trip === london.id && e.updated.by === me));
}));

test("trips: members, counts, tripOf", withPlaces(() => {
  const { london, porto, events } = fixture();
  const m = T.membersOf(porto, events);
  eq(m.map((e) => e.id), ["hop", "home"]);
  const l = T.membersOf(london, T.acceptWrites(london, events, me, now).events.concat(events.filter((e) => !london.proposed.includes(e.id))));
  eq(T.tripCounts(l), { transport: 1, stay: 1, things: 2, todos: 0 });
  eq(T.tripCounts([ev("x", { checklist: [{ done: false }, { done: true }] })]).todos, 1);
  eq(T.tripOf(m[0], [london, porto]).id, porto.id);
  eq(T.tripOf(m[0], [{ ...porto, deleted: true }]), null);
  eq(T.tripOf(m[0], [{ ...porto, state: "declined" }]), null);
}));

test("trips: flags and emoji", withPlaces(() => {
  const { london, porto } = fixture();
  eq(T.tripFlags({ stops: [...london.stops, ...porto.stops, ...london.stops] }), ["🇬🇧", "🇵🇹"]);
  eq(T.tripFlags({ stops: [{ city: "barcelona", country: "ES" }] }), []);
  eq(T.tripEmoji(london, [], "isa"), "🇬🇧");
  const nowhere = trip("tr_cccccccc", { stops: [{ city: "nowhere", country: "" }] });
  eq(T.tripEmoji(nowhere, [flight("z", {})], "isa"), "✈️");
  eq(T.tripEmoji(nowhere, [ev("q", { category: { type: "none", icon: "📌" } })], "isa"), "📌");
  eq(T.tripEmoji(nowhere, [], "isa"), "✈️");
}));

test("trips: length and countdown", () => {
  const l = trip("t", {});
  eq(T.tripLength(l), 4);
  eq(T.countdown(l, "2026-12-10"), "tomorrow"); eq(T.countdown(l, "2026-12-12"), "now");
  eq(T.countdown(l, "2026-12-15"), ""); eq(T.countdown(l, "2026-12-05"), "in 6 days");
});

test("trips: tripDays roles and On to next", withPlaces(() => {
  const { london, porto, events } = fixture();
  const members = events.filter((e) => ["f1", "s1", "a1", "a2"].includes(e.id));
  const days = T.tripDays(london, members, [london, porto]);
  eq(days.length, 4);
  eq(days[0].rows.map((r) => [r.e.id, r.role]), [["f1", ""], ["s1", "check in"]]);
  eq(days[3].rows.map((r) => [r.e.id, r.role]), [["s1", "check out"]]);
  eq(days[3].next.id, porto.id); ok(!days[0].next);
}));

test("trips: tripsInMonth across New Year, suggestions, declined, backfill", () => {
  const ny = trip("a", { start: "2026-12-27", end: "2027-01-03" });
  eq(T.tripsInMonth([ny], "2026-12").length, 1); eq(T.tripsInMonth([ny], "2027-01").length, 1); eq(T.tripsInMonth([ny], "2027-02").length, 0);
  const sug = { ...ny, id: "b", state: "suggested" };
  eq(T.tripsInMonth([sug], "2026-12").length, 1); eq(T.tripsInMonth([sug], "2027-01").length, 0);
  eq(T.tripsInMonth([{ ...ny, state: "declined" }], "2026-12").length, 0);
  eq(T.tripsInMonth([{ ...sug, source: { kind: "sweep", backfill: true } }], "2026-12").length, 0);
});

test("trips: decline, remove and add round-trip", withPlaces(() => {
  const { london, events } = fixture();
  eq(T.declineTrip(london, me, now).state, "declined");
  const e = { ...events[0], trip: london.id };
  const out = T.removeFromTrip(e, london, me, now);
  eq(out.event.trip, null); eq(out.trip.removed, ["f1"]);
  const back = T.addToTrip(out.event, out.trip, me, now);
  eq(back.event.trip, london.id); eq(back.trip.removed, []);
}));

test("trips: mergeTrips and deleteTripWrites", withPlaces(() => {
  const { london, porto, events } = fixture();
  const r = T.mergeTrips(london, porto, events, me, now);
  eq(r.trip.stops.map((s) => s.city), ["london", "porto"]);
  eq([r.trip.start, r.trip.end], ["2026-12-11", "2026-12-27"]);
  eq(r.events.map((e) => e.id), ["hop", "home"]); ok(r.events.every((e) => e.trip === london.id));
  eq(r.gone.deleted, true); eq(T.tripFlags(r.trip), ["🇬🇧", "🇵🇹"]);
  const d = T.deleteTripWrites(porto, events, me, now);
  eq(d.trip.deleted, true); ok(d.events.length === 2 && d.events.every((e) => e.trip === null));
}));

test("trips: claimOnCreate skips events in another live trip", withPlaces(() => {
  const { london, events } = fixture();
  const taken = ev("t1", { start: "2026-12-12", trip: "tr_other000" });
  const got = T.claimOnCreate(london, [...events, taken, ev("out", { start: "2026-12-20" })]);
  eq(got.map((e) => e.id).sort(), ["a1", "a2", "f1", "s1"]);
}));

// ---- trip-actions (ruling R3): one path to answer a suggestion ----
const actions = await import("../js/trip-actions.js").catch(() => ({}));
const act = (n) => { if (typeof actions[n] !== "function") throw new Error(`trip-actions.js has no ${n}()`); return actions[n]; };
function fakeData(trips, events) {
  const calls = [];
  return {
    calls, trips: () => trips, events: () => events,
    saveAll(p) { calls.push(["saveAll", p]); return { trips: p.trips.map((x) => x[1]), events: p.events.map((x) => x[1]) }; },
    saveTrip(prev, next) { calls.push(["saveTrip", prev, next]); return next; },
  };
}

test("trip-actions: pairsFor pairs each write with the current record, null when new", () => {
  const { london, events } = fixture();
  const data = fakeData([london], events);
  const w = T.acceptWrites(london, events, me, now);
  const p = act("pairsFor")({ ...w, events: [...w.events, ev("brand-new", {})] }, data);
  ok(p.trips[0][0] === london, "trip prev is the stored trip");
  eq(p.events.map(([prev, next]) => [prev && prev.id, next.id]), [["f1", "f1"], ["s1", "s1"], ["a1", "a1"], ["a2", "a2"], [null, "brand-new"]]);
  const fresh = T.newTrip({ name: "New", start: "2026-12-20" }, { me, now });
  eq(act("pairsFor")({ trip: fresh, events: [] }, data).trips[0][0], null, "a new trip has no prev");
});

test("trip-actions: yes saves the trip and its proposed events in one saveAll, skipping one already in another live trip", () => {
  const { london, porto, events } = fixture();
  const sug = { ...london, state: "suggested", proposed: ["f1", "s1", "a1", "a2", "hop"] };
  const data = fakeData([sug, porto], events);
  act("answerSuggestion")(data, sug, true, { me, now });
  eq(data.calls.length, 1); eq(data.calls[0][0], "saveAll");
  const p = data.calls[0][1];
  eq(p.trips.map(([, n]) => [n.id, n.state]), [[london.id, "trip"]]);
  eq(p.events.map(([, n]) => n.id), ["f1", "s1", "a1", "a2"], "hop is Porto's: left untouched");
  ok(p.events.every(([prev, n]) => prev && prev.id === n.id && n.trip === london.id));
});

test("trip-actions: no declines through saveTrip, events untouched", () => {
  const { london, events } = fixture();
  const sug = { ...london, state: "suggested" };
  const data = fakeData([sug], events);
  const out = act("answerSuggestion")(data, sug, false, { me, now });
  eq(data.calls.map((c) => c[0]), ["saveTrip"]);
  ok(data.calls[0][1] === sug, "prev is the stored record");
  eq(out.state, "declined");
});
