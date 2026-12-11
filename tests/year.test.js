import { test, eq, ok } from "./run.js";
import * as icons from "../js/icons.js";
import { withYear } from "../js/model.js";
const { iconFor, categoryOf, CATEGORIES } = icons;
// A namespace import: a function not written yet fails its own test, not the whole page.
const isOneEmoji = (s) => icons.isOneEmoji(s);
const setExtraIcons = (a) => icons.setExtraIcons(a);
const showsInYear = (e) => icons.showsInYear(e);

test("isOneEmoji: one pictographic grapheme, flags and ZWJ families included", () => {
  ok(isOneEmoji("🥟"), "a food emoji");
  ok(isOneEmoji("🇵🇹"), "a flag is two regional indicators, one grapheme");
  ok(isOneEmoji("👩‍👩‍👧"), "a ZWJ family is one grapheme");
  ok(!isOneEmoji(""), "empty");
  ok(!isOneEmoji("ab"), "two letters");
  ok(!isOneEmoji("🥟🥟"), "two emoji");
  ok(!isOneEmoji("<b>"), "markup");
  ok(!isOneEmoji("1"), "a digit is not pictographic");
  ok(!isOneEmoji(undefined), "not a string");
});

test("iconFor draws a custom one-emoji icon as it is, and still falls back for anything else", () => {
  eq(iconFor({ type: "eating", icon: "🥟" }, { owner: "isa" }, "isa"), "🥟", "a custom emoji is kept");
  eq(iconFor({ type: "eating", icon: "<img>" }, { owner: "isa" }, "isa"), "🍴", "markup falls back to the first icon");
  eq(iconFor({ type: "eating", icon: "🥟🥟" }, { owner: "isa" }, "isa"), "🍴", "two emoji fall back to the first icon");
});

test("showsInYear follows the category default, or the event's own switch", () => {
  eq(showsInYear({ category: { type: "live-music" } }), true, "live music is on by default");
  eq(showsInYear({ category: { type: "eating" } }), false, "eating is off by default");
  eq(showsInYear({ category: { type: "eating" }, year: true }), true, "the event's switch wins");
  eq(showsInYear({ category: { type: "transport" }, year: false }), false, "the event can switch transport off");
  eq(showsInYear({ activities: [{ type: "hike" }] }), true, "an old activities list is read");
  eq(showsInYear({}), false, "no category is Other, which is off");
});

test("setExtraIcons adds a custom emoji once, and ignores bad entries", () => {
  setExtraIcons([{ type: "eating", icon: "🥟", note: "dumplings" }]);
  setExtraIcons([{ type: "eating", icon: "🥟", note: "dumplings" }]);
  eq(categoryOf("eating").icons.filter((i) => i.icon === "🥟").length, 1, "added once, however many times it is run");
  setExtraIcons([{ type: "nope", icon: "🦖" }, { icon: "🦖" }, { type: "eating", icon: "x" }]);
  eq(categoryOf("nope").type, "none", "an unknown type does not invent a category");
  ok(!categoryOf("eating").icons.some((i) => i.icon === "x" || i.icon === "🦖"), "a non-emoji or an unknown type is ignored");
});

test("the nine Year types are on by default and nothing else is", () => {
  const on = CATEGORIES.filter((c) => c.year === true).map((c) => c.type).sort();
  eq(on, ["accommodation", "activity", "beach", "business-trip", "celebration", "hike", "live-music", "transport", "visitor"]);
});

// Places and flags. Loaded dynamically so a module not written yet
// fails these tests only, not the whole page.
const places = await import("../js/places.js").catch(() => ({}));
const pl = (name) => {
  if (typeof places[name] !== "function") throw new Error(`places.js has no ${name}()`);
  return places[name];
};

test("flagOf: two capital letters make a flag, anything else is null", () => {
  eq(pl("flagOf")("PT"), "🇵🇹", "Portugal");
  eq(pl("flagOf")("FR"), "🇫🇷", "France");
  eq(pl("flagOf")("pt"), null, "lower case is not a country code");
  eq(pl("flagOf")(""), null, "empty");
  eq(pl("flagOf")("PRT"), null, "three letters");
});

test("tripFlag: an away event in another country shows that country's flag", () => {
  pl("setPlaces")({ porto: "PT", france: "FR", tarragona: "ES" });
  eq(pl("tripFlag")({ category: { type: "transport" }, city: "porto" }), "🇵🇹", "a flight to Porto");
  eq(pl("tripFlag")({ category: { type: "accommodation" }, city: "france" }), "🇫🇷", "a stay in France");
  eq(pl("tripFlag")({ category: { type: "transport" }, city: "barcelona" }), null, "a flight home has no trip flag");
  eq(pl("tripFlag")({ category: { type: "accommodation" }, city: "tarragona" }), null, "Spain has no trip flag");
  eq(pl("tripFlag")({ category: { type: "transport" }, city: "atlantis" }), null, "an unknown city has no flag");
  eq(pl("tripFlag")({ category: { type: "live-music" }, city: "porto" }), null, "a non-away event has no flag");
});

