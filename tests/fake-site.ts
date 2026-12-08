import http from "node:http";
import type { AddressInfo } from "node:net";

/**
 * A small site that behaves like note.com where it matters: everyone gets a session
 * cookie, and the members-only page answers 200 and then redirects from a script.
 */
export async function startFakeSite() {
  const validTokens = new Set<string>();
  const requests: string[] = [];
  let mode: "normal" | "down" | "challenge" = "normal";

  const server = http.createServer((request, response) => {
    const url = new URL(request.url!, "http://localhost");
    requests.push(url.pathname);
    const token = /auth=(\w+)/.exec(request.headers.cookie ?? "")?.[1];
    const html = (body: string, headers = {}) =>
      response.writeHead(200, { "content-type": "text/html", ...headers }).end(body);

    if (mode === "down") return void response.writeHead(503).end("Down for maintenance");
    switch (url.pathname) {
      case "/login":
        return void html("<h1>Log in</h1>", { "set-cookie": "anonymous=1; Max-Age=3600" });
      case "/do-login": {
        const fresh = `t${Date.now()}`;
        validTokens.add(fresh);
        return void html("<h1>Welcome</h1>", { "set-cookie": `auth=${fresh}; Max-Age=3600; HttpOnly` });
      }
      case "/session":
        return void response.writeHead(token && validTokens.has(token) ? 200 : 401).end();
      case "/settings":
        if (mode === "challenge") {
          return void html(`<script>location.href = "/are-you-human"</script>`);
        }
        return void html(`<div id="app"></div><script>
          setTimeout(async () => {
            const ok = (await fetch("/session")).ok;
            if (ok) document.getElementById("app").textContent = "Account settings";
            else location.href = "/login?redirect=settings";
          }, 300);
        </script>`);
      default:
        return void html("<h1>Hello</h1>");
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    origin,
    requests,
    setMode: (next: typeof mode) => (mode = next),
    expireSessions: () => validTokens.clear(),
    stop: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

export type FakeSite = Awaited<ReturnType<typeof startFakeSite>>;
