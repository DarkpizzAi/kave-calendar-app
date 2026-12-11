import { test, eq, ok } from "./run.js";
import { fakeGh } from "./helpers.js";
import * as insights from "../js/view-insights.js";
import * as actions from "../js/trip-actions.js";
import * as calendar from "../js/calendar.js";
const { stubLink } = insights;
import { ticketWall } from "../js/insights-data.js";
import { answerKey, answerPath, mergeOutbox, queueLines, answeredKeys, cleanupCounts, pruneSent, pruneIfFresh, compactStamp, flushOutbox, ANSWERS_DIR } from "../js/cleanup.js";

const ans = (card, line, value = "isa", at = "2026-10-25T10:00:00Z") => ({ card, line, action: "accepted", value, by: "isa", at });
const note = (card, text, at = "2026-10-25T10:00:00Z") => ({ card, line: "all", action: "freetext", text, by: "hugo", at });
const queue = { cards: [
  { id: "cu_a", lines: [{ key: "going", options: ["isa", "hugo", "both"] }, { key: "paid", options: ["isa", "hugo", "both"] }] },
  { id: "cu_b", lines: [{ key: "going", options: ["isa", "hugo", "both"] }] },
] };

test("answerPath: one file per card line, in cleanup-answers", () => {
  eq(answerPath(ans("cu_a", "paid")), `${ANSWERS_DIR}/cu_a-paid.json`);
  eq(answerPath(note("cu_a", "x")), `${ANSWERS_DIR}/cu_a-all.json`);
  eq(answerPath(ans("../x", "a/b")), `${ANSWERS_DIR}/___x-a_b.json`);
});

test("mergeOutbox: the same card and line keeps the newer answer, others stay", () => {
  const a = ans("cu_a", "going", "isa"), b = ans("cu_a", "paid", "hugo"), c = ans("cu_a", "going", "both");
  const out = mergeOutbox(mergeOutbox([a], b), c);
  eq(out.map(answerKey), ["cu_a-paid", "cu_a-going"]);
  eq(out[1].value, "both");
});

test("queueLines lists every question of every card", () => {
  eq(queueLines(queue), [{ card: "cu_a", line: "going" }, { card: "cu_a", line: "paid" }, { card: "cu_b", line: "going" }]);
  eq(queueLines(null), []);
});

test("answeredKeys ignores free-text notes", () => {
  eq([...answeredKeys([ans("cu_a", "going")], [note("cu_b", "hi")])], ["cu_a-going"]);
});

test("cleanupCounts: to answer, applying, done", () => {
  const log = { answers: [
    { card: "x", line: "going", appliedAt: "2026-10-20T08:00:00Z" },   // in window
    { card: "y", line: "paid", at: "2026-09-25T08:00:00Z" },          // 30 days: in
    { card: "z", line: "paid", appliedAt: "2026-09-24T08:00:00Z" },   // 31 days: out
  ] };
  const c = cleanupCounts({ queue, outbox: [ans("cu_a", "going")], sent: [ans("cu_b", "going")], log }, "2026-10-25");
  eq(c, { toAnswer: 1, applying: 2, done: 2 });
});

test("cleanupCounts: a written answer whose line left the queue is not applying; an empty state is zeros", () => {
  const c = cleanupCounts({ queue, outbox: [], sent: [ans("cu_gone", "going")], log: null }, "2026-10-25");
  eq(c, { toAnswer: 3, applying: 0, done: 0 });
  eq(cleanupCounts({ queue: null, outbox: [], sent: [], log: null }, "2026-10-25"), { toAnswer: 0, applying: 0, done: 0 });
});

test("cleanupCounts: an answer both in the outbox and written counts once", () => {
  const a = ans("cu_a", "going");
  eq(cleanupCounts({ queue, outbox: [a], sent: [a], log: null }, "2026-10-25").applying, 1);
});

test("pruneSent: applied lines go, a note stays a day", () => {
  const now = Date.parse("2026-10-25T12:00:00Z");
  const kept = pruneSent([ans("cu_a", "going"), ans("cu_gone", "going"), note("cu_a", "new", "2026-10-25T06:00:00Z"), note("cu_a", "old", "2026-10-23T06:00:00Z")], queue, now);
  eq(kept.map((a) => a.card + "/" + a.line), ["cu_a/going", "cu_a/all"]);
  eq(kept[1].text, "new");
});

