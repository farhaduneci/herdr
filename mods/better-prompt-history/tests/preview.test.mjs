import test from "node:test";
import assert from "node:assert/strict";
import { preview } from "../mods/better-prompt-history/preview.js";

test("a short prompt is shown as it is", () => {
  assert.equal(preview("Fix the login page"), "Fix the login page");
});

test("long lines wrap between words and blank lines are dropped", () => {
  assert.equal(preview("one two three\n\nfour", 8), "one two\nthree\nfour");
});

test("no line is wider than the limit, even a long path or emoji", () => {
  for (const text of [`see ${"/folder".repeat(40)} now`, "🐑".repeat(200), "word ".repeat(500)])
    for (const line of preview(text, 20, 50).split("\n")) assert.ok(Array.from(line.replace("…", "")).length <= 20);
});

test("a very long prompt is cut", () => {
  const shown = preview("word ".repeat(5000));
  assert.equal(shown.split("\n").length, 10);
  assert.ok(shown.endsWith("…"));
  assert.ok(!preview("a\nb", 8, 2).endsWith("…"));
});
