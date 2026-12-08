/* Compass: the ticket viewer (stage 4, spec 6.3). A level of the one sheet:
   the ticket's pages full width and scrollable, pinch to zoom inside the
   viewer (Isa, 05/11/2026: a pinch zoomed the whole app; now the pages grow
   in their own box and one finger pans them), a double tap zooms in and out,
   Send a copy in the bar and the sheet's own back
   arrow to leave. The screen is kept awake while it is open, so a QR code
   does not dim at the gate. The Material 3 restyle only changed it (buttons and
   text); what it opens and how it works offline are unchanged.

   The pages come from the phone (Cache Storage, kept by tickets.js), so this
   works with no signal and no Google sign-in. A ticket the phone does not
   hold yet is fetched if there is signal; otherwise it says so plainly. */
"use strict";

import { escapeHtml as esc } from "./util.js";
import { github } from "../github.js";
import { registerLevel, openLevel, back, topLevel, refreshSheet } from "./sheet.js";
import { ticketsOf, readTicket, openStore, originalUrl, repoPath, mimeOf, fileNameOf, PASS_NOTE } from "./tickets.js";

export const NOT_ON_PHONE = "This ticket is not on this phone yet; open Kave Compass once with signal.";

let ctx = null;
let cur = null;      // { t, status: "loading" | "ready" | "missing", urls, original }
let lock = null;     // the screen wake lock while the viewer is open

function release() {
  if (cur) { (cur.urls || []).forEach((u) => URL.revokeObjectURL(u)); cur = null; }
  if (lock) { try { lock.release(); } catch { /* already gone */ } lock = null; }
}

async function keepAwake() {
  try {
    if (lock || !navigator.wakeLock || document.visibilityState !== "visible") return;
    const got = await navigator.wakeLock.request("screen");
    /* the viewer was closed while the request was pending: let it go at once */
    if (!cur) { got.release(); return; }
    lock = got;
    lock.addEventListener("release", () => { lock = null; });
  } catch { /* unsupported or refused: the screen may dim, the ticket still opens */ }
}

/* Open one of an event's stored tickets (the first when tid is not given). */
export async function openTicket(eventId, tid) {
  const e = ctx.data.events().find((x) => x.id === eventId);
  const list = e ? ticketsOf(e) : [];
  const t = list.find((x) => x.id === tid) || list[0];
  if (!t) return;
  release();
  const mine = cur = { t, status: "loading", urls: [], original: null };
  openLevel({ kind: "ticket", id: t.id });
  keepAwake();
  const got = await readTicket(t, { gh: github, store: await openStore() });
  if (cur !== mine) return; // closed (or another ticket opened) meanwhile
  if (got) {
    mine.status = "ready";
    mine.original = got.original;
    mine.urls = got.pages.map((b) => URL.createObjectURL(b));
  } else mine.status = "missing";
  const top = topLevel();
  if (top && top.kind === "ticket") refreshSheet();
}

function body() {
  const note = (t) => `<div class="m3-empty-state"><span class="m3-empty-state__icon"><span class="m3-icon" aria-hidden="true">confirmation_number</span></span><p class="m3-body-m m3-variant">${esc(t)}</p></div>`;
  if (!cur) return note(NOT_ON_PHONE);
  if (cur.status === "loading") return note("Opening the ticket...");
  if (cur.status === "missing") return note(NOT_ON_PHONE);
  if (!cur.urls.length) return note(PASS_NOTE);
  return `<div class="tkv">${cur.urls.map((u, i) =>
    `<img src="${esc(u)}" alt="${esc(cur.t.name || "Ticket")}, page ${i + 1} of ${cur.urls.length}">`).join("")}</div>`;
}

/* The original file, from the phone or (with signal) from the repo. */
async function originalBlob() {
  if (cur.original) return cur.original;
  const store = await openStore();
  try { const b = store && await store.get(originalUrl(cur.t)); if (b) return (cur.original = b); } catch { /* fetch it */ }
  const b = await github.getRaw(repoPath(originalUrl(cur.t)));
  const blob = new Blob([b], { type: mimeOf(cur.t.ext) });
  if (store) { try { await store.put(originalUrl(cur.t), blob, mimeOf(cur.t.ext)); } catch { /* shared anyway */ } }
  return (cur.original = blob);
}

