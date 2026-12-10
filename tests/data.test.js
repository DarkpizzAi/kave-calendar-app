import { test, eq, ok, throws } from "./run.js";
import { memStorage } from "./helpers.js";
import { createLocal } from "../js/local.js";
import { createData } from "../js/data.js";
import { createSync } from "../js/sync.js";
import { fakeGh } from "./helpers.js";

/* A sync that never answers the network: data.js must show edits without it. */
const idleSync = () => ({ calls: 0, async loadYear() { this.calls++; }, async syncNow() { return { ok: true }; } });
const base = (id, start, extra = {}) => ({ id, title: id, owner: "shared", start, end: null, activities: [], deleted: false,
  updated: { at: "2026-01-01T00:00:00.000Z", by: "isa" }, ...extra });
function setup(me = "isa") {
  const local = createLocal(memStorage());
  let t = Date.parse("2026-09-24T10:00:00Z");
  const data = createData({ sync: idleSync(), local, now: () => new Date(t += 1000), me: () => me });
  return { local, data };
}

test("data: save refuses without who am I, and queues nothing", async () => {
  const { local, data } = setup("");
  await throws(() => data.save(null, base("a", "2026-10-01")));
  eq(local.pendingYears(), []);
});
test("data: a save shows at once and queues its year", () => {
  const { local, data } = setup();
  data.save(null, base("a", "2026-10-01"));
  eq(data.events().map((e) => e.id), ["a"]);
  eq(local.pendingYears(), ["2026"]);
  eq(data.events()[0].updated.by, "isa");
});
test("data: a year move shows one copy and queues both years", () => {
  const { local, data } = setup();
  const a = data.save(null, base("a", "2026-12-30"));
  data.save(a, { ...a, start: "2027-01-02" });
  eq(data.events().map((e) => e.start), ["2027-01-02"]);
  eq(local.pendingYears(), ["2026", "2027"]);
});
test("data: remove hides, undoRemove brings back", () => {
  const { data } = setup();
  const a = data.save(null, base("a", "2026-10-01"));
  const gone = data.remove(a);
  eq(data.events().length, 0);
  data.undoRemove(gone);
  eq(data.events().map((e) => e.id), ["a"]);
});
test("data: ensureYear shows the cache before the network answers", async () => {
  const { local, data } = setup();
  local.setYear("2026", { events: [base("c", "2026-05-05")], sha: "s", etag: "e" });
  let seen = null;
  data.subscribe(() => { if (seen === null) seen = data.events().map((e) => e.id); });
  await data.ensureYear("2026");
  eq(seen, ["c"]);
  ok(data.loadedYears().includes("2026"));
});

test("F31: a year cached with events as a keyed object, not an array, still shows (not silently dropped)", async () => {
  const { local, data } = setup();
  /* a legacy or corrupt cache shape: an id-keyed map instead of the array
     sync.js always writes. Before the fix, view()'s mergeEvents(cached, ...)
     threw synchronously on cached.map, the rejection was swallowed by
     calendar.js's ensureYear().catch(() => {}), and the year's events never
     reached data.events() -- the real cause behind F31's blank heat-strip. */
  local.setYear("2026", { events: { c: base("c", "2026-09-05") }, sha: "s", etag: "e" });
  await data.ensureYear("2026");
  eq(data.events().map((e) => e.id), ["c"]);
});
test("F31: a year cached with events as null or a string reads as empty, not a throw", async () => {
  const { local, data } = setup();
  local.setYear("2026", { events: null, sha: "s", etag: "e" });
  await data.ensureYear("2026");
  eq(data.events(), []);
});

/* ---- final review fixes ---- */
test("review C1: an event moved to another year and back, with a sync in between, is still there", async () => {
  /* the move's marker must reach the server first: in the queue alone the
     newer record simply replaces it */
  const local = createLocal(memStorage());
  const sync = createSync({ gh: fakeGh({}), local });
  let t = Date.parse("2026-09-24T10:00:00Z");
  const data = createData({ sync, local, now: () => new Date(t += 1000), me: () => "isa" });
  const a = data.save(null, base("a", "2026-12-30"));
  await data.sync(["2026", "2027"]);
  const moved = data.save(a, { ...a, start: "2027-01-02" });
  await data.sync(["2026", "2027"]);
  data.save(moved, { ...moved, start: "2026-12-31" });
  await data.sync(["2026", "2027"]);
  eq(data.events().map((e) => e.start), ["2026-12-31"]);
});
test("review I3: a save with no event id is refused (the event vanished under the form)", async () => {
  const { local, data } = setup();
  await throws(() => data.save(undefined, { title: "x", start: "2026-10-01" }));
  eq(local.pendingYears(), []);
});

/* ---- trips ---- */
const tr = (id, extra = {}) => ({ id, name: "Trip " + id, stops: [], start: "2026-12-27", end: "2027-01-03", status: "planned",
  state: "suggested", who: ["isa"], owner: "isa", proposed: [], removed: [], checklist: [], links: [], notes: "",
  source: { kind: "sweep" }, updated: { at: "2026-01-01T00:00:00.000Z", by: "isa" }, deleted: false, ...extra });

