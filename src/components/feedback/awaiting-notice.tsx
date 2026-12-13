import { Clock } from "lucide-react";

/** Spanduk "Menunggu persetujuan" di halaman pengaturan, seragam dengan kotak umpan balik. */
export function AwaitingNotice({ text }: { text: string }) {
  return (
    <div role="status" className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <Clock className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
      <p>
        <span className="block font-semibold">Menunggu persetujuan</span>
        {text}
      </p>
    </div>
  );
}
