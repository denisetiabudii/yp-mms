/**
 * Konteks permintaan untuk audit log (PRD 15.3): perangkat, sistem operasi, peramban, dan lokasi perkiraan. Murni dan
 * dapat diuji. Semua nilai diturunkan di SERVER dari permintaan peramban; tidak ada nilai kiriman klien yang dipercaya
 * dan tidak ada alamat IP, koordinat, atau header lain yang disimpan.
 */
import { createHmac } from "node:crypto";

export type DeviceCategory = "desktop" | "tablet" | "mobile" | "unknown";

export type RequestContext = {
  device: DeviceCategory;
  os: string;
  browser: string;
  /** ISO 3166-1 alfa-2 huruf besar; tanpa ini lokasi dianggap tidak diketahui. */
  country?: string;
  region?: string;
  city?: string;
};

const major = (version: string | undefined) => (version ?? "").split(".")[0];
const label = (name: string, version?: string) => (version ? `${name} ${version}` : name);

/** Peramban dan versi utamanya dari User-Agent. Urutan penting: Edge, Opera, dan Samsung juga memuat "Chrome". */
export function parseBrowser(ua: string): string {
  const rules: [RegExp, string][] = [
    [/\bEdg(?:e|A|iOS)?\/([\d.]+)/, "Edge"],
    [/\bOPR\/([\d.]+)/, "Opera"],
    [/\bSamsungBrowser\/([\d.]+)/, "Samsung Internet"],
    [/\bFxiOS\/([\d.]+)/, "Firefox"],
    [/\bFirefox\/([\d.]+)/, "Firefox"],
    [/\bCriOS\/([\d.]+)/, "Chrome"],
    [/\bChrome\/([\d.]+)/, "Chrome"],
    [/\bVersion\/([\d.]+).*\bSafari\//, "Safari"],
  ];

  for (const [re, name] of rules) {
    const m = ua.match(re);

    if (m) return label(name, major(m[1]));
  }

  return "unknown";
}

export function parseOs(ua: string): string {
  if (/\bWindows NT\b/.test(ua)) return "Windows";
  if (/\b(iPhone|iPad|iPod)\b/.test(ua)) return label("iOS", major(ua.match(/OS (\d+)[_\d]*/)?.[1]));
  if (/\bAndroid\b/.test(ua)) return label("Android", major(ua.match(/Android ([\d.]+)/)?.[1]));
  if (/\bCrOS\b/.test(ua)) return "ChromeOS";
  if (/\bMac OS X\b/.test(ua)) return "macOS";
  if (/\bLinux\b/.test(ua)) return "Linux";

  return "unknown";
}

export function parseDevice(ua: string, hintMobile?: string | null): DeviceCategory {
  if (!ua) return "unknown";
  if (/\biPad\b|\bTablet\b|\bKindle\b/.test(ua)) return "tablet";
  if (/\bAndroid\b/.test(ua) && !/\bMobile\b/.test(ua)) return "tablet";
  if (/\bMobi|\biPhone\b|\biPod\b/.test(ua) || hintMobile === "?1") return "mobile";
  if (/\b(Windows NT|Macintosh|X11|CrOS|Linux)\b/.test(ua)) return "desktop";

  return "unknown";
}

/**
 * Lengkapi nama sistem dengan petunjuk peramban bila dikirim: Windows 10/11 dan model ponsel Android. User-Agent saja sudah
 * disamarkan peramban (Android selalu "10; K"). iPhone tidak mengirim model, dan nama komputer tidak pernah tersedia.
 */
export function detailOs(os: string, platformVersion?: string | null, model?: string | null): string {
  const clean = (value: string | null | undefined) => (value ?? "").replace(/[^\w .()+-]/g, "").trim();
  const version = clean(platformVersion).split(".")[0];
  const device = clean(model).slice(0, 24);

  if (os === "Windows" && version) return Number(version) >= 13 ? "Windows 11" : "Windows 10";
  if (os.startsWith("Android")) return [version ? `Android ${version}` : os, device].filter(Boolean).join(" · ").slice(0, 40);

  return os;
}

/**
 * Susun konteks dari header permintaan. Header geolokasi hanya dipercaya bila `trustGeo` (platform hosting yang menimpa
 * header itu di tepi jaringan, mis. Vercel); di tempat lain klien dapat mengirimnya sendiri sehingga diabaikan.
 */
export function buildRequestContext(get: (name: string) => string | null, trustGeo: boolean): RequestContext {
  const ua = (get("user-agent") ?? "").slice(0, 400);
  const context: RequestContext = { device: parseDevice(ua, get("sec-ch-ua-mobile")), os: detailOs(parseOs(ua), get("sec-ch-ua-platform-version"), get("sec-ch-ua-model")), browser: parseBrowser(ua) };

  if (!trustGeo) return context;

  const country = (get("x-vercel-ip-country") ?? "").trim().toUpperCase();

  if (!/^[A-Z]{2}$/.test(country)) return context;

  // Vercel mengirim kota dengan pengodean URL.
  const decode = (value: string | null) => {
    try {
      return decodeURIComponent(value ?? "").trim().slice(0, 80) || undefined;
    } catch {
      return undefined;
    }
  };

  return { ...context, country, region: decode(get("x-vercel-ip-country-region")), city: decode(get("x-vercel-ip-city")) };
}

const base64Url = (value: string) => Buffer.from(value, "utf8").toString("base64url");

/** `<payload base64url>.<HMAC-SHA256 heksadesimal>` yang diverifikasi basis data (audit_request_context). */
export function signRequestContext(context: RequestContext, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): string {
  const payload = base64Url(JSON.stringify({ ...context, iat: nowSeconds }));

  return `${payload}.${createHmac("sha256", secret).update(payload).digest("hex")}`;
}

/** Teks perangkat dan lokasi untuk tampilan: "Desktop · Windows · Chrome 131 · Jakarta, Indonesia". Nilai lama ({agent}) tidak ditampilkan. */
export function describeSource(source: unknown): string {
  if (!source || typeof source !== "object") return "";

  const s = source as { v?: number; device?: string; os?: string; browser?: string; location?: unknown };

  if (s.v !== 2) return "";

  const device = { desktop: "Desktop", tablet: "Tablet", mobile: "Ponsel" }[s.device ?? ""] ?? "Perangkat tidak diketahui";
  const loc = s.location && typeof s.location === "object" ? (s.location as { country?: string; region?: string; city?: string }) : null;
  let place = "Lokasi tidak diketahui";

  if (loc?.country) {
    let country = loc.country;

    try {
      country = new Intl.DisplayNames(["id"], { type: "region" }).of(loc.country) ?? loc.country;
    } catch {
      /* kode negara dipakai apa adanya */
    }

    place = [loc.city, loc.region, country].filter(Boolean).join(", ");
  }

  return [device, s.os && s.os !== "unknown" ? s.os : "Sistem tidak diketahui", s.browser && s.browser !== "unknown" ? s.browser : "Peramban tidak diketahui", place].join(" · ");
}
