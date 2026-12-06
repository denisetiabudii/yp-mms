import { describe, expect, it } from "vitest";

import { routeAccess } from "@/lib/auth/route-access";
import { evaluateHealth, type DbReport, type EnvReport } from "@/lib/system-health";

const env: EnvReport = { url: true, publishableKey: true, secretKey: true, signingKeyReadable: true, onVercel: true, demoEnabled: false };
const NOW = Date.parse("2026-12-06T10:00:00Z");
const db = (over: Partial<NonNullable<DbReport>> = {}): DbReport => ({
  cron: { installed: true, job_active: true, last_run: "2026-12-06T09:59:00Z", last_status: "succeeded", runs_24h: 1400, failed_24h: 0 },
  rls: { tables: 40, without_rls: [] }, realtime: ["account_notices", "notifications", "temp_access"], storage: { attachments_bucket: true, attachments_private: true },
  search: { meetings: 27, indexed: 27 }, scheduled_notifications_24h: 3, ...over,
});
const status = (checks: ReturnType<typeof evaluateHealth>, id: string) => checks.find((c) => c.id === id)?.status;

describe("system health evaluation", () => {
  it("is all green for a healthy system and never exposes a secret value", () => {
    const checks = evaluateHealth(env, db(), NOW);

    expect(checks.every((c) => c.status === "ok")).toBe(true);
    expect(JSON.stringify(checks)).not.toMatch(/sb_secret|eyJ|password/i);
  });

  it("flags each missing piece with a specific status", () => {
    expect(status(evaluateHealth({ ...env, secretKey: false }, db(), NOW), "env-secret")).toBe("fail");
    expect(status(evaluateHealth({ ...env, signingKeyReadable: false }, db(), NOW), "env-signing")).toBe("warn");
    expect(status(evaluateHealth({ ...env, onVercel: false }, db(), NOW), "env-geo")).toBe("warn");
    expect(status(evaluateHealth({ ...env, demoEnabled: true }, db(), NOW), "env-demo")).toBe("warn");
    expect(status(evaluateHealth(env, db({ cron: { installed: false } }), NOW), "cron")).toBe("fail");
    expect(status(evaluateHealth(env, db({ cron: { installed: true, job_active: false } }), NOW), "cron")).toBe("fail");
    expect(status(evaluateHealth(env, db({ cron: { installed: true, job_active: true, last_run: "2026-12-06T09:00:00Z", last_status: "succeeded", failed_24h: 0, runs_24h: 10 } }), NOW), "cron"), "stale scheduler").toBe("warn");
    expect(status(evaluateHealth(env, db({ rls: { tables: 40, without_rls: ["x"] } }), NOW), "rls")).toBe("fail");
    expect(status(evaluateHealth(env, db({ realtime: ["notifications"] }), NOW), "realtime")).toBe("fail");
    expect(status(evaluateHealth(env, db({ storage: { attachments_bucket: true, attachments_private: false } }), NOW), "storage")).toBe("fail");
    expect(status(evaluateHealth(env, db({ search: { meetings: 28, indexed: 27 } }), NOW), "search")).toBe("fail");
    expect(status(evaluateHealth(env, null, NOW), "db")).toBe("fail");
  });

  it("the health and role pages are administrative: only the Super Admin passes the route map", () => {
    for (const path of ["/organization/health", "/users/roles"]) {
      expect(routeAccess(path, "super_admin"), path).toBe("allow");
      for (const role of ["ceo", "direktur_unit", "manager", "kepala_divisi", "notulis", "staff", "pimpinan_rapat"] as const) expect(routeAccess(path, role), `${path} ${role}`).toBe("forbidden");
    }
  });
});
