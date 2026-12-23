# 💬 Better Prompt History

Come back to an agent after a few hours and see what you last asked it. A Herdr mod that lists the prompts you sent to the focused Claude Code or Codex agent. Click one and the terminal scrolls back to it.

![Prompts panel beside a Claude Code terminal](preview.png)

## ✨ What You Get

- 📌 **Where you left off:** your last prompt in full, with the rest below it, newest first.
- 🎯 **Exact jumps:** sent "Continue" five times? Each one takes you to its own place.
- ⏳ **Nothing missing:** messages sent while Claude was still working are listed too.
- 👀 **Hover preview:** rest on a long prompt to read all of it, with a scrollbar.
- 🔎 **Search and keyboard:** type to filter, arrows to move, Enter to jump, Esc to close.
- ♻️ **Reuse:** copy a prompt, or put it back in the input box to edit and send again.

## 📦 Install

Ask an agent running in Herdr:

```text
Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/farhaduneci/herdr/tree/main/mods/better-prompt-history
```

By hand:

1. Copy `mods/better-prompt-history/` into `~/.config/herdr-app/mods/`.
2. Merge `keys.json` into `~/.config/herdr-app/keys.json`. `cmd-shift-h` then opens the list as a popup.
3. To keep it as a panel, add `{ "mod": "better-prompt-history" }` as a block in your layout.

It needs `python3` (3.9 or newer).

## 🔒 Privacy

It reads the session logs Claude Code and Codex keep on your computer, and writes nothing. There are no network requests. A jump sends only scrolling keys to the terminal.

## ⚠️ Limits

- Agents on other machines aren't supported.
- It shows the current session. A prompt that is no longer in the terminal, for example after compacting, stays listed but can't be scrolled to.
- "Put in the input box" goes through the clipboard, so it replaces what you last copied.

## 🧪 Tests

```sh
node --test tests/*.mjs
python3 -m unittest discover -s tests
```

## 🙏 Credits

Based on [herdr++ Prompts](https://github.com/reza-Abdollahi/herdr-plus/tree/main/herdr-plus-prompts) by Reza Abdollahi. What changed is in [NOTICE](NOTICE). Licensed under [Apache-2.0](LICENSE).