test("isHomeward: a transport event to Barcelona, and nothing else", () => {
  eq(pl("isHomeward")({ category: { type: "transport" }, city: "barcelona" }), true, "a flight to Barcelona");
  eq(pl("isHomeward")({ category: { type: "accommodation" }, city: "barcelona" }), false, "a hotel in Barcelona is not homeward");
  eq(pl("isHomeward")({ category: { type: "transport" }, city: "porto" }), false, "a flight to Porto is not homeward");
});

test("setPlaces with an empty or missing map clears the places and does not throw", () => {
  const before = pl("getPlaces")();
  pl("setPlaces")({ porto: "PT" });
  pl("setPlaces")({});
  eq(pl("tripFlag")({ category: { type: "transport" }, city: "porto" }), null, "after an empty map the Porto flight has no flag");
  pl("setPlaces")({ porto: "PT" });
  pl("setPlaces")(null);
  eq(pl("tripFlag")({ category: { type: "transport" }, city: "porto" }), null, "after null the Porto flight has no flag");
  eq(pl("countryOf")("porto"), null, "countryOf is null with no map");
  pl("setPlaces")(before); // put back the map the earlier tests left, so later tests do not depend on this one
});

test("countryOf: the country a city was set to, or null", () => {
  pl("setPlaces")({ porto: "PT" });
  eq(pl("countryOf")("porto"), "PT", "a known city");
  eq(pl("countryOf")("atlantis"), null, "an unknown city");
});

test("constants: home is Barcelona in Spain, and AWAY is owned by places.js and re-exported by cal-model", async () => {
  eq(places.HOME_CITY, "barcelona", "home city");
  eq(places.HOME_COUNTRY, "ES", "home country");
  eq(places.AWAY, ["transport", "accommodation", "business-trip"], "the away categories");
  const cm = await import("../js/cal-model.js");
  eq(cm.AWAY, places.AWAY, "cal-model exports the same AWAY list");
});

// Month-scale helpers for the Year tab. Loaded dynamically, like the
// places tests above, so a helper not written yet fails only its own test.
const calModel = await import("../js/cal-model.js").catch(() => ({}));
const cm = (name) => {
  if (typeof calModel[name] !== "function") throw new Error(`cal-model.js has no ${name}()`);
  return calModel[name];
};
const yev = (id, start, type, extra = {}) => ({ id, title: id, start, end: null, owner: "shared", status: "planned", category: { type }, ...extra });

test("stripHalf: the six months of the half the month is in", () => {
  eq(cm("stripHalf")("2027-03"), ["2027-01", "2027-02", "2027-03", "2027-04", "2027-05", "2027-06"], "Jan to Jun");
  eq(cm("stripHalf")("2027-09"), ["2027-07", "2027-08", "2027-09", "2027-10", "2027-11", "2027-12"], "Jul to Dec");
});

test("yearMonths and agendaMonths: twelve months of a year, and an inclusive range", () => {
  const y = cm("yearMonths")(2027);
  eq(y.length, 12, "twelve months");
  eq(y[0], "2027-01", "first");
  eq(y[11], "2027-12", "last");
  eq(cm("agendaMonths")("2026-11", "2027-02"), ["2026-11", "2026-12", "2027-01", "2027-02"], "inclusive across the year end");
  eq(cm("agendaMonths")("2027-02", "2026-11"), [], "a reversed range is empty");
});

test("touchesMonth: a span counts in every month it reaches", () => {
  const span = yev("span", "2026-12-28", "transport", { end: "2027-01-03" });
  ok(cm("touchesMonth")(span, "2026-12"), "it starts in December");
  ok(cm("touchesMonth")(span, "2027-01"), "it ends in January");
  ok(!cm("touchesMonth")(span, "2027-02"), "not February");
});

test("Review Focus 2: a span across New Year is in the Year events of both months", () => {
  const span = yev("span", "2026-12-28", "transport", { end: "2027-01-03" });
  const evs = [span];
  eq(cm("yearEvents")(evs, "2026-12").map((e) => e.id), ["span"], "December");
  eq(cm("yearEvents")(evs, "2027-01").map((e) => e.id), ["span"], "January");
});

test("yearEvents: Year events only, not cancelled, sorted by start", () => {
  const evs = [
    yev("live", "2027-05-10", "live-music"),
    yev("dead", "2027-05-03", "live-music", { status: "cancelled" }),
    yev("dinner", "2027-05-05", "eating"),
    yev("beach", "2027-05-01", "beach"),
  ];
  eq(cm("yearEvents")(evs, "2027-05").map((e) => e.id), ["beach", "live"], "beach then live; the cancelled and the eating ones are out");
});

test("stripEmoji: the trip flag when there is one, else the category's emoji", () => {
  pl("setPlaces")({ porto: "PT" });
  eq(cm("stripEmoji")(yev("f", "2027-05-15", "transport", { city: "porto" }), "isa"), "🇵🇹", "a flight to Porto shows the flag");
  eq(cm("stripEmoji")({ ...yev("d", "2027-05-15", "eating"), category: { type: "eating", icon: "🥟" } }, "isa"), "🥟", "no flag: the category's emoji");
  const home = yev("h", "2027-05-17", "transport", { city: "barcelona" });
  eq(cm("stripEmoji")(home, "isa"), iconFor({ type: "transport" }, home, "isa"), "the flight home has no flag, so its category emoji");
});

