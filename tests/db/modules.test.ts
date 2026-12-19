import { readFileSync } from "node:fs";
import { join } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

import { assemble, listMigrations, loadModules, migrate, planMigrations, syncPreamble, syncVerifyAll } from "../../scripts/db/lib.mjs";

/**
 * Function-based database packages (supabase/modules/<module>): canonical migrations, per-module verify.sql, global verify-all.
 * All of this runs on in-memory PostgreSQL (PGlite) - NOT on Supabase.
 */
const ROOT = process.cwd();
const MODULES = join(ROOT, "supabase", "modules");

type Row = { module: string; kind: string; name: string; status: string; detail: string };

const executorOf = (db: PGlite) => ({
  exec: async (sql: string) => void (await db.exec(sql)),
  query: async (sql: string) => (await db.query(sql)).rows as { version: string; checksum: string }[],
});

async function freshDb() {
  const db = new PGlite();
  const result = await migrate(executorOf(db), { platformShim: true });

  return { db, result };
}

/** Runs a SQL file and returns the rows of the LAST result set that carries (module, status). */
async function runVerify(db: PGlite, file: string, field = "status") {
  const results = await db.exec(readFileSync(file, "utf8"));
  const withStatus = results.filter((r) => (r.fields ?? []).some((f: { name: string }) => f.name === field));

  return (withStatus.at(-1)?.rows ?? []) as Record<string, unknown>[];
}

const status = (rows: Row[]) => (rows.some((r) => r.status === "FAIL") ? "FAIL" : rows.every((r) => r.status === "NOT VERIFIED") ? "NOT VERIFIED" : rows.some((r) => r.status === "NOT VERIFIED") ? "PARTIAL" : "PASS");

describe("canonical migration sources and assembly", () => {
  it("the flat supabase/migrations directory is an exact, deterministic copy of the module sources (no divergent copies)", () => {
    expect(assemble({ check: true })).toEqual([]);
    expect(syncPreamble({ check: true })).toEqual([]);
    expect(syncVerifyAll({ check: true })).toEqual([]);
  });

  it("every migration belongs to exactly one function and the global order is strictly increasing", () => {
    const all = listMigrations();

    expect(all.map((m: { version: string }) => m.version)).toEqual([...all.map((m: { version: string }) => m.version)].sort());
    expect(new Set(all.map((m: { version: string }) => m.version)).size).toBe(all.length);
    expect(all).toHaveLength(117);

    const byModule: Record<string, string[]> = {};

    for (const m of all) (byModule[m.module] ??= []).push(m.name);
    expect(byModule).toEqual({
      "01-auth-session": ["auth_profiles", "login_attempts", "account_security", "session_revocation", "recoverable_work_and_account_notices", "access_request_alerts_and_auto_expiry", "draft_handoff", "system_health", "session_max_age", "invite_password_gate", "sign_in_security", "login_devices", "session_context"],
      "02-organization": ["org_structure", "inactive_account_reads", "assignment_history", "teams_committees", "node_positions", "notulis_position", "restore_notulis_position", "restore_kepala_divisi_position"],
      "03-user-management": ["user_admin_functions", "role_follows_position", "scoped_super_admin", "admin_approvals", "approvals_all_access_changes", "staff_transfers", "approval_all_admin_actions", "unit_approvers", "approval_rules_and_grants", "account_archive", "ceo_approval_and_unit_proposals", "super_admin_exclusive_and_handover_links", "proposal_delete_and_expiry", "initial_setup", "approval_decision_note", "audit_requester_approver", "audit_actor_restore"],
      "04-audit-security": ["audit_password_delete", "audit_org_export", "audit_metadata_and_sessions", "audit_client_context", "audit_actor_model"],
      "05-meetings": ["meeting_core_schema", "meeting_mutations", "meeting_directory", "meeting_access_audit_neutral_label", "meeting_edit_roster", "meeting_conflict_code", "meeting_lifecycle", "meeting_notetaker", "meeting_access", "meeting_managers", "meeting_manager_invariant", "meeting_numbering", "attendance_note", "attendance_rules", "meeting_parity", "attachments", "indexed_search", "scalable_visibility", "meeting_perf", "visible_people_context_once", "primary_manager_edit_grants", "primary_cancel_and_coordination", "admin_coordination_and_candidates", "idle_primary_and_account_names", "attachment_quarantine", "attachment_follows_minute_edit", "role_scope_per_assignment", "meeting_scope_nodes", "parent_quorum", "audit_per_unit", "global_alerts_group_admins", "group_level_meetings", "visibility_performance", "meeting_requests", "participant_scope", "meeting_request_forward", "all_levels_above_know", "ceo_sees_all_meetings", "meeting_responsible_names", "request_actor_names", "meeting_viewer_names", "ceo_deputy_meeting_requests", "request_deputy_label", "admin_access_unit_scope", "access_grant_unit_scope", "notetaker_checks", "close_helper_functions", "attendance_by_responsible_only", "meeting_lock", "meeting_change_approval", "meeting_change_gates_a", "meeting_change_gates_b", "meeting_change_gates_c", "ui_rules_enforced_in_database", "decision_owner_unit_scope"],
      "06-minutes-approval": ["minute_drafts", "minute_workflow", "templates_and_prd_entities", "prd_business_rules", "confidential_minute_access", "minute_writers", "minute_writers_must_attend", "attendance_validation"],
      "07-decisions-actions": ["action_items", "authority_boundaries", "scalable_action_visibility", "selectable_people_performance"],
      "08-notifications": ["notifications", "scheduled_notifications", "notification_channels", "notifications_read_access_kind", "relevant_notifications", "morning_digest"],
      "10-reporting-dashboards": ["requirements_completion"],
    });
  });

  it("every module has the full package: manual.sql, migrations/, verify.sql, README.md", () => {
    for (const m of loadModules() as { id: string }[]) {
      for (const f of ["manual.sql", "verify.sql", "README.md"]) expect(() => readFileSync(join(MODULES, m.id, f), "utf8"), `${m.id}/${f}`).not.toThrow();
    }
  });

  it("module dependencies are acyclic and a module only depends on modules ordered before it", () => {
    const order = (loadModules() as { id: string; dependsOn: string[] }[]).map((m) => m.id);

    for (const m of loadModules() as { id: string; dependsOn: string[] }[]) for (const d of m.dependsOn) expect(order.indexOf(d), `${m.id} -> ${d}`).toBeLessThan(order.indexOf(m.id));
  });
});

