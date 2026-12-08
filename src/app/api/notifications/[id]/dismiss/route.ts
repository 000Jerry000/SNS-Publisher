import { getContext } from "@/server/context";
import { rejectForeignRequest } from "@/server/request-guard";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const rejection = rejectForeignRequest(request);
  if (rejection) return rejection;

  const id = Number((await params).id);
  if (!Number.isSafeInteger(id)) {
    return Response.json({ error: "Unknown notification" }, { status: 400 });
  }
  getContext().repositories.notifications.dismiss(id);
  return new Response(null, { status: 204 });
}
