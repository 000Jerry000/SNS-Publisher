import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { Send } from "@/lib/api";
import type { CommandType, SessionStatus, SessionView } from "@/shared/types";
import { CredentialsForm } from "./credentials-form";

const STATUS: Record<
  SessionStatus,
  { text: string; variant: "default" | "secondary" | "destructive" | "outline" }
> = {
  unknown: { text: "Not checked yet", variant: "outline" },
  logged_out: { text: "Not logged in", variant: "secondary" },
  logged_in: { text: "Logged in", variant: "default" },
  expired: { text: "Session expired", variant: "destructive" },
};

const PROGRESS: Record<CommandType, string> = {
  "login.start": "Opening the login page…",
  "login.auto": "Logging in in the background…",
  "session.check": "Checking the session…",
  "browser.open": "Opening the browser…",
  "browser.close": "Closing the browser…",
};

export function SessionCard({
  session,
  disabled,
  onCommand,
  send,
}: {
  session: SessionView;
  disabled: boolean;
  onCommand: (type: CommandType) => void;
  send: Send;
}) {
  const status = STATUS[session.status];
  const loggedIn = session.status === "logged_in";

  return (
    <Card>
      <CardHeader className="flex items-center justify-between">
        <CardTitle>{session.label}</CardTitle>
        <Badge variant={status.variant}>{status.text}</Badge>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4 text-sm">
        <div className="flex-1 space-y-1 text-muted-foreground">
          <p>
            {session.lastCheckedAt
              ? `Last checked ${new Date(session.lastCheckedAt).toLocaleString()}`
              : session.supportsAutoLogin
                ? "Save your login below. The app then logs in by itself."
                : "Log in by hand in the window that opens, then check the session."}
          </p>
          {session.lastError && (
            <p className="text-destructive">The last check could not decide: {session.lastError}</p>
          )}
          {session.autoLoginPaused && (
            <p className="text-destructive">Automatic login is paused: {session.autoLoginPaused}</p>
          )}
          {!session.supportsAutoLogin && (
            <p>{session.label} blocks automated background browsers, so you log in and post by hand.</p>
          )}
          {session.activeCommand ? (
            <p>{PROGRESS[session.activeCommand]}</p>
          ) : (
            session.browserOpen && <p>The browser window is open.</p>
          )}
        </div>
        {session.supportsAutoLogin && (
          <CredentialsForm
            key={session.accountName}
            platform={session.platform}
            accountName={session.accountName}
            send={send}
          />
        )}
        <div className="flex flex-wrap gap-2">
          {session.accountName && !loggedIn && (
            <Button size="sm" disabled={disabled} onClick={() => onCommand("login.auto")}>
              Log in now
            </Button>
          )}
          <Button
            size="sm"
            variant={loggedIn || session.supportsAutoLogin ? "outline" : "default"}
            disabled={disabled}
            onClick={() => onCommand("login.start")}
          >
            {session.supportsAutoLogin ? "Log in by hand" : "Open login page"}
          </Button>
          <Button size="sm" variant="outline" disabled={disabled} onClick={() => onCommand("session.check")}>
            Check session
          </Button>
          {session.browserOpen ? (
            <Button size="sm" variant="outline" disabled={disabled} onClick={() => onCommand("browser.close")}>
              Close browser
            </Button>
          ) : (
            <Button size="sm" variant="outline" disabled={disabled} onClick={() => onCommand("browser.open")}>
              Open browser
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
