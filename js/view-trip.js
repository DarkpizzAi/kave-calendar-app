/* Compass: the trip page, New trip and the event page's way into a trip
   (trips, Task 4).

   The page is the "trip" level of the sheet system (sheet.js), like the
   event page: a hero, the trip day by day, To do, Tickets and links, and Add
   to this trip. Edit and New trip are form dialogs (full-screen on a
   phone, as the event form); the pickers are layers over it. The
   writes live in trip-actions.js (tested); this file draws and dispatches.
   Every synced string goes through escapeHtml and every url through
   safeUrl. */
"use strict";

import { escapeHtml as esc, safeUrl, appHref } from "./util.js";
import { todayKey, daysOf, dayOfWeek } from "./dates.js";
import { STATUS_LABEL } from "./model.js";
import { iconsOf, stayRole, shortDate, IDEA_MARK } from "./cal-model.js";
import { membersOf, tripDays, tripEmoji, tripFlags, tripLength, countdown } from "./trip-model.js";
import { saveTripEdit, removeMember, addMember, createTrip, mergeChoices, mergeTripsInto, deleteTrip, tripChoicesFor,
  addChoices, stopsText, whoValue, WHO_CHOICES } from "./trip-actions.js";
import { registerLevel, openLevel, back, topLevel, openLayer, closeLayer, snack } from "./sheet.js";
import { smallDialog, formDialog, newEventForm } from "./view-event.js";
import { ticketsOf, driveTicketLink } from "./tickets.js";
import { store } from "./store.js";
import { ms } from "./chrome-icons.js";

const STATUS_CHOICES = [["idea", "Idea"], ["planned", "Planned"], ["booked", "Booked"], ["cancelled", "Cancelled"]];
const SHORTDOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const SHORTM = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/* nobody chosen yet says nothing (no chip) */
const whoText = (who) => { const w = who || []; return w.length > 1 ? "Isa and Hugo" : w[0] === "hugo" ? "Hugo" : w[0] === "isa" ? "Isa" : ""; };

let data = null;
const me = () => store.state.settings.me;
const findTrip = (id) => data.trips().find((t) => t.id === id) || null;
const findEvent = (id) => data.events().find((e) => e.id === id) || null;
const stamp = () => ({ me: me(), now: new Date() });

/* ---------- the page (pure, tested) ---------- */
/* "Fri 11 - Mon 14 Dec"; across months "Sun 27 Dec - Sun 3 Jan"; a year not
   this one is said at the end */
function spanLong(t, today) {
  const day = (d) => `${SHORTDOW[dayOfWeek(d)]} ${Number(d.slice(8))}`;
  const mon = (d) => SHORTM[Number(d.slice(5, 7)) - 1];
  const year = t.end.slice(0, 4) !== today.slice(0, 4) ? ` ${t.end.slice(0, 4)}` : "";
  if (t.start === t.end) return `${day(t.start)} ${mon(t.start)}${year}`;
  const from = t.start.slice(0, 7) === t.end.slice(0, 7) ? day(t.start) : `${day(t.start)} ${mon(t.start)}`;
  return `${from} - ${day(t.end)} ${mon(t.end)}${year}`;
}

const lead = (inner, plain = true) => `<span class="m3-list-item__lead${plain ? " m3-list-item__lead--plain" : ""} m3-emoji" aria-hidden="true">${inner}</span>`;
const icon = (name) => `<span class="m3-list-item__lead m3-list-item__lead--plain">${ms(name)}</span>`;
const text = (t, sub) => `<div class="m3-list-item__text"><div class="m3-body-l">${esc(t)}</div>${sub ? `<div class="m3-body-m m3-variant">${esc(sub)}</div>` : ""}</div>`;
const heading = (t) => `<h3 class="m3-list-header m3-title-s">${esc(t)}</h3>`;
const grouped = (rows) => `<div class="m3-grouped">${rows.join("")}</div>`;
const addRow = (label, act, ic = "add") =>
  `<button type="button" class="m3-list-item m3-list-item--tap add-row" data-act="${act}">${ms(ic)}<span class="m3-body-l">${esc(label)}</span></button>`;

