"""Run: python3 -m unittest test_comply -v"""
import importlib.machinery, importlib.util, json, os, subprocess, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
loader = importlib.machinery.SourceFileLoader("comply", os.path.join(HERE, "comply"))
comply = importlib.util.module_from_spec(importlib.util.spec_from_loader("comply", loader))
loader.exec_module(comply)
trial = comply.trial
PR = "gh pr create --title 'feat(site): add x' --body '## Why\nbecause\n\n## What changed\nx\n\n## Verification\nran it'"
KICK = "Read ~/.claude/skills/start-task/worker.md before anything else.\nDo the thing."


def call(name, **inp):
    return {"timestamp": "2026-12-12T10:00:00Z", "message": {"role": "assistant", "content": [{"type": "tool_use", "name": name, "input": inp}]}}


def everything_the_playbook_names(playbook, seat: str | None = "codex exec --sandbox read-only -"):
    """A transcript in which every skill, agent and playbook the steps name was opened or started."""
    out = [call("Edit", file_path="/w/src/a.ts")]
    books = {playbook}
    for _, text in trial.steps_of(playbook):
        for ref in trial.refs(text):
            if ref.startswith("playbook:"):
                books.add(ref[9:])
            elif ref in trial.AGENTS:
                out.append(call("Agent", subagent_type=ref, prompt=KICK))
            elif ref == "control-*":
                out.append(call("Read", file_path="/x/skills/control-ui/SKILL.md"))
            else:
                out.append(call("Read", file_path=f"/x/skills/{ref}/SKILL.md"))
    out += [call("Read", file_path=f"/x/skills/start-task/playbooks/{b}.md") for b in books]
    out += ([call("Bash", command=seat)] if seat else []) + [call("Bash", command="npm run verify")]
    return out


