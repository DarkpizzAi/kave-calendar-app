import { test, eq, ok, throws } from "./run.js";
import { memStorage, fakeGh } from "./helpers.js";
import { createLocal } from "../js/local.js";
import { createSync, pathFor, probeToken } from "../js/sync.js";

const ev = (id, at, extra = {}) => ({ id, title: id + at, updated: { at, by: "isa" }, deleted: false, ...extra });
const file = (events, n = 1) => ({ json: { schema: 1, year: 2026, events }, sha: "s" + n, etag: "e" + n });

test("loadYear reads and caches; a 304 costs nothing", async () => {
  const gh = fakeGh({ [pathFor("2026")]: file([ev("a", "1")]) });
  const local = createLocal(memStorage());
  const s = createSync({ gh, local });
  eq((await s.loadYear("2026")).map((e) => e.id), ["a"]);
  eq((await s.loadYear("2026")).map((e) => e.id), ["a"]);
  eq(local.getYear("2026").etag, "e1");
});
test("a missing year file is an empty year, not an error", async () => {
  const s = createSync({ gh: fakeGh({}), local: createLocal(memStorage()) });
  eq(await s.loadYear("2019"), []);
});
test("flush creates the file when it does not exist yet", async () => {
  const gh = fakeGh({});
  const local = createLocal(memStorage());
  local.enqueue("2026", ev("a", "1"));
  await createSync({ gh, local }).flushYear("2026");
  eq(gh.files[pathFor("2026")].json.events.map((e) => e.id), ["a"]);
  eq(local.pendingYears(), []);
});
test("a concurrent save from the other phone keeps both edits (Review Focus 4)", async () => {
  const gh = fakeGh({ [pathFor("2026")]: file([ev("a", "1")]) });
  const local = createLocal(memStorage());
  local.enqueue("2026", ev("b", "2"));
  gh.beforePut = async () => {
    gh.files[pathFor("2026")] = file([ev("a", "1"), ev("c", "3")], 9);
  };
  await createSync({ gh, local }).flushYear("2026");
  eq(gh.files[pathFor("2026")].json.events.map((e) => e.id), ["a", "b", "c"]);
});
test("a year move flushes both files; a failure keeps the queue (Review Focus 2)", async () => {
  const gh = fakeGh({ [pathFor("2026")]: file([ev("a", "1", { start: "2026-12-30" })]) });
  const local = createLocal(memStorage());
  local.enqueue("2027", ev("a", "2", { start: "2027-01-02" }));
  local.enqueue("2026", { id: "a", deleted: true, deletedAt: "2", movedTo: "2027", updated: { at: "2", by: "isa" } });
  const s = createSync({ gh, local });
  const realPut = gh.putFile;
  gh.putFile = async (p, v, sha) => { if (p === pathFor("2026")) { const e = new Error("offline"); e.gh = "offline"; throw e; } return realPut(p, v, sha); };
  const r = await s.syncNow(["2026", "2027"]);
  eq(r.ok, false);
  eq(local.pendingYears(), ["2026"]);
  gh.putFile = realPut;
  eq((await s.syncNow(["2026", "2027"])).ok, true);
  eq(local.pendingYears(), []);
});
test("review: a year that fails to upload still lets every year download", async () => {
  const gh = fakeGh({ [pathFor("2027")]: file([ev("other-phone", "5")]) });
  const local = createLocal(memStorage());
  local.enqueue("2026", ev("a", "1"));
  gh.putFile = async () => { const e = new Error("conflict"); e.gh = "conflict"; e.status = 409; throw e; };
  const r = await createSync({ gh, local }).syncNow(["2027"]);
  eq([r.ok, r.error.gh], [false, "conflict"], "the upload failure is still reported");
  eq(local.getYear("2027").events.map((e) => e.id), ["other-phone"], "and the other year arrived anyway");
  eq(local.pendingYears(), ["2026"], "the failed edit stays queued");
});
test("review: a download that started before a save's upload never overwrites it", async () => {
  const gh = fakeGh({ [pathFor("2026")]: file([ev("a", "1")]) });
  const local = createLocal(memStorage());
  const s = createSync({ gh, local });
  const realGet = gh.getFile;
  let release;
  const held = new Promise((res) => { release = res; });
  gh.getFile = async (p, o) => { gh.getFile = realGet; const r = await realGet(p, o); await held; return r; };
  const slow = s.loadYear("2026");          // reads the old file, then waits
  local.enqueue("2026", ev("b", "2"));
  await s.flushYear("2026");                // the save lands first
  release();
  await slow;
  eq(local.getYear("2026").events.map((e) => e.id), ["a", "b"], "the cache still holds the save");
});
test("the syncing latch clears after a throw", async () => {
  const gh = fakeGh({});
  gh.getFile = async () => { throw new Error("boom"); };
  const s = createSync({ gh, local: createLocal(memStorage()) });
  eq((await s.syncNow(["2026"])).ok, false);
  eq(s.syncing(), false);
});
test("gives up after three conflicts and keeps the queue", async () => {
  const gh = fakeGh({ [pathFor("2026")]: file([]) });
  const local = createLocal(memStorage());
  local.enqueue("2026", ev("a", "1"));
  gh.putFile = async () => { const e = new Error("conflict"); e.gh = "conflict"; e.status = 409; throw e; };
  await throws(() => createSync({ gh, local }).flushYear("2026"));
  eq(local.pendingYears(), ["2026"]);
});

