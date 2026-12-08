import { test, eq, ok } from "./run.js";
import * as icons from "../js/icons.js";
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

// Places and flags (Task 3). Loaded dynamically so a module not written yet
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
  pl("setPlaces")({ porto: "PT" });
  pl("setPlaces")({});
  eq(pl("tripFlag")({ category: { type: "transport" }, city: "porto" }), null, "after an empty map the Porto flight has no flag");
  pl("setPlaces")({ porto: "PT" });
  pl("setPlaces")(null);
  eq(pl("tripFlag")({ category: { type: "transport" }, city: "porto" }), null, "after null the Porto flight has no flag");
  eq(pl("countryOf")("porto"), null, "countryOf is null with no map");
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

// Month-scale helpers for the Year tab (Task 4). Loaded dynamically, like the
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
