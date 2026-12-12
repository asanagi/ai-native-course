// tests/helpers/fake_fetch.js
// Transport seams for src/web_fetch.js. The shipped host guard rejects
// localhost/127.x/private ranges, so a local HTTP origin can never be fetch_url's
// happy path; intercepting globalThis.fetch keeps the success path
// offline-deterministic while every shipped line above the transport still runs.
import fs from "node:fs/promises";
import http from "node:http";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sleepOrAbort(ms, signal) {
  if (!signal) return sleep(ms);
  if (signal.aborted) throw signal.reason ?? new Error("aborted");
  await new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason ?? new Error("aborted"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

// handler({ url, init, call }) -> { body, status, contentType, finalUrl, delayMs, error }
export function installFakeFetch(handler) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = input instanceof URL ? input.href : String(input?.url ?? input);
    const call = { input, init, url, signal: init?.signal, bodyRead: false };
    calls.push(call);
    const route = (await handler({ url, init: init ?? {}, call })) ?? {};
    if (route.error) throw route.error;
    await sleepOrAbort(route.delayMs ?? 0, init?.signal);
    const status = route.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      url: route.finalUrl ?? "",
      headers: {
        get: (name) =>
          String(name).toLowerCase() === "content-type" ? route.contentType ?? null : null,
      },
      text: async () => {
        call.bodyRead = true;
        return route.body ?? "";
      },
    };
  };
  return { calls, restore: () => (globalThis.fetch = real) };
}

// Spies on AbortSignal.timeout() so a test can read the exact guard budget.
export function spyTimeoutSignals() {
  const seen = [];
  const real = AbortSignal.timeout;
  AbortSignal.timeout = (ms) => {
    seen.push(ms);
    return real.call(AbortSignal, ms);
  };
  return { seen, restore: () => (AbortSignal.timeout = real) };
}

// A real loopback origin, used only to prove the guard stops the request.
export function startLocalOrigin() {
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push(req.url);
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end("<p>loopback secret</p>");
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      resolve({
        port,
        urls: {
          ip: `http://127.0.0.1:${port}/meta`,
          named: `http://localhost:${port}/meta`,
        },
        hits,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

// Page map consumed by tests/helpers/web_fixture.mjs in the CLI child process.
export async function writeWebFixture(file, pages) {
  await fs.writeFile(file, JSON.stringify(pages, null, 2), "utf8");
  return file;
}