test("monthEmojis: May 2027 shows the trip flag, not the dinner (off in Year) and not the way home", () => {
  pl("setPlaces")({ porto: "PT" });
  const evs = [
    yev("out", "2027-05-15", "transport", { city: "porto" }),
    yev("home", "2027-05-17", "transport", { city: "barcelona" }),
    yev("dinner", "2027-05-20", "eating"),
  ];
  eq(cm("monthEmojis")(evs, "2027-05", { me: "isa", max: 4 }).map((x) => x.emo), ["🇵🇹"], "only the flag");
});

test("monthEmojis: two Porto events give one flag; five Year events give four at max 4", () => {
  pl("setPlaces")({ porto: "PT" });
  const two = [yev("a", "2027-05-15", "transport", { city: "porto" }), yev("b", "2027-05-16", "accommodation", { city: "porto" })];
  eq(cm("monthEmojis")(two, "2027-05", { me: "isa", max: 4 }).map((x) => x.emo), ["🇵🇹"], "one flag, not two");
  const five = [
    yev("l", "2027-06-01", "live-music"),
    yev("b", "2027-06-02", "beach"),
    yev("h", "2027-06-03", "hike"),
    yev("c", "2027-06-04", "celebration"),
    yev("a", "2027-06-05", "activity"),
  ];
  eq(cm("monthEmojis")(five, "2027-06", { me: "isa", max: 4 }).length, 4, "capped at four");
});

test("monthEmojis: my events and shared ones rank before Hugo's; Hugo's are grey", () => {
  const evs = [
    yev("hugo", "2027-07-01", "live-music", { owner: "hugo" }),
    yev("isa", "2027-07-02", "beach", { owner: "isa" }),
  ];
  const one = cm("monthEmojis")(evs, "2027-07", { me: "isa", max: 1 });
  eq(one.length, 1, "closed: one emoji");
  eq(one[0].grey, false, "mine is not grey");
  eq(one[0].emo, iconFor({ type: "beach" }, evs[1], "isa"), "Isa's beach outranks Hugo's live music");
  const all = cm("monthEmojis")(evs, "2027-07", { me: "isa", max: 4 });
  eq(all.find((x) => x.emo === iconFor({ type: "live-music" }, evs[0], "isa")).grey, true, "Hugo's is grey");
});

test("monthEmojis: an empty month gives nothing", () => {
  eq(cm("monthEmojis")([], "2027-08", { me: "isa", max: 4 }), [], "no events, no emoji");
});

// Free long weekends (Year tab). Loaded dynamically, like the helpers above, so a
// module not written yet fails only these tests.
const longWeekends = await import("../js/long-weekends.js").catch(() => ({}));
const lwFn = (name) => {
  if (typeof longWeekends[name] !== "function") throw new Error(`long-weekends.js has no ${name}()`);
  return longWeekends[name];
};
const { HOLIDAYS: HOL } = await import("../js/holidays.js");
const { addDays } = await import("../js/dates.js");
const lwAll = () => lwFn("longWeekends")("2026-12-01", "2027-12-31");
const lwFind = (list, start) => list.find((x) => x.start === start);
const lwCovers = (list, day) => list.some((x) => x.start <= day && day <= x.end);
const lwHasHoliday = (x) => {
  for (let d = x.start; d <= x.end; d = addDays(d, 1)) if (HOL[d]) return true;
  return false;
};

test("longWeekends: the real holiday table gives the expected weekends and take-off days", () => {
  const list = lwAll();
  const want = [
    ["2026-12-05", "2026-12-08", 4, "2026-12-07"],
    ["2027-01-01", "2027-01-03", 3, null],
    ["2027-03-26", "2027-03-29", 4, null],
    ["2027-05-15", "2027-05-17", 3, null],
    ["2027-06-24", "2027-06-27", 4, "2027-06-25"],
    ["2027-09-24", "2027-09-26", 3, null],
    ["2027-10-09", "2027-10-12", 4, "2027-10-11"],
    ["2027-10-30", "2027-11-01", 3, null],
    ["2027-12-04", "2027-12-06", 3, null],
  ];
  for (const [start, end, days, takeOff] of want) {
    const e = lwFind(list, start);
    ok(e, `an entry starts on ${start}`);
    if (!e) continue;
    eq(e.end, end, `${start}: end`);
    eq(e.days, days, `${start}: days`);
    eq(e.takeOff, takeOff, `${start}: take-off`);
  }
  eq(lwFind(list, "2027-01-01").holiday, "Cap d'Any", "a plain entry names its holiday");
});

test("longWeekends: a Saturday holiday that makes only a two-day weekend is no entry", () => {
  const list = lwAll();
  ok(!lwCovers(list, "2027-05-01"), "Festa del Treball on a Saturday");
  ok(!lwCovers(list, "2027-09-11"), "Diada on a Saturday");
});

