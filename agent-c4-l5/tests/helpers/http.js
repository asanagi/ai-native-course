// tests/helpers/http.js — small fetch wrappers shared by the HTTP layers.
export async function getJson(base, route) {
  const res = await fetch(`${base}${route}`);
  return { status: res.status, json: await res.json(), text: null };
}

export async function postJson(base, route, body) {
  const res = await fetch(`${base}${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: await res.json() };
}

// Consume a server-sent-events response into [{ event, data }] in server order.
export async function postSse(base, route, body) {
  const res = await fetch(`${base}${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  const events = [];
  for (const block of text.split("\n\n")) {
    if (!block.trim()) continue;
    let name = null;
    let data = null;
    for (const line of block.split("\n")) {
      if (line.startsWith("event: ")) name = line.slice(7).trim();
      else if (line.startsWith("data: ")) data = JSON.parse(line.slice(6));
    }
    if (name) events.push({ event: name, data });
  }
  return events;
}
