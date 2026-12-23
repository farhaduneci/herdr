# Better Prompt History

A list of the prompts you sent to the focused Claude Code or Codex agent, for when you come back to a session and no longer remember what you asked. Your last prompt is on top in full, the rest follow as one line each, newest first. Click one and the agent's terminal scrolls back to it, even when you sent the same words several times. It works as a panel in a layout and as a popup from a key.

![Better Prompt History](preview.png)

## What you see

The panel fills its block: `background` fill, 1 px `border`, 10 px corners, 13 px text. The popup is 640 px wide, 40 px from the top, as tall as its content up to 70% of the window, with a `popover` fill. From top to bottom:

- **Header**, 40 px: "Prompts" in semibold, and the number of prompts on the right. While a jump runs the number becomes "Scrolling…" in `accent`.
- **Search box**, 32 px, 8 px corners, `surface` fill, 1 px `border`, a 13 px search icon and the placeholder "Search your prompts…".
- **Last prompt**, a card with 8 px corners and a 1 px `border`: "Where you left off" in 11 px `accent`, its time in `dim`, then the whole prompt with 19 px lines. It scrolls inside itself past 220 px. The last prompt written in words is used, not a later slash command or shell line. The card is hidden during a search.
- **Rows**, 32 px each, 2 px apart: the prompt on one line, cut with an ellipsis, and its time in 11 px `dim`. Slash commands and shell lines (`! npm test`) are `dim`.
- **Hovered row or card**: `hover` fill, and two 14 px icon buttons at the top right in place of the time: copy, and put in the input box.
- **Preview** of a long prompt (over 40 characters, or several lines): a 440 px card under the row, lined up with its right edge, with a `popover` fill, 1 px `border`, 10 px corners and a shadow. It shows the whole prompt with 19 px lines, up to 320 px high, then it scrolls with a scrollbar that is always visible.
- **Selected row**: `selected` fill. The popup always marks it; the panel only after an arrow key was used.

Times read "just now", "42m ago", "2h ago" (same day), "yesterday 18:04", "20 Dec 09:05", with the year added when it isn't this one.

One `dim` line replaces the list when there is nothing to show: "Focus an agent to see what you sent it.", "Agents on other machines aren't supported.", "Works with Claude Code and Codex.", "Reading…", "Nothing sent in this session yet.", "No prompt matches.", or the reason a session couldn't be found.

## How it behaves

- **Which agent:** the panel follows the focused terminal, or the only agent in the shown tab. The popup stays with the agent it was opened on.
- **Agent status:** working, blocked, done and idle agents look the same here. A new prompt shows up within 4 seconds.
- **Click or Enter:** focuses the terminal and scrolls to that prompt. The popup closes once it is found. If the prompt is no longer in the terminal, a warning notification says so and the popup stays.
- **Moving to another agent** while the panel is scrolling stops the scrolling.
- **Preview:** rest the pointer on a long prompt for 0.4 seconds. Move onto the card to scroll and read; crossing other rows on the way doesn't change it. It closes 0.3 seconds after the pointer leaves both, on a click on a row, and when the focus moves to another agent.
- **Copy** turns into a check mark in `done` for 1.2 seconds. **Put in the input box** copies the prompt, focuses the terminal and pastes. It never sends.
- **Keys:** the popup starts in the search box. Up and Down move, Enter jumps, Esc clears the search and then closes the popup. In the panel, click the search box first.
- **What is listed:** what a person typed. That includes messages sent while the agent was working, slash commands with their arguments, and shell lines. Tool results, sub-agents, notifications and messages from other agents are left out.
- Nothing animates.

## Built from

