import "server-only";

import { createClient } from "@/lib/supabase/server";

export type MeetingRequest = {
  id: string;
  orgNodeId: string;
  nodeName: string;
  unitIds: string[];
  unitNames: string;
  title: string;
  purpose: string;
  preferredAt: string | null;
  status: "diajukan" | "dijadwalkan" | "ditolak" | "dibatalkan";
  requestedBy: string;
  requesterName: string;
  decisionNote: string | null;
  meetingId: string | null;
  createdAt: string;
  isMine: boolean;
  /** Diteruskan CEO kepada pembuat rapat tingkat grup (migrasi 20270205000000). */
  forwardedAt: string | null;
  forwarderName: string | null;
  forwardedNote: string | null;
  /** Yang menolak atau menjadwalkan, dan waktunya (migrasi 20270211000000). Dibatalkan = oleh pengaju sendiri. */
  decidedAt: string | null;
  deciderName: string | null;
};

type Row = {
  id: string; org_node_id: string; node_name: string; unit_ids: string[]; unit_names: string | null; title: string; purpose: string; preferred_at: string | null;
  status: MeetingRequest["status"]; requested_by: string; requester_name: string; decision_note: string | null; meeting_id: string | null; created_at: string; is_mine: boolean;
  forwarded_at?: string | null; forwarder_name?: string | null; forwarded_note?: string | null; decided_at?: string | null; decider_name?: string | null;
};

/** Pengajuan yang boleh dilihat pengguna (database menentukan). `null` = fitur belum diaktifkan di database ini. */
export async function loadMeetingRequests(): Promise<{ requests: MeetingRequest[]; processor: boolean } | null> {
  const supabase = await createClient();
  const [list, processor] = await Promise.all([supabase.rpc("meeting_request_list"), supabase.rpc("meeting_request_processor")]);

  if (list.error) {
    if (list.error.code === "PGRST202" || list.error.code === "42883") return null;

    throw new Error(`Gagal membaca pengajuan rapat: ${list.error.code ?? "?"}`);
  }

  return {
    processor: processor.data === true,
    requests: ((list.data ?? []) as Row[]).map((r) => ({
      id: r.id, orgNodeId: r.org_node_id, nodeName: r.node_name, unitIds: r.unit_ids, unitNames: r.unit_names ?? "", title: r.title, purpose: r.purpose, preferredAt: r.preferred_at,
      status: r.status, requestedBy: r.requested_by, requesterName: r.requester_name, decisionNote: r.decision_note, meetingId: r.meeting_id, createdAt: r.created_at, isMine: r.is_mine,
      forwardedAt: r.forwarded_at ?? null, forwarderName: r.forwarder_name ?? null, forwardedNote: r.forwarded_note ?? null, decidedAt: r.decided_at ?? null, deciderName: r.decider_name ?? null,
    })),
  };
}
