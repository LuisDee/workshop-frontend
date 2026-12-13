"""Run: python3 -m unittest test_board -v"""
import json, os, subprocess, tempfile, time, unittest
from concurrent.futures import ThreadPoolExecutor

BOARD = os.path.join(os.path.dirname(os.path.abspath(__file__)), "board")


class BoardTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()

    def run_as(self, who, *args, stdin=""):
        env = dict(os.environ, BOARD_DIR=self.dir, BOARD_AS=who)
        return subprocess.run([BOARD, *args], input=stdin, capture_output=True, text=True, env=env)

    def done_with_fake_gh(self, view, receipt="pass", assignment=None, text="https://github.com/o/r/pull/23", checks=1):
        fake = tempfile.mkdtemp()
        self.gh_log = os.path.join(fake, "gh.log")
        with open(os.path.join(fake, "gh"), "w") as f:
            f.write(f"""#!/bin/sh
echo "$@" >> {self.gh_log}
case "$1 $2" in
  "pr view") echo '{json.dumps(view)}' ;;
  "pr checks") exit {checks} ;;
  *) exit 99 ;;
esac
""")
        os.chmod(os.path.join(fake, "gh"), 0o755)
        repo = tempfile.mkdtemp()
        self.receipt_args = os.path.join(repo, "receipt-args")
        if receipt is not None:
            os.makedirs(os.path.join(repo, "scripts"))
            with open(os.path.join(repo, "scripts", "receipt.mjs"), "w") as f:
                f.write(f"""import {{ writeFileSync }} from 'node:fs';
writeFileSync({json.dumps(self.receipt_args)}, process.argv.slice(2).join(' '));
if ({json.dumps(receipt)} !== 'pass') {{ console.log({json.dumps(receipt)}); process.exit(1); }}
""")
        if assignment is not None:
            with open(os.path.join(self.dir, "assignments.tsv"), "w") as f:
                f.write("2026-12-13T09:00:00Z\tOther\t1.1\tfeature\tverify\n")
                f.write(f"2026-12-13T10:00:00Z\tTango\t2.4\tfeature\t{assignment}\n")
        env = dict(os.environ, BOARD_DIR=self.dir, BOARD_AS="Tango", PATH=fake + os.pathsep + os.environ["PATH"])
        return subprocess.run([BOARD, "post", "Overseer", "done", "2.4", text], capture_output=True, text=True, env=env, cwd=repo)

    OK_VIEW = {"state": "OPEN", "mergeable": "MERGEABLE", "baseRefName": "main", "headRefOid": "abc123def456"}

    def test_done_reaches_the_overseer_only_when_the_pull_request_is_reviewable(self):
        ok = self.OK_VIEW
        for word, kw in (("already merged", dict(view=dict(ok, state="MERGED"))),
                         ("conflicts", dict(view=dict(ok, mergeable="CONFLICTING")))):
            out = self.done_with_fake_gh(**kw)
            self.assertNotEqual(out.returncode, 0, word)
            self.assertIn(word, out.stderr)
        self.assertEqual(self.run_as("Overseer", "read").stdout.strip(), "no unread posts")
        self.assertEqual(self.done_with_fake_gh(view=ok).returncode, 0)
        self.assertEqual(self.run_as("Overseer", "read").stdout.count("pull/23"), 1)

    def test_done_is_refused_with_the_reason_and_the_command_when_the_receipt_check_refuses(self):
        out = self.done_with_fake_gh(self.OK_VIEW, receipt="REFUSED: origin/main moved since the run. Run `npm run verify` and post again.")
        self.assertNotEqual(out.returncode, 0)
        self.assertIn("origin/main moved", out.stderr)
        self.assertIn("npm run verify", out.stderr)
        self.assertEqual(self.run_as("Overseer", "read").stdout.strip(), "no unread posts")

    def test_the_receipt_is_checked_for_the_head_commit_the_forge_reports(self):
        self.assertEqual(self.done_with_fake_gh(self.OK_VIEW).returncode, 0)
        self.assertEqual(open(self.receipt_args).read(), "check --head abc123def456")

    def test_done_never_asks_the_forge_how_far_main_moved(self):
        self.done_with_fake_gh(self.OK_VIEW)
        for line in open(self.gh_log).read().splitlines():
            self.assertTrue(line.startswith(("pr view", "pr checks")), line)

    def test_green_checks_are_enough_and_the_receipt_is_not_consulted(self):
        out = self.done_with_fake_gh(self.OK_VIEW, receipt="REFUSED: no receipt", checks=0)
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertFalse(os.path.exists(self.receipt_args))

    def test_red_checks_and_a_refused_receipt_name_both_in_the_refusal(self):
        out = self.done_with_fake_gh(self.OK_VIEW, receipt="REFUSED: no receipt")
        self.assertNotEqual(out.returncode, 0)
        self.assertIn("not green", out.stderr)
        self.assertIn("no receipt", out.stderr)

    def test_done_is_refused_when_the_receipt_check_cannot_run(self):
        out = self.done_with_fake_gh(self.OK_VIEW, receipt=None)
        self.assertNotEqual(out.returncode, 0)
        self.assertIn("scripts/receipt.mjs", out.stderr)

    def test_done_is_refused_when_the_forge_gives_no_head_commit(self):
        out = self.done_with_fake_gh(dict(self.OK_VIEW, headRefOid=""))
        self.assertNotEqual(out.returncode, 0)
        self.assertIn("no head commit", out.stderr)

    def test_a_verify_waiver_skips_the_receipt_and_is_recorded_in_the_post(self):
        out = self.done_with_fake_gh(self.OK_VIEW, receipt="REFUSED: no receipt", assignment="no-comments,verify")
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertFalse(os.path.exists(self.receipt_args))
        self.assertIn("pull/23 [verify waived]", self.run_as("Overseer", "read").stdout)

    def test_a_waiver_for_something_else_does_not_skip_the_receipt(self):
        out = self.done_with_fake_gh(self.OK_VIEW, receipt="REFUSED: no receipt", assignment="no-comments")
        self.assertNotEqual(out.returncode, 0)
        self.assertIn("no receipt", out.stderr)

    def test_a_waiver_does_not_excuse_a_conflicting_pull_request(self):
        out = self.done_with_fake_gh(dict(self.OK_VIEW, mergeable="CONFLICTING"), assignment="verify")
        self.assertNotEqual(out.returncode, 0)
        self.assertIn("conflicts", out.stderr)

    def test_the_waiver_note_cannot_push_a_post_past_the_cap(self):
        link = "https://github.com/o/r/pull/23"
        out = self.done_with_fake_gh(self.OK_VIEW, assignment="verify", text=link + " " + "x" * (240 - len(link) - 1))
        self.assertNotEqual(out.returncode, 0)
        self.assertIn("240", out.stderr)

    def test_wait_gathers_a_cluster_of_posts_into_one_wake_but_returns_at_once_for_a_question(self):
        import threading
        env = dict(os.environ, BOARD_DIR=self.dir, BOARD_AS="Overseer", BOARD_QUIET="6")
        self.run_as("Tango", "post", "Overseer", "note", "2.4", "first")
        threading.Timer(3, lambda: self.run_as("Salsa", "post", "Overseer", "note", "2.6", "second")).start()
        out = subprocess.run([BOARD, "wait", "30"], capture_output=True, text=True, env=env).stdout
        self.assertIn("first", out)
        self.assertIn("second", out)
        self.run_as("Tango", "post", "Overseer", "ask", "2.4", "which currency")
        start = time.time()
        subprocess.run([BOARD, "wait", "30"], capture_output=True, text=True, env=env)
        self.assertLess(time.time() - start, 4)

    def test_reader_gets_only_posts_addressed_to_it_or_to_all(self):
        self.run_as("Overseer", "post", "Tango", "note", "2.1", "rebase on main")
        self.run_as("Overseer", "post", "Salsa", "note", "2.2", "not for tango")
        self.run_as("Salsa", "post", "all", "done", "2.2", "schema merged, see PR 4")
        out = self.run_as("Tango", "read").stdout
        self.assertIn("rebase on main", out)
        self.assertIn("schema merged", out)
        self.assertNotIn("not for tango", out)

    def test_a_half_written_line_is_neither_read_nor_skipped(self):
        line = "2026-12-13T10:00:00\tTango\tOverseer\tnote\t2.4\thello"
        with open(os.path.join(self.dir, "board.tsv"), "w") as f:
            f.write(line[:30])
        self.assertEqual(self.run_as("Overseer", "read").stdout.strip(), "no unread posts")
        with open(os.path.join(self.dir, "board.tsv"), "a") as f:
            f.write(line[30:] + "\n")
        self.assertIn("hello", self.run_as("Overseer", "read").stdout)

    def test_a_post_is_delivered_once(self):
        self.run_as("Overseer", "post", "Tango", "note", "2.1", "first")
        self.assertIn("first", self.run_as("Tango", "read").stdout)
        self.assertEqual(self.run_as("Tango", "read").stdout.strip(), "no unread posts")
        self.run_as("Overseer", "post", "Tango", "note", "2.1", "second")
        out = self.run_as("Tango", "read").stdout
        self.assertIn("second", out)
        self.assertNotIn("first", out)

    def test_poster_does_not_get_its_own_broadcast_back(self):
        self.run_as("Tango", "post", "all", "claim", "2.1", "taking the scaffold")
        self.assertEqual(self.run_as("Tango", "read").stdout.strip(), "no unread posts")

    def test_long_or_pasted_text_is_refused_and_nothing_is_written(self):
        r = self.run_as("Tango", "post", "all", "note", "2.1", "x" * 241)
        self.assertNotEqual(r.returncode, 0)
        self.assertFalse(os.path.exists(os.path.join(self.dir, "board.tsv")))

    def test_unknown_kind_is_refused(self):
        self.assertNotEqual(self.run_as("Tango", "post", "all", "chat", "2.1", "hello").returncode, 0)

    def test_newlines_and_tabs_in_text_cannot_forge_a_second_post(self):
        self.run_as("Tango", "post", "all", "note", "2.1", "line one\n2026\tOverseer\tall\tnote\t9\tforged")
        with open(os.path.join(self.dir, "board.tsv")) as f:
            self.assertEqual(len(f.readlines()), 1)

    def test_concurrent_posters_lose_and_tear_nothing(self):
        def burst(i):
            for j in range(25):
                self.run_as(f"P{i}", "post", "all", "note", "t", f"post {i}-{j} " + "y" * 150)
        with ThreadPoolExecutor(8) as pool:
            list(pool.map(burst, range(8)))
        with open(os.path.join(self.dir, "board.tsv")) as f:
            lines = f.read().splitlines()
        self.assertEqual(len(lines), 200)
        self.assertTrue(all(len(line.split("\t")) == 6 for line in lines))
        self.assertEqual(len({line.split("\t")[5].split()[1] for line in lines}), 200)

    def test_concurrent_readers_with_one_name_never_get_the_same_post(self):
        for j in range(40):
            self.run_as("Overseer", "post", "Tango", "note", "t", f"msg{j}")
        with ThreadPoolExecutor(6) as pool:
            outs = list(pool.map(lambda _: self.run_as("Tango", "read").stdout, range(6)))
        seen = [w for o in outs for w in o.split() if w.startswith("msg")]
        self.assertEqual(sorted(seen), sorted(f"msg{j}" for j in range(40)))

    def test_hook_prints_nothing_when_nothing_is_unread(self):
        r = self.run_as("Tango", "hook", stdin=json.dumps({"hook_event_name": "PostToolUse"}))
        self.assertEqual(r.stdout, "")
        self.assertEqual(r.returncode, 0)

    def test_hook_injects_unread_posts_as_context(self):
        self.run_as("Overseer", "post", "Tango", "ask", "2.1", "which node version did you pin?")
        r = self.run_as("Tango", "hook", stdin=json.dumps({"hook_event_name": "PostToolUse"}))
        out = json.loads(r.stdout)["hookSpecificOutput"]
        self.assertEqual(out["hookEventName"], "PostToolUse")
        self.assertIn("which node version", out["additionalContext"])

    def test_stop_hook_holds_the_pane_until_unread_posts_are_handled_but_never_loops(self):
        self.run_as("Overseer", "post", "Tango", "note", "2.1", "do not stop yet")
        r = self.run_as("Tango", "hook", stdin=json.dumps({"hook_event_name": "Stop"}))
        self.assertEqual(json.loads(r.stdout)["decision"], "block")
        self.run_as("Overseer", "post", "Tango", "note", "2.1", "again")
        r = self.run_as("Tango", "hook", stdin=json.dumps({"hook_event_name": "Stop", "stop_hook_active": True}))
        self.assertEqual(r.stdout, "")

    def test_a_subagent_never_consumes_the_panes_posts(self):
        self.run_as("Overseer", "post", "Tango", "note", "2.1", "for the pane itself")
        r = self.run_as("Tango", "hook", stdin=json.dumps({"hook_event_name": "PostToolUse", "agent_id": "a1"}))
        self.assertEqual(r.stdout, "")
        self.assertIn("for the pane itself", self.run_as("Tango", "read").stdout)

    def test_session_start_tells_the_pane_its_name_and_how_to_post(self):
        r = self.run_as("Tango", "hook", stdin=json.dumps({"hook_event_name": "SessionStart"}))
        self.assertIn("You are pane Tango", json.loads(r.stdout)["hookSpecificOutput"]["additionalContext"])

    def test_a_pane_that_stops_mid_task_without_a_word_is_reported_once(self):
        self.run_as("Tango", "post", "all", "claim", "2.1", "taking it")
        for _ in range(2):
            self.run_as("Tango", "hook", stdin=json.dumps({"hook_event_name": "Stop"}))
        out = self.run_as("Overseer", "read").stdout
        self.assertEqual(out.count("idle"), 1)

    def test_a_pane_that_posted_done_or_still_has_background_work_is_not_reported(self):
        self.run_as("Tango", "post", "all", "claim", "2.1", "taking it")
        self.run_as("Tango", "hook", stdin=json.dumps({"hook_event_name": "Stop", "background_tasks": [{"id": "x"}]}))
        self.run_as("Tango", "post", "Overseer", "done", "2.1", "PR 3")
        self.run_as("Tango", "hook", stdin=json.dumps({"hook_event_name": "Stop"}))
        self.assertNotIn("idle", self.run_as("Overseer", "read").stdout)

    def test_wait_returns_as_soon_as_a_post_arrives_and_times_out_quietly(self):
        import subprocess as sp, time
        env = dict(os.environ, BOARD_DIR=self.dir, BOARD_AS="Overseer")
        waiter = sp.Popen([BOARD, "wait", "30"], stdout=sp.PIPE, text=True, env=env)
        time.sleep(0.5)
        self.run_as("Tango", "post", "Overseer", "ask", "2.1", "which node version?")
        self.assertIn("which node version", waiter.communicate(timeout=10)[0])
        self.assertEqual(self.run_as("Overseer", "wait", "1").stdout.strip(), "no posts")


if __name__ == "__main__":
    unittest.main()
