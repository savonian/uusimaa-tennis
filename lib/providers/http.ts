import { ProviderError } from "./errors";

// Only adapters select origins. Redirects are rejected, including on public blob URLs.
export async function fetchText(url: string, init?: RequestInit): Promise<string> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(12000) });
  } catch { throw new ProviderError("network_error", "The booking service could not be reached"); }
  if (response.status === 429) throw new ProviderError("rate_limited", "The booking service asked us to wait");
  if (!response.ok) throw new ProviderError(response.status === 404 ? "response_changed" : "unavailable", `Booking service returned HTTP ${response.status}`);
  if (Number(response.headers.get("content-length")) > 4_000_000) {
    await response.body?.cancel();
    throw new ProviderError("response_changed", "Response exceeds size limit");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new ProviderError("parser_error", "Missing response body");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4_000_000) { await reader.cancel(); throw new ProviderError("response_changed", "Response exceeds size limit"); }
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString("utf8");
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    throw new ProviderError("network_error", "Booking service returned an incomplete response");
  }
}
export async function fetchJson(url: string, init?: RequestInit): Promise<unknown> {
  const body = await fetchText(url, init);
  try { return JSON.parse(body); }
  catch { throw new ProviderError("parser_error", "Booking service returned invalid JSON"); }
}
