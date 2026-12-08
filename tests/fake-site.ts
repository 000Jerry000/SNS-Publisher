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
  /** What happens when the last publishing button is clicked. */
  let publishing: "works" | "lost" | "no-button" = "works";
  const published = new Map<string, string>();

  const server = http.createServer((request, response) => {
    const url = new URL(request.url!, "http://localhost");
    requests.push(url.pathname);
    const token = /auth=(\w+)/.exec(request.headers.cookie ?? "")?.[1];
    const html = (body: string, headers = {}) =>
      response.writeHead(200, { "content-type": "text/html; charset=utf-8", ...headers }).end(body);

    if (mode === "down") return void response.writeHead(503).end("Down for maintenance");
    switch (url.pathname) {
      case "/login":
        return void html(`<h1>Log in</h1><form>
          <input name="login"><input name="password" type="password"><button type="submit" disabled>ログイン</button>
          </form><script>
          const form = document.querySelector("form");
          form.oninput = () => form.querySelector("button").disabled = !(form.login.value && form.password.value);
          form.onsubmit = async (event) => {
            event.preventDefault();
            if (form.login.value === "me@example.com" && form.password.value === "correct") location.href = "/do-login";
            else fetch("/rejected-login");
          };</script>`, { "set-cookie": "anonymous=1; Max-Age=3600" });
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
      case "/notes/new":
        return void html(`<textarea placeholder="記事タイトル"></textarea>
          <div class="ProseMirror" contenteditable="true"></div>
          <button id="next">公開に進む</button><script>
          history.replaceState(null, "", "/notes/n123abc/edit/");
          document.getElementById("next").onclick = () => {
            const title = document.querySelector("textarea").value;
            if (${JSON.stringify(publishing)} === "no-button") return;
            document.body.innerHTML = "<button>投稿する</button>";
            document.querySelector("button").onclick = () => fetch("/publish?title=" + encodeURIComponent(title));
          };</script>`);
      case "/publish":
        if (publishing === "works") published.set("/my_name/n/n123abc", url.searchParams.get("title")!);
        return void response.end();
      case "/my_name/n/n123abc": {
        const title = published.get(url.pathname);
        return void (title ? html(`<h1>${title}</h1>`) : response.writeHead(404).end("Not found"));
      }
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
    setPublishing: (next: typeof publishing) => (publishing = next),
    expireSessions: () => validTokens.clear(),
    stop: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

export type FakeSite = Awaited<ReturnType<typeof startFakeSite>>;
