# agent-c1-l1 - test harness (Lesson 1.1)

Run everything from this sample's root. No npm script and no dependencies are
required - the samples ship zero runtime packages, so the plain runner is the
contract:

```
node --test "tests/**/*.test.js"
```

On Windows pass the glob rather than the directory: `node --test "tests"` reports
a phantom failure there. Expected: `tests 35 / pass 35 / fail 0`, entirely
offline - the provider is a local `node:http` stub.

Lesson 1.1 is one file: `src/llm.js`, a Chat Completions client that runs itself
on import. That is the whole surface under test, and the whole lesson's claim -
an LLM call is stateless, so it is not an agent yet.

## What each file covers

- `1_llm_client.test.js` (14) - Layer 2: the shipped module imported in-process
  against the stub. Importing it performs the demo and prints the reply under the
  `LLM Reply:` header, the URL is `<LLM_BASE_URL>/chat/completions`, the key
  travels as a bearer token, the body is exactly `{ model, messages }` (no
  `tools` key - the lesson's point), only `choices[0].message.content` comes back,
  two calls share no state, and a non-2xx answer throws `HTTP <status>: <body>`.
- `2_project_wiring.test.js` (14) - Layer 3: the file as the child process
  `npm start` runs. The clean run and its exit code, an outage ending the process
  with an unhandled rejection, the two missing-environment cases, and the
  repository contract: ESM, `node >= 22`, no dependencies, no imports beyond Node
  globals, `.env.example` offering exactly the three variables the client reads,
  `.gitignore` hiding `.env` while keeping the template, README agreeing with the
  lesson page, and the shipped file matching the page's listing line for line.
- `3_transcript_golden.test.js` (7) - the page's "Verify in Terminal" output
  replayed with the strings copied out of `lesson_page.md`: the printed block
  matching byte for byte, the question on screen being the question on the wire,
  plain OpenAI-compatible JSON rather than a vendor dialect, no tools offered, and
  two runs remembering nothing. The `PIN` cases hold the two honest
  uncomfortable truths: the client trusts whatever the model says (a hallucinated
  file list prints as fact), and the page's tree shows `.env` while the sample
  only ships the template.

## Helpers

`helpers/workspace.js` builds a throwaway copy of the sample under
`node_modules/.cache` (gitignored) so nothing ever runs against the repository
itself; `helpers/stub_llm.js` is the scripted provider that records every request
body, which is how the wire contract is asserted rather than assumed;
`helpers/run.js` spawns an entry script as a real child with `LLM_BASE_URL`
pointed at the stub.

`src/llm.js` reads `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL` at module load and
has a top-level `await`, which is why the in-process tests need a dynamic import
per scenario and the rest need a child process.

## PIN cases

A `PIN:` test name locks the behaviour the code actually has, including where it
drifts from the lesson page, so a future edit turns into a failing test instead of
a silent difference between the sample and the video.
