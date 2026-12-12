// tests/helpers/http.js — fetch wrappers for the JSON-only lesson 3.1 server.
import { sleep } from "./workspace.js";

export async function getJson(base, route) {
  const res = await fetch(`${base}${route}`);
  return { status: res.status, json: await res.json(), headers: res.headers };
}

export async function postJson(base, route, body) {
  const res = await fetch(`${base}${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: await res.json(), headers: res.headers };
}

export async function getText(base, route) {
  const res = await fetch(`${base}${route}`);
  return { status: res.status, text: await res.text(), headers: res.headers };
}

export { sleep };
