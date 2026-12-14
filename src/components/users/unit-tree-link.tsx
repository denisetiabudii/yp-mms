"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";

import type { OverviewInput } from "@/lib/users-overview";

// Pustaka diagram hanya dimuat saat pohonnya ditampilkan.
const UnitTreeNavigator = dynamic(() => import("@/components/users/unit-tree-navigator").then((m) => m.UnitTreeNavigator), { ssr: false, loading: () => <p role="status" className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Memuat pohon struktur…</p> });

/** Produksi: mengklik node membuka /users?unit=<id> (daftar hanya untuk node itu). */
export function UnitTreeLink({ input, viewerScope }: { input: OverviewInput; viewerScope?: string | null }) {
  const router = useRouter();

  return <UnitTreeNavigator input={input} viewerScope={viewerScope} onSelect={(id) => router.push(`/users?unit=${encodeURIComponent(id)}`)} />;
}
