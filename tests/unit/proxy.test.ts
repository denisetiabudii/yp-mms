import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { safeNextPath } from "@/lib/auth/redirect";

type Claims = { sub: string; iat: number } | null;

const state = {
  claims: null as Claims,
  profile: { data: null as unknown, error: null as null | { message: string } },
  signOutScopes: [] as string[],
  /** Jawaban database atas is_session_valid(). */
  session: { data: true as boolean, error: null as null | { message: string } },
  sessionChecks: 0,
  /** Jawaban my_password_set(): false = akun undangan yang belum membuat kata sandi. */
  passwordSet: true,
  /** Jawaban my_mfa_pending(): true = kata sandi benar tetapi kode 2 langkah belum dimasukkan. */
  mfaPending: false,
  profileLookups: 0,
};

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      getClaims: async () => ({ data: state.claims ? { claims: state.claims } : null }),
      signOut: async ({ scope }: { scope: string }) => {
        state.signOutScopes.push(scope);
        return { error: null };
      },
    },
    rpc: async (fn: string) => {
      if (fn === "my_password_set") return { data: state.passwordSet, error: null };
      if (fn === "my_mfa_pending") return { data: state.mfaPending, error: null };
      if (fn !== "is_session_valid") throw new Error(`unexpected rpc ${fn}`);
      state.sessionChecks += 1;
      return state.session;
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => {
            state.profileLookups += 1;
            return state.profile;
          },
        }),
      }),
    }),
  }),
}));

process.env.NEXT_PUBLIC_SUPABASE_URL = "http://localhost:54321";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-key";

const { updateSession } = await import("@/lib/supabase/proxy");

const req = (path: string) => new NextRequest(new URL(path, "http://localhost:3000"));
const NOW = Math.floor(Date.now() / 1000);

function signedIn(profile: unknown, iat = NOW) {
  state.claims = { sub: "user-1", iat };
  state.profile = { data: profile, error: null };
}

beforeEach(() => {
  state.claims = null;
  state.profile = { data: null, error: null };
  state.signOutScopes = [];
  state.profileLookups = 0;
  state.session = { data: true, error: null };
  state.sessionChecks = 0;
  state.passwordSet = true;
});

describe("proxy: protecting every page (default deny)", () => {
  it("sends anonymous visitors to /login and remembers where they wanted to go", async () => {
    const res = await updateSession(req("/meetings/abc?tab=notulen"));
    expect(res.status).toBe(307);
    const location = new URL(res.headers.get("location")!);
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("next")).toBe("/meetings/abc?tab=notulen");
  });

  it("lets anonymous visitors reach the public auth pages", async () => {
    for (const path of ["/login", "/forgot-password", "/auth/confirm"]) {
      const res = await updateSession(req(path));
      expect(res.status, path).toBe(200);
    }
  });

  it("does not treat look-alike paths as public", async () => {
    for (const path of ["/login-admin", "/forgot-password-x", "/authx/confirm"]) {
      const res = await updateSession(req(path));
      expect(res.status, path).toBe(307);
    }
  });

  it("redirects a signed-in visitor away from the login PAGE but lets a login form submission through (another tab signed in)", async () => {
    signedIn({ is_active: true, role: "manager" });

    const page = await updateSession(req("/login"));

    expect(page.status).toBe(307);
    expect(new URL(page.headers.get("location")!).pathname).toBe("/dashboard");

    const submit = await updateSession(new NextRequest(new URL("/login", "http://localhost:3000"), { method: "POST", headers: { "next-action": "abc" } }));

    expect(submit.status).toBe(200);
    expect(submit.headers.get("location")).toBeNull();
  });

  it("lets an active user through", async () => {
    signedIn({ is_active: true, session_revoked_at: null });
    const res = await updateSession(req("/dashboard"));
    expect(res.status).toBe(200);
    expect(state.signOutScopes).toEqual([]);
  });

  it("sends a signed-in user away from /login to the dashboard", async () => {
    signedIn({ is_active: true, session_revoked_at: null });
    const res = await updateSession(req("/login"));
    expect(new URL(res.headers.get("location")!).pathname).toBe("/dashboard");
  });
});

