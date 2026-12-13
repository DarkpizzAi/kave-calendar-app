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

// ---- Task 4: the trip page, New trip, the flows its handlers run ----
const page = await import("../js/view-trip.js").catch((e) => ({ __err: e }));
const pg = (n) => { if (typeof page[n] !== "function") throw new Error(`view-trip.js has no ${n}() ${page.__err ? page.__err.message : ""}`); return page[n]; };
function londonPage(o = {}) {
  const { london, porto, events } = fixture();
  const members = events.filter((e) => ["f1", "s1", "a1", "a2"].includes(e.id)).map((e) => ({ ...e, trip: london.id }));
  const t = { ...london, proposed: [], status: "booked", ...o };
  return { t, members, trips: [t, porto] };
}

test("trip page: hero, day by day with check in, On to Porto", withPlaces(() => {
  const { t, members, trips } = londonPage();
  const html = pg("tripPageHtml")(t, members, trips, "2026-12-10", "isa");
  ok(html.includes("London"), "name"); ok(html.includes("4 days"), "length"); ok(html.includes("tomorrow"), "countdown");
  ok(/check in/i.test(html), "check in"); ok(/check out/i.test(html), "check out"); ok(html.includes("On to Porto"), "on to");
  ok(html.includes("Fri 11 - Mon 14 Dec"), "from - to");
  ok(html.includes("Booked") && html.includes("Isa"), "status and who");
  ok(html.includes("Add to this trip"), "add row");
  ok(!/[\u2013\u2014]/.test(html), "no en or em dash");
}));

test("trip page: an idea's title carries 💡 (look-recap \"Idea marker\")", withPlaces(() => {
  const { t, members, trips } = londonPage({ status: "idea" });
  const html = pg("tripPageHtml")(t, members, trips, "2026-12-10", "isa");
  ok(/<h3[^>]*trip-hero-t[^>]*><span class="m3-emoji" aria-hidden="true">\u{1F4A1}<\/span> London<\/h3>/u.test(html), "💡 before the name");
  ok(!html.includes("\u2754"), "no ❔ left");
  ok(!html.includes(">help<"), "no Material Symbol marker");
}));

test("trip page: an idea member's row shows 💡; the hero tags are plain kit tags", withPlaces(() => {
  const { t, members, trips } = londonPage();
  members[2] = { ...members[2], status: "idea" };
  const html = pg("tripPageHtml")(t, members, trips, "2026-12-10", "isa");
  ok(html.includes('<span class="m3-list-item__lead m3-list-item__lead--plain m3-emoji" aria-hidden="true">\u{1F4A1}</span>'), "💡 lead");
  ok(!html.includes("\u2754"), "no ❔ left on the page");
  ok(!html.includes(">help<"), "no Material Symbol marker on the page");
  ok(!html.includes("ev-status") && html.includes('<span class="m3-tag">Booked</span>'), "plain kit tags");
}));

test("trip page: a javascript: link is dropped, an https one kept, titles escaped", withPlaces(() => {
  const { t, members, trips } = londonPage({ name: "<img src=x onerror=alert(1)>",
    links: [{ label: "Bad", url: "javascript:alert(1)" }, { label: "Guide", url: "https://example.com/guide" }] });
  members[2] = { ...members[2], title: "<img src=y>" };
  const html = pg("tripPageHtml")(t, members, trips, "2026-12-10", "isa");
  ok(!html.includes("javascript:"), "javascript link dropped"); ok(!html.includes("Bad"), "its row too");
  ok(html.includes('href="https://example.com/guide"'), "https kept");
  ok(!html.includes("<img"), "no raw img"); ok(html.includes("&lt;img src=x"), "trip name escaped"); ok(html.includes("&lt;img src=y&gt;"), "event title escaped");
}));

test("trip page: To do lists the trip's own items, then members' open ones labelled with their event", withPlaces(() => {
  const { t, members, trips } = londonPage({ checklist: [{ id: "c1", text: "Oyster card", done: false }] });
  members[2] = { ...members[2], title: "Show", checklist: [{ id: "x1", text: "Print tickets", done: false }, { id: "x2", text: "Old", done: true }] };
  const html = pg("tripPageHtml")(t, members, trips, "2026-12-10", "isa");
  const a = html.indexOf("Oyster card"), b = html.indexOf("Print tickets");
  ok(a > 0 && b > a, "trip item first"); ok(!html.includes(">Old<"), "done member item left out");
}));

