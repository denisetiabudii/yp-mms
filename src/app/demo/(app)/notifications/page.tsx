"use client";

import * as React from "react";

import { NotificationsView, type NotificationsDemoSource } from "@/app/(dashboard)/notifications/notifications-view";
import { useDemoDb, useDemoSession } from "@/components/demo/use-demo";
import { useDemoAction } from "@/components/demo/use-demo-action";
import { fail } from "@/domain/core";
import { setNotificationsRead } from "@/domain/commands/notifications";
import { resolveDemoTarget } from "@/domain/notification-target";
import { selectNotifications } from "@/domain/notification-selectors";
import { todayJakarta } from "@/lib/actions";

export default function DemoNotificationsPage() {
  const db = useDemoDb();
  const session = useDemoSession();
  const act = useDemoAction();
  const today = todayJakarta();

  const items = React.useMemo(() => (db && session ? selectNotifications(db, session.actor, today) : []), [db, session, today]);

  if (!session) return null;

  const demo: NotificationsDemoSource = {
    items,
    readIds: items.filter((n) => n.read).map((n) => n.id),
    // Hanya tindakan eksplisit pengguna yang memanggil ini (membuka/menutup rincian tidak), dan masing-masing memberi satu umpan balik.
    onSetRead: (ids, read, options) => {
      if (ids.length === 0) return;

      act(
        (d, a) => {
          const result = setNotificationsRead(d, a, ids, read);

          // Tidak ada yang berubah (mis. notifikasi sudah tidak ada): jangan klaim berhasil.
          return result.ok && result.data.changed === 0 ? fail("unchanged", "Gagal memperbarui status notifikasi.") : result;
        },
        {
          success: read
            ? options?.all
              ? "Semua notifikasi berhasil ditandai sudah dibaca."
              : ids.length > 1
                ? `${ids.length} notifikasi berhasil ditandai sudah dibaca.`
                : "Notifikasi berhasil ditandai sudah dibaca."
            : "Notifikasi berhasil ditandai belum dibaca.",
        },
      );
    },
    resolveTarget: (href) => (db && session ? resolveDemoTarget(db, session.actor, href) : { ok: false, reason: "missing", message: "Data terkait sudah tidak tersedia." }),
  };

  return <NotificationsView loginName={session.profile.fullName} demo={demo} />;
}
