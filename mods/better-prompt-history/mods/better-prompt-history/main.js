// Prompts: what you sent to the focused agent, newest first. Click one to scroll back to it.
// Shown as a panel in a layout, or as a popup from a key.
//
// Following the focused agent and reading its session through a Python helper is based on
// herdr++ Prompts by Reza Abdollahi (Apache-2.0); see NOTICE.
import { View, div, svg } from "gpui-kit";
import { Input, InputState, Popup, ScrollHandle, Scrollbar, h_flex, v_flex } from "gpui-base";
import {
  agents, appHome, checking, closeOverlay, exec, focused, hc, layout, notify, panes, props, run,
  terminalRows, terminals, theme, window,
} from "herdr";
import { MARKS, findInHistory, jumpByPaging } from "./jump.js";
import { HoverPreview } from "./hover.js";
import { ago } from "./time.js";

const MOD = "better-prompt-history";
const REFRESH_MS = 4000;
const KEY_MS = 100; // an agent needs a moment to redraw after a key
const LAST_MAX_HEIGHT = 220;
const PREVIEW = { width: 440, maxHeight: 320, from: 40 }; // shorter prompts are readable in their row
const icon = (name, size = 14) => svg(`mods/${MOD}/icons/${name}.svg`).size(size).flex_none();

const PROVIDERS = { "claude-code": "claude", claude: "claude", codex: "codex" };

// Whether the layout is showing this mod: a hidden copy keeps its timers, but needn't read.
function shownIn(node) {
  if (!node || node.hidden) return false;
  if (node.content?.mod === MOD) return true;
  const children = node.type === "stack" && node.active
    ? node.children.filter((child) => child.id === node.active)
    : node.children ?? [];
  return [...children, ...(node.floating ?? [])].some(shownIn);
}

const oneLine = (text) => text.replace(/\s+/gu, " ").trim();
const label = (prompt) => (prompt.kind === "shell" ? `! ${prompt.text}` : prompt.text);

export default class Prompts extends View {
  init(_props, cx) {
    this.prompts = [];      // oldest first, as the agent logged them
    this.signature = null;  // the session and size these came from
    this.error = null;
    this.loaded = false;
    this.agent = null;      // { address, title, provider }
    this.at = 0;            // the row Enter jumps to
    this.keyed = false;     // in a panel that row is marked only once the arrows are used
    this.hovered = null;
    this.preview = new HoverPreview((ms, run, cx) => cx.timer.after(ms, run), (cx) => cx?.notify());
    this.copied = null;
    this.jumping = false;
    this.reading = false;
    this.scroll = ScrollHandle.new();
    this.search = InputState.new({ placeholder: "Search your prompts…" });
    this.search.on("change", (_e, cx) => { this.at = 0; cx.notify(); });
    this.search.on("submit", (_e, cx) => this.jump(this.rows()[this.at], cx));
    if (checking()) return;
    if (this.overlay()) {
      this.search.focus();
      this.agent = this.focusedAgent();
    }
    cx.timer.every(REFRESH_MS, (cx) => this.refresh(cx));
    this.refresh(cx);
  }

  overlay() {
    return props()?.overlay ?? null;
  }

  focusedAgent() {
    const focus = focused();
    if (!focus?.tab) return null;
    const inTab = agents().filter((agent) => agent.tab === focus.tab);
    const agent = inTab.find((item) => item.address === (focus.terminal ?? focus.agent)) ?? (inTab.length === 1 ? inTab[0] : null);
    if (!agent) return null;
    return { address: agent.address, title: agent.title, provider: PROVIDERS[agent.app] ?? PROVIDERS[agent.program?.key] ?? null };
  }

  // A popup stays with the agent it was opened on; a panel follows the focus.
  follow() {
    const next = this.overlay() ? this.agent : this.focusedAgent();
    if (next?.address !== this.agent?.address) {
      this.prompts = [];
      this.signature = this.error = null;
      this.loaded = false;
      this.at = 0;
      this.hovered = null;
      this.preview.close();
    }
    this.agent = next;
    return next;
  }

