"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { useToast } from "@/components/feedback/toast-provider";
import type { NotificationFeed } from "@/lib/notification-data/model";
import { targetFailure } from "@/lib/notification-target";

import { setNotificationsReadAction } from "./actions";
import { NotificationsView } from "./notifications-view";

/**
 * Layar notifikasi bersama, bersumber dari database. Status baca berubah di layar hanya setelah database mengonfirmasi
 * (halaman dimuat ulang dari server); kegagalan ditampilkan apa adanya.
 */
export function DatabaseNotifications({ loginName, feed }: { loginName: string; feed: NotificationFeed }) {
  const router = useRouter();
  const toast = useToast();
  const busy = React.useRef(false);

  return (
    <NotificationsView
      loginName={loginName}
      database={{
        items: feed.items,
        readIds: feed.readIds,
        resolveTarget: (href) => feed.targets[href] ?? targetFailure("missing"),
        onSetRead: (ids, read, options) => {
          if (ids.length === 0 || busy.current) return;

          busy.current = true;
          void setNotificationsReadAction(ids, read)
            .then((result) => {
              if (!result.ok) toast.error(result.error);
              else if (result.changed === 0) toast.error("Status notifikasi tidak berubah. Muat ulang halaman.");
              else toast.success(read ? (options?.all ? "Semua notifikasi berhasil ditandai sudah dibaca." : "Notifikasi berhasil ditandai sudah dibaca.") : "Notifikasi berhasil ditandai belum dibaca.");
              router.refresh();
            })
            .catch(() => toast.error("Gagal memperbarui status notifikasi. Periksa koneksi lalu coba lagi."))
            .finally(() => {
              busy.current = false;
            });
        },
      }}
    />
  );
}
