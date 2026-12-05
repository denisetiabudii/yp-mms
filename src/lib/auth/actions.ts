"use server";

import { redirect } from "next/navigation";

import { endCurrentSession } from "@/lib/auth/sessions";
import { createClient } from "@/lib/supabase/server";

/** Keluar dari perangkat ini. Dipakai lewat <form action={signOutAction}>. */
export async function signOutAction() {
  const supabase = await createClient();
  await endCurrentSession(supabase);

  redirect("/login?reason=logout");
}
