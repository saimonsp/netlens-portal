import { describe, expect, it } from "vitest";
import { htmlSeguro, json } from "../util";

describe("cabeçalhos de segurança", () => {
  it("JSON: nosniff, anti-clickjacking e no-store", () => {
    const r = json({ ok: true });
    expect(r.headers.get("x-frame-options")).toBe("DENY");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("cache-control")).toBe("no-store");
  });

  it("HTML: CSP restritiva, frame-ancestors none e referrer oculto", () => {
    const r = htmlSeguro("<h1>oi</h1>", 403);
    expect(r.status).toBe(403);
    expect(r.headers.get("content-type")).toContain("text/html");
    expect(r.headers.get("x-frame-options")).toBe("DENY");
    expect(r.headers.get("referrer-policy")).toBe("no-referrer");
    const csp = r.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("connect-src 'self'");
  });
});
