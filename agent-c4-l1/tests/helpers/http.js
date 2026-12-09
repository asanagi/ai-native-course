// tests/helpers/http.js — small fetch wrappers shared by the HTTP layers.
// Lesson 4.1 serves plain JSON only; the SSE reader arrives with 4.2.
export async function getJson(base, route) {
  const res = await fetch(`${base}${route}`);
  return { status: res.status, json: await res.json() };
}

export async function postJson(base, route, body) {
  const res = await fetch(`${base}${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: await res.json() };
}
