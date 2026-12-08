/* Compass: haptics for the agenda (Isa, 23/11/2026). A gentle tick for each
   new day that passes the pin line, and a steady buzz ("goes brrrr") while the
   list is racing. navigator.vibrate exists on Android's browsers and installed
   web apps, not on iOS; everywhere else these do nothing. Pure except for the
   one navigator call, so the tests can pass a fake. */
"use strict";

export const TICK_MS = 8;
/* the buzz: 14ms on, 10ms off, long enough for a hard fling; calm() ends it early */
export const brrrPattern = (total = 1500, on = 14, off = 10) => {
  const p = [];
  for (let t = 0; t < total; t += on + off) p.push(on, off);
  return p;
};

let last = null; // the last buzz asked for: { ok, at }, for Settings > Advanced
const vib = (nav, p) => {
  let ok = false;
  try { ok = !!(nav && typeof nav.vibrate === "function" && nav.vibrate(p)); } catch (e) { ok = false; }
  if (p !== 0 && nav && typeof nav.vibrate === "function") last = { ok, at: Date.now() };
  return ok;
};
export const lastVibe = () => last;

/* Why there may be no buzz. Chrome refuses vibrate() until the page has had a
   tap (a scroll or a swipe is not one), so a session that only ever scrolled
   is silent: "waiting". "blocked": the last ask came back false after a tap. */
export const hapticsState = (nav, lastAsk) => {
  if (!nav || typeof nav.vibrate !== "function") return "none";
  if (nav.userActivation && !nav.userActivation.hasBeenActive) return "waiting";
  if (lastAsk && !lastAsk.ok) return "blocked";
  return "allowed";
};
const real = () => (typeof navigator === "undefined" ? null : navigator);

export const tick = (nav = real()) => vib(nav, TICK_MS);
export const brrr = (nav = real()) => vib(nav, brrrPattern());
export const calm = (nav = real()) => vib(nav, 0);

/* Today (Isa, 08/12/2026): tapping Today buzzes for as long as the agenda
   glides there, then gives one firmer tick when today lands on the line. The
   buzz's last gap is stretched so the landing reads as its own beat. Already
   on today, or with reduced motion (no glide), it is a single tick. */
export const LAND_MS = 24;
export const todayPattern = (ms) => {
  if (!(ms > 0)) return TICK_MS;
  const p = brrrPattern(ms);
  p[p.length - 1] = 40;
  p.push(LAND_MS);
  return p;
};
export const toToday = (ms, nav = real()) => vib(nav, todayPattern(ms));
