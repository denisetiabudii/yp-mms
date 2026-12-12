"use client";

import { useRouter } from "next/navigation";

import { UnitTreeNavigator } from "@/components/users/unit-tree-navigator";
import type { OverviewInput } from "@/lib/users-overview";

/** Produksi: mengklik node membuka /users?unit=<id> (daftar hanya untuk node itu). */
export function UnitTreeLink({ input }: { input: OverviewInput }) {
  const router = useRouter();

  return <UnitTreeNavigator input={input} onSelect={(id) => router.push(`/users?unit=${encodeURIComponent(id)}`)} />;
}
