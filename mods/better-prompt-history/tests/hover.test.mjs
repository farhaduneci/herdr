import test from "node:test";
import assert from "node:assert/strict";
import { HoverPreview } from "../mods/better-prompt-history/hover.js";

function setup() {
  let now = 0, timers = [];
  const hover = new HoverPreview((ms, run) => {
    const timer = { at: now + ms, run, cancel: () => { timers = timers.filter((other) => other !== timer); } };
    timers.push(timer);
    return timer;
  }, () => {});
  const wait = (ms) => {
    now += ms;
    for (const timer of timers.filter((timer) => timer.at <= now)) { timer.cancel(); timer.run(); }
  };
  return { hover, wait };
}

test("it opens after a rest on a row, not while passing over", () => {
  const { hover, wait } = setup();
  hover.overRow(1, true); wait(200);
  hover.overRow(2, true); hover.overRow(1, false); wait(300);
  assert.equal(hover.open, null);
  wait(200);
  assert.equal(hover.open, 2);
});

test("crossing other rows on the way to the preview keeps it", () => {
  const { hover, wait } = setup();
  hover.overRow(1, true); wait(500);
  hover.overRow(1, false); hover.overRow(2, true); wait(200);
  hover.overPreview(true); hover.overRow(2, false); wait(5000);
  assert.equal(hover.open, 1);
});

test("rows reported behind the preview don't change it", () => {
  const { hover, wait } = setup();
  hover.overRow(1, true); wait(500);
  hover.overPreview(true); hover.overRow(3, true); wait(5000);
  assert.equal(hover.open, 1);
  hover.overPreview(false); wait(500);
  assert.equal(hover.open, 3);
});

test("it closes after leaving, and at once when asked", () => {
  const { hover, wait } = setup();
  hover.overRow(1, true); wait(500);
  hover.overPreview(true); hover.overRow(1, false); hover.overPreview(false); wait(200);
  assert.equal(hover.open, 1);
  wait(200);
  assert.equal(hover.open, null);
  hover.overRow(1, true); wait(300); hover.close(); wait(5000);
  assert.equal(hover.open, null);
});
