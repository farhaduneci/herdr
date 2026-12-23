const OPEN_MS = 400, CLOSE_MS = 300;

// Which row's preview is open. The delays let the pointer travel from a row to its preview,
// across other rows or a gap, without the preview closing or changing on the way.
export class HoverPreview {
  // `after(ms, run, cx)` returns something with `cancel()`. `changed(cx)` runs when `open` changes.
  // Herdr's `cx` is only good for the call it came with, so each event passes its own.
  constructor(after, changed) {
    this.after = after;
    this.changed = changed;
    this.open = null;
    this.row = null;
    this.inside = false;
    this.pending = null;
  }

  overRow(row, over, cx) {
    if (over) this.row = row;
    // Entering the next row can be reported before leaving this one.
    else if (this.row === row) this.row = null;
    this.plan(cx);
  }

  overPreview(over, cx) {
    this.inside = over;
    this.plan(cx);
  }

  close(cx) {
    this.pending?.cancel();
    this.pending = null;
    this.row = null;
    this.inside = false;
    this.set(null, cx);
  }

  plan(cx) {
    this.pending?.cancel();
    this.pending = null;
    const next = this.inside ? this.open : this.row;
    if (next === this.open) return;
    this.pending = this.after(next === null ? CLOSE_MS : OPEN_MS, (cx) => { this.pending = null; this.set(next, cx); }, cx);
  }

  set(row, cx) {
    if (row === this.open) return;
    this.open = row;
    this.changed(cx);
  }
}