test("longWeekends: a take-off entry never overlaps a plain one", () => {
  const list = lwAll();
  ok(!lwCovers(list, "2027-12-08"), "joining La Immaculada through Tue 7 would swallow the Dec 4-6 weekend");
  const plain = list.filter((x) => x.takeOff === null);
  const take = list.filter((x) => x.takeOff !== null);
  ok(take.length > 0 && plain.length > 0, "both shapes are present");
  ok(!take.some((t) => plain.some((p) => t.start <= p.end && p.start <= t.end)), "no take-off overlaps a plain entry");
});

test("longWeekends: every entry holds a bank holiday, and no weekend is an entry on its own", () => {
  ok(lwAll().every(lwHasHoliday), "each entry contains a holiday from HOLIDAYS");
});

test("longWeekendTitle: plain three days, plain four or more, and a take-off", () => {
  const title = lwFn("longWeekendTitle");
  const list = lwAll();
  eq(title(lwFind(list, "2027-05-15")), "Long weekend", "three days");
  eq(title(lwFind(list, "2027-03-26")), "Long weekend · 4 days", "four days");
  eq(title(lwFind(list, "2027-06-24")), "Long weekend if you take Fri off", "a take-off on a Friday");
  eq(title(lwFind(list, "2026-12-05")), "Long weekend if you take Mon off", "a take-off on a Monday");
});

test("freeLongWeekends: Isa's own flight on the May weekend removes it for her", () => {
  const list = lwAll();
  const porto = yev("porto", "2027-05-15", "transport", { owner: "isa" });
  const out = lwFn("freeLongWeekends")(list, [porto], "isa", "2027-01-01");
  ok(!lwFind(out, "2027-05-15"), "Isa's flight takes the May weekend away");
});

test("freeLongWeekends: Hugo's solo flight leaves it for Isa and removes it for Hugo", () => {
  const list = lwAll();
  const solo = yev("solo", "2027-05-15", "transport", { owner: "hugo" });
  ok(lwFind(lwFn("freeLongWeekends")(list, [solo], "isa", "2027-01-01"), "2027-05-15"), "still free for Isa");
  ok(!lwFind(lwFn("freeLongWeekends")(list, [solo], "hugo", "2027-01-01"), "2027-05-15"), "gone for Hugo");
});

test("freeLongWeekends: a shared event counts for both, a cancelled one counts for neither", () => {
  const list = lwAll();
  const shared = yev("shared", "2027-05-16", "transport", { owner: "shared" });
  ok(!lwFind(lwFn("freeLongWeekends")(list, [shared], "isa", "2027-01-01"), "2027-05-15"), "a shared trip counts");
  const cancelled = yev("cx", "2027-05-15", "transport", { owner: "isa", status: "cancelled" });
  ok(lwFind(lwFn("freeLongWeekends")(list, [cancelled], "isa", "2027-01-01"), "2027-05-15"), "a cancelled flight does not");
});

test("freeLongWeekends: an event that is off in Year does not take a weekend", () => {
  const list = lwAll();
  const dinner = yev("dinner", "2027-05-15", "eating", { owner: "isa" });
  ok(lwFind(lwFn("freeLongWeekends")(list, [dinner], "isa", "2027-01-01"), "2027-05-15"), "a dinner is not a trip");
});

test("freeLongWeekends: entries that end before today are dropped", () => {
  const out = lwFn("freeLongWeekends")(lwAll(), [], "isa", "2027-05-18");
  ok(!lwFind(out, "2027-05-15"), "May ended on the 17th, so on the 18th it is over");
  ok(!lwFind(out, "2026-12-05"), "December 2026 is over");
  ok(lwFind(out, "2027-06-24"), "a later weekend stays");
});

// Catalogue sync: the hub's places.json and catalogue-extra.json are applied
// to the app's places and category icons. Loaded dynamically so a module not
// written yet fails these tests only.
const catalogueSync = await import("../js/catalogue-sync.js").catch(() => ({}));
test("applyCatalogue: the hub's places and added emoji reach countryOf and the icons", () => {
  if (typeof catalogueSync.applyCatalogue !== "function") throw new Error("catalogue-sync.js has no applyCatalogue()");
  catalogueSync.applyCatalogue({ places: { cities: { porto: "PT" } }, extra: { added: [{ type: "eating", icon: "🥟", note: "dumplings" }] } });
  eq(pl("countryOf")("porto"), "PT", "a city from the hub resolves to its country");
  ok(icons.categoryOf("eating").icons.some((i) => i.icon === "🥟"), "an added emoji joins its category");
});

test("applyCatalogue: an empty or missing file changes nothing and throws nothing", () => {
  if (typeof catalogueSync.applyCatalogue !== "function") throw new Error("catalogue-sync.js has no applyCatalogue()");
  const before = pl("getPlaces")();
  const emojiBefore = icons.categoryOf("eating").icons.length;
  catalogueSync.applyCatalogue({});
  catalogueSync.applyCatalogue({ places: null, extra: null });
  eq(pl("getPlaces")(), before, "the places map is untouched");
  eq(icons.categoryOf("eating").icons.length, emojiBefore, "no icon is added");
});

