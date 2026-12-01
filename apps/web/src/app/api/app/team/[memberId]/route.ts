import { handleTeamRequest } from "@/features/app-session/team-handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function PATCH(request: Request, context: { params: Promise<{ memberId: string }> }) {
  return handleTeamRequest("role", request, (await context.params).memberId);
}
