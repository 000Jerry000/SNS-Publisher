import { z } from "zod";
import { getContext } from "@/server/context";
import { CredentialsTooLongError } from "@/server/credentials";
import { rejectForeignRequest } from "@/server/request-guard";
import { isWorkerOnline } from "@/server/status";

// Only platforms with an automatic login. There is deliberately no GET.
const platformSchema = z.enum(["note"]);
const saveSchema = z.object({
  platform: platformSchema,
  accountName: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{1,50}$/, "Enter only the NOTE ID, such as my_name from note.com/my_name"),
  login: z.string().trim().min(1, "Enter your email address or NOTE ID"),
  password: z.string().min(1, "Enter your password"),
});

export async function PUT(request: Request) {
  const rejection = rejectForeignRequest(request);
  if (rejection) return rejection;

  const parsed = saveSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0].message }, { status: 400 });

  const { repositories } = getContext();
  if (!repositories.credentials.canSave() || !isWorkerOnline(repositories)) {
    return Response.json({ error: "The worker is not running" }, { status: 503 });
  }
  const { platform, accountName, login, password } = parsed.data;
  try {
    repositories.credentials.save(platform, accountName, { login, password });
  } catch (error) {
    if (!(error instanceof CredentialsTooLongError)) throw error;
    return Response.json({ error: error.message }, { status: 400 });
  }
  repositories.commands.enqueue(platform, "login.auto");
  return new Response(null, { status: 204 });
}

export async function DELETE(request: Request) {
  const rejection = rejectForeignRequest(request);
  if (rejection) return rejection;
  const parsed = z.object({ platform: platformSchema }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Unknown platform" }, { status: 400 });
  getContext().repositories.credentials.delete(parsed.data.platform);
  return new Response(null, { status: 204 });
}
