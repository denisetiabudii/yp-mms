"use client";

import { WhatsAppLogo } from "@/components/ui/third-party-logos";
import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";

import { notificationChannelsSchema, type NotificationChannels } from "@/lib/notification-channels";

type SaveResult = { ok: true } | { ok: false; error: string };

/**
 * Saluran notifikasi (PRD §16): salinan notifikasi lewat e-mail dan/atau WhatsApp. Notifikasi dalam aplikasi selalu aktif.
 * Pengguna memilih sendiri; WhatsApp hanya dikirim bila pengguna mengisi nomor DAN menyetujui. Dipakai Produksi dan Demo.
 */
export function NotificationChannelsForm({ initial, configured, note, onSave }: {
  initial: NotificationChannels;
  /** Layanan pengirim yang terpasang di server (bila tidak, pilihan tetap tersimpan tetapi belum ada yang dikirim). */
  configured: { email: boolean; whatsapp: boolean };
  note?: string;
  onSave: (values: NotificationChannels) => Promise<SaveResult>;
}) {
  const [message, setMessage] = React.useState<{ ok: boolean; text: string } | null>(null);
  const form = useForm<NotificationChannels>({ resolver: zodResolver(notificationChannelsSchema), defaultValues: initial });
  const { errors, isSubmitting } = form.formState;

  return (
    <section aria-labelledby="channels-title" className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
      <div>
        <h2 id="channels-title" className="text-base font-semibold">Saluran notifikasi</h2>
        <p className="text-sm text-slate-600">
          Notifikasi di aplikasi selalu aktif. Anda juga dapat menerima salinannya lewat e-mail dan WhatsApp. Untuk rapat Rahasia, pesan di luar
          aplikasi tidak memuat judul atau isi.
        </p>
        {note && <p className="mt-1 text-xs text-slate-600">{note}</p>}
      </div>

      <form
        className="space-y-4"
        noValidate
        onSubmit={form.handleSubmit(async (values) => {
          const result = await onSave(values);

          setMessage(result.ok ? { ok: true, text: "Saluran notifikasi disimpan." } : { ok: false, text: result.error });
        })}
      >
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 size-4" {...form.register("email")} />
          <span>
            Kirim salinan ke e-mail akun saya
            {!configured.email && <span className="block text-xs text-slate-600">Pengiriman e-mail belum diaktifkan di server ini; pilihan tetap tersimpan.</span>}
          </span>
        </label>

        <div className="space-y-1">
          <label htmlFor="channels-whatsapp" className="flex items-center gap-1.5 text-sm font-medium"><WhatsAppLogo />Nomor WhatsApp</label>
          <input
            id="channels-whatsapp"
            inputMode="tel"
            autoComplete="tel"
            placeholder="0812xxxxxxx"
            aria-invalid={!!errors.whatsapp}
            aria-describedby={errors.whatsapp ? "channels-whatsapp-error" : undefined}
            className="h-10 w-full max-w-xs rounded-lg border border-slate-200 bg-white px-3 text-sm"
            {...form.register("whatsapp")}
          />
          {errors.whatsapp && <p id="channels-whatsapp-error" role="alert" className="text-xs text-red-700">{errors.whatsapp.message}</p>}
        </div>

        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 size-4" {...form.register("consent")} />
          <span>
            Saya setuju menerima pemberitahuan rapat dan tugas lewat WhatsApp ke nomor di atas
            {!configured.whatsapp && <span className="block text-xs text-slate-600">Pengiriman WhatsApp belum diaktifkan di server ini; pilihan tetap tersimpan.</span>}
          </span>
        </label>

        <button type="submit" disabled={isSubmitting} className="inline-flex h-9 items-center rounded-lg px-4 text-sm font-medium btn-primary disabled:opacity-60">
          {isSubmitting ? "Menyimpan…" : "Simpan saluran"}
        </button>
        {message && <p role={message.ok ? "status" : "alert"} data-form-error={!message.ok || undefined} className={`text-sm ${message.ok ? "text-emerald-700" : "text-red-700"}`}>{message.text}</p>}
      </form>
    </section>
  );
}
