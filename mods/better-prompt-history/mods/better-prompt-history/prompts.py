#!/usr/bin/env python3
"""List what a person typed into a live Claude Code or Codex session. Read-only.

Takes one JSON argument: {provider, pid, argv, cwd, titles, known}. Prints one JSON object:
{ok, signature, prompts: [{id, time, kind, text}]}, {ok, signature, unchanged} when `known`
is still the signature, or {ok: false, error}.

Session lookup is based on herdr++ Prompts by Reza Abdollahi (Apache-2.0); see NOTICE.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Iterator

HOME = Path.home()
SESSION_ID = re.compile(r"[0-9A-Za-z-]{8,}")
GENERIC_TITLES = {"", "~", "zsh", "bash", "fish", "claude", "claude code", "codex"}
# How much later than its process a Codex session may start and still be that process's first one.
CODEX_START_WINDOW = 120


class Unreadable(Exception):
    """Shown to the person as it is."""


def clean_title(value: Any) -> str:
    return re.sub(r"\s*(?:…|\.\.\.)\s*$", "", str(value or "")).strip().casefold()


def specific_titles(values: Any) -> set[str]:
    return {clean_title(value) for value in values or []} - GENERIC_TITLES


def millis(stamp: Any) -> int:
    try:
        return int(datetime.fromisoformat(str(stamp).replace("Z", "+00:00")).timestamp() * 1000)
    except ValueError:
        return 0


def records(path: Path, *needles: str) -> Iterator[dict[str, Any]]:
    """The JSON objects of a log. Logs run to megabytes, so only lines with a needle are parsed."""
    with path.open(encoding="utf-8", errors="replace") as handle:
        for line in handle:
            if not any(needle in line for needle in needles):
                continue
            try:
                entry = json.loads(line)
            except json.JSONDecodeError:
                continue  # the agent is still writing this line
            if isinstance(entry, dict):
                yield entry


def parse_etime(value: str) -> int:
    """ps etime ([[dd-]hh:]mm:ss) in seconds."""
    days, _, clock = value.strip().rpartition("-")
    seconds = 0
    for part in clock.split(":"):
        seconds = seconds * 60 + int(part)
    return seconds + int(days or 0) * 86400


def process_tree(root: int) -> dict[int, float]:
    """{pid: start time} for root and everything below it, root first, then oldest first."""
    output = subprocess.run(["ps", "-A", "-o", "pid=,ppid=,etime="], capture_output=True, text=True, check=True).stdout
    now = time.time()
    parents, started = {}, {}
    for line in output.splitlines():
        pid, ppid, etime = line.split()
        parents[int(pid)] = int(ppid)
        started[int(pid)] = now - parse_etime(etime)
    tree = {root} & started.keys()
    while grown := {pid for pid, ppid in parents.items() if ppid in tree} - tree:
        tree |= grown
    return {pid: started[pid] for pid in sorted(tree, key=lambda pid: (pid != root, started[pid]))}


def session_id_in(argv: Any) -> str | None:
    """The session a command line names: --resume X, --session-id=X, or codex resume X."""
    args = [str(value) for value in argv or []]
    for index, arg in enumerate(args):
        flag, _, value = arg.partition("=")
        if flag in ("--resume", "--session-id") and value:
            found = value
        elif arg in ("-r", "--resume", "--session-id", "resume") and index + 1 < len(args):
            found = args[index + 1]
        else:
            continue
        if re.fullmatch(r"[0-9a-fA-F-]{36}", found):
            return found
    return None


# Claude Code


def claude_dir() -> Path:
    return Path(os.environ.get("CLAUDE_CONFIG_DIR") or HOME / ".claude")


def claude_file(session_id: Any) -> Path | None:
    if not isinstance(session_id, str) or not SESSION_ID.fullmatch(session_id):
        return None
    return next(iter(sorted((claude_dir() / "projects").glob(f"*/{session_id}.jsonl"))), None)


def claude_live_id(tree: dict[int, float]) -> str | None:
    # Claude is often below the terminal's own process: a shell, or a wrapper such as
    # atuin's pty-proxy. The oldest match wins, as a claude the agent started is younger.
    for pid, process_started in tree.items():
        try:
            meta = json.loads((claude_dir() / "sessions" / f"{pid}.json").read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        started = meta.get("startedAt")
        if isinstance(started, (int, float)) and started / 1000 < process_started - 5:
            continue  # left by an earlier process with the same pid
        return meta.get("sessionId")
    return None


def claude_titles(path: Path) -> set[str]:
    fields = {"custom-title": "customTitle", "agent-name": "agentName", "ai-title": "aiTitle"}
    latest = {}
    for entry in records(path, '-title"', '"agent-name"'):
        if entry.get("type") in fields:
            latest[entry["type"]] = clean_title(entry.get(fields[entry["type"]]))
    return set(latest.values())


def find_claude(request: dict[str, Any], tree: dict[int, float]) -> Path:
    found = claude_file(claude_live_id(tree)) or claude_file(session_id_in(request.get("argv")))
    if found:
        return found
    cwd = os.path.realpath(request.get("cwd") or "/")
    folder = claude_dir() / "projects" / re.sub(r"[^A-Za-z0-9]", "-", cwd)
    files = sorted(folder.glob("*.jsonl"), key=lambda item: item.stat().st_mtime, reverse=True)
    titles = specific_titles(request.get("titles"))
    # Several agents can share a folder, so only a title says which file is this one's.
    for path in files if titles else []:
        if titles & claude_titles(path):
            return path
    if len(files) == 1:
        return files[0]
    raise Unreadable("Could not tell which Claude Code session this is.")


CLAUDE_COMMAND = re.compile(r"<command-name>\s*([^<\n]+?)\s*</command-name>")
CLAUDE_ARGS = re.compile(r"<command-args>([\s\S]*?)</command-args>")
CLAUDE_SHELL = re.compile(r"<bash-input>([\s\S]*?)</bash-input>")
# Written into the person's turn by Claude Code, or sent by another agent through hc.
NOT_TYPED = (
    "<local-command-",
    "<bash-stdout>",
    "<bash-stderr>",
    "<task-notification>",
    "<system-reminder>",
    "<hc>",
    "<hc ",
    "[Request interrupted",
)


def block_text(content: Any) -> str:
    if isinstance(content, str):
        return content
    parts = []
    for block in content if isinstance(content, list) else []:
        if isinstance(block, dict) and block.get("type") in ("text", "input_text"):
            parts.append(str(block.get("text") or ""))
    return "\n".join(parts)


def typed(text: str) -> tuple[str, str] | None:
    """(kind, text) of something a person typed, or None."""
    if command := CLAUDE_COMMAND.search(text):
        args = CLAUDE_ARGS.search(text)
        return "command", f"{command[1]} {args[1].strip() if args else ''}".strip()
    if shell := CLAUDE_SHELL.search(text):
        return "shell", shell[1].strip()
    text = text.strip()
    if not text or text.startswith(NOT_TYPED):
        return None
    return "prompt", text


def claude_prompts(path: Path) -> Iterator[dict[str, Any]]:
    for entry in records(path, '"type":"user"', '"queued_command"'):
        if entry.get("isMeta") or entry.get("isSidechain") or entry.get("isCompactSummary") or "toolUseResult" in entry:
            continue
        source = entry
        if entry.get("type") == "user":
            content = (entry.get("message") or {}).get("content")
        elif (entry.get("attachment") or {}).get("type") == "queued_command":
            # Sent while Claude was still working: logged as an attachment, not as a user turn.
            source = entry["attachment"]
            if source.get("commandMode") != "prompt" or source.get("isMeta"):
                continue
            content = source.get("prompt")
        else:
            continue
        if entry.get("promptSource") == "system" or (source.get("origin") or {}).get("kind", "human") != "human":
            continue
        if found := typed(block_text(content)):
            yield {"id": str(entry.get("uuid")), "time": millis(entry.get("timestamp")), "kind": found[0], "text": found[1]}


# Codex


def codex_dir() -> Path:
    return Path(os.environ.get("CODEX_HOME") or HOME / ".codex")


def codex_meta(path: Path) -> dict[str, Any]:
    entry = next(records(path, '"session_meta"'), {})
    return entry.get("payload") or {}


def find_codex(request: dict[str, Any], tree: dict[int, float]) -> Path:
    sessions = codex_dir() / "sessions"
    if named := session_id_in(request.get("argv")):
        if path := next(sessions.glob(f"*/*/*/rollout-*-{named}.jsonl"), None):
            return path
    # A lock per session being written narrows it to the live ones.
    live = [lock.stem for lock in (codex_dir() / "thread-writer-locks").glob("*.lock")]
    cwd = os.path.realpath(request.get("cwd") or "/")
    found = []
    for session in live:
        for path in sessions.glob(f"*/*/*/rollout-*-{session}.jsonl"):
            meta = codex_meta(path)
            if meta.get("originator") == "codex-tui" and meta.get("thread_source", "user") == "user" and os.path.realpath(meta.get("cwd") or "") == cwd:
                found.append((session, path, millis(meta.get("timestamp")) / 1000))
    if len(found) > 1:
        names = {}
        index = codex_dir() / "session_index.jsonl"
        for entry in records(index, '"thread_name"') if index.is_file() else ():
            names[entry.get("id")] = clean_title(entry.get("thread_name"))
        # Codex titles its terminal "<thread name> | <folder>".
        titles = {title.removesuffix(f" | {Path(cwd).name.casefold()}") for title in specific_titles(request.get("titles"))}
        found = [item for item in found if names.get(item[0]) in titles] or found
    if len(found) > 1:
        found = [item for item in found if any(0 <= item[2] - start + 1 <= CODEX_START_WINDOW for start in tree.values())]
    if len(found) == 1:
        return found[0][1]
    raise Unreadable("No prompts yet, or could not tell which Codex session this is.")


def codex_prompts(path: Path) -> Iterator[dict[str, Any]]:
    for entry in records(path, '"UserMessage"', '"user_shell"'):
        payload = entry.get("payload") or {}
        item = payload.get("item") or {}
        if entry.get("type") != "event_msg" or payload.get("type") != "item_completed":
            continue
        if item.get("type") == "UserMessage":
            found = typed(block_text(item.get("content")))
        elif item.get("type") == "CommandExecution" and item.get("source") == "user_shell":
            found = "shell", str((item.get("command") or [""])[-1])
        else:
            continue
        if found:
            yield {"id": str(item.get("id")), "time": millis(entry.get("timestamp")), "kind": found[0], "text": found[1]}


PROVIDERS = {"claude": (find_claude, claude_prompts), "codex": (find_codex, codex_prompts)}


def answer(request: dict[str, Any]) -> dict[str, Any]:
    find, read = PROVIDERS[request["provider"]]
    path = find(request, process_tree(int(request["pid"])))
    stat = path.stat()
    signature = f"{path.stem}:{stat.st_size}:{stat.st_mtime_ns}"
    if signature == request.get("known"):
        return {"ok": True, "signature": signature, "unchanged": True}
    return {"ok": True, "signature": signature, "prompts": list(read(path))}


def main() -> None:
    try:
        result = answer(json.loads(sys.argv[1]))
    except Unreadable as error:
        result = {"ok": False, "error": str(error)}
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
