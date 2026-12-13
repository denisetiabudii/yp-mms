"use client";

import { useRouter } from "next/navigation";

import { UnitTreeNavigator } from "@/components/users/unit-tree-navigator";
import type { OverviewInput } from "@/lib/users-overview";

/** Produksi: mengklik node membuka /users?unit=<id> (daftar hanya untuk node itu). */
export function UnitTreeLink({ input, viewerScope }: { input: OverviewInput; viewerScope?: string | null }) {
  const router = useRouter();

  return <UnitTreeNavigator input={input} viewerScope={viewerScope} onSelect={(id) => router.push(`/users?unit=${encodeURIComponent(id)}`)} />;
}
