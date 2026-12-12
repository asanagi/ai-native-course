# agent-c2-l4 - test harness (Lesson 2.4)

Run everything from this sample's root. No npm script and no dependencies are
required - the samples ship zero runtime packages, so the plain runner is the
contract:

```
node --test --test-timeout=30000 "tests/**/*.test.js"
```

On Windows pass the glob rather than the directory: `node --test "tests"` reports
a phantom failure there. Expected: `tests 53 / pass 53 / fail 0`.

Lesson 2.4 is progressive disclosure: `src/skills.js`, the two shipped
`skills/*/SKILL.md` playbooks, the `load_skill` tool, the catalog section of the
system prompt and the `/skills` command. Context assembly and the memory store from
2.2-2.3 are inherited.

## What each file covers

- `1_skills_unit.test.js` (21) - Layer 1: `src/skills.js` against real folders. The
  frontmatter fence regex (first colon per line, quote stripping, an unclosed fence
  leaving the whole file as the body), `listSkills` skipping plain folders and
  folders without a `SKILL.md`, falling back to the directory name and
  `No description provided.`, sorting by name, returning `[]` for a missing
  `skills/` but rethrowing other read errors, `formatSkillCatalog` printing
  `- name: description` and its empty-state line, and `load_skill`'s trimming,
  unknown-skill error payload and the `MAX_SKILL_CHARS = 6000` cut that appends
  `[Truncated]` after `trimEnd()`.
- `2_context_tools_skills.test.js` (13) - Layer 2: the prompt and tool wiring. The
  catalog reaching `buildSystemPrompt` as its own section, `rootDir` being followed
  by the catalog (unlike the cwd-pinned memory store), editing a `SKILL.md`
  changing the next prompt without a restart, the tool catalog gaining exactly
  `load_skill`, and the tool's JSON payload shape including the pretty-printed
  not-found error.
- `3_cli_skills.test.js` (10) - Layer 3: the real `src/cli.js` as a child process.
  The `Skills: 2` banner, `/skills` printing `Available skills (N):` with its
  two-space indented rows, an empty `skills/` folder, `load_skill` firing from a
  natural request and printing its tool card, and the loaded playbook influencing
  the next turn without another call.
- `4_transcript_golden.test.js` (9) - the "Verify Progressive Disclosure" session of
  `agent_class2/lesson2_4/lesson_page.md`: the shipped `security-audit` guide
  matching the page verbatim, the boot `/skills` and `/context` output, the audit
  turn running `load_skill` before the file tools, and the printed prompt length
  being the prompt the provider received. `PIN` cases cover the indented `/skills`
  rows versus the flat catalog line and the `{` that a pretty-printed receipt
  collapses to in the 80-character result preview.

## Helpers

`helpers/workspace.js` copies `src/`, `skills/` and `AGENTS.md` into a throwaway
workspace under `node_modules/.cache`, and can replace the playbooks with fixtures
(`skills: { "demo": "..." }`) or delete the folder entirely (`skills: null`).
`helpers/stub_llm.js` records every request body, `helpers/cli.js` spawns the
shipped CLI with `LLM_BASE_URL` on the stub.

`src/tools.js` snapshots `process.cwd()` at module load while `src/skills.js` and
`src/context.js` take an explicit `rootDir`, so the loader layer runs in-process and
the CLI layers spawn. Hence separate files.

## PIN cases

A `PIN:` test name locks the behaviour the code actually has, including where it
drifts from the lesson page, so a future edit turns into a failing test instead of a
silent difference between the sample and the video.