/* one member: its line opens the event, its end holds Remove from trip */
function memberRow(e, sub, viewer) {
  return `<div class="m3-list-item"><button type="button" class="row-main" data-sact="event" data-id="${esc(e.id)}">`
    + `${lead(iconsOf(e, viewer).map(esc).join(""))}${text(e.title, sub)}</button>`
    + `<button type="button" class="m3-icon-btn" data-act="mrow" data-id="${esc(e.id)}" aria-label="${esc(`More for ${e.title}`)}">${ms("more_vert")}</button></div>`;
}

/* the rows a day draws: a stay shows on its check in and check out days, not its middle nights */
const drawnRows = (day) => day.rows.filter(({ e }) => stayRole(e, day.day) !== "mid");

function dayBlock(day, viewer) {
  const rows = [];
  for (const { e, role } of drawnRows(day)) {
    const sub = role ? role[0].toUpperCase() + role.slice(1) : day.day === e.start && e.startTime ? e.startTime : "";
    rows.push(memberRow(e, sub, viewer));
  }
  if (day.next) {
    const flags = tripFlags(day.next).join("");
    rows.push(`<button type="button" class="m3-list-item m3-list-item--tap" data-act="opentrip" data-id="${esc(day.next.id)}">`
      + `${icon("arrow_forward")}<div class="m3-list-item__text"><div class="m3-body-l">${esc(`On to ${day.next.name}`)}`
      + `${flags ? ` <span class="m3-emoji" aria-hidden="true">${esc(flags)}</span>` : ""}</div></div></button>`);
  }
  const date = `<div class="tday-d"><span class="m3-label-m m3-variant">${SHORTDOW[dayOfWeek(day.day)]}</span>`
    + `<span class="m3-title-m">${Number(day.day.slice(8))}</span></div>`;
  const body = rows.length ? grouped(rows) : '<p class="m3-body-m m3-variant tday-free">Nothing planned</p>';
  return `<div class="tday">${date}<div class="tday-evs">${body}</div></div>`;
}

const tick = (c, attrs, sub) => `<div class="m3-list-item todo${c.done ? " done" : ""}"><button type="button" class="row-main"${attrs} role="checkbox" aria-checked="${!!c.done}">`
  + `<span class="cb${c.done ? " on" : ""}" aria-hidden="true">${c.done ? ms("check") : ""}</span>${text(c.text, sub)}</button></div>`;

export function tripPageHtml(trip, members, trips, today, viewer) {
  const n = tripLength(trip), when = countdown(trip, today);
  const line = [spanLong(trip, today), `${n} ${n === 1 ? "day" : "days"}`, when].filter(Boolean).join(" · ");
  const hero = `<section class="trip-hero" aria-label="${esc(trip.name)}">`
    + `<span class="ev-emo m3-emoji" aria-hidden="true">${esc(tripEmoji(trip, members, viewer))}</span>`
    + `<h3 class="m3-headline-s trip-hero-t${trip.status === "cancelled" ? " cancelled" : ""}">${trip.status === "idea" ? `<span class="m3-emoji" aria-hidden="true">${IDEA_MARK}</span> ` : ""}${esc(trip.name)}</h3>`
    + `<p class="m3-body-l">${esc(line)}</p>`
    + `<p class="ev-meta"><span class="m3-tag">${esc(STATUS_LABEL[trip.status] || "Planned")}</span>`
    + (whoText(trip.who) ? `<span class="m3-tag">${esc(whoText(trip.who))}</span>` : "") + "</p></section>";

  const days = tripDays(trip, members, trips);
  /* from the rows actually drawn: a stay with only middle nights inside the trip still shows, below */
  const shown = new Set(days.flatMap((d) => drawnRows(d).map((r) => r.e.id)));
  const outside = members.filter((e) => !shown.has(e.id));
  const daysHtml = `<div class="tdays">${days.map((d) => dayBlock(d, viewer)).join("")}</div>`
    + (outside.length ? heading("Outside the trip dates") + grouped(outside.map((e) => memberRow(e, shortDate(e.start), viewer))) : "");

  const todos = [
    ...(trip.checklist || []).map((c) => tick(c, ` data-act="ttick" data-c="${esc(c.id)}"`, "")),
    ...members.flatMap((e) => (e.checklist || []).filter((c) => !c.done)
      .map((c) => tick(c, ` data-act="etick" data-id="${esc(e.id)}" data-c="${esc(c.id)}"`, e.title))),
  ];

  const withTickets = members.filter((e) => ticketsOf(e).length || driveTicketLink(e));
  const count = withTickets.reduce((s, e) => s + (ticketsOf(e).length || 1), 0);
  const links = (trip.links || []).map((l) => ({ l, u: l && safeUrl(l.url) })).filter((x) => x.u);
  const tl = [
    count ? `<div class="m3-list-item">${icon("confirmation_number")}${text(`${count} ${count === 1 ? "ticket" : "tickets"}`, withTickets.map((e) => e.title).join(", "))}</div>` : "",
    ...links.map(({ l, u }) => {
      const h = appHref(u);
      const attrs = h === u ? ` href="${esc(u)}" target="_blank" rel="noopener noreferrer"` : ` href="${esc(h)}"`;
      return `<a class="m3-list-item m3-list-item--tap"${attrs}>${icon("link")}${text(l.label && l.label !== "Link" ? l.label : u, u)}`
        + `<span class="m3-list-item__trail">${ms("open_in_new")}</span></a>`;
    }),
  ].filter(Boolean);

  return hero + daysHtml
    + heading("To do") + grouped([...todos, addRow("Add a to-do", "addtodo")])
    + (tl.length ? heading("Tickets and links") + grouped(tl) : "")
    + grouped([addRow("Add to this trip", "addto")]);
}

