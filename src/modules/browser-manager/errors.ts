import type { Platform } from "@/shared/types";

export class ProfileInUseError extends Error {
  override name = "ProfileInUseError";
  constructor(platform: Platform, options?: ErrorOptions) {
    super(`The ${platform} browser profile is already in use by another process`, options);
  }
}

export class NotScriptableError extends Error {
  override name = "NotScriptableError";
  constructor(platform: Platform) {
    super(`${platform} is human-operated only; its pages must not be scripted`);
  }
}

/** A browser operation failed. `screenshot` is a file name inside the screenshots folder. */
export class BrowserOperationError extends Error {
  override name = "BrowserOperationError";
  constructor(
    operation: string,
    readonly screenshot: string | null,
    cause: unknown,
  ) {
    // Playwright appends a multi-line call log; the first line is the actual reason.
    const reason = cause instanceof Error ? cause.message.split("\n")[0] : String(cause);
    super(`${operation} failed: ${reason}`, { cause });
  }
}
