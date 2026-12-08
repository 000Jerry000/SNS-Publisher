import { z } from "zod";
import { getContext } from "@/server/context";
import { rejectForeignRequest } from "@/server/request-guard";

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("publish") }),
  z.object({ action: z.literal("schedule"), at: z.number().int().positive() }),
  z.object({ action: z.literal("cancel") }),
  z.object({ action: z.literal("verify") }),
  z.object({ action: z.literal("not-published") }),
]);

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const rejection = rejectForeignRequest(request);
  if (rejection) return rejection;
  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Unknown action" }, { status: 400 });

  const id = Number((await params).id);
  const { posts, scheduler } = getContext();
  const input = parsed.data;
  if (input.action === "schedule" && input.at <= Date.now()) {
    return Response.json({ error: "Choose a time in the future" }, { status: 400 });
  }
  const run = {
    publish: () => scheduler.schedule(id, Date.now()),
    schedule: () => scheduler.schedule(id, input.action === "schedule" ? input.at : Date.now()),
    cancel: () => scheduler.cancel(id),
    verify: () => posts.requestVerification(id),
    "not-published": () => posts.confirmNotPublished(id),
  }[input.action];
  if (run()) return new Response(null, { status: 204 });
  return Response.json({ error: "The post has changed in the meantime" }, { status: 409 });
}