test("trips: saveAll queues the trip and two events in two years before any network call, and shows them at once", () => {
  const { local, data } = setup();
  const t = tr("tr_00000001");
  const a = base("a", "2026-12-28"), b = base("b", "2027-01-02");
  const out = data.saveAll({ trips: [[null, { ...t, state: "trip" }]], events: [[null, a], [null, b]] });
  eq(local.pendingYears(), ["2026", "2027", "trips"]);
  eq(data.trips().map((x) => [x.id, x.state]), [["tr_00000001", "trip"]]);
  eq(data.events().map((e) => e.id).sort(), ["a", "b"]);
  eq([out.trips.length, out.events.length], [1, 2]);
  ok(out.trips[0].updated.by === "isa" && out.events[0].updated.at > "2026-09", "stamped");
});
test("trips: saveAll notifies once and syncs once, with trips in the list", () => {
  const local = createLocal(memStorage());
  const calls = [];
  const sync = { async loadYear() {}, async syncNow(ys) { calls.push(ys); return { ok: true }; } };
  const data = createData({ sync, local, now: () => new Date(), me: () => "isa" });
  let n = 0; data.subscribe(() => n++);
  data.saveAll({ trips: [[null, tr("tr_00000001")]], events: [[null, base("a", "2026-12-28")]] });
  eq(n, 1);
  eq(calls.length, 1);
  ok(calls[0].includes("trips"));
});
test("trips: saveAll refuses without who am I, and queues nothing", async () => {
  const { local, data } = setup("");
  await throws(() => data.saveAll({ trips: [[null, tr("tr_00000001")]], events: [] }));
  eq(local.pendingYears(), []);
});
test("trips: saveAll moves an event across years like save", () => {
  const { local, data } = setup();
  const a = data.save(null, base("a", "2026-12-30"));
  data.saveAll({ trips: [], events: [[a, { ...a, start: "2027-01-02" }]] });
  eq(data.events().map((e) => e.start), ["2027-01-02"]);
  eq(local.pendingYears(), ["2026", "2027"]);
});
test("trips: events() never contains a trip, and trips are not a loaded year", () => {
  const { data } = setup();
  data.saveTrip(null, tr("tr_00000001"));
  data.save(null, base("a", "2026-10-01"));
  eq(data.events().map((e) => e.id), ["a"]);
  eq(data.loadedYears(), ["2026"]);
  eq(data.syncYears().includes("trips"), false);
});
test("trips: saveTrip stamps, and a deleted trip is left out of trips()", () => {
  const { data } = setup();
  const t = data.saveTrip(null, tr("tr_00000001"));
  eq(t.updated.by, "isa");
  data.saveTrip(t, { ...t, deleted: true });
  eq(data.trips(), []);
});
test("trips: ensureTrips loads the cache first and the network after; sync() also loads trips", async () => {
  const local = createLocal(memStorage());
  local.setYear("trips", { events: [tr("tr_00000009")], sha: "s", etag: "e" });
  const loads = [];
  const sync = { async loadYear(y) { loads.push(y); }, async syncNow() { return { ok: true }; } };
  const data = createData({ sync, local, now: () => new Date(), me: () => "isa" });
  const p = data.ensureTrips();
  eq(data.trips().map((x) => x.id), ["tr_00000009"], "cache at once");
  await p;
  eq(loads, ["trips"]);
});
test("trips: a trips.json round trip through the real sync", async () => {
  const gh = fakeGh({});
  const local = createLocal(memStorage());
  const data = createData({ sync: createSync({ gh, local }), local, now: () => new Date(), me: () => "isa" });
  data.saveTrip(null, tr("tr_00000001"));
  await data.sync([]);
  eq(gh.files["calendar/data/compass/trips.json"].json.trips.map((x) => x.id), ["tr_00000001"]);
  eq(local.pendingYears(), []);
  eq(data.trips().length, 1);
});

test("trips: the sync after save, remove and undoRemove also refreshes the trips list", async () => {
  for (const step of ["save", "remove", "undoRemove"]) {
    const local = createLocal(memStorage());
    let pull = false;
    const sync = { async loadYear() {}, async syncNow() { if (pull) local.setYear("trips", { events: [tr("tr_0000000" + step.length)], sha: "s", etag: "e" }); return { ok: true }; } };
    const data = createData({ sync, local, now: () => new Date(), me: () => "isa" });
    const a = data.save(null, base("a", "2026-10-01"));
    await Promise.resolve(); await Promise.resolve();
    let gone = null;
    if (step === "undoRemove") gone = data.remove(a);
    pull = true;
    if (step === "save") data.save(a, { ...a, title: "b" });
    else if (step === "remove") data.remove(a);
    else data.undoRemove(gone);
    await new Promise((r) => setTimeout(r, 0));
    eq(data.trips().map((x) => x.id), ["tr_0000000" + step.length], step);
  }
});
