import { getContext } from "@/server/context";
import { rejectForeignRequest } from "@/server/request-guard";
import { buildStatus } from "@/server/status";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const rejection = rejectForeignRequest(request);
  if (rejection) return rejection;
  const { repositories, posts } = getContext();
  return Response.json(buildStatus(repositories, posts));
}