  // Why there is nothing to list, for an agent this mod can't read.
  unsupported(agent) {
    if (!agent) return "Focus an agent to see what you sent it.";
    if (agent.address.includes("/")) return "Agents on other machines aren't supported.";
    if (!agent.provider) return "Works with Claude Code and Codex.";
    return null;
  }

  refresh(cx) {
    if (this.reading || window()?.visible === false || (!this.overlay() && !shownIn(layout()))) return;
    const agent = this.follow();
    if (this.unsupported(agent)) return;
    this.reading = true;
    cx.spawn(async (cx) => {
      try {
        const answer = await this.read(agent);
        if (this.agent?.address !== agent.address) return;
        this.loaded = true;
        this.error = answer.ok ? null : answer.error;
        if (answer.prompts) this.prompts = answer.prompts;
        if (!answer.ok) this.prompts = [];
        this.signature = answer.signature ?? null;
      } catch (error) {
        if (this.agent?.address === agent.address) this.error = String(error?.message ?? error);
      } finally {
        this.reading = false;
        cx.notify();
        // The focus moved on while this was reading: don't leave the new agent waiting for the timer.
        if (!this.overlay() && this.focusedAgent()?.address !== agent.address) this.refresh(cx);
      }
    });
  }

  async read(agent) {
    const info = JSON.parse((await this.hc(["get", agent.address, "--json"])).stdout);
    const program = info.foreground ?? {};
    const request = {
      provider: agent.provider,
      pid: program.pid ?? info.pid,
      argv: program.argv ?? info.argv ?? [],
      cwd: program.cwd ?? info.cwd,
      titles: [agent.title, terminals().find((item) => item.address === agent.address)?.title].filter(Boolean),
      known: this.signature,
    };
    const result = await exec("python3", [`${appHome()}/mods/${MOD}/prompts.py`, JSON.stringify(request)], { timeout: 15000 });
    if (result.code !== 0) throw new Error(result.stderr.trim().split("\n").at(-1) || "Could not read this session.");
    return JSON.parse(result.stdout);
  }

  async hc(args) {
    const result = await hc(args);
    if (result.code !== 0) throw new Error((result.stderr || result.stdout).trim());
    return result;
  }

  // What the list shows, newest first, as positions in this.prompts.
  rows() {
    const query = this.search.value().trim().toLowerCase();
    const all = this.prompts.map((_prompt, index) => index).reverse();
    if (query) return all.filter((index) => label(this.prompts[index]).toLowerCase().includes(query));
    const last = this.lastPrompt();
    return last === -1 ? all : [last, ...all.filter((index) => index !== last)];
  }

  // The last thing asked in words: a /compact after it says nothing about where you were.
  lastPrompt() {
    return this.prompts.findLastIndex((prompt) => prompt.kind === "prompt");
  }

  jump(index, cx) {
    const agent = this.agent;
    if (this.jumping || index === undefined || !this.prompts[index]) return;
    const prompts = this.prompts;
    this.jumping = true;
    cx.notify();
    cx.spawn(async (cx) => {
      let found = false, problem = "It may have been cleared or compacted away.";
      try {
        run("pane.focus", { terminal: agent.address });
        found = await this.scrollTo(agent, prompts, index, cx);
      } catch (error) {
        problem = String(error?.message ?? error);
      }
      this.jumping = false;
      if (!found) notify({ title: "Couldn't find that prompt in the terminal", body: problem, level: "warning" });
      cx.notify();
      // Last, as closing cancels whatever this copy still has running.
      if (found && this.overlay()) closeOverlay(this.overlay());
    });
  }