- `mod.json`: `"place": "none"`, a popup overlay, and a palette entry "Prompts" that runs `mod.open`. `keys.json` binds `cmd-shift-h` to `mod.open:better-prompt-history`. As a panel, it is the block content `{ "mod": "better-prompt-history" }`, for example in a stack beside Files and Changes. It takes no props of its own; `overlay` in `props()` tells the popup from the panel.
- `main.js`: the view. It uses `agents`, `focused`, `terminals`, `panes`, `layout`, `window`, `terminalRows`, `exec`, `hc`, `notify`, `closeOverlay`, `checking`, `appHome` and `theme`, and the commands `pane.focus`, `terminal.scroll` and `terminal.paste`. `ScrollHandle` keeps the selected row in view.
- `prompts.py`, run with `python3` (3.9 or newer, standard library only) every 4 seconds while the panel is showing. It gets the terminal's process ID, arguments and folder from `hc get <terminal> --json`, and runs `ps` to find the processes below it. It returns early when the log hasn't changed.
  - **Claude Code session:** `~/.claude/sessions/<pid>.json` for the terminal's process or one below it, oldest first; else the session ID on the command line; else the newest log in `~/.claude/projects/<folder>/` whose title is the terminal's; else the only log there.
  - **Claude Code prompts:** `type: "user"` records, and `attachment` records of type `queued_command` for messages sent while it worked.
  - **Codex session:** the session ID on the command line; else the sessions with a lock in `~/.codex/thread-writer-locks/`, narrowed by folder, then by name in `session_index.jsonl`, then by start time.
  - **Codex prompts:** `item_completed` events with a `UserMessage`, or a `CommandExecution` whose source is `user_shell`.
- `jump.js`: finding the row, without Herdr imports so that tests can run it.
  - **Full-screen agents** (`panes()[].scroll` is null): send `ctrl+end`, then `pageup`, reading the screen with `hc read --lines 0` 100 ms after each key. Prompt rows start with `❯ ` in Claude Code and `› ` in Codex. Shell lines start with `! ` and `• You ran `.
  - **Repeated prompts:** count how many later prompts look the same, and skip that many matches. To avoid counting a row twice, compare each screen with the one before to learn how far it moved.
  - **Agents that use the terminal's history:** search it with `terminalRows`, 128 rows at a time from the end, then use `terminal.scroll`.
- `hover.js`: when the preview opens, stays and closes, without Herdr imports so that tests can run it. The card is a `Popup` anchored `top_right` to its row, with a `Scrollbar` in `always` mode.
- `time.js`: the times. Icons: five 16 px stroke SVGs in `icons/`.
- It reads files outside its folder (the logs above), runs `hc`, `python3` and `ps`, writes no files, and makes no network requests.

## Watch out

- The terminal's process is often not the agent. Shells and wrappers such as `atuin pty-proxy` sit above it, so search the processes below.
- Several agents can share a folder. The newest log there may belong to another one. When nothing tells them apart, show an error, never another agent's prompts.
- `~/.claude/sessions/<pid>.json` can be missing for sessions that have been open a long time. That is what the title is for.
- Messages sent while Claude Code is working are not `user` records. Without the `queued_command` attachments they go missing.
- Messages from other agents through `hc send` are logged as typed by a person. They start with `<hc`.
- Both agents pin the current prompt to the first row while scrolled up, and cover a row at the bottom with "Jump to bottom" or "Back to bottom". Never match the first row, and ignore the covered one when comparing screens.
- A prompt can sit exactly on the edge between two pages, hidden by the pinned row on one and by the overlay on the other. When a pinned match disappears without its real row ever showing, go back one page.
- Claude Code scrolls half a page per `pageup`, Codex almost a full one. With a blank overlap the distance can't be measured, so allow a few rows of error.
- The input box starts with the same mark as a prompt, and may hold a draft that looks like one.
- Close the popup last. Closing it cancels the calls it still has running.
- Herdr's tooltip never wraps, so a long prompt covers the whole window. Use a card.
- Rows behind the preview can still report the pointer, and entering a row can be reported before leaving the last one. While the pointer is on the preview, ignore the rows.
- `cx` is only good for the call it came with. A timer that opens the preview must use its own.
- Give the hover icons their own space in the row. Placed over the text, they are hard to read.
- A hidden panel keeps its timers. Check `layout()` and skip the read while the block isn't showing.
- `terminal.paste` pastes the clipboard, so reusing a prompt replaces what was copied before.
- Two prompts that begin with the same words can look the same in a narrow pane, where only the first row is compared. They are counted as repeats, so each still gets its own place.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/better-prompt-history` passes.
- `node --test tests/*.mjs` and `python3 -m unittest discover -s tests` pass.
- Two agents in the same folder each show their own prompts.
- In a session with "Continue" sent several times and long answers between, clicking each one lands on its own place, in Claude Code and in Codex, in a short pane and in a tall one.
- A message sent while Claude Code is working shows up in the list.
- `cmd-shift-h` opens the popup with the cursor in the search box. Typing filters, Down and Enter jump and close it, and Esc closes it.
- Resting on a long prompt opens its preview. The pointer can move onto it and scroll to the end of the prompt.
- Putting a prompt in the input box doesn't send it.
