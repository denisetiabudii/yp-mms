/**
 * Peristiwa lingkungan demo (inisialisasi, aktivasi, masuk, keluar, ganti akun) untuk audit demo.
 * Tidak pernah memuat kata sandi atau rahasia. Reset sengaja TIDAK mencatat peristiwa: audit baru kosong.
 */

import { begin } from "@/domain/core";
import { nextId } from "@/domain/core";
import { getProfile } from "@/domain/policy";
import type { DemoDb } from "@/domain/types";

export const DEMO_OBJECT = "Mode Demo";

export function recordEnvEvent(
  db: DemoDb,
  actorId: string | null,
  entry: { action: string; objectType: string; objectLabel: string; summary: string },
): DemoDb {
  const work = begin(db);
  const profile = actorId ? getProfile(work.db, actorId) : undefined;

  work.db.audit.push({
    id: nextId(work.db, "aud"),
    at: work.now,
    actorId: profile?.id ?? "sistem",
    actorName: profile?.fullName ?? "Sistem",
    actorRole: profile?.role ?? null,
    action: entry.action,
    objectType: entry.objectType,
    objectId: null,
    objectLabel: entry.objectLabel,
    summary: entry.summary,
    changes: null,
    outcome: "berhasil",
  });

  return work.db;
}

export type LoginResult = { ok: true; userId: string } | { ok: false; error: string };

/** Cocokkan kredensial dengan direktori akun LOKAL pada data demo. Tidak ada panggilan jaringan. */
export function authenticateDemo(db: DemoDb, email: string, password: string): LoginResult {
  const wanted = email.trim().toLowerCase();
  const account = db.accounts.find((a) => a.email.toLowerCase() === wanted);
  const profile = account ? getProfile(db, account.userId) : undefined;

  // Pesan sama untuk email tidak dikenal dan kata sandi salah (tidak membocorkan keberadaan akun).
  if (!account || !profile || account.password !== password) return { ok: false, error: "Email atau kata sandi demo salah." };
  if (!profile.isActive) return { ok: false, error: "Akun demo ini dinonaktifkan." };

  return { ok: true, userId: profile.id };
}