test("trip page: a member dated outside the trip still shows, under Outside the trip dates", withPlaces(() => {
  const { t, members, trips } = londonPage();
  members.push(ev("late", { title: "Late dinner", start: "2026-12-20", trip: t.id }));
  const html = pg("tripPageHtml")(t, members, trips, "2026-12-10", "isa");
  ok(html.includes("Outside the trip dates") && html.includes("Late dinner"));
}));

test("tripDays: two live trips start on the end day, the earliest start then id is next", () => {
  const l = trip("tr_aaaaaaaa", {});
  const b = trip("tr_cccccccc", { name: "B", start: "2026-12-14", end: "2026-12-16" });
  const a = trip("tr_bbbbbbbb", { name: "A", start: "2026-12-14", end: "2026-12-20" });
  eq(T.tripDays(l, [], [l, b, a])[3].next.id, "tr_bbbbbbbb");
});

test("claimOnCreate with trips: an event pointing at a dead trip is free; another city in range is not taken", withPlaces(() => {
  const { london, events } = fixture();
  const dangling = ev("d1", { start: "2026-12-12", trip: "tr_gone0000" });
  const dead = ev("d2", { start: "2026-12-12", trip: "tr_dead0000" });
  const live = ev("d3", { start: "2026-12-12", trip: "tr_live0000" });
  const paris = ev("p1", { start: "2026-12-12", city: "paris" });
  const trips = [{ ...trip("tr_dead0000", {}), state: "declined" }, trip("tr_live0000", {})];
  const all = [...events, dangling, dead, live, paris];
  eq(T.claimOnCreate(london, all, trips).map((e) => e.id).sort(), ["a1", "a2", "d1", "d2", "f1", "s1"]);
  eq(T.claimOnCreate(london, all).map((e) => e.id).sort(), ["a1", "a2", "f1", "s1"], "old behaviour without trips");
}));

test("trip flows: edit the name saves one trip with the new name", withPlaces(() => {
  const { london, events } = fixture();
  const data = fakeData([london], events);
  const err = act("saveTripEdit")(data, london, { name: "London again", start: london.start, end: london.end, status: "booked", who: "both", stops: "London, Porto" }, { me, now });
  eq(err, undefined);
  const [, prev, next] = data.calls[0];
  eq(data.calls[0][0], "saveTrip"); ok(prev === london);
  eq(next.name, "London again"); eq(next.who, ["isa", "hugo"]); eq(next.stops, [{ city: "london", country: "GB" }, { city: "porto", country: "PT" }]);
  ok(/end before start/i.test(act("saveTripEdit")(data, london, { name: "x", start: "2026-12-14", end: "2026-12-11", status: "booked", who: "isa", stops: "" }, { me, now })), "end before start refused");
}));

test("trip flows: remove a member, then add it back", withPlaces(() => {
  const { london, events } = fixture();
  const tagged = events.map((e) => (e.id === "a1" ? { ...e, trip: london.id } : e));
  const data = fakeData([london], tagged);
  act("removeMember")(data, london, tagged.find((e) => e.id === "a1"), { me, now });
  let p = data.calls[0][1];
  eq(p.trips[0][1].removed, ["a1"]); eq(p.events.map(([prev, n]) => [prev.id, n.trip]), [["a1", null]]);
  const out = p.events[0][1];
  const data2 = fakeData([p.trips[0][1]], tagged.map((e) => (e.id === "a1" ? out : e)));
  act("addMember")(data2, p.trips[0][1], out, { me, now });
  p = data2.calls[0][1];
  eq(p.trips[0][1].removed, []); eq(p.events[0][1].trip, london.id);
}));

