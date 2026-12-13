import json, os, subprocess, tempfile, time, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
FLEET_CHECK = os.path.join(HERE, "fleet-check")
BOARD = os.path.join(HERE, "board")
SINCE = "2026-12-12T09:00:00Z"
LATER = "2026-12-12T10:30:00Z"


def mangle(path):
    return "".join(c if c.isalnum() else "-" for c in path)


def assistant(i, name="Bash", inp=None, read=1000):
    return {"timestamp": f"2026-12-12T10:00:{i:02d}Z", "message": {"role": "assistant", "usage": {"output_tokens": 5, "cache_read_input_tokens": read, "input_tokens": 10},
            "content": [{"type": "tool_use", "id": f"t{i}", "name": name, "input": inp or {"command": "ls"}}]}}


def write_transcript(path, entries):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        f.write("\n".join(json.dumps(e) for e in entries))


class FleetCheckTest(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()
        self.state = os.path.join(self.root, "state")
        self.projects = os.path.join(self.root, "projects")
        self.fake = os.path.join(self.root, "bin")
        os.makedirs(os.path.join(self.state, "tasklists"))
        os.makedirs(self.fake)
        self.panes, self.sessions = [], []
        self.overseer = os.path.join(self.root, "overseer.jsonl")
        write_transcript(self.overseer, [assistant(i, read=2_000_000) for i in range(3)])
        self.claude_says(None)

    def worktree(self, name):
        return os.path.join(self.root, "wt", name)

    def add_pane(self, name, task="2.4", status="busy", waiting_for=None, session=True, calls=None):
        wt = self.worktree(name)
        with open(os.path.join(self.state, "panes.tsv"), "a") as f:
            f.write(f"{name}\tred\t1\tsid\t{wt}\n")
        with open(os.path.join(self.state, "assignments.tsv"), "a") as f:
            f.write(f"{SINCE}\t{name}\t{task}\tfeature\t\n")
        write_transcript(os.path.join(self.projects, mangle(wt), "s.jsonl"), calls or [assistant(i) for i in range(2)])
        if session:
            s = {"cwd": wt, "status": status, "kind": "interactive", "pid": 1, "name": name}
            if waiting_for:
                s["waitingFor"] = waiting_for
            self.sessions.append(s)
        self.claude_says(None)

    def claude_says(self, mode):
        body = {None: f"cat {self.root}/agents.json", "exit1": "echo boom >&2; exit 1", "junk": "echo 'not json at all'"}[mode]
        with open(os.path.join(self.root, "agents.json"), "w") as f:
            json.dump(self.sessions, f)
        path = os.path.join(self.fake, "claude")
        with open(path, "w") as f:
            f.write(f"#!/bin/sh\n{body}\n")
        os.chmod(path, 0o755)

    def post(self, frm, to, kind, task, text="see evidence/x", ts=LATER):
        with open(os.path.join(self.state, "board.tsv"), "a") as f:
            f.write("\t".join((ts, frm, to, kind, task, text)) + "\n")

    def env(self, **extra):
        env = dict(os.environ, BOARD_DIR=self.state, FLEET_PROJECTS=self.projects, OVERSEER_SESSION=self.overseer, BOARD_QUIET="1",
                   PATH=self.fake + os.pathsep + os.environ["PATH"])
        env.update(extra)
        env.pop("BOARD_AS", None)
        return env

    def run_check(self, *args, **extra):
        return subprocess.run([FLEET_CHECK, *args], capture_output=True, text=True, env=self.env(**extra), timeout=60)

    def needs(self, out):
        return out.stdout.split("NEEDS OVERSEER:", 1)[1]

    def test_nothing_to_decide(self):
        self.add_pane("Tango")
        out = self.run_check()
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertEqual(self.needs(out).strip(), "none")
        self.assertIn("Tango task 2.4: 2 calls, 0.0M cached input read, context peak 1k", out.stdout)

    def test_an_unread_done_blocked_or_ask_is_an_item_naming_the_pane(self):
        for kind in ("done", "blocked", "ask"):
            with self.subTest(kind):
                self.setUp()
                self.add_pane("Tango")
                self.post("Tango", "Overseer", kind, "2.4", "pull request is up")
                out = self.run_check()
                self.assertEqual(out.returncode, 10, out.stderr)
                self.assertRegex(self.needs(out), rf"Tango>Overseer {kind} 2\.4")

    def test_a_post_is_shown_once_and_a_note_is_only_counted(self):
        self.add_pane("Tango")
        self.post("Tango", "Overseer", "blocked", "2.4")
        self.assertEqual(self.run_check().returncode, 10)
        again = self.run_check()
        self.assertEqual(again.returncode, 0, again.stdout)
        self.post("Tango", "Overseer", "note", "2.4", "halfway")
        out = self.run_check()
        self.assertEqual((out.returncode, self.needs(out).strip()), (0, "none"))
        self.assertIn("board: 1 other posts", out.stdout)

    def test_an_idle_pane_with_an_assignment_and_no_done_is_an_item(self):
        self.add_pane("Tango", status="idle")
        out = self.run_check()
        self.assertEqual(out.returncode, 10, out.stderr)
        self.assertRegex(self.needs(out), r"Tango task 2\.4: idle")

    def test_an_idle_pane_that_posted_done_for_its_task_is_not_an_idle_item(self):
        self.add_pane("Tango", status="idle")
        self.post("Tango", "Zed", "done", "2.4")
        self.assertNotIn("no done posted", self.needs(self.run_check()))

    def test_a_done_for_an_earlier_task_does_not_clear_the_current_one(self):
        self.add_pane("Tango", status="idle")
        self.post("Tango", "Zed", "done", "2.4", ts="2026-12-12T08:00:00Z")
        self.assertIn("no done posted", self.needs(self.run_check()))
        self.setUp()
        self.add_pane("Tango", status="idle")
        self.post("Tango", "Zed", "done", "2.3")
        self.assertIn("no done posted", self.needs(self.run_check()))

    def test_a_busy_pane_is_not_idle(self):
        self.add_pane("Tango", status="busy")
        self.assertEqual(self.run_check().returncode, 0)

    def test_a_pane_waiting_at_a_prompt_is_idle_and_says_what_for(self):
        self.add_pane("Tango", status="waiting", waiting_for="approval to run npm install")
        out = self.run_check()
        self.assertEqual(out.returncode, 10, out.stderr)
        self.assertRegex(self.needs(out), r"Tango task 2\.4: waiting, waiting for: approval to run npm install")

    def test_a_pane_with_no_live_session_is_idle(self):
        self.add_pane("Tango", session=False)
        out = self.run_check()
        self.assertEqual(out.returncode, 10, out.stderr)
        self.assertRegex(self.needs(out), r"Tango task 2\.4: idle, no live session")

    def test_idle_lists_only_the_idle_panes_and_leaves_the_board_unread(self):
        self.add_pane("Tango", status="idle")
        self.add_pane("Mambo", task="2.5", status="busy")
        self.post("Mambo", "Overseer", "done", "2.5")
        out = self.run_check("idle")
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertEqual(out.stdout.strip().splitlines(), ["Tango task 2.4: idle, no done posted"])
        self.assertIn("Mambo>Overseer done 2.5", self.run_check().stdout)

    def test_idle_does_not_read_transcripts(self):
        self.add_pane("Tango", status="idle")
        unreadable = os.path.join(self.projects, mangle(self.worktree("Tango")), "s.jsonl")
        os.chmod(unreadable, 0)
        self.addCleanup(os.chmod, unreadable, 0o644)
        self.assertEqual(self.run_check().returncode, 20)
        out = self.run_check("idle")
        self.assertEqual((out.returncode, out.stderr), (0, ""))
        self.assertEqual(out.stdout.strip().splitlines(), ["Tango task 2.4: idle, no done posted"])

    def test_a_pane_without_an_assignment_is_skipped(self):
        with open(os.path.join(self.state, "panes.tsv"), "w") as f:
            f.write(f"Quiet\tred\t1\tsid\t{self.worktree('Quiet')}\n")
        out = self.run_check()
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertIn("Quiet: no assignment", out.stdout)

    def test_missing_evidence_is_an_item_only_after_the_task_posted_done(self):
        self.add_pane("Tango")
        mid = self.run_check()
        self.assertEqual((mid.returncode, self.needs(mid).strip()), (0, "none"))
        self.assertNotIn("MISSING", mid.stdout)
        self.post("Tango", "Zed", "done", "2.4")
        out = self.run_check()
        self.assertEqual(out.returncode, 10)
        self.assertRegex(self.needs(out), r"Tango task 2\.4: MISSING the feature playbook was not read")

    def test_a_waste_flag_is_an_item_on_any_pane(self):
        self.add_pane("Tango", calls=[assistant(i, "Read", {"file_path": "/w/a.ts"}) for i in range(5)])
        out = self.run_check()
        self.assertEqual(out.returncode, 10, out.stderr)
        self.assertRegex(self.needs(out), r"Tango task 2\.4: WASTE read a\.ts 5 times")

    def test_the_overseer_line_is_listed_apart_from_the_panes(self):
        self.add_pane("Tango")
        lines = self.run_check().stdout.splitlines()
        self.assertEqual(lines[0].split(":")[0], "Tango task 2.4")
        self.assertEqual(lines[1], "OVERSEER session: 3 calls, 6.0M cached input read, context peak 2000k")

    def test_without_a_named_session_the_overseer_is_the_newest_transcript(self):
        self.add_pane("Tango")
        home = os.path.join(self.projects, mangle(os.path.expanduser("~")))
        old, new = os.path.join(home, "old.jsonl"), os.path.join(home, "new.jsonl")
        write_transcript(old, [assistant(0)])
        write_transcript(new, [assistant(i) for i in range(4)])
        os.utime(old, (1, 1))
        env = self.env()
        env.pop("OVERSEER_SESSION")
        out = subprocess.run([FLEET_CHECK], capture_output=True, text=True, env=env, timeout=60)
        self.assertIn("OVERSEER session: 4 calls", out.stdout)

    def test_a_broken_check_is_loud_and_exits_20_while_still_printing_the_rest(self):
        self.add_pane("Tango")
        self.post("Tango", "Overseer", "ask", "2.4")
        cases = {"claude exits 1": ("exit1", None), "claude prints junk": ("junk", None),
                 "unknown status": (None, [{"cwd": self.worktree("Tango"), "status": "hovering"}])}
        for label, (mode, sessions) in cases.items():
            with self.subTest(label):
                if sessions is not None:
                    self.sessions = sessions
                self.claude_says(mode)
                out = self.run_check()
                self.assertEqual(out.returncode, 20, out.stdout)
                self.assertIn("CHECK BROKEN: sessions", out.stderr)
                self.assertIn("Tango task 2.4", out.stdout)

    def test_a_missing_overseer_transcript_breaks_the_check_by_name(self):
        self.add_pane("Tango")
        out = self.run_check(OVERSEER_SESSION=os.path.join(self.root, "nope.jsonl"))
        self.assertEqual(out.returncode, 20)
        self.assertIn("CHECK BROKEN: overseer transcript", out.stderr)

    def test_wait_returns_at_once_for_an_unseen_item_then_blocks_until_the_timeout(self):
        self.add_pane("Tango", status="idle")
        self.post("Tango", "Overseer", "ask", "2.4")
        start = time.time()
        first = self.run_check("--wait", "30")
        self.assertLess(time.time() - start, 12)
        self.assertEqual(first.returncode, 10, first.stderr)
        self.assertIn("Tango>Overseer ask 2.4", first.stdout)
        start = time.time()
        second = self.run_check("--wait", "3")
        self.assertGreaterEqual(time.time() - start, 2.5)
        self.assertEqual(second.returncode, 10)
        self.assertIn("Tango task 2.4: idle", second.stdout)

    def test_wait_wakes_when_a_done_post_appears(self):
        self.add_pane("Tango")
        waiter = subprocess.Popen([FLEET_CHECK, "--wait", "60"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=self.env())
        time.sleep(2)
        self.assertIsNone(waiter.poll(), "woke with nothing to decide")
        subprocess.run([BOARD, "post", "Overseer", "done", "2.4", "evidence/2.4"], env=dict(self.env(), BOARD_AS="Tango"), check=True)
        out, err = waiter.communicate(timeout=30)
        self.assertEqual(waiter.returncode, 10, err)
        self.assertIn("Tango>Overseer done 2.4", out)

    def test_wait_gathers_a_cluster_of_done_posts_into_one_wake(self):
        self.add_pane("Tango")
        self.add_pane("Mambo", task="2.5")
        waiter = subprocess.Popen([FLEET_CHECK, "--wait", "60"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=self.env(BOARD_QUIET="6"))
        time.sleep(2)
        for pane, task in (("Tango", "2.4"), ("Mambo", "2.5")):
            subprocess.run([BOARD, "post", "Overseer", "done", task, "evidence/x"], env=dict(self.env(), BOARD_AS=pane), check=True)
            time.sleep(1.5)
        out, err = waiter.communicate(timeout=40)
        self.assertEqual(waiter.returncode, 10, err)
        self.assertIn("Tango>Overseer done 2.4", out)
        self.assertIn("Mambo>Overseer done 2.5", out)

    def test_wait_never_outlasts_its_timeout_while_gathering_a_cluster(self):
        self.add_pane("Tango")
        self.post("Tango", "Overseer", "done", "2.4", "evidence/x")
        start = time.time()
        out = subprocess.run([FLEET_CHECK, "--wait", "3"], capture_output=True, text=True, env=self.env(BOARD_QUIET="60"), timeout=90)
        self.assertLess(time.time() - start, 20)
        self.assertEqual(out.returncode, 10, out.stderr)
        self.assertIn("Tango>Overseer done 2.4", out.stdout)

    def test_wait_does_not_wake_for_a_note(self):
        self.add_pane("Tango")
        waiter = subprocess.Popen([FLEET_CHECK, "--wait", "5"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=self.env())
        time.sleep(1.5)
        subprocess.run([BOARD, "post", "Overseer", "note", "2.4", "halfway"], env=dict(self.env(), BOARD_AS="Tango"), check=True)
        time.sleep(2)
        self.assertIsNone(waiter.poll(), "a note woke the overseer")
        waiter.communicate(timeout=30)
        self.assertEqual(waiter.returncode, 0)

    def test_a_finished_task_with_many_gaps_still_fits_the_summary(self):
        for i in range(3):
            self.add_pane(f"P{i}", task=f"3.{i}")
            self.post(f"P{i}", "Zed", "done", f"3.{i}")
        out = self.run_check()
        self.assertEqual(out.returncode, 10)
        self.assertLessEqual(len(out.stdout.splitlines()), 25)
        self.assertIn("comply report P0", out.stdout)

    def test_the_summary_stays_short_for_seven_panes(self):
        for i in range(7):
            self.add_pane(f"P{i}", task=f"3.{i}", status="idle")
        self.post("P0", "Overseer", "blocked", "3.0")
        out = self.run_check()
        self.assertEqual(out.returncode, 10)
        self.assertLessEqual(len(out.stdout.splitlines()), 25)
        for i in range(7):
            self.assertIn(f"P{i} task 3.{i}", out.stdout)
    def test_a_hung_claude_agents_call_is_a_broken_check_after_the_configured_timeout(self):
        self.add_pane("Tango")
        with open(os.path.join(self.fake, "claude"), "w") as f:
            f.write("#!/bin/sh\nexec sleep 30\n")
        started = time.monotonic()
        out = subprocess.run([FLEET_CHECK], capture_output=True, text=True, timeout=25, env=self.env(FLEET_CHECK_CLAUDE_TIMEOUT="2"))
        self.assertLess(time.monotonic() - started, 15)
        self.assertEqual(out.returncode, 20, out.stderr)
        self.assertRegex(out.stderr, r"CHECK BROKEN: sessions.*timed out")


class FleetScriptTest(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()
        self.dir = os.path.join(self.root, "fleet")
        os.makedirs(os.path.join(self.dir, "state"))
        os.symlink(os.path.join(HERE, "fleet"), os.path.join(self.dir, "fleet"))
        self.fake = os.path.join(self.root, "bin")
        os.makedirs(self.fake)
        with open(os.path.join(self.dir, "state", "panes.tsv"), "w") as f:
            f.write("Tango\tred\t7\tsid\t/nowhere\n")

    def wezterm_does(self, body):
        path = os.path.join(self.fake, "wezterm")
        with open(path, "w") as f:
            f.write(f"#!/bin/sh\n{body}\n")
        os.chmod(path, 0o755)

    def fleet(self, *args, timeout, **extra):
        env = dict(os.environ, PATH=self.fake + os.pathsep + os.environ["PATH"], **extra)
        return subprocess.run([os.path.join(self.dir, "fleet"), *args], capture_output=True, text=True, env=env, timeout=timeout)

    def test_look_gives_up_on_a_wezterm_that_does_not_answer(self):
        self.wezterm_does("exec sleep 30")
        started = time.monotonic()
        out = self.fleet("look", timeout=20, WEZ_TIMEOUT="2")
        self.assertLess(time.monotonic() - started, 15)
        self.assertNotEqual(out.returncode, 0)
        self.assertIn("wezterm cli did not answer", out.stderr)

    def test_look_prints_the_pane_text_when_wezterm_answers(self):
        self.wezterm_does("echo hello from the pane")
        out = self.fleet("look", timeout=20)
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertIn("== Tango (pane 7)", out.stdout)
        self.assertIn("hello from the pane", out.stdout)


if __name__ == "__main__":
    unittest.main()
