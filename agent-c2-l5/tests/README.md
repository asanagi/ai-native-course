# agent-c2-l5 - test harness (Lesson 2.5)

Run everything from this sample's root. No npm script and no dependencies are
required - the samples ship zero runtime packages, so the plain runner is the
contract:

```
node --test --test-timeout=60000 "tests/**/*.test.js"
```

On Windows pass the glob rather than the directory: `node --test "tests"` reports a
phantom failure there. Expected: `tests 84 / pass 79 / skipped 5 / fail 0` in a few
seconds. The five skips are the live layer - off by default so a normal run stays
free of network, cost and model randomness.

Lesson 2.5 adds `src/sessions.js`, the REST surface in `src/server.js` and the
three-pane `public/index.html`. Lessons 2.1-2.4 are inherited: this suite only covers
what the stateful studio changes, and never re-tests `agent-c2-l4`.

## What each file covers

- `1_sessions_store.test.js` (26) - Layer 1: `src/sessions.js` against the real
  filesystem. `sanitizeSessionId` keeping `[a-zA-Z0-9_-]` and collapsing `../`
  escapes into the folder, `deriveTitle` picking the first non-empty user turn and
  the 42/39-character cut, the two-space JSON with a trailing newline,
  `createSession` landing one fresh assembled prompt at index 0, `loadSession`
  replacing that head so a rules edit reaches an old session, the ENOENT fallback,
  `listSessions` sorting by `updatedAt` descending and counting user turns.
- `2_api_surface.test.js` (17) - Layer 3: the shipped `src/server.js` as a child
  process over real `fetch` calls. The `Stateful Agent Studio running at` banner, the
  page being served byte-for-byte, `/api/state` mirroring the two files the drawer
  names, `/api/sessions` bootstrapping a first session, `POST /api/sessions`,
  `toDisplayEntries` mapping a transcript to `summary|user|tool|assistant`, the
  400 guard on an empty message, `/api/reset` rebuilding from today's context, and
  the plain-text 404. `PIN` cases cover absolute paths leaking into `/api/state`,
  orphan tool messages drawing nothing, and a malformed body on an unguarded route
  taking the child down.
- `3_api_chat.test.js` (12) - Layer 3: one chat turn, where every class-2 layer
  meets. The response key set, the roles written to disk, a `save_memory` turn
  returning the drawer's new state in the same reply, the saved fact being in the
  next prompt without another call, `load_skill` persisting the badge, several calls
  becoming several ordered cards, session isolation, turn two folding the older
  exchange into a summary card, the summarizer seeing the transcript it compresses,
  the max-steps guard leaving the studio serving, and `PIN` cases for a provider
  outage and the client-sent title being ignored.
- `4_studio_html.test.js` (15) - Layer 2: the shipped page read the way a browser
  parses it. The grid and pane order, every `getElementById` target existing, the
  five `fetch` routes all existing on the server, a style rule for each entry kind
  the server can emit, the reload path clearing the log before it draws, the LOADED
  badge following `loadedSkills`, the 220-character tool preview, the `?session=`
  bookmark being written and read symmetrically, and `PIN` cases for the optimistic
  user bubble and the page's single static `innerHTML` skeleton.
- `5_transcript_golden.test.js` (9) - the Run & Verify steps of
  `agent_class2/lesson2_5/lesson_page.md` replayed against the shipped server: the
  empty landing session, the `save_memory` card with the drawer updating in the same
  reply, the `security-audit` LOADED badge, `+ New` filing a second session, F5
  restoring the summary card plus turn two's tool card, the session file being the
  readable JSON the lesson prints, an edited `AGENTS.md` reaching an old session, and
  a Node restart keeping every session, card and memory.
- `6_live_sessions_golden.test.js` - Layer 4: **opt-in**, see below.

## Helpers

`helpers/workspace.js` copies `src/`, `public/`, `skills/` and `AGENTS.md` into a
throwaway workspace under `node_modules/.cache`, and seeds `.agent/sessions/*.json`
files shaped exactly like the ones the store writes. `helpers/studio.js` boots the
real `src/server.js` there on a free loopback port with `LLM_BASE_URL` on the stub,
and exposes `get` / `post` / `seedSession` / `readSession` / `log` / `waitForExit` /
`stop`, plus `restartStudio` for the process-restart golden. `helpers/stub_llm.js`
separates summarization calls from agent calls by the absence of `tools` and the
`Compress the conversation transcript below` header.

`sessions.js`, `memory.js`, `tools.js` and `server.js` all resolve their paths from
`process.cwd()` at module load and `llm.js` reads the provider env at import, which
is why layers 3-4 need a spawned child and why these suites stay in separate files.

## Live statefulness goldens (opt-in)

```
$env:LIVE_LLM="1"; $env:LIVE_RUNS="2"; node --test --test-timeout=900000 "tests/6_live_sessions_golden.test.js"
```

Needs a real provider (`LLM_API_KEY` or `GEMINI_API_KEY`, plus `LLM_BASE_URL`,
`LLM_MODEL` if not using the Gemini defaults) and network access. Five checks: a
remember request really writing `.agent/memory.json`, an audit request loading the
shipped playbook rather than improvising, a second session knowing the fact straight
out of the prompt, a control question about a conversation that never happened in that
session, and every live turn leaving a readable session file with a derived title.
Expectations are semantic and a majority of `LIVE_RUNS` must agree, so one unlucky
completion cannot flip a verdict.
