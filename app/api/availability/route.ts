import { availability, parseSearch } from "@/lib/availability";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function GET(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  const params = new URL(request.url).searchParams;
  try {
    if (request.url.length > 2048) throw new Error("Search URL is too long");
    parseSearch(params);
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Invalid search" }, { status: 400, headers }); }
  try { return Response.json(await availability(params), { headers }); }
  catch {
    console.error(JSON.stringify({ event: "availability_request_failed" }));
    return Response.json({ error: "Availability could not be checked. Please try again." }, { status: 500, headers });
  }
}
