import test from "node:test";
import assert from "node:assert/strict";
import { MARKS, findInHistory, jumpByPaging, rowShows } from "../mods/better-prompt-history/jump.js";

const say = (text, kind = "prompt") => ({ kind, text });

// A full-screen agent: pins the current prompt to the first row, covers the last row with an
// overlay while scrolled up, and draws its input box with the prompt mark.
class FakeAgent {
  constructor(agent, prompts, answerRows, { height, step }) {
    this.marks = MARKS[agent];
    this.lines = ["  banner", "", ""];
    this.places = prompts.map((prompt, n) => {
      this.lines.push(this.marks[prompt.kind] + prompt.text, "");
      const place = this.lines.length - 2;
      for (let i = 0; i < answerRows(n); i++) this.lines.push(i % 5 === 4 ? "" : `  answer ${n} line ${i}`);
      this.lines.push("");
      return place;
    });
    Object.assign(this, { agent, height, step, bottom: Math.max(0, this.lines.length - height) });
    this.at = this.bottom;
  }
  async press(key) {
    const to = { "ctrl+end": this.bottom, pageup: this.at - this.step, pagedown: this.at + this.step }[key];
    this.at = Math.min(this.bottom, Math.max(0, to));
  }
  async wait() {}
  async screen() {
    const rows = this.lines.slice(this.at, this.at + this.height);
    const current = this.places.filter((place) => place <= this.at).at(-1);
    if (current !== undefined) rows[0] = this.lines[current];
    if (this.at < this.bottom) rows[rows.length - 1] = "      Jump to bottom (click) ↓";
    const frame = this.agent === "claude" ? ["────────"] : [];
    return [...rows, ...frame, `${this.marks.prompt}a draft`, ...frame, "  status"].join("\n");
  }
  shows(n) {
    return this.places[n] >= this.at && this.places[n] < this.at + this.height;
  }
}

const TWINS = [say("Build the thing"), say("Continue"), say("npm test", "shell"), say("Continue"), say("/compact now", "command"), say("Rename it"), say("Continue"), say("Continue")];

for (const agent of ["claude", "codex"]) {
  test(`${agent}: lands on the very prompt, twins included, wherever the pages fall`, async () => {
    for (let height = 14; height <= 40; height += 2) {
      for (const step of [Math.floor(height / 2) - 1, height - 4]) {
        for (let extra = 0; extra < 12; extra++) {
          const fake = new FakeAgent(agent, TWINS, (n) => 9 + ((n * 7 + extra) % 23), { height, step });
          for (let n = 0; n < TWINS.length; n++) {
            assert.equal(await jumpByPaging(fake, TWINS, n, fake.marks), true, `not found: ${JSON.stringify({ height, step, extra, n })}`);
            assert.ok(fake.shows(n), `wrong place: ${JSON.stringify({ height, step, extra, n })}`);
          }
        }
      }
    }
  });
}

test("a full page with one row of overlap still finds a prompt on the edge", async () => {
  const prompts = [say("First one"), say("On the edge"), say("Last one")];
  for (let extra = 0; extra < 40; extra++) {
    const fake = new FakeAgent("codex", prompts, () => 20 + extra, { height: 20, step: 19 });
    assert.equal(await jumpByPaging(fake, prompts, 1, fake.marks), true, `extra ${extra}`);
    assert.ok(fake.shows(1), `extra ${extra}`);
  }
});

test("reports a prompt that is no longer in the terminal", async () => {
  const fake = new FakeAgent("claude", TWINS, () => 12, { height: 20, step: 9 });
  assert.equal(await jumpByPaging(fake, [say("Cleared long ago"), ...TWINS], 0, fake.marks), false);
});

test("recognises wrapped, cut and slash-command rows, but not look-alikes", () => {
  const { claude, codex } = MARKS;
  assert.ok(rowShows("❯ Rename coupon to discount", say("Rename coupon to discount everywhere"), claude));
  assert.ok(rowShows("❯ Rename coupon to disc…", say("Rename coupon to discount everywhere"), claude));
  assert.ok(rowShows("❯ First line", say("\nFirst line\nsecond line"), claude));
  assert.ok(rowShows("• You ran npm test", say("npm test", "shell"), codex));
  assert.ok(!rowShows("❯ Continue with the tests", say("Continue"), claude));
  assert.ok(!rowShows("❯ Co", say("Continue"), claude));
  assert.ok(!rowShows("  Continue", say("Continue"), claude));
});

test("finds the right twin in a terminal that keeps the history itself", () => {
  const fake = new FakeAgent("claude", TWINS, () => 60, { height: 30, step: 14 });
  const rows = [...fake.lines, "❯ Continue"]; // a draft that looks like a prompt
  const read = (from, count) => ({ total: rows.length, rows: rows.slice(from, from + Math.min(count, 128)) });
  TWINS.forEach((_prompt, n) => assert.equal(findInHistory(read, TWINS, n, fake.marks), fake.places[n]));
  assert.equal(findInHistory(read, [say("Gone"), ...TWINS], 0, fake.marks), null);
});
