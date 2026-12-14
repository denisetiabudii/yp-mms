"use server";

import { revalidatePath } from "next/cache";

import { getSessionState } from "@/lib/auth/session";
import { forSharedReader, unreadCount } from "@/lib/notification-data/model";
import { loadNotificationFeed } from "@/lib/notification-data/server";
import { listPage } from "@/lib/notification-done";
import { createClient } from "@/lib/supabase/server";
import type { NotificationPreview } from "@/lib/notification-preview";

/** Status baca notifikasi milik pengguna yang sedang masuk (`notifications_set_read`; identitas dari sesi di database). */
export async function setNotificationsReadAction(ids: string[], read: boolean): Promise<{ ok: true; changed: number } | { ok: false; error: string }> {
  const session = await getSessionState();

  if (session.status !== "ok") return { ok: false, error: "Anda tidak berwenang melakukan ini." };
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 500 || !ids.every((id) => typeof id === "string" && id.length <= 100) || typeof read !== "boolean") {
    return { ok: false, error: "Data tidak valid." };
  }

  const { data, error } = await (await createClient()).rpc("notifications_set_read", { p_keys: ids, p_read: read });

  if (error) return { ok: false, error: "Gagal memperbarui status notifikasi. Coba lagi." };

  revalidatePath("/", "layout"); // angka pada lonceng header
  revalidatePath("/notifications");

  return { ok: true, changed: Number(data) };
}

/** Delapan notifikasi terbaru untuk popup lonceng (dibaca saat dibuka; RLS menentukan barisnya). */
export async function loadNotificationPreviewAction(): Promise<NotificationPreview | null> {
  const session = await getSessionState();

  if (session.status !== "ok") return null;

  const loaded = await loadNotificationFeed(session.user.id);

  if (!loaded) return null;

  const feed = session.user.role === "super_admin" ? forSharedReader(loaded) : loaded;

  return {
    unread: unreadCount(feed),
    items: feed.items.slice(0, 8).map((n) => {
      const target = feed.targets[n.href];

      return {
        id: n.id,
        title: n.title,
        body: n.body,
        at: n.at,
        read: feed.readIds.includes(n.id),
        note: n.note,
        links: n.links?.length ? n.links : target?.ok ? [{ label: n.action ?? `Lihat ${target.typeLabel}`, href: target.href }] : n.note && listPage(n.href) ? [listPage(n.href)!] : [],
      };
    }),
  };
}
