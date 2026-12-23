import test from "node:test";
import assert from "node:assert/strict";
import { ago } from "../mods/better-prompt-history/time.js";

test("times read the way people say them", () => {
  const now = new Date(2026, 0, 2, 15, 0).getTime();
  const at = (...date) => ago(new Date(...date).getTime(), now);
  assert.equal(at(2026, 0, 2, 14, 59, 30), "just now");
  assert.equal(at(2026, 0, 2, 14, 18), "42m ago");
  assert.equal(at(2026, 0, 2, 12, 30), "2h ago");
  assert.equal(at(2026, 0, 1, 18, 4), "yesterday 18:04");
  assert.equal(at(2025, 11, 20, 9, 5), "20 Dec 2025 09:05");
  assert.equal(ago(0, now), "");
});
