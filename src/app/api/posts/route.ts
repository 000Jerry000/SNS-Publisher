import { getContext } from "@/server/context";
import { postInputSchema } from "@/server/post-input";
import { rejectForeignRequest } from "@/server/request-guard";

export async function POST(request: Request) {
  const rejection = rejectForeignRequest(request);
  if (rejection) return rejection;
  const parsed = postInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0].message }, { status: 400 });
  const post = getContext().posts.create({ platform: "note", ...parsed.data });
  return Response.json({ id: post.id }, { status: 201 });
}
