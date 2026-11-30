import { NextResponse, type NextRequest } from "next/server";

import { DEMO_MODE_ENABLED, isDemoPath } from "@/lib/demo/config";
import { updateSession } from "@/lib/supabase/proxy";

// Next.js 16: file ini bernama proxy.ts (dulu middleware.ts).
export async function proxy(request: NextRequest) {
  /*
    Mode Demo (lokal, tanpa Supabase). SATU-SATUNYA pengecualian terhadap default-deny, dan hanya bila:
      1. demo diaktifkan lewat NEXT_PUBLIC_DEMO_MODE_ENABLED=true, DAN
      2. path persis "/demo" atau "/demo/...".
    Halaman di bawah src/app/demo tidak memakai sesi, Supabase, maupun data server (dijaga
    tests/unit/demo-isolation.test.ts), dan tidak ada rute produksi di bawah /demo. Path lain,
    termasuk yang mirip ("/demonstration", "/DEMO"), tetap melewati updateSession().
  */
  if (DEMO_MODE_ENABLED && isDemoPath(request.nextUrl.pathname)) {
    return NextResponse.next();
  }

  return await updateSession(request);
}

export const config = {
  matcher: [
    /*
     * Cocokkan semua path kecuali:
     * - _next/static, _next/image
     * - favicon.ico dan berkas gambar statis
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
