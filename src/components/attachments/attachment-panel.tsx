"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Download, Eye, FileText, Paperclip, Trash2, Upload, X } from "lucide-react";

import { attachmentUrlAction, registerAttachmentAction, removeAttachmentAction } from "@/app/(dashboard)/attachments/actions";
import { extensionOf, formatSize, isInlineViewable, storagePath, validateFile, type AttachmentItem, type AttachmentKind, type AttachmentLimits, QUARANTINE_BUCKET } from "@/lib/attachments/model";
import { useConfirmDialog } from "@/components/feedback/confirm-dialog";
import { createBrowserSupabase } from "@/lib/supabase/client";

const small = "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium";
/** Waktu unggah (WIB) untuk daftar lampiran, juga di cetakan: pembaca tidak perlu membuka aplikasi untuk mengetahuinya. */
const whenUploaded = (iso: string) => new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date(iso)) + " WIB";
const IMAGE = ["png", "jpg", "jpeg", "webp", "gif"];

/**
 * Lampiran notulen atau bukti tugas. Daftar berasal dari server (hanya yang berhak melihat yang mendapat baris). Berkas yang dipilih
 * diperiksa dulu oleh pemilihnya (pratinjau) sebelum diunggah; berkas yang sudah terlampir dapat dilihat lagi (gambar dan PDF) atau
 * diunduh lewat URL bertanda tangan berumur 60 detik. Unggahan masuk karantina dan diperiksa isinya oleh server. Tombol tidak dicetak.
 */