test("flushOutbox: creates each answer file with no sha and empties the outbox", async () => {
  const gh = fakeGh();
  const out = await flushOutbox(gh, [ans("cu_a", "going"), note("cu_a", "Hugo pays flights")]);
  eq(out.outbox, []);
  eq(out.sent.length, 2);
  eq(out.error, null);
  eq(gh.files[`${ANSWERS_DIR}/cu_a-going.json`].json.value, "isa");
  eq(gh.files[`${ANSWERS_DIR}/cu_a-all.json`].json.text, "Hugo pays flights");
});

test("flushOutbox: a file that already exists is overwritten (conflict, then get and put)", async () => {
  const path = `${ANSWERS_DIR}/cu_a-going.json`;
  const gh = fakeGh({ [path]: { json: ans("cu_a", "going", "hugo"), sha: "old", etag: "e" } });
  const out = await flushOutbox(gh, [ans("cu_a", "going", "both")]);
  eq(out.outbox, []);
  eq(gh.files[path].json.value, "both");
});

test("flushOutbox: offline keeps everything, in order, and reports it", async () => {
  const gh = { async putFile() { const e = new Error("offline"); e.gh = "offline"; throw e; }, async getFile() { throw new Error("unused"); } };
  const box = [ans("cu_a", "going"), ans("cu_b", "going")];
  const out = await flushOutbox(gh, box);
  eq(out.outbox, box);
  eq(out.sent, []);
  eq(out.error, "offline");
});

test("flushOutbox: one failing answer does not block the next", async () => {
  const gh = fakeGh();
  const real = gh.putFile;
  gh.putFile = async (path, v, sha, m) => {
    if (path.includes("cu_a-going")) { const e = new Error("boom"); e.gh = "notFound"; throw e; }
    return real(path, v, sha, m);
  };
  const out = await flushOutbox(gh, [ans("cu_a", "going"), ans("cu_b", "going")]);
  eq(out.outbox.map(answerKey), ["cu_a-going"]);
  eq(out.sent.map(answerKey), ["cu_b-going"]);
  ok(out.error === "notFound");
});

test("two free-text notes on one card keep distinct keys and paths", () => {
  const n = (at) => ({ card: "cu_a", line: "all", stamp: compactStamp(at), action: "freetext", text: at, by: "isa", at });
  const a = n("2026-10-25T21:33:01.123Z"), b = n("2026-10-25T21:40:09.000Z");
  eq(compactStamp(a.at), "20261025T213301Z");
  const box = mergeOutbox(mergeOutbox([], a), b);
  eq(box.length, 2);
  ok(answerPath(a) !== answerPath(b));
  eq(answerPath(a), `${ANSWERS_DIR}/cu_a-all-20261025T213301Z.json`);
});

test("pruneIfFresh: a failed queue read keeps sent as it was", () => {
  const now = Date.parse("2026-10-25T12:00:00Z");
  const sent = [ans("cu_gone", "going")];
  eq(pruneIfFresh(sent, null, false, now), sent);
  eq(pruneIfFresh(sent, queue, true, now), []);
});

test("a malformed queue never throws", () => {
  eq(queueLines({ cards: "oops" }), []);
  eq(queueLines({ cards: {} }), []);
});

test("the rendered wall ticket is a Drive link in a new tab, with no viewer hook", () => {
  const url = "https://drive.google.com/file/d/abc/view";
  const e = { id: "e1", title: "Old gig", start: "2026-03-01", end: "2026-03-01", status: "planned", activities: [{ type: "live-music", icon: "x" }], city: "barcelona", venue: "", owner: "shared", links: [{ label: "Ticket", url }] };
  const w = ticketWall([e], "2026-10-25", "isa")[0];
  const box = document.createElement("div");
  box.innerHTML = stubLink(w);
  const a = box.firstElementChild;
  eq(a.tagName, "A");
  eq(a.getAttribute("href"), url);
  eq(a.getAttribute("target"), "_blank");
  ok(a.getAttribute("rel").includes("noopener"));
  ok(![...a.attributes].some((t) => t.name.startsWith("data-")), "no data- hook on the ticket");
  ok(!a.querySelector("[data-ins],[data-sact],[data-ia]"));
});