/* Add to this trip > New event: the form prefilled with the trip's dates and city, in the trip */
export const newEventDefaults = (t) => ({ start: t.start, end: t.end, city: ((t.stops || [])[0] || {}).city || "", trip: t.id });

/* ---------- layers ---------- */
function menu(anchor, label, items, onPick) {
  const layer = openLayer({
    kind: "menu", anchor, label,
    html: items.map(([k, ic, t]) => `<button type="button" role="menuitem" data-m="${esc(k)}">${ms(ic)}<span class="m3-body-l">${esc(t)}</span></button>`).join(""),
    onMount: (el) => el.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-m]");
      if (b) closeLayer(layer, () => onPick(b.dataset.m));
    }),
  });
}

/* a dialog listing choices, one row each, plus a way out */
function listDialog(title, rows, extra, onPick) {
  const layer = openLayer({
    kind: "dialog", label: title, cls: "m3-dialog--basic add-dialog",
    html: `<h2 class="m3-headline-s dlg-title">${esc(title)}</h2><div class="dlg-body">`
      + (rows.length ? grouped(rows.map(([k, em, t, sub]) => `<button type="button" class="m3-list-item m3-list-item--tap" data-pick="${esc(k)}">${lead(esc(em))}${text(t, sub)}</button>`))
        : '<p class="m3-body-m m3-variant">Nothing to choose from yet.</p>')
      + (extra ? grouped([`<button type="button" class="m3-list-item m3-list-item--tap add-row" data-pick="${esc(extra[0])}">${ms("add")}<span class="m3-body-l">${esc(extra[1])}</span></button>`]) : "")
      + '</div><div class="m3-dialog__actions"><button type="button" class="m3-btn m3-btn--text" data-dlg="cancel">Cancel</button></div>',
    onMount: (el) => el.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-pick], [data-dlg]");
      if (!b) return;
      if (b.dataset.dlg) closeLayer(layer);
      else closeLayer(layer, () => onPick(b.dataset.pick));
    }),
  });
}

const report = (r, ok) => { if (typeof r === "string") snack(r); else if (ok) snack(ok); };
const safely = (fn, ok) => { try { report(fn(), ok); } catch (err) { snack(String(err.message || err)); } };

/* New trip: a name, a city, the dates, a status (an idea unless said). Saved
   in one write with the events already in its city and dates; the trip
   page takes the form's place once it is saved. */
