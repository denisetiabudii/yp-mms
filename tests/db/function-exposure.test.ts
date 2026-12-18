import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDb, type TestDb } from "./harness";

/**
 * Pengaman permukaan fungsi: fungsi berwenang penuh (SECURITY DEFINER) yang bisa dipanggil pengguna login harus memeriksa wewenang sendiri.
 * Pemindaian ini mencari yang isinya tidak memuat satu pun pemeriksaan wewenang yang dikenal. Hasilnya harus sama dengan daftar yang SUDAH
 * DITINJAU di bawah. Fungsi baru yang muncul di sini berarti ada yang lupa memeriksa wewenang, atau perlu ditinjau lalu ditambahkan ke daftar.
 * Asalnya: kebocoran daftar anggota unit lewat meeting_node_users (ditutup 20270226000000).
 */
const REVIEWED_WITHOUT_AUTHORITY_CHECK: Record<string, string> = {
  admin_decide_approval: "wewenang diperiksa lewat admin_approver_eligible",
  admin_decide_approvals: "wewenang diperiksa lewat admin_approver_eligible",
  approval_gate_direct: "hanya boleh dari pemicu (pg_trigger_depth)",
  attachment_limits: "pengaturan umum, bukan data pengguna",
  can_admin_node: "menjawab untuk pemanggil sendiri",
  initial_setup_appoint_ceo: "hanya berlaku saat pemasangan awal dan untuk pengguna yang tertunda",
  is_action_supporter: "dipakai aturan akses tabel; hanya menjawab keanggotaan tugas",
  is_unit_approver: "menjawab untuk pemanggil sendiri",
  my_unit_ids: "milik pemanggil sendiri",
  my_unit_node_ids: "milik pemanggil sendiri",
  node_has_scoped_admin: "menjawab ada atau tidaknya admin unit pada node",
  primary_idle_days: "pengaturan umum",
  temp_access_sweep: "pembersihan idempoten, dipanggil aplikasi",
};

// Fungsi bantu murni (label dan peran) yang memang boleh dipanggil siapa pun.
const ANON_ALLOWED = new Set(["action_label", "action_label_base", "role_label", "default_position_role", "position_role_matches"]);

describe("permukaan fungsi database", () => {
  let t: TestDb;

  beforeAll(async () => {
    t = await createTestDb();
  });

  afterAll(async () => {
    await t.db.close();
  });

  it("fungsi berwenang penuh yang bisa dipanggil pengguna login memeriksa wewenang, kecuali yang sudah ditinjau", async () => {
    const rows = await t.admin<{ proname: string }>(
      `select p.proname from pg_proc p
        where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.prosecdef and p.prorettype <> 'trigger'::regtype
          and has_function_privilege('authenticated', p.oid, 'execute')
          and p.prosrc !~* '(auth\\.uid|is_super_admin|is_any_super_admin|can_[a-z_]+\\(|is_session_valid|is_workflow_user|my_role|is_auditor|is_eligible|session_claim|is_primary|has_[a-z_]+\\()'
        order by 1`,
    );
    const found = [...new Set(rows.map((r) => r.proname))];

    expect(found.filter((n) => !(n in REVIEWED_WITHOUT_AUTHORITY_CHECK)), "fungsi baru tanpa pemeriksaan wewenang: tinjau lalu perbaiki atau tambahkan alasannya").toEqual([]);
    expect(Object.keys(REVIEWED_WITHOUT_AUTHORITY_CHECK).filter((n) => !found.includes(n)), "daftar tinjauan berisi fungsi yang sudah tidak ada atau sudah diperbaiki: hapus dari daftar").toEqual([]);
  });

  it("pengunjung tanpa login hanya dapat memanggil fungsi bantu murni", async () => {
    const rows = await t.admin<{ proname: string }>(
      `select p.proname from pg_proc p
        where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype
          and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
          and has_function_privilege('anon', p.oid, 'execute')
        order by 1`,
    );

    expect(rows.map((r) => r.proname).filter((n) => !ANON_ALLOWED.has(n))).toEqual([]);
  });

  it("fungsi bantu yang membuka daftar anggota unit tidak dapat dipanggil pengguna", async () => {
    const rows = await t.admin<{ proname: string }>(
      `select p.proname from pg_proc p
        where p.pronamespace = 'public'::regnamespace and p.proname in ('meeting_node_users', 'parent_node_users', 'meeting_ancestor_nodes', 'meeting_parent_quorum')
          and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))`,
    );

    expect(rows).toEqual([]);
  });

  it("pemindaian benar-benar menangkap fungsi berwenang penuh yang lalai memeriksa wewenang", async () => {
    await t.admin(`create function public.zz_fungsi_lalai(p_node uuid) returns uuid[] language sql stable security definer set search_path = '' as $$ select array(select user_id from public.user_assignments where org_node_id = p_node) $$`);
    await t.admin("grant execute on function public.zz_fungsi_lalai(uuid) to authenticated");

    const rows = await t.admin<{ proname: string }>(
      `select p.proname from pg_proc p
        where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.prorettype <> 'trigger'::regtype and has_function_privilege('authenticated', p.oid, 'execute')
          and p.prosrc !~* '(auth\\.uid|is_super_admin|is_any_super_admin|can_[a-z_]+\\(|is_session_valid|is_workflow_user|my_role|is_auditor|is_eligible|session_claim|is_primary|has_[a-z_]+\\()'
          and p.proname = 'zz_fungsi_lalai'`,
    );

    expect(rows).toHaveLength(1);
    await t.admin("drop function public.zz_fungsi_lalai(uuid)");
  });
});
