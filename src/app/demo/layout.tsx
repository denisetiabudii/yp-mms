import type { ReactNode } from "react";
import { notFound } from "next/navigation";

import { DEMO_MODE_ENABLED } from "@/lib/demo/config";

/**
 * Pohon rute Mode Demo (lokal, tanpa Supabase, tanpa data server).
 *
 * Bila demo tidak diaktifkan lewat NEXT_PUBLIC_DEMO_MODE_ENABLED=true, seluruh /demo menjawab 404
 * (dan proxy tidak memberi pengecualian). Layout ini sengaja tidak memakai sesi, cookie, atau Supabase.
 */
export default function DemoLayout({ children }: { children: ReactNode }) {
  if (!DEMO_MODE_ENABLED) notFound();

  return <>{children}</>;
}