export function newTripDialog(defaults = {}) {
  if (!me()) { snack("Choose who you are in Settings first."); return; }
  const start = defaults.start || todayKey();
  const state = { name: defaults.name || "", city: defaults.city || "", start, end: defaults.end && defaults.end >= start ? defaults.end : start,
    status: defaults.status || "idea" };
  let made = null;
  formDialog({
    title: "New trip", okLabel: "Add", state,
    isValid: (s) => !!s.city.trim() && !!s.start && s.end >= s.start,
    onChange: (s) => { if (s.end < s.start) s.end = s.start; },
    fields: [
      { type: "text", key: "city", label: "City", placeholder: "Where it is" },
      { type: "text", key: "name", label: "Name (optional)", placeholder: "The city, or Roland Garros..." },
      { type: "date", key: "start", label: "From" },
      { type: "date", key: "end", label: "To" },
      { type: "chips", key: "status", label: "Status", options: STATUS_CHOICES },
    ],
    submit: (s) => {
      try {
        const r = createTrip(data, s, stamp());
        if (typeof r === "string") return r;
        made = r.trip;
      } catch (err) { return String(err.message || err); }
      return undefined;
    },
    next: () => (made ? { kind: "trip", id: made.id } : null),
  });
}

function editDialog(t) {
  const state = { name: t.name, start: t.start, end: t.end, status: t.status, who: whoValue(t.who), stops: stopsText(t) };
  formDialog({
    title: "Edit trip", okLabel: "Save", state,
    isValid: (s) => !!s.name.trim() && s.end >= s.start && !!s.who,
    onChange: (s) => { if (s.end < s.start) s.end = s.start; },
    fields: [
      { type: "text", key: "name", label: "Name" },
      { type: "date", key: "start", label: "From" },
      { type: "date", key: "end", label: "To" },
      { type: "chips", key: "status", label: "Status", options: STATUS_CHOICES },
      { type: "chips", key: "who", label: "Who is going", options: WHO_CHOICES },
      { type: "text", key: "stops", label: "Cities, separated by commas", placeholder: "London, Porto" },
    ],
    submit: (s) => { try { return saveTripEdit(data, t, s, stamp()); } catch (err) { return String(err.message || err); } },
  });
}

function todoDialog(t) {
  const state = { text: "" };
  smallDialog({
    title: "Add a to-do", okLabel: "Add", state, isValid: (s) => !!s.text.trim(),
    fields: [{ type: "text", key: "text", label: "To-do", placeholder: "Oyster card, travel insurance..." }],
    submit: (s) => {
      const cur = findTrip(t.id);
      if (!cur) return "This trip is no longer here.";
      const item = { id: "c" + Date.now().toString(36), text: s.text.trim(), done: false };
      try { data.saveTrip(cur, { ...cur, checklist: [...(cur.checklist || []), item] }); } catch (err) { return String(err.message || err); }
      return undefined;
    },
  });
}

function confirmDeleteTrip(t) {
  const layer = openLayer({
    kind: "dialog", label: `Delete ${t.name}`, cls: "m3-dialog--basic",
    html: `<span class="m3-empty-state__icon dlg-ic" aria-hidden="true">${ms("delete")}</span><h2 class="m3-headline-s dlg-title dlg-center">Delete ${esc(t.name)}?</h2>`
      + '<p class="m3-body-m m3-variant">Its events stay in the calendar; they just leave the trip.</p>'
      + '<div class="m3-dialog__actions"><button type="button" class="m3-btn m3-btn--text" data-dlg="cancel">Cancel</button>'
      + '<button type="button" class="m3-btn m3-btn--filled" data-dlg="ok">Delete</button></div>',
    onMount: (el) => el.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-dlg]");
      if (!b) return;
      if (b.dataset.dlg === "cancel") { closeLayer(layer); return; }
      closeLayer(layer, () => {
        const cur = findTrip(t.id);
        if (!cur) return;
        const members = membersOf(cur, data.events());
        try {
          const r = deleteTrip(data, cur, stamp());
          if (typeof r === "string") { snack(r); return; }
        } catch (err) { snack(String(err.message || err)); return; }
        back();
        /* Undo puts the trip and its members back as they were */
        snack(`Deleted ${cur.name}`, "Undo", () => safely(() => data.saveAll({
          trips: [[null, cur]],
          events: members.map((m) => [findEvent(m.id), m]).filter(([prev]) => prev),
        })));
      });
    }),
  });
}