class GateTest(unittest.TestCase):
    def setUp(self):
        self.state = tempfile.mkdtemp()
        self.project = os.path.join(tempfile.mkdtemp(), "-w")
        os.makedirs(self.project)
        self.cwd = tempfile.mkdtemp()
        with open(os.path.join(self.cwd, "package.json"), "w") as f:
            json.dump({"scripts": {"verify": "x"}}, f)
        with open(os.path.join(self.state, "assignments.tsv"), "w") as f:
            f.write("2026-12-12T09:00:00Z\tTango\t2.4\tfeature\t\n")
        os.makedirs(os.path.join(self.state, "tasklists"))
        open(os.path.join(self.state, "tasklists", "Tango.md"), "w").write("- [ ] 1")

    def transcript(self, entries):
        with open(os.path.join(self.project, "s.jsonl"), "w") as f:
            f.write("\n".join(json.dumps(e) for e in entries))

    def gate(self, tool, as_pane="Tango", **inp):
        event = {"tool_name": tool, "tool_input": inp, "cwd": self.cwd, "transcript_path": os.path.join(self.project, "s.jsonl")}
        env = dict(os.environ, BOARD_DIR=self.state)
        env.pop("BOARD_AS", None)
        if as_pane:
            env["BOARD_AS"] = as_pane
        out = subprocess.run([os.path.join(HERE, "comply"), "gate"], input=json.dumps(event), capture_output=True, text=True, env=env).stdout
        return json.loads(out)["hookSpecificOutput"]["permissionDecisionReason"] if out else None

    def test_a_session_that_is_not_a_fleet_pane_is_never_gated(self):
        self.assertIsNone(self.gate("Agent", as_pane=None, prompt="anything"))

    def test_agent_without_a_type_is_refused(self):
        self.assertIn("subagent_type", self.gate("Agent", prompt=KICK))

    def test_agent_without_the_worker_line_is_refused(self):
        self.assertIn("worker.md", self.gate("Agent", subagent_type="gleipnir-agent", prompt="Fix the bug."))

    def test_agent_on_a_costly_model_is_refused(self):
        self.assertIn("sonnet", self.gate("Agent", subagent_type="gleipnir-agent", prompt=KICK, model="opus"))

    def test_a_well_formed_agent_call_passes(self):
        self.assertIsNone(self.gate("Agent", subagent_type="gleipnir-agent", prompt=KICK, model="sonnet"))

    def test_pull_request_is_refused_and_names_every_gap_when_nothing_was_done(self):
        self.transcript([call("Edit", file_path="/w/src/a.ts")])
        why = self.gate("Bash", command=PR)
        for gap in ("feature playbook", "comment-sicko", "reviewer seat", "npm run verify", "prior-art-scout", "ldbstack-agent", "opening-a-pr"):
            self.assertIn(gap, why)

    def test_pull_request_passes_when_every_named_skill_and_agent_has_evidence(self):
        self.transcript(everything_the_playbook_names("feature"))
        self.assertIsNone(self.gate("Bash", command=PR))

    def test_each_reviewer_seat_counts(self):
        for seat in ("codex exec --sandbox read-only -", 'agy --print "x" --sandbox', 'claude -p "x" --model opus', 'cd /w && env -u A /opt/homebrew/bin/claude -p "$(cat b)" --model opus --allowedTools "Read" > o'):
            self.transcript(everything_the_playbook_names("feature", seat))
            self.assertIsNone(self.gate("Bash", command=PR), seat)

    def test_a_bare_claude_call_or_no_seat_is_refused_and_the_reason_names_all_three_seats(self):
        for seat in ('claude -p "x"', 'claude -p "x" --model sonnet', None):
            self.transcript(everything_the_playbook_names("feature", seat))
            why = self.gate("Bash", command=PR)
            self.assertIn("reviewer seat", why)
            for name in ("agy --print", "codex exec", "claude -p --model opus"):
                self.assertIn(name, why)

    def test_each_single_gap_is_caught(self):
        base = everything_the_playbook_names("feature")
        covered = {"unslop", "prior-art", "interrogate"} | {n for b in ("feature", "opening-a-pr") for n in trial.printed_in(trial.PLAYBOOKS / f"{b}.md")}
        seen = [e["message"]["content"][0]["input"].get("file_path") for e in base]
        covered |= {p.split("/")[-2] for p in seen if p and seen.count(p) > 1}  # named by two steps: one read is enough
        for i, entry in enumerate(base):
            c = entry["message"]["content"][0]
            if c["input"].get("file_path") == "/w/src/a.ts" or c["input"].get("file_path", "").split("/")[-2:-1] in ([n] for n in covered):
                continue  # not a gap: an edit, a conditional step, or a skill whose text the playbook already prints
            self.transcript(base[:i] + base[i + 1:])
            self.assertIsNotNone(self.gate("Bash", command=PR), f"gate missed the loss of {c}")

    def test_an_edit_after_the_last_verify_run_is_caught(self):
        self.transcript(everything_the_playbook_names("feature") + [call("Edit", file_path="/w/src/b.ts")])
        self.assertIn("npm run verify", self.gate("Bash", command=PR))

    def test_a_partial_read_of_the_playbook_does_not_count(self):
        full = everything_the_playbook_names("feature")
        cut = [call("Read", file_path=e["message"]["content"][0]["input"]["file_path"], limit=20)
               if e["message"]["content"][0]["input"].get("file_path", "").endswith("playbooks/feature.md") else e for e in full]
        self.transcript(cut)
        self.assertIn("feature playbook", self.gate("Bash", command=PR))

    def test_a_playbook_read_with_cat_counts_but_one_piped_into_head_does_not(self):
        full = everything_the_playbook_names("feature")
        def swap(cmd):
            return [call("Bash", command=cmd) if e["message"]["content"][0]["input"].get("file_path", "").endswith("playbooks/feature.md") else e for e in full]
        self.transcript(swap("cat /b/1.md; echo --; cat ~/.claude/skills/start-task/playbooks/feature.md; ls"))
        self.assertIsNone(self.gate("Bash", command=PR))
        self.transcript(swap("cat ~/.claude/skills/start-task/playbooks/feature.md | head -30"))
        self.assertIn("feature playbook", self.gate("Bash", command=PR))

    def test_work_from_before_the_assignment_does_not_count(self):
        old = everything_the_playbook_names("feature")
        for e in old:
            e["timestamp"] = "2026-12-12T08:00:00Z"
        self.transcript(old)
        self.assertIsNotNone(self.gate("Bash", command=PR))

    def test_a_waiver_from_the_overseer_lifts_one_requirement_only(self):
        with open(os.path.join(self.state, "assignments.tsv"), "a") as f:
            f.write("2026-12-12T09:30:00Z\tTango\t2.4\tfeature\tprior-art,prior-art-scout\n")
        entries = [e for e in everything_the_playbook_names("feature") if e["message"]["content"][0]["input"].get("subagent_type") != "prior-art-scout"]
        self.transcript(entries)
        self.assertIsNone(self.gate("Bash", command=PR))

    def test_no_task_list_file_since_the_assignment_is_caught(self):
        self.transcript(everything_the_playbook_names("feature"))
        os.utime(os.path.join(self.state, "tasklists", "Tango.md"), (0, 0))
        self.assertIn("task list", self.gate("Bash", command=PR))

    def test_pull_request_body_with_wrong_missing_or_extra_headings_is_refused(self):
        self.transcript(everything_the_playbook_names("feature"))
        for body in ("no headings", "## What\nx\n## Verification\ny", "## Why\nx\n## Findings\ny\n## Verification\nz",
                     "## Verification\nx\n## Why\ny", "## Why\nx\n## What changed\ny"):
            self.assertIn("headings", self.gate("Bash", command=f"gh pr create --title 'feat: x' --body '{body}'"), body)

    def test_pull_request_title_that_is_not_conventional_is_refused(self):
        self.transcript(everything_the_playbook_names("feature"))
        self.assertIn("title", self.gate("Bash", command=PR.replace("feat(site): add x", "Add the thing")))

    def test_a_principle_the_assignment_requires_must_be_opened(self):
        with open(os.path.join(self.state, "assignments.tsv"), "a") as f:
            f.write("2026-12-12T09:30:00Z\tTango\t2.4\tfeature\t+principle-boundary-discipline\n")
        self.transcript(everything_the_playbook_names("feature"))
        self.assertIn("principle-boundary-discipline", self.gate("Bash", command=PR))
        self.transcript(everything_the_playbook_names("feature") + [call("Read", file_path="/x/skills/principle-boundary-discipline/SKILL.md"), call("Bash", command="npm run verify")])
        self.assertIsNone(self.gate("Bash", command=PR))

    def test_required_principles_come_before_the_first_edit_in_the_worktree(self):
        with open(os.path.join(self.state, "assignments.tsv"), "a") as f:
            f.write("2026-12-12T09:30:00Z\tTango\t2.4\tfeature\t+principle-boundary-discipline\n")
        inside, outside = os.path.join(self.cwd, "src", "a.ts"), os.path.join(self.state, "tasklists", "Tango.md")
        self.transcript([])
        self.assertIn("principle-boundary-discipline", self.gate("Edit", file_path=inside))
        self.assertIsNone(self.gate("Write", file_path=outside))
        self.transcript([call("Read", file_path="/x/skills/principle-boundary-discipline/SKILL.md")])
        self.assertIsNone(self.gate("Edit", file_path=inside))

    def test_draft_merge_push_to_main_force_push_and_credit_lines_are_refused(self):
        self.transcript(everything_the_playbook_names("feature"))
        for cmd in (PR + " --draft", "gh pr merge 3 --squash", "git push origin main", "git push --force origin feat/x",
                    "git commit -m 'feat: x\n\nCo-Authored-By: Claude <noreply@anthropic.com>'"):
            self.assertIsNotNone(self.gate("Bash", command=cmd), cmd)

    def test_ordinary_commands_pass(self):
        for cmd in ("git push -u origin feat/x", "git push --force-with-lease origin feat/x", "git commit -m 'feat: x'", "npm test"):
            self.assertIsNone(self.gate("Bash", command=cmd), cmd)