describe("proxy: account and session validity", () => {
  it("signs out a deactivated user on every device and explains why", async () => {
    signedIn({ is_active: false, session_revoked_at: null });
    const res = await updateSession(req("/dashboard"));
    expect(res.status).toBe(303);
    expect(new URL(res.headers.get("location")!).searchParams.get("reason")).toBe("inactive");
    expect(state.signOutScopes).toEqual(["global"]);
  });

  it("treats a missing profile like a deactivated account", async () => {
    signedIn(null);
    const res = await updateSession(req("/dashboard"));
    expect(new URL(res.headers.get("location")!).searchParams.get("reason")).toBe("inactive");
    expect(state.signOutScopes).toEqual(["global"]);
  });

  it("sends a session waiting for its second step to the code page instead of signing it out", async () => {
    signedIn({ is_active: true, role: "staff" });
    state.session = { data: false, error: null };
    state.mfaPending = true;
    state.signOutScopes = [];

    const res = await updateSession(req("/meetings?tab=baru"));
    const to = new URL(res.headers.get("location")!);

    expect([res.status, to.pathname, to.searchParams.get("next")]).toEqual([303, "/login/verifikasi", "/meetings?tab=baru"]);
    expect(state.signOutScopes).toEqual([]);
    state.mfaPending = false;
    state.session = { data: true, error: null };
  });

  it("ends a session the database no longer accepts, even though its token has not expired", async () => {
    signedIn({ is_active: true });
    state.session = { data: false, error: null };
    const res = await updateSession(req("/dashboard"));
    expect(res.status).toBe(303);
    expect(new URL(res.headers.get("location")!).searchParams.get("reason")).toBe("session-revoked");
    expect(state.signOutScopes).toEqual(["local"]);
  });

  it("lets an invited account set its password, and ends the link session when it goes anywhere else (no trap)", async () => {
    signedIn(null); // database menolak sesinya, profil pun tidak terbaca
    state.session = { data: false, error: null };
    state.passwordSet = false;

    expect((await updateSession(req("/reset-password?flow=invite"))).status).toBe(200);
    expect(state.signOutScopes).toEqual([]);

    const res = await updateSession(req("/dashboard"));
    expect(res.status).toBe(303);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/login");
    expect(new URL(res.headers.get("location")!).searchParams.get("reason")).toBe("password-pending");
    expect(state.signOutScopes).toEqual(["local"]);
  });

  it("asks the database on every protected request and lets a valid session through", async () => {
    signedIn({ is_active: true });
    expect((await updateSession(req("/dashboard"))).status).toBe(200);
    expect((await updateSession(req("/meetings"))).status).toBe(200);
    expect(state.sessionChecks).toBe(2);
  });

  it("fails closed when the session check itself fails", async () => {
    signedIn({ is_active: true });
    state.session = { data: false, error: { message: "timeout" } };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await updateSession(req("/dashboard"));
    spy.mockRestore();

    expect(new URL(res.headers.get("location")!).searchParams.get("reason")).toBe("service-error");
  });

  it("fails closed when the account status cannot be checked, after one retry", async () => {
    state.claims = { sub: "user-1", iat: NOW };
    state.profile = { data: null, error: { message: "timeout" } };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await updateSession(req("/dashboard"));
    spy.mockRestore();

    expect(new URL(res.headers.get("location")!).searchParams.get("reason")).toBe("service-error");
    expect(state.profileLookups).toBe(2);
  });
});

describe("safeNextPath (open-redirect guard)", () => {
  it.each([
    ["//evil.com", "/dashboard"],
    ["/\\evil.com", "/dashboard"],
    ["https://evil.com", "/dashboard"],
    ["javascript:alert(1)", "/dashboard"],
    ["/ok\u0000bad", "/dashboard"],
    ["/login", "/dashboard"],
    ["/auth/confirm?token=1", "/dashboard"],
    [undefined, "/dashboard"],
    [42, "/dashboard"],
  ])("rejects %j", (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });

  it("keeps a legitimate internal path with its query string", () => {
    expect(safeNextPath("/meetings/abc?tab=notulen")).toBe("/meetings/abc?tab=notulen");
  });
});