test("review I1: an edit queued while a sync runs is sent by that sync's rerun", async () => {
  const gh = fakeGh({});
  const local = createLocal(memStorage());
  const sync = createSync({ gh, local });
  const rec = (id) => ({ id, title: id, start: "2026-10-01", deleted: false, updated: { at: "2026-09-24T10:00:0" + id.length + "Z", by: "isa" } });
  local.enqueue("2026", rec("a"));
  const first = sync.syncNow([]);
  local.enqueue("2026", rec("bb"));
  const second = await sync.syncNow([]);
  ok(second.skipped, "the latch skips the second call");
  await first;
  eq(gh.files["calendar/data/compass/events-2026.json"].json.events.map((e) => e.id).sort(), ["a", "bb"]);
  eq(local.pendingYears(), []);
});

/* The token check reads a JSON events file: getFile parses what it reads,
   and a markdown file once made every good token read as a failure. */
const probeGh = (files) => ({
  asked: [], token: "",
  setToken(t) { this.token = t; },
  async getFile(path) {
    this.asked.push(path);
    if (files[path] === "401") { const e = new Error("no"); e.gh = "unauthorized"; throw e; }
    if (!files[path]) { const e = new Error("nf"); e.gh = "notFound"; throw e; }
    return { json: JSON.parse(files[path]), sha: "s" };
  },
});
test("probeToken: a token that reads this year's events file works", async () => {
  const gh = probeGh({ [pathFor(2026)]: '{"events":[]}' });
  eq((await probeToken("t", gh, 2026)).ok, true);
  eq([gh.token, gh.asked], ["t", [pathFor(2026)]]);
});
test("probeToken: early January falls back to last year's file", async () => {
  const gh = probeGh({ [pathFor(2026)]: '{"events":[]}' });
  eq((await probeToken("t", gh, 2027)).ok, true);
  eq(gh.asked, [pathFor(2027), pathFor(2026)]);
});
test("probeToken: a rejected token fails with its kind, and does not try again", async () => {
  const gh = probeGh({ [pathFor(2026)]: "401" });
  const r = await probeToken("bad", gh, 2026);
  eq([r.ok, r.error.gh, gh.asked.length], [false, "unauthorized", 1]);
});
test("probeToken: a token that reaches neither file fails as not found", async () => {
  const r = await probeToken("t", probeGh({}), 2026);
  eq([r.ok, r.error.gh], [false, "notFound"]);
});

/* ---- trips.json beside the year files ---- */
const trip = (id, at, extra = {}) => ({ id, name: "Trip " + id, stops: [], start: "2026-06-01", end: "2026-06-05",
  status: "planned", state: "trip", who: ["isa"], owner: "isa", proposed: [], removed: [], checklist: [], links: [], notes: "",
  source: { kind: "app" }, updated: { at, by: "isa" }, deleted: false, ...extra });

test("trips: pathFor('trips') is trips.json", () => {
  eq(pathFor("trips"), "calendar/data/compass/trips.json");
  eq(pathFor("2026"), "calendar/data/compass/events-2026.json");
});
test("trips: loadYear('trips') reads json.trips and caches it", async () => {
  const gh = fakeGh({ [pathFor("trips")]: { json: { schema: 1, trips: [trip("tr_00000001", "1")] }, sha: "t1", etag: "te1" } });
  const local = createLocal(memStorage());
  eq((await createSync({ gh, local }).loadYear("trips")).map((t) => t.id), ["tr_00000001"]);
  eq(local.getYear("trips").sha, "t1");
});
test("trips: a flush of the trips queue PUTs {schema, trips} and merges the remote", async () => {
  const gh = fakeGh({ [pathFor("trips")]: { json: { schema: 1, trips: [trip("tr_00000002", "1")] }, sha: "t1", etag: "te1" } });
  const local = createLocal(memStorage());
  local.enqueue("trips", trip("tr_00000001", "2"));
  await createSync({ gh, local }).flushYear("trips");
  const body = gh.files[pathFor("trips")].json;
  eq(body.schema, 1);
  eq(body.trips.map((t) => t.id), ["tr_00000001", "tr_00000002"]);
  ok(!("events" in body) && !("year" in body), "no events or year key in trips.json");
  eq(local.pendingYears(), []);
});
test("trips: a missing trips.json is created by the first flush", async () => {
  const gh = fakeGh({});
  const local = createLocal(memStorage());
  local.enqueue("trips", trip("tr_00000001", "2"));
  await createSync({ gh, local }).flushYear("trips");
  eq(gh.files[pathFor("trips")].json.trips.length, 1);
});
test("trips: year files still write {schema, year, events}", async () => {
  const gh = fakeGh({});
  const local = createLocal(memStorage());
  local.enqueue("2026", ev("a", "1"));
  await createSync({ gh, local }).flushYear("2026");
  const body = gh.files[pathFor("2026")].json;
  eq([body.year, body.events.length, "trips" in body], [2026, 1, false]);
});
test("trips: cachedYears never lists trips", () => {
  const local = createLocal(memStorage());
  local.setYear("trips", { events: [], sha: "s", etag: "e" });
  local.setYear("2026", { events: [], sha: "s", etag: "e" });
  eq(local.cachedYears(), ["2026"]);
});
