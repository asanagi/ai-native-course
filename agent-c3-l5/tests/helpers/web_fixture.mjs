// tests/helpers/web_fixture.mjs
// Preloaded into the CLI child process with `node --import`. Because the shipped
// guard refuses loopback hosts, the happy path for fetch_url has to be a public
// hostname; this shim answers a fixed URL map from AC3_WEB_FIXTURE, lets the
// in-process LLM/embedding stub through, and hard-fails every other address so
// the suite can never reach the real internet. src/*.js stays untouched.
import fs from "node:fs";

const file = process.env.AC3_WEB_FIXTURE;
const pages = file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
const real = globalThis.fetch;
const STUB_HOSTS = new Set(["127.0.0.1", "localhost"]);

globalThis.fetch = async (input, init) => {
  const raw = input instanceof URL ? input.href : String(input?.url ?? input);
  let host = "";
  try {
    host = new URL(raw).hostname;
  } catch {
    /* not a URL: hand it to the real fetch and let it report the failure */
  }
  if (STUB_HOSTS.has(host) || !host) return real(input, init);
  const page = pages[raw];
  if (!page) throw new Error(`offline web fixture has no page for ${raw}`);
  return new Response(page.body ?? "", {
    status: page.status ?? 200,
    headers: page.headers ?? { "content-type": "text/html; charset=utf-8" },
  });
};