  async scrollTo(agent, prompts, index, cx) {
    const marks = MARKS[agent.provider];
    const history = panes().find((pane) => pane.terminal === agent.address)?.scroll;
    if (history) {
      const read = (from, count) => {
        const page = terminalRows(agent.address, from, count);
        if (!page) throw new Error("The terminal isn't on screen.");
        return { total: page.total, rows: page.rows.map((row) => row.cells.map((cell) => cell.text || " ").join("")) };
      };
      const row = findInHistory(read, prompts, index, marks);
      if (row === null) return false;
      run("terminal.scroll", { terminal: agent.address, to: "bottom" });
      run("terminal.scroll", { terminal: agent.address, lines: Math.min(0, row - 1 - (history.total - history.len)) });
      return true;
    }
    return jumpByPaging({
      press: async (key) => {
        if (!this.overlay() && this.focusedAgent()?.address !== agent.address) throw new Error("You moved to another agent, so scrolling stopped.");
        await this.hc(["keys", agent.address, key]);
        await cx.sleep(KEY_MS);
      },
      screen: async () => (await this.hc(["read", "--lines", "0", agent.address])).stdout,
      wait: (ms) => cx.sleep(ms),
    }, prompts, index, marks);
  }

  copy(index, cx) {
    cx.write_to_clipboard(label(this.prompts[index]));
    this.copied = index;
    cx.timer.after(1200, (cx) => { this.copied = null; cx.notify(); });
    cx.notify();
  }

  // Pasted, not sent: the person edits it and presses Enter. Pasting goes through the clipboard.
  reuse(index, cx) {
    cx.write_to_clipboard(label(this.prompts[index]));
    run("pane.focus", { terminal: this.agent.address });
    run("terminal.paste");
    if (this.overlay()) closeOverlay(this.overlay());
  }

  key(event, cx) {
    const count = this.rows().length;
    if (event.key === "escape") {
      if (this.search.value()) this.search.set_value("");
      else if (this.overlay()) closeOverlay(this.overlay());
      else return;
    } else if (event.key === "down" && count) this.at = Math.min(this.at + 1, count - 1);
    else if (event.key === "up" && count) this.at = Math.max(this.at - 1, 0);
    else return;
    this.keyed = true;
    this.scroll.scroll_to_item(this.at);
    cx.stop_propagation();
    cx.notify();
  }

  render(cx) {
    const t = theme();
    const followed = this.agent?.address;
    const agent = this.follow();
    if (agent?.address !== followed) this.refresh(cx);
    const rows = this.rows();
    this.at = Math.min(this.at, Math.max(0, rows.length - 1));
    const message = this.unsupported(agent)
      ?? this.error
      ?? (!this.loaded ? "Reading…" : !this.prompts.length ? "Nothing sent in this session yet." : !rows.length ? "No prompt matches." : null);
    const last = this.search.value().trim() ? -1 : this.lastPrompt();

    const root = v_flex().id(MOD).size_full().min_h(0).overflow_hidden().text_size(13).text_color(t.foreground)
      .bg(this.overlay() ? t.popover : t.background)
      .when(!this.overlay(), (el) => el.rounded(10).border_1().border_color(t.border))
      .on_key_down((event, cx) => this.key(event, cx));
    return root
      .child(this.header(t))
      .child(this.searchBox(t))
      .child(message
        ? div().px(14).py(10).whitespace_normal().text_size(12.5).text_color(t.dim).child(message)
        : v_flex().id("ph-list").flex_1().min_h(0).px(8).pb(8).gap(2).overflow_y_scrollbar().track_scroll(this.scroll)
          .children(rows.map((index, at) => (index === last ? this.lastCard(t, index, at) : this.row(t, index, at)))));
  }

  header(t) {
    return h_flex().h(40).flex_none().px(14).gap(8).items_center()
      .child(div().flex_1().font_semibold().child("Prompts"))
      .child(div().text_size(11.5)
        .text_color(this.jumping ? t.accent : t.dim)
        .child(this.jumping ? "Scrolling…" : this.prompts.length ? String(this.prompts.length) : ""));
  }

