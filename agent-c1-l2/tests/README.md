# agent-c1-l2 - test harness (Lesson 1.2)

Run everything from this sample's root. No npm script and no dependencies are
required - the samples ship zero runtime packages, so the plain runner is the
contract:

```
node --test "tests/**/*.test.js"
```

On Windows pass the glob rather than the directory: `node --test "tests"` reports
a phantom failure there. Expected: `tests 39 / pass 39 / fail 0`, entirely offline
- the provider is a local `node:http` stub.

Lesson 1.2 rewrites `src/llm.js` (client only, no self-running demo) and adds
`src/cli.js`: a readline REPL with a module-level `messages` array, the
`/history`, `/clear`, `/exit` commands and a 20-message trim. Only that delta is
tested here - lesson 1.1's wire contract is re-checked once, then left alone.

## What each file covers

- `1_module_contract.test.js` (8) - the rewrite first: importing `llm.js` now
  sends and prints nothing, `callLLM` is its only export, and the URL, headers,
  `{ model, messages }` body, resolved content and `HTTP <status>: <body>` failure
  all still behave exactly as lesson 1.1 shipped. The file ends with the page's
  listing compared line for line, and the `PIN` that `npm start` vanished from
  `package.json` while the page's snippet still shows it.
- `2_cli_session.test.js` (12) - Layer 3: the real `src/cli.js` as a child process
  fed through stdin. Banner, two replies, clean exit; the first request being
  `[system, user]` in order; the follow-up carrying the whole conversation (the
  lesson's actual point); `messages[0]` staying pinned; the transcript growing by
  two per turn; `/history` costing no request; `/clear` dropping to the system
  prompt alone; blank input being skipped; whitespace being trimmed; `/exit`
  ending without a wasted call. The `PIN`: an unknown slash command is a question
  like any other.
- `3_trim_and_failure.test.js` (11) - the two rules that only show up over a long
  session, measured from one twelve-turn run. The gate at 21 messages, the window
  sliding one turn at a time rather than snapping shut, `question 1` falling out
  and the system prompt being re-pinned at index 0; then the failure path -
  `CLI Error: HTTP 503: no capacity` on stderr, exit code 1, and a missing
  `LLM_BASE_URL` surfacing as a URL parse error. Its `PIN` cases are the assistant
  message a trim leaves at index 1, `/history` being off by one because it counts
  the stored array, and the whole CLI dying on one failed turn because the
  `catch` sits outside the loop.
- `4_transcript_golden.test.js` (8) - the page's §3 session replayed as an exact
  golden: the program's own output split on `You > ` matches the page byte for
  byte. Two of those tests are the reason the golden is written that way - piped
  stdin never echoes what you typed, so the typed question is not program output,
  and the page's trailing ellipsis is prose rather than code. `PIN` cases cover
  `/history` shipping a count instead of the page's indexed listing, and two rows
  of that listing contradicting the page's own preview rule.

## Helpers

Same three helpers as lesson 1.1: `workspace.js` (throwaway copy under
`node_modules/.cache`), `stub_llm.js` (scripted provider that records every
request body) and `run.js` (spawns `src/cli.js` with `LLM_BASE_URL` on the stub).

The CLI layers need a real child process because `src/cli.js` starts reading
stdin at module load and only exposes a reactive transcript through its own
stdout - nothing is exported to test in-process.

## PIN cases

A `PIN:` test name locks the behaviour the code actually has, including where it
drifts from the lesson page, so a future edit turns into a failing test instead of
a silent difference between the sample and the video.