test("applyCatalogue: odd synced values throw nothing and change nothing", () => {
  if (typeof catalogueSync.applyCatalogue !== "function") throw new Error("catalogue-sync.js has no applyCatalogue()");
  const before = pl("getPlaces")();
  const emojiBefore = icons.categoryOf("eating").icons.length;
  for (const bad of [
    { extra: { added: 5 } },
    { extra: { added: {} } },
    { places: { cities: [1, "x"] } },
    { places: { cities: "porto" } },
    5,
    null,
  ]) {
    let threw = null;
    try { catalogueSync.applyCatalogue(bad); } catch (e) { threw = e; }
    eq(threw, null, `no throw for ${JSON.stringify(bad)}`);
  }
  eq(pl("getPlaces")(), before, "the places map is untouched by bad shapes");
  eq(icons.categoryOf("eating").icons.length, emojiBefore, "no icon is added by bad shapes");
});

test("normaliseCatalogue: keeps only the well-shaped parts, so only those are stored", () => {
  if (typeof catalogueSync.normaliseCatalogue !== "function") throw new Error("catalogue-sync.js has no normaliseCatalogue()");
  const out = catalogueSync.normaliseCatalogue({
    places: { cities: { porto: "PT", bad: 7 } },
    extra: { added: [{ type: "eating", icon: "🥟", note: "dumplings" }, "junk", { type: 3, icon: "🥟" }, { type: "eating", icon: "🥟", note: 9 }], never: [{ type: "eating", icon: "🍕" }, "x", 1, { type: "eating" }, { type: 4, icon: "🍕" }] },
  });
  eq(out.places.cities, { porto: "PT" }, "only string codes are kept");
  eq(out.extra.added, [{ type: "eating", icon: "🥟", note: "dumplings" }, { type: "eating", icon: "🥟", note: "" }], "bad entries are dropped and a note is a string");
  eq(out.extra.never, [{ type: "eating", icon: "🍕" }], "never keeps well-formed type and icon objects only");
  const hostile = catalogueSync.normaliseCatalogue({ places: { cities: JSON.parse('{"__proto__":"XX","porto":"PT"}') } });
  eq(Object.keys(hostile.places.cities), ["porto"], "a __proto__ city key is skipped");
  eq(Object.getPrototypeOf(hostile.places.cities), null, "the cities object has no prototype");
  eq(catalogueSync.normaliseCatalogue(5), { places: { cities: {} }, extra: { added: [], never: [] } }, "junk gives the empty shape");
});

// The one engine, two scales (js/scale.js). Loaded dynamically, so a module not
// written yet fails only these tests.
const scaleMod = await import("../js/scale.js").catch(() => ({}));
const scaleOf = (view) => {
  if (typeof scaleMod.scaleOf !== "function") throw new Error("scale.js has no scaleOf()");
  return scaleMod.scaleOf(view);
};

test("scaleOf(year): the months a range touches, and the year as the heading", () => {
  eq(scaleOf("year").rows("2026-12-15", "2027-02-10"), ["2026-12", "2027-01", "2027-02"], "three months across the year end");
  eq(scaleOf("year").heading("2027-01"), "2027", "the heading is the year");
});

test("scaleOf(calendar): the days a range holds, and the month as the heading", () => {
  eq(scaleOf("calendar").rows("2027-01-30", "2027-02-01"), ["2027-01-30", "2027-01-31", "2027-02-01"], "the three days");
  ok(scaleOf("calendar").heading("2027-01-30").includes("2027"), "the heading names the month and year");
});

test("stripEmoji: Week draws the activity pickDayIcon picked, not the event's first", () => {
  const e = { id: "two", title: "two", start: "2027-05-12", end: null, owner: "shared", status: "planned",
    activities: [{ type: "eating", icon: "🍴" }, { type: "live-music", icon: "🎶" }] };
  const best = cm("pickDayIcon")([e], "2027-05-12", { me: "isa" });
  eq(best.a.type, "live-music", "pickDayIcon picks live music over eating on this day");
  eq(cm("stripEmoji")(e, "isa", best.a), iconFor(best.a, e, "isa"), "stripEmoji with the picked activity gives its icon");
  eq(cm("stripEmoji")(e, "isa", best.a), "🎶", "the live music icon");
  eq(cm("stripEmoji")(e, "isa"), "🍴", "with no pick, the first activity is used (the Year month rule)");
});

// Show in Year switch (Isa, 08/12/2026): withYear stores the switch only when
// it differs from the category default.
test("withYear stores the switch only when it differs from the category default", () => {
  eq(withYear({ category: { type: "eating" } }, true).year, true, "eating switched on");
  ok(!("year" in withYear({ category: { type: "eating" }, year: true }, false)), "back to the default (off) drops the key");
  eq(withYear({ category: { type: "hike" } }, false).year, false, "hike (on by default) switched off");
  ok(!("year" in withYear({ category: { type: "hike" }, year: false }, true)), "back to the default (on) drops the key");
});