test("trip flows: New trip Cruise 2027-04-03..07 as an idea, one saveAll, claims the events in its dates", () => {
  const evs = [ev("c1", { city: "cruise", start: "2027-04-04" }), ev("c2", { city: "cruise", start: "2027-05-01" })];
  const data = fakeData([], evs);
  const r = act("createTrip")(data, { name: "Cruise", city: "Cruise", start: "2027-04-03", end: "2027-04-07", status: "idea" }, { me, now });
  ok(r && r.trip, "returns the trip"); eq(data.calls.length, 1); eq(data.calls[0][0], "saveAll");
  const p = data.calls[0][1];
  eq(p.trips[0][0], null); const t = p.trips[0][1];
  eq([t.name, t.status, t.state, t.start, t.end], ["Cruise", "idea", "trip", "2027-04-03", "2027-04-07"]);
  eq(t.stops, [{ city: "cruise", country: "" }]);
  eq(p.events.map(([prev, n]) => [prev.id, n.trip]), [["c1", t.id]]);
  ok(typeof act("createTrip")(fakeData([], []), { name: "", city: "", start: "2027-04-03", end: "2027-04-07", status: "idea" }, { me, now }) === "string", "no name refused");
  const rg = fakeData([], []);
  ok(typeof act("createTrip")(rg, { name: "Roland Garros", city: "", start: "2027-05-30", end: "2027-05-31", status: "idea" }, { me, now }) === "string", "a name is not a city");
  eq(rg.calls.length, 0);
  act("createTrip")(rg, { name: "", city: " Paris ", start: "2027-05-30", end: "2027-05-31", status: "idea" }, { me, now });
  const pt = rg.calls[0][1].trips[0][1];
  eq([pt.name, pt.stops], ["Paris", [{ city: "paris", country: "" }]], "the name defaults to the city");
});

test("trip flows: merge lists adjacent live trips, merges in one saveAll; delete keeps events", withPlaces(() => {
  const { london, porto, events } = fixture();
  const far = trip("tr_ffffffff", { name: "Far", start: "2027-03-01", end: "2027-03-04" });
  eq(act("mergeChoices")(london, [london, porto, far, { ...porto, id: "tr_dddddddd", state: "suggested" }]).map((t) => t.id), [porto.id]);
  const data = fakeData([london, porto], events);
  act("mergeTripsInto")(data, london, porto, { me, now });
  const p = data.calls[0][1];
  eq(data.calls[0][0], "saveAll");
  eq(p.trips.map(([prev, n]) => [prev.id, n.id, !!n.deleted]), [[london.id, london.id, false], [porto.id, porto.id, true]]);
  eq(p.events.map(([, n]) => [n.id, n.trip]), [["hop", london.id], ["home", london.id]]);
  const d = fakeData([london, porto], events);
  act("deleteTrip")(d, porto, { me, now });
  const q = d.calls[0][1];
  eq(q.trips[0][1].deleted, true); eq(q.events.map(([, n]) => [n.id, n.trip, !!n.deleted]), [["hop", null, false], ["home", null, false]]);
}));

test("trip flows: Add to a trip lists live trips covering the event; Add to this trip lists free events in its dates", withPlaces(() => {
  const { london, porto, events } = fixture();
  const sug = { ...porto, id: "tr_eeeeeeee", state: "suggested" };
  eq(act("tripChoicesFor")(ev("x", { start: "2026-12-14" }), [london, porto, sug]).map((t) => t.id), [london.id, porto.id]);
  const inLondon = events.map((e) => (e.id === "a1" ? { ...e, trip: london.id } : e));
  eq(act("addChoices")(london, inLondon, [london, porto]).map((e) => e.id), ["s1", "f1", "a2"], "by day, untimed first");
}));

// ---- Task 4 review fixes ----
test("trip page fix: Add to this trip > New event prefills the trip's dates and city, in the trip", () => {
  const { london } = fixture();
  eq(pg("newEventDefaults")(london), { start: "2026-12-11", end: "2026-12-14", city: "london", trip: london.id });
  eq(pg("newEventDefaults")({ ...london, stops: [] }).city, "");
});

test("trip page fix: a stay spanning the whole trip (only middle nights inside) still shows", withPlaces(() => {
  const { t, members, trips } = londonPage();
  members.push(stay("big", { title: "Long stay", start: "2026-12-10", end: "2026-12-15", trip: t.id }));
  const html = pg("tripPageHtml")(t, members, trips, "2026-12-01", "isa");
  ok(html.includes("Long stay"), "the stay is listed");
  ok(html.indexOf("Long stay") > html.indexOf("Outside the trip dates"), "under Outside the trip dates");
}));

