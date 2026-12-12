export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  VECTOR_IDX: VectorizeIndex;
  AI: Ai;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return Response.json({ ok: true, service: "doc-assistant", version: "0.2.0" });
    }

    if (url.pathname.startsWith("/app/assets/")) {
      return env.ASSETS.fetch(request);
    }

    if (url.pathname === "/app" || url.pathname.startsWith("/app/")) {
      const appIndexUrl = new URL("/app/index.html", url.origin);
      return env.ASSETS.fetch(new Request(appIndexUrl, { method: "GET", headers: request.headers }));
    }

    return env.ASSETS.fetch(request);
  },
};
