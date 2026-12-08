"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Send } from "@/lib/api";
import type { Platform } from "@/shared/types";

export function CredentialsForm({
  platform,
  accountName,
  send,
}: {
  platform: Platform;
  accountName: string | null;
  send: Send;
}) {
  const [open, setOpen] = useState(accountName === null);

  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex-1">Login saved for {accountName}</span>
        <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
          Change
        </Button>
        <Button size="sm" variant="ghost" onClick={() => send("DELETE", "/api/credentials", { platform })}>
          Delete
        </Button>
      </div>
    );
  }

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    if (await send("PUT", "/api/credentials", { platform, ...values })) {
      form.reset();
      setOpen(false);
    }
  };

  return (
    <form onSubmit={save} className="flex flex-col gap-3">
      <div className="grid gap-1.5">
        <Label htmlFor={`${platform}-login`}>Email address or NOTE ID</Label>
        <Input id={`${platform}-login`} name="login" required autoComplete="off" />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${platform}-password`}>Password</Label>
        <Input
          id={`${platform}-password`}
          name="password"
          type="password"
          required
          autoComplete="new-password"
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${platform}-account`}>NOTE ID in your profile address (note.com/…)</Label>
        <Input
          id={`${platform}-account`}
          name="accountName"
          required
          defaultValue={accountName ?? ""}
          autoComplete="off"
        />
      </div>
      <div className="flex gap-2">
        <Button size="sm" type="submit">
          Save and log in
        </Button>
        {accountName !== null && (
          <Button size="sm" type="button" variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
