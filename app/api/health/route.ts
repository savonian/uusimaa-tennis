import { healthSnapshot } from "@/lib/health";
export function GET() {
  if (process.env.NODE_ENV === "production") return new Response(null, { status: 404 });
  return Response.json({ scope: "current server process", venues: healthSnapshot(), updatedAt: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
}
