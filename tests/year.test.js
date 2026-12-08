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
