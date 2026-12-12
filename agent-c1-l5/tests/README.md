# agent-c1-l5 - test harness (Lesson 1.5)

Run everything from this sample's root. No npm script and no dependencies are
required - the samples ship zero runtime packages, so the plain runner is the
contract:

```
node --test "tests/**/*.test.js"
```

On Windows pass the glob rather than the directory: `node --test "tests"` reports
a phantom failure there. Expected: `tests 60 / pass 56 / fail 0 / skipped 4` - the
four skips are the opt-in live-provider cases in `5_live_opt_in.test.js`.

Lesson 1.5 adds exactly two files: `src/server.js` (`node:http` with `GET /`,
`POST /api/reset`, `GET /api/chat`) and `public/index.html` (Local Agent Studio).
One test diffs all six inherited files against lesson 1.4, which is how the page's
"zero changes to the agent core" claim gets checked instead of taken on trust.

## What each file covers

- `1_server_routes.test.js` (11) - the routes over a real socket, with the server
  as a child process. `npm run web` being wired, the startup banner naming the URL
  the page tells you to open, `GET /` returning the shipped HTML byte for byte, only
  the exact root path serving it, the three routes being method-pinned so everything
  else lands on the `404 Not Found` tail, an empty or whitespace message being refused
  with `{ error: "Message is required" }` before the provider is contacted, `/api/reset`
  answering `{ ok: true }` without a model call, and the HTML being resolved relative
  to `process.cwd()` at load. The `PIN` there: a missing `public/` takes the whole
  server down on an unhandled rejection instead of answering 500.
- `2_chat_contract.test.js` (17) - `GET /api/chat` against the stub, asserted on the
  JSON a browser would receive. `{ steps, reply }` and nothing else; the prompt
  reaching the model trimmed; non-ASCII and reserved query characters surviving the
  query string; the same three tools and bearer header as the CLI; one tool call
  becoming one `{ name, args, output }` step; calls keeping their order, including two
  calls inside one assistant message; an unknown tool and a failed read arriving as
  observations rather than HTTP errors. `PIN` cases: `step.args` is the model's raw
  JSON string rather than a parsed object, the default eight-step budget surfacing as
  a 500 with the loop's own message, an abandoned turn leaving its tool traffic in the
  transcript, history never being trimmed, and a prompt too long for the request line
  never reaching the agent.
- `3_page_render.test.js` (16) - the shipped `<script>` run verbatim against a
  minimal DOM. The four hooks it needs; an empty prompt doing nothing at all;
  `preventDefault` being called; the prompt going out as a query string while the box
  clears; the mid-request state being only the user line plus `Running agent tools...`
  (so the page's "cards appear" wording means one paint, not streaming); tool cards
  rendering as `Tool: name(args)` / `Result: preview` with real `<strong>` labels; the
  240-character cut and its boundary; API and transport errors landing in two different
  shapes; model output never becoming markup because the file has no `innerHTML`;
  Reset clearing the log. `PIN`: a non-JSON body is reported as a parser error, hiding
  what the server actually said, and nothing disables the form mid-turn.
- `4_transcript_golden.test.js` (12) - the whole stack at once: the page script
  fetching the real server child against the stub, replaying §3's prompt
  "List the files in src/, read server.js, and summarize how the HTTP bridge works."
  It asserts the exact card sequence, the real `server.js` preview cut at 240
  characters, the model having been shown `http.createServer`, memory across two
  turns in one tab, Reset clearing the server transcript too, a 429 surfacing as a
  card with the session continuing, the renamed `audit` script still running, and the
  README only offering commands the manifest defines. Its `PIN` cases are the page's
  §3 snippet still showing `repo-audit`, the layout block being rooted at
  `local-agent/`, and the page's HTML snippet opening with a comment the file lacks.
- `5_live_opt_in.test.js` (4, skipped by default) - the only network-facing tests in
  class 1. Set `LIVE_LLM=1` with a filled-in `.env` beside the sample and they check
  that a real model returns the `{ steps, reply }` shape, parses as JSON arguments,
  inspects the workspace rather than the repository, and renders through the page.
  Without the flag they report as skips, so the default run stays offline.

## Helpers

`workspace.js` now copies `public/` as well as `src/`, because the server's web root
is part of the thing under test. `serve.js` starts `src/server.js` on a free port
with the stub in its environment and returns a small client plus `stop()` (a server
has to be killed, which is why `run.js` cannot be used for it). `page.js` provides a
DOM thin enough to run the page's inline script - `getElementById`,
`createElement`, `createTextNode`, `append`/`remove`/`replaceChildren` and real
`textContent` semantics - together with a `fetch` double that mimics `Response.json()`
including its parse failure.

## PIN cases

A `PIN:` test name locks the behaviour the code actually has, including where it
drifts from the lesson page, so a future edit turns into a failing test instead of
a silent difference between the sample and the video.