/* ---- To confirm (trips): suggestions first, answered in one place ---- */
const me = "isa", now = new Date("2026-12-10T10:00:00Z");
const need = (m, n) => { if (typeof m[n] !== "function") throw new Error(`${n}() is missing`); return m[n]; };
const tev = (id, o) => ({ id, title: `Item ${id}`, owner: "isa", start: "2026-12-11", end: null, startTime: "", status: "planned",
  category: { type: "none", icon: "📌" }, city: "london", checklist: [], trip: null, deleted: false, ...o });
const tflight = (id, o) => tev(id, { category: { type: "transport", icon: "✈️" }, ...o });
const ttrip = (id, o) => ({ id, name: "London", stops: [{ city: "london", country: "GB" }], start: "2026-12-11", end: "2026-12-14",
  status: "planned", state: "suggested", who: ["isa"], owner: "isa", proposed: [], removed: [], checklist: [], links: [], notes: "",
  source: { kind: "sweep" }, deleted: false, ...o });
const back = (id, o) => ttrip(id, { name: `Past ${id}`, start: "2025-03-01", end: "2025-03-04", source: { kind: "sweep", backfill: true }, ...o });
const confirmFix = () => {
  const events = [tflight("f1"), tev("s1", { start: "2026-12-12" }), tflight("p1", { start: "2026-12-20", city: "porto" })];
  const london = ttrip("tr_aaaaaaaa", { proposed: ["f1", "s1"] });
  const porto = ttrip("tr_bbbbbbbb", { name: "Porto", stops: [{ city: "porto", country: "PT" }], start: "2026-12-20", end: "2026-12-22", proposed: ["p1"] });
  return { events, london, porto };
};
const html = (s) => { const b = document.createElement("div"); b.innerHTML = s; return b; };
function fakeData(trips, events) {
  const d = { calls: [], trips: () => trips, events: () => events,
    saveAll(p) { d.calls.push(p); for (const [prev, next] of p.trips) trips = trips.filter((t) => t.id !== next.id).concat([next]);
      for (const [, next] of p.events) events = events.map((e) => (e.id === next.id ? next : e)); return {}; },
    saveTrip(prev, next) { trips = trips.filter((t) => t.id !== next.id).concat([next]); return next; } };
  return d;
}

test("To confirm: nothing waiting gives an empty string", () => {
  const f = confirmFix();
  eq(need(insights, "toConfirmHtml")([], f.events, me), "");
  eq(insights.toConfirmHtml([{ ...f.london, state: "trip" }, { ...f.porto, state: "declined" }, { ...f.porto, deleted: true }], f.events, me), "");
});

test("To confirm: two suggestions give two cards with the two answers", () => {
  const f = confirmFix();
  const b = html(need(insights, "toConfirmHtml")([f.london, f.porto], f.events, me));
  ok(b.textContent.includes("To confirm"), "the heading");
  const cards = b.querySelectorAll(".sug");
  eq(cards.length, 2);
  eq([...cards].map((c) => c.dataset.trip), [f.london.id, f.porto.id]);
  eq([...cards[0].querySelectorAll("button")].map((x) => [x.dataset.act, x.dataset.id, x.textContent.trim()]),
    [["trip-no", f.london.id, "Not a trip"], ["trip-yes", f.london.id, "Make it a trip"]]);
  ok(cards[0].textContent.includes("Suggested trip") && cards[0].textContent.includes("London") && cards[0].textContent.includes("11 - 14 Dec"));
  ok(cards[0].textContent.includes("1 journey") && cards[0].textContent.includes("1 thing to do"), "counts");
});

