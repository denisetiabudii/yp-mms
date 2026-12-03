"use client";

import * as React from "react";

import { SecurityConsole } from "@/components/demo/security-console";

/** Simulasi Keamanan (Mode Demo): hanya Super Admin; semua data lokal, tanpa Supabase. */
export default function DemoSecurityPage() {
  return (
    <React.Suspense fallback={null}>
      <SecurityConsole />
    </React.Suspense>
  );
}
