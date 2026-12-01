import { handleTeamRequest } from "@/features/app-session/team-handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function GET(request: Request) { return handleTeamRequest("roster", request); }
