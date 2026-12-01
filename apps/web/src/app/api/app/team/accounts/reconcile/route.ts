import { handleTeamRequest } from "@/features/app-session/team-handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function POST(request: Request) { return handleTeamRequest("reconcile", request); }