test("To confirm: three backfill suggestions are one Past trips card with Accept all and an expand", () => {
  const f = confirmFix();
  const bs = [back("tr_11111111"), back("tr_22222222"), back("tr_33333333")];
  const b = html(insights.toConfirmHtml([f.london, ...bs], f.events, me));
  eq(b.querySelectorAll(".sug").length, 1, "the backfill ones are not individual cards");
  const past = b.querySelector(".past");
  ok(past.textContent.includes("Past trips · 3"));
  eq([...past.querySelectorAll("button")].map((x) => x.textContent.trim()).filter((t) => t === "Accept all").length, 1);
  ok(past.querySelector('[data-act="trip-yes-all"]'), "Accept all hook");
  eq(past.querySelectorAll('[data-act="trip-yes"]').length, 0, "collapsed: no per-trip buttons");
  const open = html(insights.toConfirmHtml(bs, f.events, me, { pastOpen: true }));
  eq(open.querySelectorAll('.past [data-act="trip-yes"]').length, 3);
  eq(open.querySelectorAll('.past [data-act="trip-no"]').length, 3);
  ok(open.textContent.includes("To confirm") && open.querySelector(".past"), "backfill only still shows the section");
});

test("Brand fixes: suggestion and Past trips are the kit's filled card, the past rows grouped rows", () => {
  const f = confirmFix();
  const bs = [back("tr_11111111"), back("tr_22222222")];
  const b = html(insights.toConfirmHtml([f.london, ...bs], f.events, me, { pastOpen: true }));
  ok(b.querySelector(".sug").matches(".m3-card.m3-card--filled"), "suggestion: filled card");
  ok(b.querySelector(".past").matches(".m3-card.m3-card--filled"), "Past trips: filled card");
  eq(b.querySelectorAll(".m3-grouped > .past-row").length, 2, "past rows are grouped rows");
});

test("To confirm: every trip string is escaped", () => {
  const f = confirmFix();
  const out = insights.toConfirmHtml([{ ...f.london, name: "<img src=x onerror=alert(1)>" }], f.events, me);
  ok(!out.includes("<img"));
});

test("To confirm: the other person's suggestion still shows, the viewer decides only the flag fallback", () => {
  const f = confirmFix();
  eq(html(insights.toConfirmHtml([f.london], f.events, "hugo")).querySelectorAll(".sug").length, 1);
});

test("Accept all: one saveAll with every backfill trip, an event in two trips goes to the first, one already in a live trip is left", () => {
  const events = [tev("a", { start: "2025-03-02" }), tev("b", { start: "2025-03-03" }), tev("c", { start: "2025-03-02", trip: "tr_live0000" })];
  const live = ttrip("tr_live0000", { state: "trip", start: "2025-03-01", end: "2025-03-04" });
  const t1 = back("tr_11111111", { proposed: ["a", "c"] }), t2 = back("tr_22222222", { proposed: ["a", "b"] });
  const data = fakeData([live, t1, t2], events);
  need(actions, "answerAllSuggestions")(data, [t1, t2], { me, now });
  eq(data.calls.length, 1, "one save");
  eq(data.calls[0].trips.map(([, n]) => [n.id, n.state]), [[t1.id, "trip"], [t2.id, "trip"]]);
  eq(data.calls[0].events.map(([, n]) => [n.id, n.trip]), [["a", t1.id], ["b", t2.id]]);
});

test("answered in one place, gone from both: Insights and Year drop the card once the shared path answers", () => {
  const f = confirmFix();
  const data = fakeData([f.london, f.porto], f.events);
  const year = () => html(calendar.yearRowHtml("2026-12", { all: data.events(), trips: data.trips(), me, today: "2026-12-10" }));
  eq(html(insights.toConfirmHtml(data.trips(), data.events(), me)).querySelectorAll(".sug").length, 2);
  eq(year().querySelectorAll(".sug").length, 2, "Year shows both");
  actions.answerSuggestion(data, f.london, true, { me, now });
  eq(html(insights.toConfirmHtml(data.trips(), data.events(), me)).querySelectorAll(".sug").length, 1, "Insights lost London");
  eq(year().querySelectorAll(".sug").length, 1, "Year lost London");
  actions.answerSuggestion(data, f.porto, false, { me, now });
  eq(insights.toConfirmHtml(data.trips(), data.events(), me), "", "declined: gone");
  eq(year().querySelectorAll(".sug").length, 0);
});