// ---- trips in Year (Task 3). Neutral data: the 2026 London and Porto shapes. ----
const tripModel = await import("../js/trip-model.js");
const trip3 = (id, o) => ({ id, name: "London", stops: [{ city: "london", country: "GB" }], start: "2026-12-11", end: "2026-12-14",
  status: "booked", state: "trip", who: ["isa"], owner: "isa", proposed: [], removed: [], checklist: [], links: [], notes: "",
  source: { kind: "app" }, deleted: false, ...o });
function decFixture() {
  const london = trip3("tr_aaaaaaaa");
  const porto = trip3("tr_bbbbbbbb", { name: "Porto", stops: [{ city: "porto", country: "PT" }], start: "2026-12-14", end: "2026-12-27" });
  const events = [
    yev("gig", "2026-12-05", "live-music", { owner: "isa" }),
    yev("f1", "2026-12-11", "transport", { city: "london", owner: "isa", trip: london.id }),
    yev("s1", "2026-12-11", "accommodation", { end: "2026-12-14", city: "london", owner: "isa", trip: london.id }),
    yev("a1", "2026-12-12", "live-music", { city: "london", owner: "isa", trip: london.id }),
    yev("hop", "2026-12-14", "transport", { city: "porto", owner: "isa", trip: porto.id }),
    yev("home", "2026-12-27", "transport", { city: "barcelona", owner: "isa", trip: porto.id }),
  ];
  return { london, porto, events };
}
const ids = (list) => list.map((e) => e.id).sort();

test("trips in Year: an accepted trip's members leave yearEvents; no trips, nothing changes", () => {
  const { london, porto, events } = decFixture();
  eq(ids(cm("yearEvents")(events, "2026-12", [london])), ["gig", "home", "hop"], "none of London's members");
  eq(ids(cm("yearEvents")(events, "2026-12", [london, porto])), ["gig"], "both trips accepted");
  eq(ids(cm("yearEvents")(events, "2026-12", [])), ids(events), "no trips: every event");
  eq(ids(cm("yearEvents")(events, "2026-12")), ids(events), "the old two-argument call");
});

test("Review Focus 1: an event whose trip is missing, deleted or declined stays in yearEvents", () => {
  const { london, events } = decFixture();
  const lost = events.map((e) => (e.trip === london.id ? { ...e, trip: "tr_00000000" } : e));
  eq(ids(cm("yearEvents")(lost, "2026-12", [london])).length, 6, "missing trip: the London events stay");
  eq(ids(cm("yearEvents")(events, "2026-12", [{ ...london, deleted: true }])).length, 6, "deleted trip");
  eq(ids(cm("yearEvents")(events, "2026-12", [{ ...london, state: "declined" }])).length, 6, "declined trip");
});

test("trips in Year: a suggested trip's proposed events stay until it is accepted", () => {
  const { porto, events } = decFixture();
  const loose = events.map((e) => ({ ...e, trip: null }));
  const sug = { ...porto, state: "suggested", proposed: ["hop", "home"], source: { kind: "sweep" } };
  eq(ids(cm("yearEvents")(loose, "2026-12", [sug])), ids(loose), "nothing leaves before a yes");
  const acc = tripModel.acceptWrites(sug, loose, "isa", new Date("2026-12-01T10:00:00Z"));
  const after = loose.map((e) => acc.events.find((x) => x.id === e.id) || e);
  ok(!ids(cm("yearEvents")(after, "2026-12", [acc.trip])).includes("hop"), "after the yes the flight leaves");
});

test("monthEmojis: December 2026 with London and Porto accepted starts with their flags", () => {
  const { london, porto, events } = decFixture();
  const got = cm("monthEmojis")(events, "2026-12", { me: "isa", max: 4, trips: [london, porto] });
  eq(got.slice(0, 2).map((x) => x.emo), ["🇬🇧", "🇵🇹"]);
  eq(got.slice(0, 2).map((x) => x.grey), [false, false]);
  eq(cm("monthEmojis")(events, "2026-12", { me: "isa", max: 4 }).length > 0, true, "no trips option: as before");
});