  searchBox(t) {
    return div().flex_none().px(10).pb(8)
      .child(h_flex().id("ph-search").h(32).px(10).gap(8).items_center().rounded(8).border_1().border_color(t.border).bg(t.surface)
        .child(icon("search", 13).text_color(t.dim))
        .child(Input.new(this.search).flex_1().h_full().text_size(12.5).text_color(t.foreground)));
  }

  // Shared by the card and the rows: selection, hover, click to jump.
  item(t, index, at, el) {
    return el.id(`ph-${this.prompts[index].id}`).w_full().flex_none().rounded(8).cursor_pointer()
      .when(at === this.at && (this.keyed || Boolean(this.overlay())), (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover))
      .on_hover((over, cx) => { this.hovered = over ? index : this.hovered === index ? null : this.hovered; this.preview.overRow(index, over, cx); cx.notify(); })
      .on_click((_e, cx) => { this.at = at; this.preview.close(cx); this.jump(index, cx); });
  }

  // Where you left off: the last prompt in full.
  lastCard(t, index, at) {
    const prompt = this.prompts[index];
    return this.item(t, index, at, v_flex().px(10).py(9).mb(6).gap(5).border_1().border_color(t.border))
      .child(h_flex().h(16).gap(6).items_center().text_size(11)
        .child(div().font_medium().text_color(t.accent).child("Where you left off"))
        .child(div().flex_1().text_color(t.dim).child(ago(prompt.time)))
        .when(this.active(index), (el) => el.child(this.actions(t, index))))
      .child(div().id("ph-last-text").w_full().max_h(LAST_MAX_HEIGHT).overflow_y_scroll().whitespace_normal()
        .line_height("19px").child(prompt.text));
  }

  row(t, index, at) {
    const prompt = this.prompts[index];
    const row = this.item(t, index, at, h_flex().h(32).px(10).gap(10).items_center())
      .child(div().flex_1().min_w(0).truncate().text_color(prompt.kind === "prompt" ? t.foreground : t.dim).child(oneLine(label(prompt))))
      .child(this.active(index)
        ? this.actions(t, index)
        : div().flex_none().text_size(11).text_color(t.dim).child(ago(prompt.time)));
    const long = prompt.text.length > PREVIEW.from || prompt.text.includes("\n");
    return Popup.new(`ph-preview-${prompt.id}`, row).anchor("top_right").w_full().flex_none()
      .when(long && this.preview.open === index, (el) => el.content(this.previewCard(t, prompt)));
  }

  // The whole prompt, to read without scrolling the terminal.
  previewCard(t, prompt) {
    const text = `ph-preview-text-${prompt.id}`;
    return v_flex().id("ph-preview-card").relative().w(PREVIEW.width).rounded(10).border_1().border_color(t.border).bg(t.popover).shadow_lg()
      .on_hover((over, cx) => this.preview.overPreview(over, cx))
      // Without this, a click or the wheel would also reach the rows behind.
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_scroll_wheel((_e, cx) => cx.stop_propagation())
      .child(div().id(text).w_full().max_h(PREVIEW.maxHeight).pl(12).pr(16).py(10).overflow_y_scroll()
        .whitespace_normal().text_size(13).line_height("19px").text_color(t.foreground).child(label(prompt)))
      .child(Scrollbar.vertical(text).absolute().inset_0().mode("always"));
  }

  active(index) {
    return this.hovered === index || this.copied === index;
  }

  actions(t, index) {
    const button = (id, name, tip, color, action) =>
      div().id(`${id}-${index}`).p(4).rounded(5).text_color(color).tooltip(tip)
        .hover((s) => s.bg(t.raised).text_color(t.foreground))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); action(cx); })
        .child(icon(name));
    const copied = this.copied === index;
    return h_flex().flex_none().mr(-4).gap(2)
      .child(button("ph-copy", copied ? "check" : "copy", "Copy", copied ? t.done : t.muted, (cx) => this.copy(index, cx)))
      .child(button("ph-reuse", "reuse", "Put in the input box", t.muted, (cx) => this.reuse(index, cx)));
  }
}
