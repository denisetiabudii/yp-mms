import { TransferBoard, type OpenableUnit, type TransferView } from "@/components/settings/transfer-board";
import { ADMIN_ROLES } from "@/lib/auth/capabilities";
import { requireRole } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";

import { cancelTransferAction, decideTransferSourceAction, executeTransferAction, loadTransferCandidatesAction, nominateTransferAction, openTransferAction } from "./actions";

export const metadata = { title: "Mutasi Personel | YP-MMS" };

type Row = {
  id: string; status: TransferView["status"]; dest_name: string; position_name: string; need_note: string; requester_name: string | null; user_name: string | null;
  source_node: string | null; source_name: string | null; nominate_note: string | null; source_note: string | null; source_decider_name: string | null; created_at: string;
  can_nominate: boolean; can_decide_source: boolean; can_execute: boolean; can_cancel: boolean;
};

export default async function TransferPage() {
  const me = await requireRole(ADMIN_ROLES);
  const supabase = await createClient();
  const [list, nodes, nodePositions, positions, admins] = await Promise.all([
    supabase.rpc("transfer_list"),
    supabase.from("org_nodes").select("id, name, kind, is_active"),
    supabase.from("node_positions").select("org_node_id, position_id"),
    supabase.from("positions").select("id, name"),
    me.adminScope ? Promise.resolve({ data: [] }) : supabase.from("admin_scopes").select("user_id, org_node_id"),
  ]);

  // Fungsi belum dipasang (migrasi belum diterapkan): keterangan, bukan galat.
  if (list.error && (list.error.code === "42883" || list.error.code === "PGRST202")) {
    return <p role="status" className="rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-600">Fitur mutasi personel belum diaktifkan di database ini.</p>;
  }

  const units = ((nodes.data ?? []) as { id: string; name: string; kind: string; is_active: boolean }[]).filter((n) => n.kind === "unit" && n.is_active);
  const positionName = new Map(((positions.data ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
  const offered = (unitId: string) => ((nodePositions.data ?? []) as { org_node_id: string; position_id: string }[]).filter((r) => r.org_node_id === unitId).map((r) => ({ id: r.position_id, name: positionName.get(r.position_id) ?? "—" })).sort((a, b) => a.name.localeCompare(b.name, "id"));
  const ownUnits = new Set(((admins.data ?? []) as { user_id: string; org_node_id: string }[]).map((s) => s.org_node_id));

  // Unit yang boleh mengajukan kebutuhan: unit cakupan Super Admin Unit; Super Admin Grup untuk unit yang tidak punya Super Admin sendiri.
  const openable: OpenableUnit[] = units
    .filter((u) => (me.adminScope ? u.id === me.adminScope.nodeId : !ownUnits.has(u.id)))
    .map((u) => ({ id: u.id, name: u.name, positions: offered(u.id) }));

  const transfers: TransferView[] = ((list.data ?? []) as Row[]).map((r) => ({
    id: r.id, status: r.status, destName: r.dest_name, positionName: r.position_name, needNote: r.need_note, requesterName: r.requester_name ?? "—", userName: r.user_name,
    sourceId: r.source_node, sourceName: r.source_name, nominateNote: r.nominate_note, sourceNote: r.source_note, sourceDeciderName: r.source_decider_name, createdAt: r.created_at,
    canNominate: r.can_nominate, canDecideSource: r.can_decide_source, canExecute: r.can_execute, canCancel: r.can_cancel,
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Mutasi Personel</h1>
        <p className="text-sm text-muted-foreground">Memindahkan personel antar unit lewat permintaan berjenjang: kebutuhan, calon, keputusan unit sumber, lalu pelaksanaan, semuanya atas persetujuan pihak berwenang.</p>
      </div>
      <TransferBoard
        transfers={transfers}
        openableUnits={openable}
        sourceUnits={me.adminScope ? [] : units.map((u) => ({ id: u.id, name: u.name }))}
        approvalsHref="/persetujuan-admin"
        loadCandidates={loadTransferCandidatesAction}
        onOpen={openTransferAction}
        onNominate={nominateTransferAction}
        onDecide={decideTransferSourceAction}
        onExecute={executeTransferAction}
        onCancel={cancelTransferAction}
      />
    </div>
  );
}
