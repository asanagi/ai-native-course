# agent-c1-l4 - test harness (Lesson 1.4)

Run everything from this sample's root. No npm script and no dependencies are
required - the samples ship zero runtime packages, so the plain runner is the
contract:

```
node --test "tests/**/*.test.js"
```

On Windows pass the glob rather than the directory: `node --test "tests"` reports
a phantom failure there. Expected: `tests 51 / pass 51 / fail 0`, entirely offline
- the provider is a local `node:http` stub.

Lesson 1.4 adds two files and changes nothing else: `src/validate.js`
(`parseJsonLoose`, `validateRepoAudit`) and `src/structured_agent.js`
(`runRepoAudit` - a tool-using phase, a schema check, then a tool-free repair
turn). One test asserts that `agent.js`, `llm.js`, `tools.js` and `cli.js` are
byte-identical to lesson 1.3, so "unchanged" is a fact rather than a claim.

## What each file covers

- `1_validate_unit.test.js` (18) - Layer 1: the validator in isolation. Raw JSON
  passing clean; ```json fences, bare fences and uppercase `JSON` being stripped;
  surrounding whitespace forgiven and prose outside an anchored fence not rescued;
  the four allowed runtimes; `projectName` needing a non-empty string; a missing key
  being reported by name (the repair prompt depends on that); findings checked item
  by item with their index in the message; the five-character summary floor and the
  closed severity set; an empty `findings` array being valid; a non-object root
  short-circuiting. `PIN` cases: the error text promising more checking than the code
  performs, unknown extra keys sailing through, and the doc comments the page shows
  not shipping.
- `2_audit_repair_loop.test.js` (15) - Layer 2: `runRepoAudit` imported from a
  fixture copy and driven turn by turn. A valid reply coming back as an object with
  no repair; the system prompt being schema hint plus raw-JSON order; fences costing
  nothing; phase 1 announcing `[Audit Tool]` calls without printing observations;
  a bad field being fed back verbatim on attempt 2; the model seeing its own rejected
  JSON; the repair request carrying no `tools` key at all (the lesson's two-phase
  point); broken syntax becoming the parser's own message; two repairs allowed and
  the third throwing. `PIN` cases: the audit still being offered `get_local_time`,
  `maxRepairs: 0` producing "failed after 1 attempts", and a repair turn that asks
  for a tool aborting the whole audit because that turn runs with `maxSteps: 1`.
- `3_repo_audit_process.test.js` (10) - Layer 3: `npm run repo-audit` as shipped,
  which means spawning the self-running file inside a fixture workspace. The clean
  run's two tool lines, pass note and two-space-indented report; the report being the
  validated object with the model's key order; the audit really reading the folder it
  started in; a self-corrected audit still exiting 0 with the complaint on stderr; a
  never-validating audit dying on an unhandled rejection with its stack; a missing
  `LLM_BASE_URL` failing before any tool runs.
- `4_transcript_golden.test.js` (8) - §3 replayed verbatim (announcements, pass note,
  and the real listing and `package.json` the model was shown) and §4 replayed by
  pasting the page's temporary two-finding rule into a fixture copy of `validate.js`,
  then proving the repair prompt, the tool-free single step and the reverted rule. It
  also checks that §4's claim about `.env` being ignored is true of this sample.

## Helpers

Same three helpers as 1.2/1.3. Two quirks of the sample decide the shape of files 2
and 4: `structured_agent.js` runs itself at import, so the loop tests strip its
self-running tail in a copy (and assert the tail is there in the shipped file), and
§4 asks the reader to edit `validate.js`, so the repair golden patches only the
fixture rather than the sample.

## PIN cases

A `PIN:` test name locks the behaviour the code actually has, including where it
drifts from the lesson page, so a future edit turns into a failing test instead of
a silent difference between the sample and the video. Here that includes §1's
Phase-1 file not shipping at all, the sample having reverted §4's rule, the
"1 attempts" grammar, and the report on the page naming the project `local-agent`
while this `package.json` says `agent-c1-l4`.
