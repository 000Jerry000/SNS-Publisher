import { getContext } from "@/server/context";
import { postInputSchema } from "@/server/post-input";
import { rejectForeignRequest } from "@/server/request-guard";

type Context = { params: Promise<{ id: string }> };

const result = (done: boolean) =>
  done
    ? new Response(null, { status: 204 })
    : Response.json({ error: "This post can no longer be changed" }, { status: 409 });

export async function PUT(request: Request, { params }: Context) {
  const rejection = rejectForeignRequest(request);
  if (rejection) return rejection;
  const parsed = postInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0].message }, { status: 400 });
  return result(getContext().posts.update(Number((await params).id), parsed.data));
}

export async function DELETE(request: Request, { params }: Context) {
  const rejection = rejectForeignRequest(request);
  if (rejection) return rejection;
  return result(getContext().posts.delete(Number((await params).id)));
}