function mergeFlow(t) {
  const choices = mergeChoices(t, data.trips());
  if (!choices.length) { snack("No trip starts or ends within a day of this one."); return; }
  listDialog("Merge with another trip", choices.map((o) => [o.id, tripEmoji(o, membersOf(o, data.events()), me()), o.name, spanLong(o, todayKey())]), null,
    (id) => { const o = findTrip(id); if (o) safely(() => mergeTripsInto(data, t, o, stamp()), `Merged ${o.name} into ${t.name}`); });
}

function addToFlow(t) {
  const evs = addChoices(t, data.events(), data.trips());
  listDialog("Add to this trip", evs.map((e) => [e.id, iconsOf(e, me()).join(""), e.title, shortDate(e.start)]), ["new", "New event"], (k) => {
    if (k === "new") {
      const d = newEventDefaults(t);
      newEventForm(d.start, d.end, d);
      return;
    }
    const e = findEvent(k);
    if (e) safely(() => addMember(data, t, e, stamp()), `Added ${e.title}`);
  });
}

/* The event page's "Add to a trip": the live trips its day falls in, and New trip. */
export function openTripChoice(anchor, e) {
  const trips = tripChoicesFor(e, data.trips());
  const last = daysOf(e).slice(-1)[0] || e.start;
  const fresh = () => newTripDialog({ name: e.city ? e.city[0].toUpperCase() + e.city.slice(1) : "", city: e.city || "", start: e.start, end: last, status: e.status === "idea" ? "idea" : "planned" });
  if (!trips.length) { fresh(); return; }
  listDialog("Add to a trip", trips.map((t) => [t.id, tripEmoji(t, membersOf(t, data.events()), me()), t.name, spanLong(t, todayKey())]), ["new", "New trip"], (k) => {
    if (k === "new") { fresh(); return; }
    const t = findTrip(k);
    if (t) safely(() => addMember(data, t, e, stamp()), `Added to ${t.name}`);
  });
}

/* ---------- taps ---------- */
function onAction(b, t) {
  const a = b.dataset.act;
  if (a === "edit") editDialog(t);
  else if (a === "menu") {
    menu(b, "More", [["merge", "merge", "Merge with another trip"], ["delete", "delete", "Delete trip"]],
      (k) => (k === "merge" ? mergeFlow(t) : confirmDeleteTrip(t)));
  } else if (a === "mrow") {
    const e = findEvent(b.dataset.id);
    if (e) menu(b, e.title, [["rm", "remove_circle_outline", "Remove from trip"]],
      () => safely(() => removeMember(data, t, e, stamp()), `Removed ${e.title} from ${t.name}`));
  } else if (a === "opentrip") openLevel({ kind: "trip", id: b.dataset.id });
  else if (a === "addto") addToFlow(t);
  else if (a === "addtodo") todoDialog(t);
  else if (a === "ttick") {
    safely(() => data.saveTrip(t, { ...t, checklist: (t.checklist || []).map((c) => (c.id === b.dataset.c ? { ...c, done: !c.done } : c)) }));
  } else if (a === "etick") {
    const e = findEvent(b.dataset.id);
    if (e) safely(() => data.save(e, { ...e, checklist: (e.checklist || []).map((c) => (c.id === b.dataset.c ? { ...c, done: !c.done } : c)) }));
  }
}

export function initTrip(ctx) {
  data = ctx.data;
  registerLevel("trip", {
    title: (l) => { const t = findTrip(l.id); return t ? t.name : "Trip"; },
    body: (l) => {
      const t = findTrip(l.id);
      return t ? tripPageHtml(t, membersOf(t, data.events()), data.trips(), todayKey(), me())
        : '<p class="m3-body-m m3-variant pad">This trip is no longer here.</p>';
    },
    bar: () => `<button type="button" class="m3-icon-btn" data-act="edit" aria-label="Edit this trip">${ms("edit")}</button>`
      + `<button type="button" class="m3-icon-btn" data-act="menu" aria-label="More">${ms("more_vert")}</button>`,
    onAction: (b) => { const t = findTrip((topLevel() || {}).id); if (t) onAction(b, t); },
  });
}
