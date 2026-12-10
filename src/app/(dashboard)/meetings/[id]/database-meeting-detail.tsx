"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { cancelMeetingAction } from "@/app/(dashboard)/meetings/actions";
import { useToast } from "@/components/feedback/toast-provider";
import type { Meeting } from "@/lib/meeting-data/model";

import { MeetingDetailView } from "./meeting-detail-view";

/**
 * Detail rapat DATABASE dengan susunan yang sama seperti Mode Demo: tombol ubah/batalkan (dialog konfirmasi yang sama)
 * di atas, lalu panel kontrol selebar halaman (`children`). Database memeriksa ulang setiap aksi.
 */
export function DatabaseMeetingDetail({ meeting, canManage, canCancel, openActionItems, children }: { meeting: Meeting; canManage: boolean; canCancel?: boolean; openActionItems: number; children: React.ReactNode }) {
  const router = useRouter();
  const toast = useToast();

  async function onCancel(reason: string) {
    const result = await cancelMeetingAction(meeting.id, meeting.version!, reason);

    // Setelah gagal (tanpa revalidasi dari server) perbarui agar percobaan berikutnya tidak memakai versi usang.
    if (!result.ok) router.refresh();

    if (!result.ok) return { ok: false as const, message: result.error };

    toast.success("Rapat berhasil dibatalkan.");

    return { ok: true as const };
  }

  return <MeetingDetailView meeting={meeting} canManage={canManage} canCancel={canCancel} openActionItems={openActionItems} onCancel={onCancel} extra={children} />;
}