test("Review Focus 4: the other person's trip is greyed and leaves the reader's long weekend free", () => {
  const away = trip3("tr_cccccccc", { name: "Paris", stops: [{ city: "paris", country: "FR" }], start: "2027-05-14", end: "2027-05-17", who: ["hugo"], owner: "hugo" });
  const evs = [
    yev("hf", "2027-05-14", "transport", { city: "paris", owner: "hugo", trip: away.id }),
    yev("hs", "2027-05-14", "accommodation", { end: "2027-05-17", city: "paris", owner: "hugo", trip: away.id }),
  ];
  const emos = cm("monthEmojis")(evs, "2027-05", { me: "isa", max: 4, trips: [away] });
  eq(emos[0], { emo: "🇫🇷", grey: true }, "greyed flag");
  ok(lwFind(lwFn("freeLongWeekends")(lwAll(), evs, "isa", "2027-01-01", [away]), "2027-05-15"), "still free for Isa");
  ok(!lwFind(lwFn("freeLongWeekends")(lwAll(), evs, "hugo", "2027-01-01", [away]), "2027-05-15"), "gone for Hugo");
  const mine = trip3("tr_dddddddd", { name: "Paris", stops: [{ city: "paris", country: "FR" }], start: "2027-05-16", end: "2027-05-16", status: "idea" });
  ok(!lwFind(lwFn("freeLongWeekends")(lwAll(), [], "isa", "2027-01-01", [mine]), "2027-05-15"), "a trip of Isa's with nothing booked takes it");
  ok(lwFind(lwFn("freeLongWeekends")(lwAll(), [], "isa", "2027-01-01", [{ ...mine, state: "declined" }]), "2027-05-15"), "a declined one does not");
  ok(lwFind(lwFn("freeLongWeekends")(lwAll(), [], "isa", "2027-01-01"), "2027-05-15"), "the old four-argument call");
});

test("Review Focus 2: a trip from 27 Dec to 3 Jan is a card in both months, its members in neither", () => {
  const ny = trip3("tr_eeeeeeee", { name: "Porto", stops: [{ city: "porto", country: "PT" }], start: "2026-12-27", end: "2027-01-03" });
  const evs = [
    yev("out", "2026-12-27", "transport", { city: "porto", owner: "isa", trip: ny.id }),
    yev("stay", "2026-12-27", "accommodation", { end: "2027-01-03", city: "porto", owner: "isa", trip: ny.id }),
    yev("back", "2027-01-03", "transport", { city: "barcelona", owner: "isa", trip: ny.id }),
  ];
  for (const ym of ["2026-12", "2027-01"]) {
    const items = cm("yearItems")(evs, ym, [ny]);
    eq(items.map((x) => [x.kind, x.trip ? x.trip.id : x.e.id]), [["trip", ny.id]], ym);
  }
});

test("yearItems: December 2026 holds two trip cards, no booking cards, in start order with the other events", () => {
  const { london, porto, events } = decFixture();
  const items = cm("yearItems")(events, "2026-12", [london, porto]);
  eq(items.map((x) => [x.kind, x.trip ? x.trip.name : x.e.id]), [["event", "gig"], ["trip", "London"], ["trip", "Porto"]]);
  const sug = { ...porto, state: "suggested", proposed: ["hop", "home"] };
  const loose = events.map((e) => (e.trip === porto.id ? { ...e, trip: null } : e));
  eq(cm("yearItems")(loose, "2026-12", [london, sug]).map((x) => x.kind), ["event", "trip", "suggestion", "event", "event"],
    "a suggestion sits beside its still-visible events");
  eq(cm("yearItems")(loose, "2027-01", [sug]), [], "a suggestion shows at its start month only");
});

// The Year agenda's rendering, from a fixture (no hub data: neutral shapes).
const calendar = await import("../js/calendar.js").catch((e) => ({ __err: e }));
test("Year agenda HTML: December 2026 with London and Porto accepted draws two trip cards and no booking cards", () => {
  if (typeof calendar.yearRowHtml !== "function") throw new Error("calendar.js has no yearRowHtml() " + (calendar.__err ? calendar.__err.message : ""));
  const { london, porto, events } = decFixture();
  const html = calendar.yearRowHtml("2026-12", { all: events, trips: [london, porto], me: "isa", today: "2026-12-10" });
  const box = document.createElement("div");
  box.innerHTML = html;
  eq(box.querySelectorAll(".trip").length, 2, "two trip cards");
  eq([...box.querySelectorAll('[data-act="event"]')].map((b) => b.dataset.id), ["gig"], "only the loose event is a card");
  eq([...box.querySelectorAll('[data-act="trip"]')].map((b) => b.dataset.id), [london.id, porto.id]);
  ok(box.textContent.includes("London") && box.textContent.includes("11 - 14 Dec"), "name and dates");
  const named = calendar.yearRowHtml("2026-12", { all: events, trips: [{ ...london, name: "<img src=x onerror=alert(1)>" }], me: "isa", today: "2026-12-10" });
  ok(!named.includes("<img"), "a trip name is escaped");
});

