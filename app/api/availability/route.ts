import { availability } from "@/lib/availability";
export const runtime = "nodejs";
export async function GET(request: Request) {
  try { return Response.json(await availability(new URL(request.url).searchParams), { headers: { "Cache-Control": "no-store" } }); }
  catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Invalid search" }, { status: 400 }); }
}
