"use client";

import type { ReactNode } from "react";
import Link from "@/components/plain-link";
import { Lock } from "lucide-react";

import { ADMIN_HOME_ROUTE } from "@/domain/capabilities";

import { useDemoDb, useDemoSession } from "@/components/demo/use-demo";
import type { Actor, DemoDb } from "@/domain/types";

/**
 * Pembatas rute fitur untuk Mode Demo: bila pengguna tidak berwenang atas fitur sama sekali (turunan policy.ts),
 * halaman tidak ditampilkan dan hanya muncul pesan umum "tidak tersedia" (tanpa membocorkan isi). Ini petunjuk UI;
 * perintah domain tetap menolak pelaku tak berwenang.
 */
export function DemoFeatureGuard({ allow, children }: { allow: (db: DemoDb, actor: Actor) => boolean; children: ReactNode }) {
  const db = useDemoDb();
  const session = useDemoSession();

  if (!db || !session) return null;

  if (!allow(db, session.actor)) {
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-600">
          <Lock className="size-7" />
        </div>
        <h1 className="text-xl font-bold text-slate-800">Halaman tidak tersedia</h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">Halaman ini tidak tersedia untuk akun Anda.</p>
        <Link href="/demo/dashboard" className="mt-6 inline-flex h-10 items-center rounded-lg px-5 text-sm font-medium btn-neutral">
          Ke Dasbor
        </Link>
      </div>
    );
  }

  return <>{children}</>;
}

/**
 * Halaman alur kerja untuk akun tanpa alur kerja (Super Admin tanpa keterlibatan): pesan umum tanpa isi, dengan tautan ke
 * fungsi administrasi. Penegakan sebenarnya tetap di kebijakan/perintah domain; ini hanya mencegah halaman kosong yang menyesatkan.
 */
export function WorkflowUnavailable() {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-600">
        <Lock className="size-7" />
      </div>
      <h1 className="text-xl font-bold text-slate-800">Halaman tidak tersedia</h1>
      <p className="mt-2 text-sm leading-6 text-slate-500">Akun Anda berfokus pada administrasi (organisasi, pengguna, dan log aktivitas). Alur kerja rapat tidak termasuk tanggung jawab akun ini.</p>
      <Link href={`/demo${ADMIN_HOME_ROUTE}`} className="mt-6 inline-flex h-10 items-center rounded-lg px-5 text-sm font-medium btn-neutral">
        Ke Administrasi
      </Link>
    </div>
  );
}
