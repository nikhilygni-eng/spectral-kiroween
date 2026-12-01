// Spectral recognition server — passcode sessions for the PAID endpoint. Authored by Claude, not by Kiro.
//
// Model: one shared passcode (e.g. for judges / your class) set in the server env. A correct passcode
// buys a signed session (HMAC-SHA256, 12 h) delivered as an HttpOnly, SameSite=Strict cookie scoped
// to /api, or returned as a bearer token for CLI tools (benchmark runner). Nothing is stored server-side.
// Passcode comparison is constant-time on SHA-256 digests; login attempts are rate-limited by the caller.

import { createHmac, createHash, randomBytes, timingSafeEqual } from "node:crypto";

export interface AuthConfig { passcode: string; secret?: string; ttlS?: number; secureCookie?: boolean }

export class Sessions {
  private secret: Buffer;
  private digest: Buffer;
  readonly ttlS: number;
  constructor(private cfg: AuthConfig, private now: () => number = () => Date.now()) {
    if (!cfg.passcode || cfg.passcode.length < 8) throw new Error("SPECTRAL_ACCESS_PASSCODE must be at least 8 characters.");
    this.secret = cfg.secret ? Buffer.from(cfg.secret, "utf8") : randomBytes(32); // random => sessions end on restart
    this.digest = createHash("sha256").update(cfg.passcode, "utf8").digest();
    this.ttlS = cfg.ttlS ?? 12 * 3600;
  }
  checkPasscode(candidate: unknown): boolean {
    if (typeof candidate !== "string" || candidate.length > 256) return false;
    return timingSafeEqual(createHash("sha256").update(candidate, "utf8").digest(), this.digest);
  }
  issue(): { token: string; expiresAt: number } {
    const exp = Math.floor(this.now() / 1000) + this.ttlS;
    const payload = `v1.${exp}.${randomBytes(9).toString("base64url")}`;
    return { token: `${payload}.${this.sign(payload)}`, expiresAt: exp * 1000 };
  }
  verify(token: unknown): boolean {
    if (typeof token !== "string" || token.length > 200) return false;
    const i = token.lastIndexOf(".");
    if (i <= 0) return false;
    const payload = token.slice(0, i), sig = token.slice(i + 1);
    const want = this.sign(payload);
    if (sig.length !== want.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return false;
    const [ver, exp] = payload.split(".");
    return ver === "v1" && Number(exp) * 1000 > this.now();
  }
  cookie(token: string, secure: boolean): string {
    return `spectral_session=${token}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${this.ttlS}${secure ? "; Secure" : ""}`;
  }
  static clearCookie(secure: boolean): string {
    return `spectral_session=; Path=/api; HttpOnly; SameSite=Strict; Max-Age=0${secure ? "; Secure" : ""}`;
  }
  private sign(payload: string): string { return createHmac("sha256", this.secret).update(payload).digest("base64url"); }
}

export function tokenFrom(headers: Record<string, string | string[] | undefined>): string | undefined {
  const auth = String(headers.authorization ?? "");
  if (/^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, "").trim();
  const cookie = String(headers.cookie ?? "");
  const m = /(?:^|;\s*)spectral_session=([^;]+)/.exec(cookie);
  return m?.[1];
}
