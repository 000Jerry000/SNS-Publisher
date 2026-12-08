import { getRepositories } from "@/server/context";
import { rejectForeignRequest } from "@/server/request-guard";
import { buildStatus } from "@/server/status";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return rejectForeignRequest(request) ?? Response.json(buildStatus(getRepositories()));
}