export function AttachmentPanel({ kind, targetId, title, items, canAdd, limits }: { kind: AttachmentKind; targetId: string; title: string; items: AttachmentItem[]; canAdd: boolean; limits: AttachmentLimits }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const [chosen, setChosen] = React.useState<File | null>(null);
  const [viewing, setViewing] = React.useState<{ name: string; url: string } | null>(null);
  const input = React.useRef<HTMLInputElement>(null);

  // Alamat sementara berkas pilihan (hanya di peramban pemilihnya) untuk pratinjau; dilepas bila berganti atau ditutup.
  const localUrl = React.useMemo(() => (chosen ? URL.createObjectURL(chosen) : null), [chosen]);

  React.useEffect(() => () => { if (localUrl) URL.revokeObjectURL(localUrl); }, [localUrl]);

  function choose(file: File | undefined) {
    setMessage(null);

    if (!file) return setChosen(null);

    const problem = validateFile(file.name, file.size, limits);

    if (problem) {
      if (input.current) input.current.value = "";
      setChosen(null);

      return setMessage({ tone: "error", text: problem });
    }

    setChosen(file);
  }

  function cancelChoice() {
    setChosen(null);
    if (input.current) input.current.value = "";
  }

  async function upload(file: File) {
    setMessage(null);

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
    if (!registered.ok) return setMessage({ tone: "error", text: registered.error });

    cancelChoice();
    setMessage({ tone: "ok", text: "Berkas ditambahkan. Anda dapat memeriksanya lagi dengan tombol Lihat." });
    router.refresh();
  }

  async function open(item: AttachmentItem, inline: boolean) {
    setMessage(null);

    if (busy) return;
    setBusy(true);

    const r = await attachmentUrlAction(item.id, inline);

    setBusy(false);
    if (!r.ok) return setMessage({ tone: "error", text: r.error });

    if (!inline) return void window.location.assign(r.url);
    // Gambar tampil di jendela pratinjau; PDF dibuka di tab baru (penampil PDF peramban).
    if (IMAGE.includes(extensionOf(item.fileName))) setViewing({ name: item.fileName, url: r.url });
    else window.open(r.url, "_blank", "noopener,noreferrer");
  }

  const confirm = useConfirmDialog();

  async function remove(item: AttachmentItem) {
    setMessage(null);

    if (busy) return;
    setBusy(true);

    const r = await removeAttachmentAction(item.id);

    setBusy(false);
    if (!r.ok) return setMessage({ tone: "error", text: r.error });
    router.refresh();
  }

  const chosenIsImage = !!chosen && IMAGE.includes(extensionOf(chosen.name));
  const chosenViewable = !!chosen && isInlineViewable(chosen.name);

  return (
    <>
    {confirm.dialog}
    <section aria-label={title} className={`rounded-xl border border-slate-200 bg-white p-5 ${items.length === 0 ? "print:hidden" : ""}`}>
      <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-slate-800"><Paperclip className="size-4" aria-hidden />{title} ({items.length})</h2>

      {items.length === 0 ? (
        <p className="text-sm text-slate-500">Belum ada berkas.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {items.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span className="flex min-w-0 items-center gap-2"><FileText className="size-4 shrink-0 text-slate-400" aria-hidden /><span className="truncate font-medium text-slate-800">{a.fileName}</span><span className="text-xs text-slate-500">{formatSize(a.sizeBytes)} · {a.uploadedBy} · {whenUploaded(a.createdAt)}</span></span>
              <span className="flex gap-2 print:hidden">
                {isInlineViewable(a.fileName) && <button type="button" className={`${small} btn-info`} disabled={busy} onClick={() => void open(a, true)} aria-label={`Lihat ${a.fileName}`}><Eye className="size-3.5" aria-hidden />Lihat</button>}
                <button type="button" className={`${small} btn-export`} disabled={busy} onClick={() => void open(a, false)} aria-label={`Unduh ${a.fileName}`}><Download className="size-3.5" aria-hidden />Unduh</button>
                {a.canRemove && <button type="button" className={`${small} btn-danger`} disabled={busy} onClick={() => confirm.ask({ title: "Hapus lampiran?", itemLabel: a.fileName, warning: "Berkas tidak lagi tampil di daftar. Penghapusan tercatat di Audit Log.", confirmLabel: "Ya, hapus", execute: () => remove(a) })} aria-label={`Hapus ${a.fileName}`}><Trash2 className="size-3.5" aria-hidden />Hapus</button>}
              </span>
            </li>
          ))}
        </ul>
      )}

      {canAdd && (
        <div className="mt-4 space-y-2 print:hidden">
          {/* Kotak pemilih bawaan peramban ("Telusuri… / Tidak ada berkas yang dipilih") disembunyikan; satu tombol saja yang membukanya. */}
          <input id={`attach-${targetId}`} ref={input} type="file" tabIndex={-1} aria-hidden disabled={busy} accept={limits.allowed.map((e) => `.${e}`).join(",")} onChange={(e) => choose(e.target.files?.[0])} className="sr-only" />
          <button type="button" disabled={busy} className="inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-xs font-medium btn-primary disabled:opacity-60" onClick={() => input.current?.click()}>
            <Upload className="size-3.5" aria-hidden />Pilih berkas
          </button>
          <p className="text-xs text-slate-500">Maks. {limits.maxMb} MB. Jenis: {limits.allowed.join(", ")}.</p>

          {chosen && (
            <div role="group" aria-label="Periksa berkas sebelum diunggah" className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
              <p className="text-xs font-semibold text-amber-900">Periksa dulu: apakah ini berkas yang benar? Berkas belum diunggah.</p>
              <div className="flex flex-wrap items-center gap-3">
                {chosenIsImage && localUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- alamat blob lokal milik pemilih berkas, bukan gambar dari server
                  <img src={localUrl} alt={`Pratinjau ${chosen.name}`} className="max-h-40 max-w-56 rounded border border-slate-200 bg-white object-contain" />
                ) : (
                  <span className="flex size-16 items-center justify-center rounded border border-slate-200 bg-white text-xs font-semibold uppercase text-slate-500">{extensionOf(chosen.name) || "?"}</span>
                )}
                <div className="min-w-0 text-sm text-slate-800">
                  <p className="break-words font-medium">{chosen.name}</p>
                  <p className="text-xs text-slate-600">{formatSize(chosen.size)}</p>
                  {chosenViewable && !chosenIsImage && localUrl && <a href={localUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-blue-700 underline">Buka untuk memeriksa isinya</a>}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium btn-primary disabled:opacity-60" onClick={() => void upload(chosen)}><Upload className="size-3.5" aria-hidden />Unggah berkas ini</button>
                <button type="button" disabled={busy} className={`${small} btn-neutral`} onClick={cancelChoice}><X className="size-3.5" aria-hidden />Pilih ulang</button>
              </div>
            </div>
          )}
          {busy && <p role="status" className="text-xs text-slate-500">Memproses berkas… mohon tunggu</p>}
        </div>
      )}
      {message && <p role={message.tone === "error" ? "alert" : "status"} data-form-error={message.tone === "error" || undefined} className={`mt-2 text-xs ${message.tone === "error" ? "text-red-700" : "text-emerald-700"}`}>{message.text}</p>}

      {viewing && (
        <div role="dialog" aria-modal="true" aria-label={`Pratinjau ${viewing.name}`} className="fixed inset-0 z-[240] flex flex-col items-center justify-center gap-3 bg-slate-900/70 p-4 print:hidden" onClick={() => setViewing(null)}>
          <div className="flex w-full max-w-4xl items-center justify-between gap-3 text-white">
            <p className="min-w-0 truncate text-sm font-medium">{viewing.name}</p>
            <button type="button" autoFocus className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white px-3 text-xs font-medium text-slate-800" onClick={() => setViewing(null)}><X className="size-4" aria-hidden />Tutup</button>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- URL bertanda tangan berumur pendek, tidak cocok untuk pengoptimal gambar */}
          <img src={viewing.url} alt={viewing.name} className="max-h-[80vh] max-w-full rounded bg-white object-contain" onClick={(event) => event.stopPropagation()} />
        </div>
      )}
    </section>
    </>
  );
}