describe("migration runner: planning and safety", () => {
  const all = listMigrations() as { version: string; checksum: string; file: string }[];

  it("plans everything on an empty database, nothing when everything is applied", () => {
    expect(planMigrations([]).pending).toHaveLength(117);
    expect(planMigrations(all.map((m) => ({ version: m.version, checksum: m.checksum }))).pending).toHaveLength(0);
  });

  it("refuses a changed applied migration, an unknown applied version, and an out-of-order pending migration", () => {
    expect(planMigrations([{ version: all[0].version, checksum: "deadbeef" }]).problems.join()).toMatch(/isi berubah/);
    expect(planMigrations([{ version: "20990101000000", checksum: "" }]).problems.join()).toMatch(/tidak ada di repositori/);
    expect(planMigrations([{ version: all[5].version, checksum: all[5].checksum }]).problems.join()).toMatch(/lebih lama/);
  });
});

describe("fresh PostgreSQL installation from the repository", () => {
  it("applies the platform contract and all 117 migrations with one runner and nothing else", async () => {
    const { db, result } = await freshDb();

    expect(result.applied).toHaveLength(117);
    expect(result.baselined).toEqual([]);
    expect(result.pending).toEqual([]);

    const tracked = (await db.query("select version from yp_meta.migrations order by version")).rows as { version: string }[];

    expect(tracked).toHaveLength(117);

    // idempotent: a second run applies nothing
    const again = await migrate(executorOf(db));

    expect(again.applied).toEqual([]);
    expect(again.pending).toEqual([]);
    await db.close();
  }, 120_000);

  it("each function's verify.sql runs independently: implemented modules have no FAIL; unimplemented modules are NOT VERIFIED", async () => {
    const { db } = await freshDb();
    const expected: Record<string, string> = {
      "00-platform": "PASS",
      "01-auth-session": "PASS",
      "02-organization": "PASS",
      "03-user-management": "PASS",
      "04-audit-security": "PARTIAL",
      "05-meetings": "PASS",
      "06-minutes-approval": "PASS",
      "07-decisions-actions": "PARTIAL",
      "08-notifications": "PASS",
      "09-archive-retention": "NOT VERIFIED",
      "10-reporting-dashboards": "NOT VERIFIED",
    };

    for (const m of loadModules() as { id: string }[]) {
      const rows = (await runVerify(db, join(MODULES, m.id, "verify.sql"))) as Row[];

      expect(rows.filter((r) => r.status === "FAIL").map((r) => `${m.id}: ${r.name} -> ${r.detail}`), m.id).toEqual([]);
      expect(status(rows), m.id).toBe(expected[m.id]);
      if (expected[m.id] === "PASS") {
        expect(rows.some((r) => r.kind === "structure"), `${m.id} structural`).toBe(true);
      }
      if (["01-auth-session", "02-organization", "03-user-management", "04-audit-security", "05-meetings"].includes(m.id)) expect(rows.filter((r) => r.kind === "behavior" && r.status === "PASS").length, `${m.id} behavioral`).toBeGreaterThanOrEqual(8);
    }

    await db.close();
  }, 240_000);

  it("the global entry point verify-all.sql coordinates every module in dependency order and reports PASS/FAIL/PARTIAL/NOT VERIFIED", async () => {
    const { db } = await freshDb();
    const summary = (await runVerify(db, join(MODULES, "verify-all.sql"), "module_status")) as unknown as { module: string; fail: string; module_status: string; structural_checks: string; behavioral_checks: string }[];

    expect(summary.map((s) => s.module)).toEqual((loadModules() as { id: string }[]).map((m) => m.id));
    expect(summary.filter((s) => s.module_status === "FAIL")).toEqual([]);
    expect(Object.fromEntries(summary.map((s) => [s.module, s.module_status]))).toMatchObject({ "00-platform": "PASS", "01-auth-session": "PASS", "05-meetings": "PASS", "04-audit-security": "PARTIAL", "06-minutes-approval": "PASS", "08-notifications": "PASS", "07-decisions-actions": "PARTIAL" });
    expect(Number(summary.find((s) => s.module === "05-meetings")!.behavioral_checks)).toBeGreaterThanOrEqual(25);

    // verification leaves no residue
    const residue = (await db.query("select (select count(*) from auth.users) u, (select count(*) from public.meetings) m")).rows[0] as { u: string; m: string };

    expect(Number(residue.u)).toBe(0);
    expect(Number(residue.m)).toBe(0);
    await db.close();
  }, 240_000);

  it("verification detects a broken rule (negative control): a client-writable audit table makes the audit module FAIL", async () => {
    const { db } = await freshDb();

    await db.exec("grant insert on public.audit_logs to authenticated");

    const rows = (await runVerify(db, join(MODULES, "04-audit-security", "verify.sql"))) as Row[];

    expect(rows.some((r) => r.status === "FAIL")).toBe(true);
    await db.close();
  }, 120_000);
});

