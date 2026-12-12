"use client";

import * as React from "react";

import { requestAdminApproval } from "@/domain/approvals";
import { getProfile } from "@/domain/policy";
import type { Actor, CommandResult, DemoDb, Profile } from "@/domain/types";
import { selectActiveDb, useDemoStore, demoStore } from "@/data/demo/store";

/** Data demo aktif (null bila mode OFF atau belum ada data). Referensi stabil sampai data berubah. */
export function useDemoDb(): DemoDb | null {
  return useDemoStore(selectActiveDb);
}

export function useDemoHydrated(): boolean {
  return useDemoStore((s) => s.hydrated);
}

export function useDemoMode(): "off" | "on" {
  return useDemoStore((s) => s.mode);
}

/** Pengguna demo yang sedang masuk (profil dan pelaku), atau null. */
export function useDemoSession(): { profile: Profile; actor: Actor } | null {
  const db = useDemoDb();
  const userId = useDemoStore((s) => s.session?.userId ?? null);

  return React.useMemo(() => {
    const profile = db && userId ? getProfile(db, userId) : undefined;

    return profile ? { profile, actor: { id: profile.id, role: profile.role } } : null;
  }, [db, userId]);
}

/** Jalankan perintah bisnis atas nama pengguna demo yang sedang masuk. Hasil seragam CommandResult. */
export function useDemoRun() {
  return React.useCallback(<T,>(command: (db: DemoDb, actor: Actor) => CommandResult<T>) => {
    const result = demoStore.getState().run(command);

    // Perubahan hak akses perlu persetujuan: ajukan permintaan yang tepat otomatis (seperti Produksi), lalu beri tahu pengguna.
    if (!result.ok && result.error.approval) {
      const { action, args } = result.error.approval;
      const asked = demoStore.getState().run((db, actor) => requestAdminApproval(db, actor, action, args, "Diajukan otomatis dari aplikasi."));

      if (asked.ok) return { ...result, error: { ...result.error, message: "Perubahan hak akses perlu persetujuan pihak berwenang. Permintaan sudah diajukan; setelah disetujui (lihat Persetujuan Administrasi), ulangi perubahan ini dalam 30 menit." } };
      if (asked.error.code === "duplicate") return { ...result, error: { ...result.error, message: "Perubahan ini sudah diajukan dan masih menunggu persetujuan pihak berwenang (lihat Persetujuan Administrasi)." } };
    }

    return result;
  }, []);
}