async function sendCopy() {
  const mine = cur;
  if (!mine) return;
  let blob;
  try { blob = await originalBlob(); }
  catch { ctx.banner("The file is not on this phone yet. Open Kave Compass once with signal."); return; }
  const type = mimeOf(mine.t.ext), name = fileNameOf(mine.t);
  const file = new File([blob], name, { type });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
  } catch (err) { if (err && err.name === "AbortError") return; /* else fall back to a download */ }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url; a.download = name; a.rel = "noopener";
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/* ---- pinch to zoom, inside the viewer ----
   The box keeps the page from zooming (touch-action: pan-x pan-y, so the
   browser only scrolls it); two fingers set --z, the pages' width as a
   multiple of the box, and the scroll keeps the point under the fingers
   still. A zoomed box is marked data-no-swipe, so panning down never closes
   the sheet. */
const ZMAX = 4;
let pinch = null;
function setZoom(box, z, cx, cy) {
  const z0 = Number(box.dataset.z || 1);
  z = Math.max(1, Math.min(ZMAX, z));
  const r = box.getBoundingClientRect(), mx = cx - r.left, my = cy - r.top;
  const px = (box.scrollLeft + mx) / z0, py = (box.scrollTop + my) / z0;
  box.dataset.z = String(z);
  box.style.setProperty("--z", String(z));
  box.toggleAttribute("data-no-swipe", z > 1.01);
  box.scrollLeft = px * z - mx;
  box.scrollTop = py * z - my;
}
const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
const mid = (t) => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2];
function wireZoom(root) {
  root.addEventListener("touchstart", (e) => {
    const box = e.target.closest && e.target.closest(".tkv");
    if (!box || e.touches.length !== 2) return;
    pinch = { box, d0: dist(e.touches) || 1, z0: Number(box.dataset.z || 1) };
  }, { passive: true });
  root.addEventListener("touchmove", (e) => {
    if (!pinch || e.touches.length !== 2) return;
    if (e.cancelable) e.preventDefault();
    const [cx, cy] = mid(e.touches);
    setZoom(pinch.box, pinch.z0 * dist(e.touches) / pinch.d0, cx, cy);
  }, { passive: false });
  const done = (e) => { if (pinch && e.touches.length < 2) pinch = null; };
  root.addEventListener("touchend", done, { passive: true });
  root.addEventListener("touchcancel", done, { passive: true });
  root.addEventListener("dblclick", (e) => {
    const box = e.target.closest && e.target.closest(".tkv");
    if (!box) return;
    setZoom(box, Number(box.dataset.z || 1) > 1.01 ? 1 : 2.5, e.clientX, e.clientY);
  });
}

export function initTicketView(c) {
  ctx = c;
  registerLevel("ticket", {
    title: () => (cur && cur.t.name) || "Ticket",
    body,
    bar: () => '<button type="button" class="m3-btn m3-btn--tonal" data-tk-act="send"><span class="m3-icon" aria-hidden="true">share</span>Send a copy</button>',
    onAction: (b) => {
      if (b.dataset.tkAct === "send") sendCopy();
      else if (b.dataset.tkAct === "close") back();
    },
  });
  const root = document.getElementById("sheetRoot");
  wireZoom(root);
  /* A tap on a ticket line (Day, event page, history) opens the viewer. It
     is caught before the sheet's own handler, because a Day line sits inside
     a strip that would otherwise open the event. */
  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-tk]");
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    openTicket(b.dataset.tk, b.dataset.tid);
  }, true);
  /* Leaving the viewer by any road (Back, swipe, Escape) lets the screen sleep. */
  window.addEventListener("popstate", () => setTimeout(() => {
    const top = topLevel();
    if (cur && !(top && top.kind === "ticket")) release();
  }, 0));
  /* a hidden page loses its wake lock: take it again on return */
  document.addEventListener("visibilitychange", () => { if (cur && document.visibilityState === "visible") keepAwake(); });
}
