import type { Page } from "playwright";
import type { LoginForm } from "@/platforms";

/**
 * Fills in the site's login form once. It does not answer CAPTCHAs or verification codes:
 * if the site asks for one, this throws and the user has to log in by hand.
 *
 * Returning only means the site let go of the login page. The caller must still check.
 */
export async function submitLogin(
  page: Page,
  loginUrl: string,
  form: LoginForm,
  credentials: { login: string; password: string },
  timeoutMs = 20_000,
): Promise<void> {
  const loginPath = new URL(loginUrl).pathname;
  await page.goto(loginUrl, { waitUntil: "domcontentloaded" });

  const password = page.locator(form.password);
  try {
    await page.locator(form.login).fill(credentials.login, { timeout: timeoutMs });
    await password.fill(credentials.password, { timeout: timeoutMs });
  } catch {
    // Playwright's own error repeats the text it was typing, so do not pass it on.
    throw new Error("the login form was not found or could not be filled in");
  }
  await page.locator(form.submit).click({ timeout: timeoutMs });

  try {
    await page.waitForURL((url) => url.pathname !== loginPath, {
      timeout: timeoutMs,
      waitUntil: "commit",
    });
  } catch {
    const challenge = await page
      .locator('iframe[src*="recaptcha"][src*="bframe"]')
      .first()
      .isVisible()
      .catch(() => false);
    // A screenshot follows, so leave no password behind in the form.
    await password.fill("", { timeout: 1_000 }).catch(() => {});
    throw new Error(
      challenge
        ? "the site asks for a CAPTCHA"
        : "the site did not accept the login. The login or password may be wrong, or the site refused an automated login",
    );
  }
}
