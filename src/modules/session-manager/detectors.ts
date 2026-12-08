import type { Page } from "playwright";
import type { CookieInfo } from "@/modules/browser-manager";

/**
 * Detectors return only what they have evidence for, and throw when they cannot decide.
 * An outage, a CAPTCHA or an unfamiliar page says nothing about the login, so it must
 * count neither as logged in nor as logged out.
 */
export type Detection = "logged_in" | "logged_out";

export interface PageProbe {
  probeUrl: string;
  loginPath: string;
  /** How long the page must stay put, after its network goes quiet, to count as logged in. */
  settleMs?: number;
  timeoutMs?: number;
}

/**
 * Loads a members-only page and watches where it ends up. Sites may answer 200 and only
 * then redirect to the login page from a script, so the first response proves nothing.
 */
export async function detectByPage(page: Page, probe: PageProbe): Promise<Detection> {
  const { settleMs = 3_000, timeoutMs = 20_000 } = probe;
  const target = new URL(probe.probeUrl);
  const isLoginPage = (url: URL) =>
    url.origin === target.origin &&
    (url.pathname === probe.loginPath || url.pathname.startsWith(`${probe.loginPath}/`));

  const response = await page.goto(probe.probeUrl, { waitUntil: "domcontentloaded" });
  if (isLoginPage(new URL(page.url()))) return "logged_out";
  if (!response?.ok()) throw new Error(`the site answered with status ${response?.status()}`);

  // Each branch handles its own rejection, because the loser of the race settles later.
  const redirected = page
    .waitForURL(isLoginPage, { timeout: timeoutMs + settleMs, waitUntil: "commit" })
    .then(() => "redirected", () => "timeout");
  const settled = page
    .waitForLoadState("networkidle", { timeout: timeoutMs })
    .then(() => page.waitForTimeout(settleMs))
    .then(() => "settled", () => "timeout");

  const outcome = await Promise.race([redirected, settled]);
  const finalUrl = new URL(page.url());
  if (isLoginPage(finalUrl)) return "logged_out";
  if (outcome !== "settled") throw new Error("the page did not finish loading in time");
  if (finalUrl.origin !== target.origin || finalUrl.pathname !== target.pathname) {
    throw new Error(`the site sent us to ${finalUrl.host}${finalUrl.pathname}`);
  }
  if ((await page.locator("body").innerText()).trim() === "") {
    throw new Error("the page stayed empty");
  }
  return "logged_in";
}

export function detectByCookie(cookies: CookieInfo[], cookieName: string, now: number): Detection {
  const cookie = cookies.find((c) => c.name === cookieName);
  const valid = cookie && (cookie.expiresAt === null || cookie.expiresAt > now);
  return valid ? "logged_in" : "logged_out";
}