class WasteTest(unittest.TestCase):
    def test_bulk_in_a_panes_own_context_is_flagged_and_a_lean_session_is_not(self):
        def session(folder, results, reads):
            lines = []
            for i, f in enumerate(reads):
                lines.append({"timestamp": "2026-01-02", "message": {"role": "assistant", "usage": {"cache_read_input_tokens": 1000},
                              "content": [{"type": "tool_use", "id": f"r{i}", "name": "Read", "input": {"file_path": f}}]}})
            lines.append({"timestamp": "2026-01-02", "message": {"role": "user", "content": [{"type": "tool_result", "tool_use_id": "r0", "content": results}]}})
            with open(os.path.join(folder, "s.jsonl"), "w") as fh:
                fh.write("\n".join(json.dumps(x) for x in lines))
        with tempfile.TemporaryDirectory() as lean, tempfile.TemporaryDirectory() as heavy:
            session(lean, [{"type": "text", "text": "ok"}], ["/a.ts", "/b.ts"])
            session(heavy, [{"type": "image"}] * 7 + [{"type": "text", "text": "x" * 70_000}], ["/a.ts"] * 4)
            self.assertEqual(comply.waste(lean, "2026-01-01"), (2000, 0, []))
            read, images, flags = comply.waste(heavy, "2026-01-01")
            self.assertEqual((read, images), (4000, 7))
            self.assertEqual([f.split(" ")[0] for f in flags], ["7", "one", "read"])
            self.assertEqual(comply.waste(heavy, "2026-01-03"), (0, 0, []))


if __name__ == "__main__":
    unittest.main()