describe("controlled upgrade of an existing database", () => {
  it("baselines the already-applied migrations (1-7) without executing them, applies 8-117, keeps all data, and leaves other old objects byte-identical", async () => {
    const db = new PGlite();

    await db.exec(readFileSync(join(MODULES, "00-platform", "shim.sql"), "utf8"));

    // The "existing" database: migrations 1-7 applied by hand (untracked), with data created by real use.
    const all = listMigrations() as { version: string; sql: string; file: string }[];

    for (const m of all.filter((x) => x.version <= "20261115000000")) await db.exec(m.sql);

    const admin = "00000000-0000-4000-8000-0000000000a1";

    await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('${admin}', 'admin@contoh.test', '{"full_name":"Admin Nyata"}')`);
    await db.exec(`update public.profiles set role = 'super_admin', employee_no = '99999999' where id = '${admin}'`);
    await db.exec("update public.org_nodes set name = 'LAZ Yuk Peduli (diubah)' where code = 'LAZ'");
    await db.exec("select public.write_audit('Uji', 'Uji', 'Data Lama', 'Baris audit sebelum upgrade')");

    // Migrasi 19 sengaja memperketat tepat lima kebijakan lama ini; semua kebijakan lain harus tetap identik.
    const tightened = "'org_nodes_select','positions_select','settings_select','assignments_select_own','profiles_update_own'";
    // Migrasi 20261223000000 sengaja membuka audit_logs_select_admin untuk Auditor (PRD §13, keputusan pemilik 2026-12-07).
    const reopened = "'audit_logs_select_admin'";
    // Migrasi 20 sengaja mengganti empat fungsi sesi lama; migrasi 20-22 menambah fungsi dan pemicu baru.
    const changedSince = "'meeting_ceo_ids','system_setup_mark','initial_setup_state','initial_setup_appoint_ceo','is_session_valid','is_active_user','my_role','my_org_scope','session_started_at','session_claim_id','session_revoke_others','session_end_current','user_org_scope','is_eligible_manager','has_eligible_manager','can_manage_access','lock_meeting_responsibility','admin_responsibility_blockers','admin_deactivate_with_replacement','assert_confidential_meetings_managed','profiles_keep_meeting_manager','assignments_keep_meeting_manager','org_nodes_keep_meeting_manager','minute_clean_content','minute_submit','minute_review','minute_amend','minute_awaiting_follow_up','notify_minute','notify_action','action_updates_immutable','can_view_action','can_create_action','can_manage_action','action_number','action_wib','action_status_label','action_is_confidential','action_audit','action_name','action_lock','action_check_decision','action_create','action_progress','action_verify','action_reassign','action_cancel','action_add_note','action_people','action_visible_people','user_assignments_history','attendance_note_supported','is_workflow_user','in_my_scope','assert_not_super_admin','workflow_people_guard','direct_action_scope_guard','action_progress_notify','can_view_action','assignable_people_nodes','audit_logs_enrich','audit_remember_entity','audit_remember_cancel_reason','audit_session','audit_sign_in_failed','admin_save_meeting_type','admin_set_review_sla','admin_set_completion_rule','action_unit','action_completion_guard','audit_context_secret','audit_hmac_sha256','audit_request_context','audit_security_event','admin_set_user_assignments','work_draft_list','work_draft_save','work_draft_close','work_drafts_sweep','account_role_label','account_pending_work','account_notice_create','profiles_notice_on_change','account_notices_mark_read','temp_access_audit','temp_access_sweep','temp_access_request','temp_access_decide','temp_access_revoke','temp_access_pending','yp_maintenance_sweep','handoff_audit','handoff_submit','handoff_withdraw','handoff_inbox','handoff_accept','handoff_reject','handoff_mine','minute_owner_candidates','minute_decision_owner_guard','meeting_notetaker_role_guard','meeting_set_attendance','meeting_save_roster','meeting_save','meeting_set_notetaker','meeting_replace_absent_leader','meeting_grant_access','meeting_revoke_access','meeting_set_scope_nodes','meeting_advance','can_manage_attendance_of','can_write_minute','attachment_can_add','meeting_participants_confirm','can_set_attendance','can_manage_attendance_of','attendance_editable','my_meeting_roles','meeting_set_attendance','meeting_save_roster','attendance_confirmed','meeting_confirm_attendance','user_in_meeting_scope','admin_covers_meeting_node','meeting_shareable_admins','can_write_minute','attendance_absent','meeting_replace_absent_leader','can_view_minute','can_view_meeting_files','meetings_keep_former_leader','session_context','meeting_request_list','meeting_request_decide','meeting_request_forward','meeting_request_processor','meeting_request_create','meeting_request_forward','yp_morning_digest','meeting_request_forward','meeting_request_list','meeting_participant_allowed','meeting_participants_scope_check','meeting_group_node','meeting_request_processor','meeting_request_create','meeting_request_list','meeting_request_decide','meeting_request_cancel','session_register','my_devices','my_device_end','my_mfa_pending','audit_mfa','admin_log_mfa_reset','my_managed_meeting_ids','notice_relevant','my_notice_relevant','unit_proposer_nodes','unit_propose_nodes','unit_propose_positions','unit_propose_people','unit_propose','proposal_items','notify_links','approval_unit_names','approval_title','approval_link','approval_executors','approval_decide_one','admin_decide_approvals','admin_approval_detail','admin_execution_queue','admin_prepare_execution','admin_close_execution','profiles_super_admin_exclusive','user_assignments_no_super_admin','admin_delete_user','admin_ask_handover','approval_category','admin_create_grant','admin_authorize_invite','account_password_pending_track','my_password_set','account_usable','account_is_fresh','approval_owner','approval_descriptor_base','action_label_base','approval_category','admin_grant_covers','admin_authorize_invite','admin_create_grant','admin_revoke_grant','admin_list_grants','admin_grant_candidates','account_open_work','admin_account_open_work','admin_ask_handover','profiles_archived_stays','notifications_set_read','is_approval_chief','unit_approver_eligible','unit_approver_units','unit_approver_candidates','admin_set_unit_approver','unit_approver_nodes','is_unit_approver','approval_gate_direct','org_nodes_approval','positions_approval','meetings_guard','can_create_meeting_at','temp_access_notify','notify_primary_unavailable','notify_idle_primaries','audit_logs_scope','audit_in_my_scope','parent_node_users','meeting_parent_quorum','meetings_parent_quorum_check','meeting_set_scope_nodes','meetings_scope_nodes_guard','transfer_open','transfer_nominate','transfer_source_decide','transfer_execute','transfer_cancel','transfer_list','transfer_candidates','can_act_for_node','scoped_admins_of','group_admin_ids','action_label','approval_descriptor','default_position_role','seed_node_positions','approval_descriptor','admin_approver_eligible','require_admin_approval','admin_request_approval','admin_pending_approvals','admin_my_approvals','admin_decide_approval','admin_set_approval_delegate','approval_delegate_candidates','admin_set_user_assignments','admin_set_user_active','admin_delete_user','admin_set_user_role','admin_save_node_position','admin_remove_node_position','admin_realign_account_roles','admin_set_node_admin','admin_remove_node_admin','admin_set_unit_admin_depth','admin_set_auditor','admin_grant_meeting_access','admin_set_meeting_primary','action_label','admin_request_approval','admin_decide_approval','admin_pending_approvals','admin_my_approvals','approval_record_reauth','admin_approver_eligible','require_admin_approval','action_label','admin_delete_user','admin_remove_node_admin','admin_set_node_admin','admin_set_user_active','admin_set_user_role','admin_set_node_admin','admin_remove_node_admin','admin_set_unit_admin_depth','my_admin_nodes','can_admin_node','can_admin_user','can_view_admin_user','node_has_scoped_admin','is_any_super_admin','profiles_keep_super_admin','is_super_admin','admin_list_users','admin_update_user','admin_set_user_active','admin_log_invite','user_assignment_roles','user_role_scope','my_role_scope','admin_set_session_max_hours','session_max_hours','profiles_drop_admin_scope','admin_delete_user','user_assignment_roles','user_role_scope','my_role_scope','admin_realign_account_roles','admin_set_user_role','session_max_hours','derived_account_role','resync_account_role','user_assignments_sync_role','admin_save_node_position','admin_remove_node_position','admin_assignment_mismatches','default_position_role','position_role_matches','role_label','seed_node_positions','org_nodes_seed_positions','user_assignments_position_guard','derived_account_role','resync_account_role','user_assignments_sync_role','admin_set_user_role','attachment_can_add','attachment_list','attachment_remove','touch_last_seen','profiles_reset_activity','primary_idle_days','admin_set_primary_idle_days','user_is_idle','meeting_needs_coordination','admin_orphaned_meetings','admin_orphan_candidates','admin_set_meeting_primary','admin_grant_meeting_access','notify_idle_primaries','yp_maintenance_sweep','admin_deactivate_with_replacement','meeting_people_names','meeting_manager_candidates','admin_orphaned_meetings','admin_orphan_candidates','admin_set_meeting_primary','admin_grant_meeting_access','can_cancel_meeting','meeting_cancel','notify_primary_unavailable','profiles_primary_unavailable','meeting_managers_primary_default','meeting_managers_primary_succeed','has_primary_manager','is_primary_manager','is_meeting_editor','meeting_grant_access','meeting_add_manager','meeting_remove_manager','meeting_transfer_manager','meeting_set_primary','meeting_eligible_grantees','notify_request','temp_access_notify','draft_handoffs_notify','can_manage_meetings','set_my_notification_channels','notification_outbox_claim','admin_save_team','admin_set_team_members','minute_follow_up_guard','is_super_admin_reader','shareable_super_admins','is_auditor','admin_set_auditor','admin_log_audit_export','my_scope_people','is_action_supporter','can_view_meeting_ctx','my_unit_node_ids','system_health','notify_due','admin_set_minute_template','meeting_search_minute_text','meeting_search_refresh','meeting_search_touch','org_within','search_meetings','search_index_stats','attachment_limits','attachment_can_add','attachment_path_target','attachment_register','attachment_list','attachment_path','attachment_remove','admin_set_attachment_limits'";
    const fingerprint = async () =>
      (
        await db.query(`
          select
            (select md5(string_agg(p.proname || pg_get_functiondef(p.oid), '|' order by p.proname)) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname not like 'meeting%' and p.proname not in ('can_view_meeting','can_create_meeting_at','can_manage_meeting','is_meeting_leader','org_node_unit','my_unit_ids','meetings_guard','meetings_bump_version','meetings_moderator_guard','assignable_people','visible_people','person_position_label','notify_meeting','notifications_set_read','minute_events_immutable','minute_text','minute_save_draft') and p.proname not in (${changedSince})) funcs,
            (select md5(string_agg(tablename || policyname || cmd || coalesce(qual, '') || coalesce(with_check, ''), '|' order by tablename, policyname)) from pg_policies where schemaname = 'public' and tablename in ('profiles','login_attempts','org_nodes','positions','user_assignments','app_settings','audit_logs') and policyname not in (${tightened}, ${reopened}, 'profiles_select_super_admin', 'assignments_select_admin', 'assignment_history_select_admin', 'org_nodes_insert_admin', 'org_nodes_update_admin', 'settings_update_admin')) policies,
            (select md5(string_agg(table_name || column_name || data_type || is_nullable, '|' order by table_name, ordinal_position)) from information_schema.columns where table_schema = 'public' and table_name in ('profiles','login_attempts','org_nodes','positions','user_assignments','app_settings','audit_logs') and column_name not in ('actor_role','entity_id','source','reason','actor_email','target_user_id','initiator','outcome','session_ref','admin_depth','scope_nodes','archived_at')) columns,
            (select md5(string_agg(c.relname || c.relrowsecurity::text, '|' order by c.relname)) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname in ('profiles','login_attempts','org_nodes','positions','user_assignments','app_settings','audit_logs') and c.relkind = 'r') rls,
            (select md5(string_agg(id::text || full_name || role::text || coalesce(employee_no, ''), '|' order by id)) from public.profiles) profiles,
            (select md5(string_agg(id::text || name || coalesce(code, '') || is_active::text, '|' order by id)) from public.org_nodes) org,
            (select md5(string_agg(id::text || summary, '|' order by id)) from public.audit_logs) audit
        `)
      ).rows[0];

    const before = await fingerprint();
    const result = await migrate(executorOf(db), { baselineThrough: "20261115000000" });

    expect(result.baselined).toHaveLength(7);
    expect(result.applied.map((f: string) => f.replace(/^\d+_/, ""))).toEqual(["meeting_core_schema.sql", "meeting_mutations.sql", "meeting_directory.sql", "meeting_access_audit_neutral_label.sql", "meeting_edit_roster.sql", "meeting_conflict_code.sql", "meeting_lifecycle.sql", "meeting_notetaker.sql", "notifications.sql", "minute_drafts.sql", "meeting_access.sql", "inactive_account_reads.sql", "session_revocation.sql", "meeting_managers.sql", "meeting_manager_invariant.sql", "minute_workflow.sql", "action_items.sql", "meeting_numbering.sql", "assignment_history.sql", "attendance_note.sql", "authority_boundaries.sql", "attendance_rules.sql", "audit_metadata_and_sessions.sql", "meeting_parity.sql", "requirements_completion.sql", "audit_client_context.sql", "audit_actor_model.sql", "recoverable_work_and_account_notices.sql", "access_request_alerts_and_auto_expiry.sql", "draft_handoff.sql", "attachments.sql", "indexed_search.sql", "templates_and_prd_entities.sql", "scheduled_notifications.sql", "system_health.sql", "scalable_visibility.sql", "scalable_action_visibility.sql", "prd_business_rules.sql", "teams_committees.sql", "notification_channels.sql", "meeting_perf.sql", "visible_people_context_once.sql", "primary_manager_edit_grants.sql", "primary_cancel_and_coordination.sql", "admin_coordination_and_candidates.sql", "idle_primary_and_account_names.sql", "attachment_quarantine.sql", "attachment_follows_minute_edit.sql", "node_positions.sql", "role_follows_position.sql", "session_max_age.sql", "role_scope_per_assignment.sql", "scoped_super_admin.sql", "admin_approvals.sql", "approvals_all_access_changes.sql", "notulis_position.sql", "restore_notulis_position.sql", "staff_transfers.sql", "meeting_scope_nodes.sql", "parent_quorum.sql", "audit_per_unit.sql", "global_alerts_group_admins.sql", "group_level_meetings.sql", "approval_all_admin_actions.sql", "restore_kepala_divisi_position.sql", "unit_approvers.sql", "notifications_read_access_kind.sql", "invite_password_gate.sql", "approval_rules_and_grants.sql", "account_archive.sql", "ceo_approval_and_unit_proposals.sql", "super_admin_exclusive_and_handover_links.sql", "relevant_notifications.sql", "proposal_delete_and_expiry.sql", "visibility_performance.sql", "selectable_people_performance.sql", "sign_in_security.sql", "login_devices.sql", "meeting_requests.sql", "participant_scope.sql", "meeting_request_forward.sql", "morning_digest.sql", "initial_setup.sql", "all_levels_above_know.sql", "ceo_sees_all_meetings.sql", "meeting_responsible_names.sql", "request_actor_names.sql", "meeting_viewer_names.sql", "approval_decision_note.sql", "audit_requester_approver.sql", "ceo_deputy_meeting_requests.sql", "request_deputy_label.sql", "session_context.sql", "confidential_minute_access.sql", "audit_actor_restore.sql", "minute_writers.sql", "minute_writers_must_attend.sql", "admin_access_unit_scope.sql", "access_grant_unit_scope.sql", "attendance_validation.sql", "notetaker_checks.sql", "close_helper_functions.sql", "attendance_by_responsible_only.sql", "meeting_lock.sql", "meeting_change_approval.sql", "meeting_change_gates_a.sql", "meeting_change_gates_b.sql", "meeting_change_gates_c.sql", "ui_rules_enforced_in_database.sql", "decision_owner_unit_scope.sql"]);
    expect(result.pending).toEqual([]);
    expect(await fingerprint()).toEqual(before); // old functions, policies, columns, RLS flags, data: untouched
    const guarded = await db.query(`select count(*)::int n from pg_policies where schemaname = 'public' and policyname in (${tightened}) and qual like '%is_session_valid%'`);

    expect((guarded.rows[0] as { n: number }).n).toBe(5);

    // new capability present, behaviour verified, old data intact (the name edit made by "real use" survives)
    const rows = (await runVerify(db, join(MODULES, "verify-all.sql"), "module_status")) as unknown as { module: string; module_status: string }[];

    expect(rows.filter((r) => r.module_status === "FAIL")).toEqual([]);
    expect(rows.find((r) => r.module === "05-meetings")!.module_status).toBe("PASS");
    expect(((await db.query("select name from public.org_nodes where code = 'LAZ'")).rows[0] as { name: string }).name).toBe("LAZ Yuk Peduli (diubah)");
    expect(((await db.query("select count(*)::int n from public.audit_logs where summary = 'Baris audit sebelum upgrade'")).rows[0] as { n: number }).n).toBe(1);
    await db.close();
  }, 240_000);
});
