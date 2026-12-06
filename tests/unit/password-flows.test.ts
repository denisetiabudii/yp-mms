import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

/**
 * Account creation (invitation) and forgotten-password recovery both end at the sign-in page, never in a signed-in dashboard.
 * The one-time link is verified by Supabase (verifyOtp) exactly as before; only what happens AFTER the password is saved changed.
 */
describe("password creation and reset return the user to sign-in", () => {
  const action = read("src/app/reset-password/actions.ts");
  const confirm = read("src/app/auth/confirm/route.ts");
  const login = read("src/app/login/page.tsx");

  it("never sends the user to the dashboard after saving the password", () => {
    expect(action).not.toMatch(/redirect\("\/dashboard"\)/);
    expect(action).toMatch(/redirect\(`\/login\?reason=\$\{invited \? "password-created" : "reset-success"\}`\)/);
  });

  it("ends the temporary link session first, in the database and at the sign-in service", () => {
    const end = action.indexOf('rpc("session_end_current")');
    const out = action.indexOf('auth.signOut({ scope: "local" })');
    const go = action.indexOf("redirect(`/login");

    expect(end).toBeGreaterThan(-1);
    expect(out).toBeGreaterThan(end);
    expect(go).toBeGreaterThan(out);
    expect(action.indexOf("updateUser({ password })")).toBeLessThan(end); // only after the password was really saved
  });

  it("distinguishes account creation from recovery by the link type, for the message and the audit event only", () => {
    expect(confirm).toContain("redirect(`/reset-password?flow=${type}`)");
    expect(action).toContain('formData.get("flow") === "invite"');
    expect(action).toContain('invited ? "Sandi diatur" : "Sandi direset"');
  });

  it("keeps the secure token handling: only invite and recovery links, verified by Supabase, otherwise the sign-in page", () => {
    expect(confirm).toContain('const ALLOWED_TYPES: EmailOtpType[] = ["invite", "recovery"]');
    expect(confirm).toContain("verifyOtp({ type, token_hash: tokenHash })");
    expect(confirm).toContain('redirect("/login?reason=link-invalid")');
  });

  it("the sign-in page explains clearly that the user can now sign in with the new password", () => {
    expect(login).toMatch(/"reset-success": \{\s*tone: "success",\s*text: "[^"]*Silakan masuk dengan kata sandi baru/);
    expect(login).toMatch(/"password-created": \{\s*tone: "success",\s*text: "[^"]*Silakan masuk dengan email dan kata sandi/);
  });

  it("an invited account that still has no password is sent to the creation flow, not into the app", () => {
    expect(read("src/app/(dashboard)/layout.tsx")).toContain('redirect("/reset-password?flow=invite")');
  });

  it("security events are written by the database from the authenticated session, never from client-supplied identity", () => {
    const events = read("src/lib/auth/security-events.ts");

    expect(events).toContain('rpc("audit_security_event"');
    expect(events).not.toMatch(/actor|role|email/i);
  });
});