test("Year agenda HTML: a suggestion lists its events with the two answers; an open trip lists its members", () => {
  if (typeof calendar.yearRowHtml !== "function") throw new Error("calendar.js has no yearRowHtml()");
  const { london, porto, events } = decFixture();
  const loose = events.map((e) => (e.trip === porto.id ? { ...e, trip: null } : e));
  const sug = { ...porto, state: "suggested", proposed: ["hop", "home"] };
  const box = document.createElement("div");
  box.innerHTML = calendar.yearRowHtml("2026-12", { all: loose, trips: [london, sug], me: "isa", today: "2026-12-10" }, london.id);
  const s = box.querySelector(".trip.sug");
  ok(s && s.textContent.includes("Suggested trip"), "the suggestion card");
  eq([...s.querySelectorAll("button")].map((b) => [b.dataset.act, b.textContent.trim()]).filter((x) => x[0] !== "event"),
    [["trip-no", "Not a trip"], ["trip-yes", "Make it a trip"]]);
  eq([...s.querySelectorAll('[data-act="event"]')].map((b) => b.dataset.id), ["hop", "home"], "its events listed");
  const open = box.querySelector(`.trip.open`);
  eq([...open.querySelectorAll('[data-act="event"]')].map((b) => b.dataset.id), ["f1", "s1", "a1"], "London opened lists its members");
  ok(open.querySelector('[data-act="trip-open"]').textContent.includes("Open trip"));
  ok(open.querySelector('[data-act="trip-open"]').matches(".m3-btn.m3-btn--tonal"), "Open trip is the kit's tonal button");
  ok(s.matches(".m3-card.m3-card--filled") && !s.matches(".kave-raised"), "the suggestion is the kit's filled card, as in Insights");
  ok(!box.querySelector(".trip-chip") && box.querySelectorAll(".trip-meta > .m3-tag").length > 0 && !box.querySelector(".trip-meta .m3-chip"), "counts are kit tags");
});

test("Idea marker: an idea trip marks its name with 💡 (look-recap \"Idea marker\")", () => {
  const { porto, events } = decFixture();
  const idea = { ...porto, status: "idea" };
  const box = document.createElement("div");
  box.innerHTML = calendar.yearRowHtml("2026-12", { all: events, trips: [idea], me: "isa", today: "2026-12-10" });
  const name = box.querySelector(".trip.idea .evc-name");
  ok(name && name.textContent === "💡 Porto" && name.querySelector(".m3-emoji"), "💡 before the name");
  ok(!box.innerHTML.includes("\u2754"), "no ❔ left");
  ok(!box.querySelector(".trip .m3-icon.idea-mk"), "no Material Symbol marker");
});

test("Idea marker: an idea event in an opened trip card shows 💡, as on its event card", () => {
  const { london, events } = decFixture();
  const evs = events.map((e) => (e.id === "a1" ? { ...e, status: "idea" } : e));
  const box = document.createElement("div");
  box.innerHTML = calendar.yearRowHtml("2026-12", { all: evs, trips: [london], me: "isa", today: "2026-12-10" }, london.id);
  const line = box.querySelector('.trip-line[data-id="a1"] .trip-line-em');
  ok(line && line.textContent === "💡" && !line.querySelector(".m3-icon"), "💡 on the idea line");
});

// ---- fix round 1 ----
test("I1: every live trip's flag comes before the reader's own events, the other person's greyed", () => {
  const away = trip3("tr_ffffffff", { name: "Paris", stops: [{ city: "paris", country: "FR" }], start: "2027-07-10", end: "2027-07-12", who: ["hugo"], owner: "hugo" });
  const evs = [
    yev("gig", "2027-07-02", "live-music", { owner: "isa" }),
    yev("pf", "2027-07-10", "transport", { city: "paris", owner: "hugo", trip: away.id }),
  ];
  const all = cm("monthEmojis")(evs, "2027-07", { me: "isa", max: 4, trips: [away] });
  eq(all[0], { emo: "🇫🇷", grey: true }, "the trip first, greyed");
  eq(all.length, 2, "then the gig");
  eq(cm("monthEmojis")(evs, "2027-07", { me: "isa", max: 1, trips: [away] }), [{ emo: "🇫🇷", grey: true }], "closed: the trip's flag");
});

test("m1: monthEmojis reads trip members from the unfiltered list when given one", () => {
  const nowhere = trip3("tr_99999999", { name: "Somewhere", stops: [{ city: "nowhere", country: "" }], start: "2027-08-03", end: "2027-08-05", who: ["hugo"], owner: "hugo" });
  const hidden = yev("h1", "2027-08-03", "accommodation", { owner: "hugo", trip: nowhere.id });
  const got = cm("monthEmojis")([], "2027-08", { me: "isa", max: 4, trips: [nowhere], members: [hidden] });
  eq(got[0].emo, iconFor({ type: "accommodation" }, hidden, "isa"), "the card's fallback emoji, from the member the filter hid");
  eq(got[0].grey, true);
});

test("m3: a trip member dated only to a month shows its month, never a broken date", () => {
  if (typeof calendar.yearRowHtml !== "function") throw new Error("calendar.js has no yearRowHtml()");
  const { london, events } = decFixture();
  const vague = yev("vague", "2026-12", "activity", { owner: "isa", trip: london.id, title: "Something in December" });
  const box = document.createElement("div");
  box.innerHTML = calendar.yearRowHtml("2026-12", { all: [...events, vague], trips: [london], me: "isa", today: "2026-12-10" }, london.id);
  const line = box.querySelector('[data-act="event"][data-id="vague"]');
  ok(line, "the line is drawn");
  const d = line.querySelector(".trip-line-d").textContent;
  eq(d, "Dec", "the month");
  ok(!/NaN|undefined|\b0 /.test(box.textContent), "no broken dates anywhere");
});
