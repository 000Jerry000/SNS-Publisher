import { z } from "zod";
import { getRepositories } from "@/server/context";
import { rejectForeignRequest } from "@/server/request-guard";
import { isWorkerOnline } from "@/server/status";
import { COMMAND_TYPES, PLATFORMS } from "@/shared/types";

const commandSchema = z.object({ platform: z.enum(PLATFORMS), type: z.enum(COMMAND_TYPES) });

export async function POST(request: Request) {
  const rejection = rejectForeignRequest(request);
  if (rejection) return rejection;

  const parsed = commandSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Unknown command" }, { status: 400 });

  const repositories = getRepositories();
  if (!isWorkerOnline(repositories)) {
    // Queueing now would make a window pop up whenever the worker next starts.
    return Response.json({ error: "The worker is not running" }, { status: 503 });
  }
  const command = repositories.commands.enqueue(parsed.data.platform, parsed.data.type);
  return Response.json({ id: command.id }, { status: 202 });
}
