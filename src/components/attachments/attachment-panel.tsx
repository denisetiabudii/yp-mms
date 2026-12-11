"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Download, FileText, Paperclip, Trash2 } from "lucide-react";

import { attachmentUrlAction, registerAttachmentAction, removeAttachmentAction } from "@/app/(dashboard)/attachments/actions";
import { formatSize, storagePath, validateFile, type AttachmentItem, type AttachmentKind, type AttachmentLimits, QUARANTINE_BUCKET } from "@/lib/attachments/model";
import { createBrowserSupabase } from "@/lib/supabase/client";

const small = "inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60";

/**
 * Lampiran notulen atau bukti tugas. Daftar berasal dari server (hanya yang berhak melihat yang mendapat baris). Unggahan memakai
 * sesi pengguna langsung ke bucket privat; unduhan lewat URL bertanda tangan berumur 60 detik. Tombol tidak dicetak, daftar nama ikut tercetak.
 */
export function AttachmentPanel({ kind, targetId, title, items, canAdd, limits }: { kind: AttachmentKind; targetId: string; title: string; items: AttachmentItem[]; canAdd: boolean; limits: AttachmentLimits }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const input = React.useRef<HTMLInputElement>(null);

  async function upload(file: File) {
    setMessage(null);

    const problem = validateFile(file.name, file.size, limits);

    if (problem) return setMessage({ tone: "error", text: problem });

    const supabase = createBrowserSupabase();

    if (!supabase) return setMessage({ tone: "error", text: "Penyimpanan belum dikonfigurasi." });

    setBusy(true);

    const path = storagePath(kind, targetId, file.name, crypto.randomUUID());
    // Unggah ke karantina; server memeriksa isinya sebelum berkas masuk penyimpanan utama. Bucket karantina belum ada (migrasi
    // belum diterapkan): unggah ke bucket utama seperti sebelumnya, tetap diperiksa server.
    const options = { contentType: file.type || "application/octet-stream", upsert: false };
    let stored = await supabase.storage.from(QUARANTINE_BUCKET).upload(path, file, options);

    if (stored.error && /bucket not found/i.test(stored.error.message)) stored = await supabase.storage.from("attachments").upload(path, file, options);

    if (stored.error) {
      setBusy(false);

      return setMessage({ tone: "error", text: "Berkas belum dapat diunggah. Anda mungkin tidak berwenang atau koneksi terputus." });
    }

    const registered = await registerAttachmentAction(path, file.name, file.type, file.size);

    setBusy(false);
    if (input.current) input.current.value = "";

    if (!registered.ok) return setMessage({ tone: "error", text: registered.error });

    setMessage({ tone: "ok", text: "Berkas ditambahkan." });
    router.refresh();
  }

  async function open(item: AttachmentItem) {
    setMessage(null);

    if (busy) return;
    setBusy(true);

    const r = await attachmentUrlAction(item.id);

    setBusy(false);
    if (!r.ok) return setMessage({ tone: "error", text: r.error });
    window.location.assign(r.url);
  }

  async function remove(item: AttachmentItem) {
    setMessage(null);

    if (busy) return;
    setBusy(true);

    const r = await removeAttachmentAction(item.id);

    setBusy(false);
    if (!r.ok) return setMessage({ tone: "error", text: r.error });
    router.refresh();
  }

  return (
    <section aria-label={title} className="rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-slate-800"><Paperclip className="size-4" aria-hidden />{title} ({items.length})</h2>

      {items.length === 0 ? (
        <p className="text-sm text-slate-500">Belum ada berkas.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {items.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span className="flex min-w-0 items-center gap-2"><FileText className="size-4 shrink-0 text-slate-400" aria-hidden /><span className="truncate font-medium text-slate-800">{a.fileName}</span><span className="text-xs text-slate-500">{formatSize(a.sizeBytes)} · {a.uploadedBy}</span></span>
              <span className="flex gap-2 print:hidden">
                <button type="button" className={small} disabled={busy} onClick={() => void open(a)} aria-label={`Unduh ${a.fileName}`}><Download className="size-3.5" aria-hidden />Unduh</button>
                {a.canRemove && <button type="button" className={small} disabled={busy} onClick={() => void remove(a)} aria-label={`Hapus ${a.fileName}`}><Trash2 className="size-3.5" aria-hidden />Hapus</button>}
              </span>
            </li>
          ))}
        </ul>
      )}

      {canAdd && (
        <div className="mt-4 space-y-2 print:hidden">
          <label htmlFor={`attach-${targetId}`} className="text-xs font-medium text-slate-600">Tambah berkas (maks. {limits.maxMb} MB; {limits.allowed.join(", ")})</label>
          <input id={`attach-${targetId}`} ref={input} type="file" disabled={busy} accept={limits.allowed.map((e) => `.${e}`).join(",")} onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} className="block w-full text-xs file:mr-3 file:rounded-lg file:border file:border-slate-200 file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-medium" />
          {busy && <p role="status" className="text-xs text-slate-500">Memproses berkas… mohon tunggu</p>}
        </div>
      )}
      {message && <p role={message.tone === "error" ? "alert" : "status"} className={`mt-2 text-xs ${message.tone === "error" ? "text-red-700" : "text-emerald-700"}`}>{message.text}</p>}
    </section>
  );
}
