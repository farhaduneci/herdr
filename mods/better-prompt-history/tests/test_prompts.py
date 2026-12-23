import json
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "mods" / "better-prompt-history"))
import prompts  # noqa: E402

CWD = "/work/harbor-shop"
A, B = "aaaaaaaa-0000-4000-8000-000000000001", "bbbbbbbb-0000-4000-8000-000000000002"


def user(text, **extra):
    return {"type": "user", "uuid": text[:8], "timestamp": "2026-01-02T10:00:00Z", "message": {"content": text}, **extra}


def queued(text, **extra):
    return {"type": "attachment", "uuid": "q", "timestamp": "2026-01-02T10:00:00Z",
            "attachment": {"type": "queued_command", "commandMode": "prompt", "prompt": text, "origin": {"kind": "human"}, **extra}}


class Home(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name)
        for name, value in {"CLAUDE_CONFIG_DIR": self.home / "claude", "CODEX_HOME": self.home / "codex"}.items():
            patch = mock.patch.dict("os.environ", {name: str(value)})
            patch.start()
            self.addCleanup(patch.stop)

    def write(self, path, *entries):
        path = self.home / path
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("".join(json.dumps(entry, separators=(",", ":")) + "\n" for entry in entries), encoding="utf-8")
        return path

    def ask(self, provider, tree=None, **request):
        with mock.patch.object(prompts, "process_tree", return_value=tree or {10: time.time()}):
            return prompts.answer({"provider": provider, "pid": 10, "cwd": CWD, "argv": [], **request})

    def texts(self, provider, **request):
        return [(item["kind"], item["text"]) for item in self.ask(provider, **request)["prompts"]]


class Claude(Home):
    def session(self, session, *entries):
        return self.write(f"claude/projects/-work-harbor-shop/{session}.jsonl", *entries)

    def test_lists_only_what_the_person_typed(self):
        self.session(A,
            user("Add a field"),
            user("<command-name>/compact</command-name><command-args>keep the plan</command-args>"),
            user("<bash-input>npm test</bash-input>"),
            user("<bash-stdout>ok</bash-stdout>"),
            queued("Sent while it worked"),
            queued("From another agent", origin={"kind": "peer"}),
            queued("<task-notification>x</task-notification>", commandMode="task-notification"),
            user('<hc from="t3">report</hc>'),
            user("meta", isMeta=True),
            user("sub-agent", isSidechain=True),
            user("tool output", toolUseResult={}),
            user("a peer", origin={"kind": "peer"}),
            {"type": "assistant", "message": {"content": "hello"}})
        self.assertEqual(self.texts("claude"), [
            ("prompt", "Add a field"), ("command", "/compact keep the plan"), ("shell", "npm test"), ("prompt", "Sent while it worked")])

    def test_finds_claude_below_a_wrapper_process(self):
        self.session(A, user("mine"))
        self.session(B, user("the other agent's"))
        self.write("claude/sessions/12.json", {"sessionId": A, "startedAt": time.time() * 1000})
        now = time.time()
        self.assertEqual(self.texts("claude", tree={10: now - 9, 11: now - 5, 12: now - 1}), [("prompt", "mine")])

    def test_ignores_a_session_file_left_by_an_older_process(self):
        self.session(A, user("mine"), {"type": "custom-title", "customTitle": "Mine"})
        self.session(B, user("old"))
        self.write("claude/sessions/10.json", {"sessionId": B, "startedAt": (time.time() - 900) * 1000})
        self.assertEqual(self.texts("claude", titles=["Mine"]), [("prompt", "mine")])

    def test_refuses_to_guess_between_agents_in_one_folder(self):
        self.session(A, user("one"))
        self.session(B, user("two"))
        with self.assertRaises(prompts.Unreadable):
            self.ask("claude", titles=["Claude Code"])

    def test_an_unchanged_session_is_not_read_again(self):
        self.session(A, user("one"))
        first = self.ask("claude")
        self.assertTrue(self.ask("claude", known=first["signature"])["unchanged"])


class Codex(Home):
    def session(self, session, *items, name=None, started=None, **meta):
        stamp = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(started or time.time()))
        self.write(f"codex/sessions/2026/01/02/rollout-2026-01-02T10-00-00-{session}.jsonl",
            {"type": "session_meta", "payload": {"cwd": CWD, "originator": "codex-tui", "timestamp": stamp, **meta}},
            *({"type": "event_msg", "timestamp": "2026-01-02T10:00:00Z", "payload": {"type": "item_completed", "item": item}} for item in items))
        self.write(f"codex/thread-writer-locks/{session}.lock")
        if name:
            index = self.home / "codex/session_index.jsonl"
            with index.open("a", encoding="utf-8") as handle:
                handle.write(json.dumps({"id": session, "thread_name": name}) + "\n")

    @staticmethod
    def said(text):
        return {"type": "UserMessage", "id": text, "content": [{"type": "text", "text": text}]}

    def test_lists_messages_and_shell_lines(self):
        self.session(A, self.said("Hello"), {"type": "AgentMessage", "content": []},
            {"type": "CommandExecution", "id": "c", "source": "user_shell", "command": ["/bin/zsh", "-lc", "npm test"]},
            {"type": "CommandExecution", "id": "d", "source": "agent", "command": ["ls"]})
        self.assertEqual(self.texts("codex"), [("prompt", "Hello"), ("shell", "npm test")])

    def test_tells_agents_in_one_folder_apart_by_title(self):
        self.session(A, self.said("a"), name="Fix login")
        self.session(B, self.said("b"), name="Write docs")
        self.assertEqual(self.texts("codex", titles=["Write docs | harbor-shop"]), [("prompt", "b")])

    def test_then_by_when_they_started(self):
        now = time.time()
        self.session(A, self.said("a"), started=now - 5000)
        self.session(B, self.said("b"), started=now - 90)
        self.assertEqual(self.texts("codex", tree={10: now - 100}), [("prompt", "b")])

    def test_skips_sub_agents_and_other_folders(self):
        self.session(A, self.said("a"))
        self.session(B, self.said("b"), thread_source="subagent")
        self.session("cccccccc-0000-4000-8000-000000000003", self.said("c"), cwd="/elsewhere")
        self.assertEqual(self.texts("codex"), [("prompt", "a")])


if __name__ == "__main__":
    unittest.main()
