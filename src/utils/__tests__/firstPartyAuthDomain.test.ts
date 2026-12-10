import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { FIRST_PARTY_AUTH_HOSTS, resolveAuthDomain } from "../../lib/firebase";
import { proxyToFirebaseHosting } from "../../../functions/_firebaseProxy";

const ROOT = resolve(__dirname, "../../..");
const readRepoFile = (relPath: string) => readFileSync(resolve(ROOT, relPath), "utf8");

describe("First-Party Auth Domain (ngwesaryin.cc.cd) & /__/auth Proxy", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("uses the first-party hostname on ngwesaryin domains and falls back on localhost/other hosts", () => {
    expect(FIRST_PARTY_AUTH_HOSTS.has("www.ngwesaryin.cc.cd")).toBe(true);
    expect(FIRST_PARTY_AUTH_HOSTS.has("dev.ngwesaryin.cc.cd")).toBe(true);
    expect(FIRST_PARTY_AUTH_HOSTS.has("ngwesaryin-dev.pages.dev")).toBe(true);
    expect(FIRST_PARTY_AUTH_HOSTS.has("ngwesaryin.cc.cd")).toBe(true);
    expect(FIRST_PARTY_AUTH_HOSTS.has("ngwesaryin.pages.dev")).toBe(true);

    expect(resolveAuthDomain("dev.ngwesaryin.cc.cd", "ngwesaryin.firebaseapp.com")).toBe("dev.ngwesaryin.cc.cd");
    expect(resolveAuthDomain("ngwesaryin-dev.pages.dev", "ngwesaryin.firebaseapp.com")).toBe("ngwesaryin-dev.pages.dev");
    expect(resolveAuthDomain("www.ngwesaryin.cc.cd", "ngwesaryin.firebaseapp.com")).toBe("www.ngwesaryin.cc.cd");
    expect(resolveAuthDomain("NGWESARYIN.CC.CD", "ngwesaryin.firebaseapp.com")).toBe("ngwesaryin.cc.cd");
    expect(resolveAuthDomain("ngwesaryin.pages.dev", "ngwesaryin.firebaseapp.com")).toBe("ngwesaryin.pages.dev");
    expect(resolveAuthDomain("localhost", "ngwesaryin.firebaseapp.com")).toBe("ngwesaryin.firebaseapp.com");
    expect(resolveAuthDomain("127.0.0.1", "ngwesaryin.firebaseapp.com")).toBe("ngwesaryin.firebaseapp.com");
    expect(resolveAuthDomain(undefined, "ngwesaryin.firebaseapp.com")).toBe("ngwesaryin.firebaseapp.com");
  });

  it("proxies /__/auth/* to ngwesaryin.firebaseapp.com with SAMEORIGIN framing and rewritten redirects", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("ok", {
        status: 302,
        headers: {
          location: "https://ngwesaryin.firebaseapp.com/__/auth/handler?done=1",
          "x-frame-options": "DENY",
        },
      }),
    );

    const req = new Request("https://www.ngwesaryin.cc.cd/__/auth/handler?apiKey=abc", {
      method: "GET",
      headers: {
        host: "www.ngwesaryin.cc.cd",
        "accept-language": "my,en",
      },
    });
    const res = await proxyToFirebaseHosting(req);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [targetUrl, init] = fetchSpy.mock.calls[0];
    expect(targetUrl).toBe("https://ngwesaryin.firebaseapp.com/__/auth/handler?apiKey=abc");
    expect((init?.headers as Headers).get("host")).toBeNull();
    expect((init?.headers as Headers).get("accept-language")).toBe("my,en");
    expect(res.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(res.headers.get("location")).toBe("https://www.ngwesaryin.cc.cd/__/auth/handler?done=1");
  });

  it("bypasses Service Worker cache for /__/ paths and allows SAMEORIGIN framing in _headers", () => {
    const swSrc = readRepoFile("public/sw.js");
    const headersSrc = readRepoFile("public/_headers");
    const firebaseSrc = readRepoFile("src/lib/firebase.ts");

    expect(swSrc).toContain("url.pathname.startsWith(\x27/__/\x27)");
    expect(headersSrc).toContain("/__/auth/*");
    expect(headersSrc).toContain("X-Frame-Options: SAMEORIGIN");
    expect(firebaseSrc).toContain("authDomain: resolveAuthDomain()");
  });
});
