import { ChevronDown } from "lucide-react";

/** Bagian yang dapat diciutkan (<details> asli, tanpa JavaScript): judul, jumlah isi, dan keterangan. */
export function CollapsibleSection({ id, title, count, hint, open = false, children }: { id: string; title: string; count?: number; hint?: React.ReactNode; open?: boolean; children: React.ReactNode }) {
  return (
    <details id={id} open={open} className="group rounded-xl border border-slate-200 bg-white">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-xl border-l-4 border-l-(--identity) bg-slate-100 px-5 py-4 group-open:rounded-b-none hover:brightness-95 focus-visible:outline-2 focus-visible:outline-blue-500 [&::-webkit-details-marker]:hidden">
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 -rotate-90 text-slate-500 transition-transform group-open:rotate-0 motion-reduce:transition-none" />
        <h2 id={`${id}-title`} className="min-w-0 flex-1 text-lg font-semibold text-slate-800">{title}</h2>
        {count !== undefined && <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">{count}</span>}
      </summary>
      <div className="space-y-3 border-t border-slate-100 px-5 py-4">
        {hint && <p className="text-xs text-slate-600">{hint}</p>}
        {children}
      </div>
    </details>
  );
}
