import type { Platform } from "@/shared/types";

/**
 * How a login is recognised.
 *
 * - `page`: load a members-only page and see whether the site sends us to its login page.
 * - `cookie`: look for a named, unexpired cookie in the local profile. Loads nothing from the site.
 */
export type SessionDetector =
  | { kind: "page"; probeUrl: string; loginPath: string }
  | { kind: "cookie"; url: string; cookieName: string };

export interface PlatformDefinition {
  id: Platform;
  label: string;
  loginUrl: string;
  homeUrl: string;
  /** When false, BrowserManager refuses to hand out a scriptable page for this platform. */
  scriptable: boolean;
  detector: SessionDetector;
}

export type PlatformDefinitions = Record<Platform, PlatformDefinition>;

export const platforms: PlatformDefinitions = {
  note: {
    id: "note",
    label: "NOTE",
    loginUrl: "https://note.com/login",
    homeUrl: "https://note.com/",
    scriptable: true,
    // Cookies cannot be used here: note.com also gives anonymous visitors a
    // `_note_session_v5` cookie. When logged out, this page answers 200 and then
    // redirects to /login from client-side code.
    detector: {
      kind: "page",
      probeUrl: "https://note.com/settings/account",
      loginPath: "/login",
    },
  },
  x: {
    id: "x",
    label: "X",
    loginUrl: "https://x.com/login",
    homeUrl: "https://x.com/home",
    // X is human-operated only. We open a window and never script the page.
    scriptable: false,
    detector: { kind: "cookie", url: "https://x.com/", cookieName: "auth_token" },
  },
};
