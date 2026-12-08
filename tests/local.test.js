import { test, eq, throws } from "./run.js";
import { memStorage } from "./helpers.js";
import { createLocal } from "../js/local.js";

const ev = (id, at) => ({ id, updated: { at, by: "isa" } });

test("year cache round-trips", () => {
  const l = createLocal(memStorage());
  l.setYear("2026", { events: [ev("a", "1")], sha: "s", etag: "e" });
  eq(l.getYear("2026").sha, "s");
  eq(l.getYear("2025"), null);
});
test("queue coalesces edits to one event", () => {
  const l = createLocal(memStorage());
  l.enqueue("2026", ev("a", "1"));
  l.enqueue("2026", ev("a", "2"));
  eq(l.pendingFor("2026").map((e) => e.updated.at), ["2"]);
  eq(l.pendingYears(), ["2026"]);
});
test("dequeue keeps an edit made during the flush", () => {
  const l = createLocal(memStorage());
  l.enqueue("2026", ev("a", "1"));
  const flushed = l.pendingFor("2026");
  l.enqueue("2026", ev("a", "2"));
  l.dequeue("2026", flushed);
  eq(l.pendingFor("2026").map((e) => e.updated.at), ["2"]);
});
test("the queue survives a restart", () => {
  const s = memStorage();
  createLocal(s).enqueue("2027", ev("a", "1"));
  eq(createLocal(s).pendingYears(), ["2027"]);
});
test("review: a full storage fails the edit out loud; a full cache stays quiet", async () => {
  const full = { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); } };
  const l = createLocal(full);
  await throws(() => l.enqueue("2026", ev("a", "1")), "storage is full");
  l.setYear("2026", { events: [], sha: null, etag: null });
});
test("corrupt storage starts empty instead of throwing", () => {
  const s = memStorage();
  s.setItem("compass.queue", "{not json");
  eq(createLocal(s).pendingYears(), []);
});

/* Settings > Advanced > On this phone (08/12/2026): what opens with no signal */
import { phoneLines } from "../js/local.js";
import { hapticsState } from "../js/haptics.js";
test("on this phone: years stored, offline open, vibration", () => {
  eq(phoneLines({ years: [{ y: "2026", n: 312 }, { y: "2027", n: 1 }], offline: true, haptics: "allowed" }), [
    ["ok", "2026: 312 events stored"], ["ok", "2027: 1 event stored"],
    ["ok", "Opens with no signal"], ["ok", "Vibration on"],
  ]);
  eq(phoneLines({ years: [], offline: false, haptics: "waiting" }), [
    ["error", "Nothing stored yet: open Compass once with signal"],
    ["warn", "Not ready to open with no signal yet"], ["warn", "Vibration starts after the first tap"],
  ]);
  eq(phoneLines({ years: [], offline: true, haptics: "none" })[2], ["muted", "No vibration on this phone's browser"]);
  eq(phoneLines({ years: [], offline: true, haptics: "blocked" })[2], ["warn", "Vibration blocked by the phone"]);
});
test("haptics state: none, waiting for a tap, blocked, allowed", () => {
  eq(hapticsState({}, null), "none");
  eq(hapticsState({ vibrate() {}, userActivation: { hasBeenActive: false } }, null), "waiting");
  eq(hapticsState({ vibrate() {}, userActivation: { hasBeenActive: true } }, { ok: false }), "blocked");
  eq(hapticsState({ vibrate() {}, userActivation: { hasBeenActive: true } }, { ok: true }), "allowed");
  eq(hapticsState({ vibrate() {} }, null), "allowed");
});
