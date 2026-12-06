import { describe, expect, it } from "vitest";

import { buildRequestContext, describeSource, parseBrowser, parseDevice, parseOs } from "@/lib/audit-context-core";

const UA = {
  chromeWin: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  edgeWin: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.51",
  firefoxMac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0",
  safariIphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  safariIpad: "Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  chromeAndroid: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  chromeAndroidTablet: "Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
  samsung: "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36",
};

describe("user agent parsing", () => {
  it.each([
    [UA.chromeWin, "desktop", "Windows", "Chrome 131"],
    [UA.edgeWin, "desktop", "Windows", "Edge 131"],
    [UA.firefoxMac, "desktop", "macOS", "Firefox 133"],
    [UA.safariIphone, "mobile", "iOS 17", "Safari 17"],
    [UA.safariIpad, "tablet", "iOS 17", "Safari 17"],
    [UA.chromeAndroid, "mobile", "Android 14", "Chrome 131"],
    [UA.chromeAndroidTablet, "tablet", "Android 13", "Chrome 130"],
    [UA.samsung, "mobile", "Android 14", "Samsung Internet 25"],
  ])("%s", (ua, device, os, browser) => {
    expect(parseDevice(ua)).toBe(device);
    expect(parseOs(ua)).toBe(os);
    expect(parseBrowser(ua)).toBe(browser);
  });

  it("reports 'unknown' for empty or unrecognised agents rather than guessing", () => {
    expect(parseDevice("")).toBe("unknown");
    expect(parseOs("curl/8.0")).toBe("unknown");
    expect(parseBrowser("curl/8.0")).toBe("unknown");
    expect(buildRequestContext(() => null, true)).toEqual({ device: "unknown", os: "unknown", browser: "unknown" });
  });

  it("uses the mobile client hint, decodes the city and rejects a malformed country", () => {
    const get = (h: Record<string, string>) => (name: string) => h[name] ?? null;

    expect(parseDevice("Mozilla/5.0 (X11; Linux x86_64) Chrome/131", "?1")).toBe("mobile");
    expect(buildRequestContext(get({ "user-agent": UA.chromeWin, "x-vercel-ip-country": "id", "x-vercel-ip-city": "Bandar%20Lampung" }), true)).toMatchObject({ country: "ID", city: "Bandar Lampung" });
    expect(buildRequestContext(get({ "user-agent": UA.chromeWin, "x-vercel-ip-country": "Indonesia" }), true).country).toBeUndefined();
  });
});

describe("audit display text", () => {
  it("describes known, partial and legacy records without inventing anything", () => {
    expect(describeSource({ v: 2, device: "desktop", os: "Windows", browser: "Chrome 131", location: { country: "ID", city: "Jakarta" } })).toMatch(/^Desktop · Windows · Chrome 131 · Jakarta, /);
    expect(describeSource({ v: 2, device: "mobile", os: "unknown", browser: "unknown", location: "unknown" })).toBe("Ponsel · Sistem tidak diketahui · Peramban tidak diketahui · Lokasi tidak diketahui");
    expect(describeSource({ agent: "node" })).toBe("");
    expect(describeSource(null)).toBe("");
  });
});

import { actorText, describeActor } from "@/lib/audit-actor";

describe("audit actor identity", () => {
  const base = { actor_id: "u1", actor_name: "Dimas Pratama", actor_email: "dimas@contoh.test", actor_role: "manager", initiator: "user" as const, target_user_id: null, object_label: "Maya Permata", object_type: "Rapat", entity_id: null };

  it("names the user and keeps the role as context only", () => {
    const view = describeActor(base);

    expect(view).toMatchObject({ name: "Dimas Pratama", email: "dimas@contoh.test", role: "Manager", initiator: "user", target: null });
    expect(actorText(view)).toBe("Dimas Pratama <dimas@contoh.test>");
  });

  it("two users with the same role are two different actors", () => {
    expect(describeActor({ ...base, actor_id: "u2", actor_name: "Rina Kusumawati", actor_email: "rina@contoh.test" }).name).not.toBe(describeActor(base).name);
  });

  it("separates the actor from the target account and marks system events", () => {
    expect(describeActor({ ...base, actor_role: "super_admin", object_type: "Pengguna", object_label: "Maya Permata", target_user_id: "u9" }).target).toBe("Maya Permata");
    expect(describeActor({ ...base, object_type: "Akun", target_user_id: "u1" }).target).toBeNull(); // own account: not a different target
    expect(describeActor({ ...base, actor_id: null, actor_name: "Sistem", initiator: null, actor_role: null }).initiator).toBe("system");
  });

  it("does not invent a role or email for rows recorded before they were captured", () => {
    const view = describeActor({ ...base, actor_email: null, actor_role: null });

    expect(view.role).toBeNull();
    expect(view.email).toBeNull();
  });
});
