// Spectral recognition — browser-side provider that calls the Spectral recognition server.
// Authored by Claude. The browser never sees the vision API key.
import type { RecognitionProvider } from "./adapter.ts";

export function httpProvider(endpoint: string, id = "spectral-server", opts: { headers?: Record<string, string> } = {}): RecognitionProvider {
  return {
    id,
    async recognize(image, { signal }) {
      // a relative endpoint can't work from a file:// page (or a static preview with no server)
      if (typeof location !== "undefined" && location.protocol === "file:" && endpoint.startsWith("/"))
        throw new Error("The recognition server can't be reached from this preview (no server). Use a sample or enter the circuit by hand.");
      let res: Response;
      try {
        res = await fetch(endpoint, { method: "POST", body: image.bytes as BodyInit, headers: { ...opts.headers, "content-type": image.mime || "application/octet-stream" }, signal });
      } catch (e) {
        if (signal.aborted) throw e;
        throw new Error("The recognition server can't be reached. Check the connection, or use a sample / enter the circuit by hand.");
      }
      const text = await res.text();
      let body: any = null;
      try { body = JSON.parse(text); } catch { /* handled below */ }
      if (!res.ok) {
        const msg = body?.error?.message ?? `HTTP ${res.status}`;
        const wait = body?.error?.retryAfterS ? ` (wait ${body.error.retryAfterS} s)` : "";
        throw new Error(`${msg}${wait}`);
      }
      if (body === null) throw new Error("The recognition server sent a response that isn't JSON.");
      return body;
    },
  };
}
