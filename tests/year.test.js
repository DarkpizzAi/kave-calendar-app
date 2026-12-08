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