test("trip page fix: who [] shows nobody, and an edit saves only what was chosen", withPlaces(() => {
  const { t, members, trips } = londonPage({ who: [] });
  const html = pg("tripPageHtml")(t, members, trips, "2026-12-01", "isa");
  ok(!/m3-tag">Isa</.test(html), "no Isa tag for nobody");
  eq(act("whoValue")([]), ""); eq(act("whoValue")(["hugo"]), "hugo"); eq(act("whoValue")(["isa", "hugo"]), "both");
  const data = fakeData([t], []);
  const base = { name: "London", start: t.start, end: t.end, status: "booked", stops: "London" };
  ok(typeof act("saveTripEdit")(data, t, { ...base, who: "" }, { me, now }) === "string", "nobody chosen is not saved as Isa");
  eq(data.calls.length, 0);
  act("saveTripEdit")(data, t, { ...base, who: "hugo" }, { me, now });
  eq(data.calls[0][2].who, ["hugo"]);
}));

test("trip page fix: the trip level redraws on new data (refreshable, like the event page)", async () => {
  const { refreshable } = await import("../js/sheet.js");
  ok(refreshable({ kind: "trip", id: "tr_aaaaaaaa" }), "trip"); ok(refreshable({ kind: "event", id: "x" }), "event");
});
// ---- final review fixes ----
const placesMod = await import("../js/places.js");

test("final review: the sweep record survives accept, edit, and validateTrip", withPlaces(() => {
  const { london, events } = fixture();
  const rec = { at: "2026-12-01T09:00:00Z", start: london.start, end: london.end, status: london.status };
  const sug = { ...london, state: "suggested", source: { kind: "sweep" }, sweep: rec };
  const w = T.acceptWrites(sug, events, me, now);
  eq(w.trip.sweep, rec, "Accept keeps what the sweep wrote, so it is not a person's edit");
  eq(w.trip.updated.by, "isa"); eq(T.validateTrip(w.trip), []);
  const data = fakeData([w.trip], []);
  act("saveTripEdit")(data, w.trip, { name: "London", start: "2026-12-11", end: "2026-12-15", status: "booked", who: "isa", stops: "London" }, { me, now });
  eq(data.calls[0][2].sweep, rec, "an edit keeps the record; its new end is what tells the sweep a person changed it");
  eq(data.calls[0][2].end, "2026-12-15");
}));

test("final review: deleting a trip keeps its former members on the tombstone", withPlaces(() => {
  const { porto, events } = fixture();
  const d = T.deleteTripWrites(porto, events, me, now);
  eq(d.trip.deleted, true); eq(d.trip.proposed, ["hop", "home"]);
  eq(d.events.map((e) => [e.id, e.trip]), [["hop", null], ["home", null]]);
}));

test("final review: trip stops are spelt as the hub spells cities", withPlaces(() => {
  eq(typeof placesMod.citySlug, "function", "places.js exports citySlug");
  const s = placesMod.citySlug;
  eq([s("New York"), s("Málaga"), s(" Idanha-a-Nova "), s("São Paulo"), s(""), s(null)], ["new-york", "malaga", "idanha-a-nova", "sao-paulo", "", ""]);
  setPlaces({ "new-york": "US", london: "GB" });
  eq(act("parseStops")("New York, London, new york"), [{ city: "new-york", country: "US" }, { city: "london", country: "GB" }]);
  eq(act("parseStops")("Málaga"), [{ city: "malaga", country: "" }]);
  eq(act("stopsText")({ stops: [{ city: "new-york" }, { city: "london" }] }), "New York, London");
  const data = fakeData([], [ev("ny1", { city: "new york", start: "2027-02-02" }), ev("ny2", { city: "new-york", start: "2027-02-03" })]);
  const r = act("createTrip")(data, { name: "", city: "New York", start: "2027-02-01", end: "2027-02-05", status: "idea" }, { me, now });
  eq(r.trip.stops, [{ city: "new-york", country: "US" }]); eq(r.trip.name, "New York");
  eq(data.calls[0][1].events.map(([, n]) => n.id).sort(), ["ny1", "ny2"], "an event spelt the old way still joins");
}));
