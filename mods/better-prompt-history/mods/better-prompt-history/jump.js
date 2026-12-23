// Finding a prompt's row in an agent's terminal and scrolling to it. No Herdr imports, so
// tests can drive it with a fake terminal.
//
// The idea of paging a full-screen agent up from the bottom comes from herdr++ Prompts by
// Reza Abdollahi (Apache-2.0); see NOTICE. Counting repeated prompts is new here.

const MAX_PAGES = 400;
// When two screens overlap too little to measure, the step is guessed to within this many
// rows. Two prompts are always further apart: a reply and blank rows sit between them.
const GUESS_ERROR = 3;

// How each agent draws a row the person sent, by kind.
export const MARKS = {
  claude: { prompt: "❯ ", command: "❯ ", shell: "! " },
  codex: { prompt: "› ", command: "› ", shell: "• You ran " },
};

const squash = (text) => String(text ?? "").replace(/\s+/gu, " ").trim();
const firstLine = (text) => squash(String(text ?? "").split("\n").find((line) => line.trim()));

// Whether this terminal row is the first row of that prompt. A narrow pane wraps or cuts
// the text, so the row may hold only its start.
export function rowShows(row, prompt, marks) {
  const mark = marks[prompt.kind];
  const line = row.trimEnd();
  if (!line.startsWith(mark)) return false;
  const shown = squash(line.slice(mark.length).replace(/…$/u, ""));
  const text = firstLine(prompt.text);
  if (!shown || !text) return false;
  return shown === text || (shown.length >= 12 && text.startsWith(shown));
}

// Drawn over the text while it is scrolled up, so these rows say nothing about its place.
const OVERLAY = /(Jump|Back) to bottom/u;

// How many rows the text moved down between two screens of the same agent, or null when
// too little of them overlaps to tell. Takes the rows above the input box.
export function shiftBetween(before, after) {
  const height = Math.min(before.length, after.length);
  let best = null;
  // From row 1: the agent pins the current prompt to the first row, which doesn't scroll.
  for (let shift = 1; shift < height - 1; shift++) {
    let same = 0, compared = 0;
    for (let row = 1; row + shift < height; row++) {
      const a = before[row].trimEnd(), b = after[row + shift].trimEnd();
      if ((!a && !b) || OVERLAY.test(a) || OVERLAY.test(b)) continue;
      compared++;
      if (a === b) same++;
    }
    if (same >= 2 && same / compared >= 0.8 && (!best || same > best.same)) best = { shift, same };
  }
  return best?.shift ?? null;
}

// The rows above the input box, which the agent draws last, with the same mark as a prompt
// and, in Claude Code, inside a frame.
export function body(screen, marks) {
  const rows = screen.split("\n");
  let end = rows.findLastIndex((row) => row.startsWith(marks.prompt.trim()));
  if (end <= 0) end = rows.length;
  while (end > 1 && /^[\s─]*$/u.test(rows[end - 1])) end--;
  return rows.slice(0, end);
}

// Which match from the bottom is the wanted one: prompts sent later can look the same.
const laterTwins = (row, prompts, index, marks) =>
  prompts.slice(index + 1).filter((later) => rowShows(row, later, marks)).length;

// Scrolls a full-screen agent, which keeps its own history, with the keys it listens to.
// term: { press(key), screen(), wait(ms) }.
export async function jumpByPaging(term, prompts, index, marks) {
  await term.press("ctrl+end");
  let screen = await term.screen();
  let rows = body(screen, marks);
  let top = 0; // where the first row is, counted from where it was at the bottom
  let step = null; // an agent always scrolls the same distance, except at the very top
  const seen = []; // rows that matched, twins and all, from the bottom up
  let guess = 0; // how far off the first row's place may be
  let pinned = null; // the first row of the screen before, if it showed the wanted text
  for (let page = 0; page < MAX_PAGES; page++) {
    const before = seen.length;
    // Not the first row: the agent pins the current prompt there while its real row is further up.
    for (let row = rows.length - 1; row > 0; row--) {
      if (!rowShows(rows[row], prompts[index], marks) || seen.some((place) => Math.abs(place - top - row) <= guess)) continue;
      if (seen.length === laterTwins(rows[row], prompts, index, marks)) return true;
      seen.push(top + row);
    }
    const here = rowShows(rows[0], prompts[index], marks) ? rows[0] : null;
    if (pinned && !here && seen.length === before) {
      // It was pinned, and is nowhere now: its real row sat on the edge between the two
      // screens, under the pinned row on one and under the agent's overlay on the other.
      if (seen.length === laterTwins(pinned, prompts, index, marks)) {
        await term.press("pagedown");
        return true;
      }
      seen.push(Infinity);
    }
    pinned = here;
    await term.press("pageup");
    let next = await term.screen();
    if (next === screen) {
      await term.wait(400);
      next = await term.screen();
      if (next === screen) return false;
    }
    const above = body(next, marks);
    const shift = shiftBetween(rows, above);
    step ??= shift;
    top -= shift ?? step ?? rows.length - 1 - GUESS_ERROR;
    guess = shift ?? step ? 0 : GUESS_ERROR;
    screen = next;
    rows = above;
  }
  return false;
}

// For an agent that prints into the terminal's own history: the row to scroll to, or null.
// read(from, count) gives the rows' text and the total.
export function findInHistory(read, prompts, index, marks) {
  let end = read(0, 1).total, matches = 0, skippedInput = false;
  while (end > 0) {
    const from = Math.max(0, end - 128);
    const { rows } = read(from, end - from);
    for (let i = rows.length - 1; i >= 0; i--) {
      if (!skippedInput && rows[i].startsWith(marks.prompt.trim())) {
        skippedInput = true;
        continue;
      }
      if (!rowShows(rows[i], prompts[index], marks)) continue;
      if (matches === laterTwins(rows[i], prompts, index, marks)) return from + i;
      matches++;
    }
    end = from;
  }
  return null;
}
