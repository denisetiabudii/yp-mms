"use client";

import * as React from "react";

import { useDemoDb, useDemoSession } from "@/components/demo/use-demo";
import { useDemoAction } from "@/components/demo/use-demo-action";
import { setMyNotificationChannels, updateOwnName } from "@/domain/commands/admin";
import { NotificationChannelsForm } from "@/components/account/notification-channels-form";
import { ROLE_LABELS } from "@/lib/auth/roles";

const input = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20";

/**
 * Halaman Akun (demo): profil dan penugasan dibaca dari data demo; pengguna hanya dapat mengubah nama tampilannya.
 * Kata sandi demo bersifat publik dan tidak dapat diubah; tidak ada panggilan ke Supabase Auth.
 */
export default function DemoAccountPage() {
  const db = useDemoDb();
  const session = useDemoSession();
  const act = useDemoAction();
  const [name, setName] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");

  if (!db || !session) return null;

  const { profile } = session;
  const channels = db.notificationChannels?.[profile.id];
  const value = name ?? profile.fullName;
  const email = db.accounts.find((a) => a.userId === profile.id)?.email ?? "(tanpa akun masuk)";
  const assignments = db.assignments.filter((a) => a.userId === profile.id).map((a) => `${db.positions.find((p) => p.id === a.positionId)?.name ?? ""} — ${db.orgNodes.find((n) => n.id === a.orgNodeId)?.name ?? ""}`);

  function save(event: React.FormEvent) {
    event.preventDefault();

    const result = act((d, a) => updateOwnName(d, a, value), { success: "Nama tampilan berhasil diperbarui.", dedupeKey: `own-name:${value}` });

    if (!result.ok) {
      setError(result.error.message);
      return;
    }

    setError("");
    setName(null);
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Akun Saya</h1>
        <p className="text-sm text-muted-foreground">Akun demo lokal. Tidak terhubung ke Supabase.</p>
      </div>

      <dl className="space-y-3 rounded-xl border border-card-edge bg-card-body p-5 text-sm shadow-sm">
        <div className="flex justify-between gap-4"><dt className="text-slate-500">Email demo</dt><dd className="break-all font-mono text-xs">{email}</dd></div>
        <div className="flex justify-between gap-4"><dt className="text-slate-500">Peran</dt><dd>{ROLE_LABELS[profile.role]}</dd></div>
        <div className="flex justify-between gap-4"><dt className="text-slate-500">Status</dt><dd>{profile.isActive ? "Aktif" : "Nonaktif"}</dd></div>
        <div className="flex justify-between gap-4"><dt className="text-slate-500">Penugasan</dt><dd className="text-right">{assignments.length ? assignments.join("; ") : "Tidak ada penugasan"}</dd></div>
      </dl>

      <form onSubmit={save} className="space-y-3 rounded-xl border border-card-edge bg-card-body p-5 shadow-sm">
        <label htmlFor="demo-name" className="text-sm font-medium text-slate-700">Nama tampilan</label>
        <input id="demo-name" value={value} onChange={(e) => { setName(e.target.value); setError(""); }} className={input} />
        {error && <p role="alert" data-form-error className="text-xs text-red-600">{error}</p>}
        <button type="submit" disabled={name === null || name === profile.fullName} className="inline-flex h-9 items-center rounded-lg px-4 text-sm font-medium disabled:opacity-50 btn-primary">Simpan</button>
        <p className="text-xs text-slate-500">Kata sandi demo bersifat publik dan tetap; penggantian kata sandi hanya tersedia pada aplikasi sungguhan.</p>
      </form>

      {/* Saluran notifikasi (PRD §16), sama dengan Produksi; Mode Demo hanya menyimpan pilihan. */}
      <NotificationChannelsForm
        initial={{ email: channels?.email ?? true, whatsapp: channels?.whatsapp ? `0${channels.whatsapp.slice(2)}` : "", consent: !!channels?.consentAt }}
        configured={{ email: false, whatsapp: false }}
        note="Mode Demo tidak mengirim e-mail atau WhatsApp; pilihan hanya disimpan di data demo."
        onSave={async (values) => {
          const result = act((d, a) => setMyNotificationChannels(d, a, values), { success: "Saluran notifikasi berhasil disimpan.", dedupeKey: `channels:${profile.id}` });

          return result.ok ? { ok: true } : { ok: false, error: result.error.message };
        }}
      />
    </div>
  );
}
