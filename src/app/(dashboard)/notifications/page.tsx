import { redirect } from "next/navigation";

import { getSessionState } from "@/lib/auth/session";
import { forSharedReader } from "@/lib/notification-data/model";
import { loadNotificationFeed } from "@/lib/notification-data/server";

import { DatabaseNotifications } from "./database-notifications";
import { NotificationsView } from "./notifications-view";

export const metadata = { title: "Notifikasi | YP-MMS" };

export default async function NotificationsPage() {
  const session = await getSessionState();

  if (session.status !== "ok") redirect("/login");

  // Tabel notifikasi belum diterapkan: tampilan prototipe yang ada tidak berubah.
  const feed = await loadNotificationFeed(session.user.id);

  return feed ? <DatabaseNotifications loginName={session.user.fullName} feed={session.user.role === "super_admin" ? forSharedReader(feed) : feed} /> : <NotificationsView loginName={session.user.fullName} />;
}
