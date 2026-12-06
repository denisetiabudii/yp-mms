/**
 * Genuine concurrency tests for meeting responsibility and attendance rules, against a REAL PostgreSQL 17 (same major version as Supabase)
 * in a throw-away Docker container. Separate psql processes are separate connections; each step is driven explicitly,
 * so both commit orders and overlapping commit-time checks happen on purpose, not by luck.
 *
 *   node tests/concurrency/meeting-authority.mjs                     current migrations
 *   node tests/concurrency/meeting-authority.mjs --variant <dir>     replace migrations by the files in <dir> (same names)
 *
 * Needs Docker. Not part of `npm test`. Nothing here touches any Supabase project.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CONTAINER = "yp-mms-concurrency";
const variantAt = process.argv.indexOf("--variant");
const variant = variantAt > 0 ? process.argv[variantAt + 1] : null;

const docker = (args, input) => spawnSync("docker", args, { input, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const psqlOnce = (db, sql) => {
  const r = docker(["exec", "-i", CONTAINER, "psql", "-U", "postgres", "-d", db, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1"], sql);
  if (r.status !== 0) throw new Error(r.stderr.slice(0, 600));
  return r.stdout.trim();
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** One connection. `send` runs SQL and resolves with the output when it has finished (it may be blocked meanwhile). */
class Session {
  constructor(db, name) {
    this.name = name;
    this.buffer = "";
    this.count = 0;
    this.process = spawn("docker", ["exec", "-i", "-e", `PGAPPNAME=${name}`, CONTAINER, "sh", "-c", `psql -U postgres -d ${db} -X -q -t -A 2>&1`]);
    this.process.stdout.on("data", (d) => (this.buffer += d));
    this.process.stdin.write("\\set VERBOSITY verbose\n");
  }

  send(sql) {
    const marker = `@@${this.name}-${++this.count}@@`;
    this.process.stdin.write(`${sql}\n\\echo ${marker}\n`);

    return (async () => {
      for (const end = Date.now() + 30_000; Date.now() < end; await sleep(25)) {
        const at = this.buffer.indexOf(marker);
        if (at >= 0) {
          const out = this.buffer.slice(0, at).trim();
          this.buffer = this.buffer.slice(at + marker.length + 1);
          return out;
        }
      }
      throw new Error(`${this.name}: timed out on ${sql}`);
    })();
  }

  close() {
    this.process.stdin.end("\\q\n");
  }
}

const errorCode = (out) => /ERROR:\s+([0-9A-Z]{5}):/.exec(out)?.[1] ?? null;

/* ------------------------------------------------ setup ------------------------------------------------ */

const uid = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const PEOPLE = { admin: uid(1), F: uid(2), T: uid(3), R: uid(4) };
const claims = (who) => JSON.stringify({ sub: PEOPLE[who], role: "authenticated", iat: Math.floor(Date.now() / 1000) + 3600, session_id: `5e551004-${PEOPLE[who].slice(9)}`, amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) + 3600 }] });
/** Open a transaction as a signed-in user, exactly as PostgREST would. */
const begin = (who) => `begin; select set_config('request.jwt.claim.sub', '${PEOPLE[who]}', true) is null; select set_config('request.jwt.claims', '${claims(who)}', true) is null; set local role authenticated;`;

const MEETING = "00000000-0000-4000-9000-000000000001";
const INTERNAL = "00000000-0000-4000-9000-000000000002";
let unit; // organisation node of the meetings

/** meeting_save with the current values, except the given title / classification. */
const save = (meeting, title, classification) => `select public.meeting_save(m.id, m.row_version, 'alasan uji bersamaan', '${title}', m.purpose, t.code, m.org_node_id, ${classification}, m.mode, m.location, m.meeting_url, m.starts_at, m.ends_at, m.leader_id, m.notetaker_id, m.moderator_id, (select array_agg(user_id) from public.meeting_participants p where p.meeting_id = m.id), '[{"topic":"Satu"}]'::jsonb) from public.meetings m join public.meeting_types t on t.id = m.meeting_type_id where m.id = '${meeting}';`;
const SQL = {
  transfer: (from, to) => `select public.meeting_transfer_manager('${MEETING}', '${PEOPLE[from]}', '${PEOPLE[to]}');`,
  remove: (who) => `select public.meeting_remove_manager('${MEETING}', '${PEOPLE[who]}');`,
  cancel: () => `select public.meeting_cancel('${MEETING}', (select row_version from public.meetings where id = '${MEETING}'), 'alasan uji bersamaan');`,
  notetaker: (who) => `select public.meeting_set_notetaker('${MEETING}', (select row_version from public.meetings where id = '${MEETING}'), '${PEOPLE[who]}');`,
  deactivate: (who) => `select public.admin_set_user_active('${PEOPLE[who]}', false);`,
  demote: (who) => `select public.admin_set_user_role('${PEOPLE[who]}', 'staff');`,
  unassign: (who) => `select public.admin_set_user_assignments('${PEOPLE[who]}', '[]'::jsonb);`,
  directUnassign: (who) => `delete from public.user_assignments where user_id = '${PEOPLE[who]}';`,
  deleteUser: (who) => `select public.admin_delete_user('${PEOPLE[who]}');`,
  save: () => save(MEETING, "Judul Baru Bersamaan", "m.classification"),
  makeConfidential: () => save(INTERNAL, "Rapat Dijadikan Rahasia", "'rahasia'"),
  roster: () => `select public.meeting_save_roster('${MEETING}', (select row_version from public.meetings where id = '${MEETING}'), (select jsonb_agg(jsonb_build_object('user_id', user_id, 'attendance_status', attendance_status)) || jsonb_build_array(jsonb_build_object('user_id', '${PEOPLE.R}', 'attendance_status', 'Belum konfirmasi')) from public.meeting_participants where meeting_id = '${MEETING}'));`,
  advance: () => `select public.meeting_advance('${MEETING}', (select row_version from public.meetings where id = '${MEETING}'), 'berlangsung');`,
  attendance: () => `select public.meeting_set_attendance('${MEETING}', '${PEOPLE.F}', 'Hadir');`,
  grant: (who) => `select public.meeting_grant_access('${MEETING}', '${PEOPLE[who]}', null);`,
  revoke: (who) => `select public.meeting_revoke_access('${MEETING}', '${PEOPLE[who]}');`,
  add: (who) => `select public.meeting_add_manager('${MEETING}', '${PEOPLE[who]}');`,
  setNotetaker: (who) => `select public.meeting_set_notetaker('${MEETING}', (select row_version from public.meetings where id = '${MEETING}'), '${PEOPLE[who]}');`,
  minute: () => `select public.minute_save_draft('${MEETING}', null, '{"agendaNotes":[],"conclusion":"Isi uji","obstacles":"","recommendations":"","decisions":[]}'::jsonb);`,
  create: () => `select public.meeting_create(null, 'Rapat Rahasia Baru', null, 'rutin', '${unit}', 'rahasia', 'luring', 'R', null, now() + interval '2 days', now() + interval '49 hours', '${PEOPLE.F}', null, null, '{}'::uuid[], '[{"topic":"Satu"}]');`,
  recover: (who, to) => `select public.admin_deactivate_with_replacement('${PEOPLE[who]}', '[{"meeting_id":"${MEETING}","user_id":"${PEOPLE[to]}"}]'::jsonb);`,
};

function migrations() {
  const dir = join(root, "supabase", "migrations");
  return readdirSync(dir).sort().map((f) => readFileSync(variant && existsSync(join(variant, f)) ? join(variant, f) : join(dir, f), "utf8"));
}

async function start() {
  docker(["rm", "-f", CONTAINER]);
  const run = docker(["run", "-d", "--rm", "--name", CONTAINER, "-e", "POSTGRES_PASSWORD=throwaway-local-only", "postgres:17"]);
  if (run.status !== 0) throw new Error(run.stderr);
  for (let i = 0; i < 120; i++) {
    // The image restarts once during initialisation: require two consecutive successful queries.
    const ok = () => docker(["exec", CONTAINER, "psql", "-U", "postgres", "-h", "127.0.0.1", "-t", "-A", "-c", "select 1"]).stdout.trim() === "1";
    if (ok()) { await sleep(1500); if (ok()) break; }
    await sleep(500);
  }
  psqlOnce("postgres", "create database template_yp;");
  psqlOnce("template_yp", readFileSync(join(root, "supabase", "modules", "00-platform", "shim.sql"), "utf8"));
  for (const sql of migrations()) psqlOnce("template_yp", sql);

  unit = psqlOnce("template_yp", "select id from public.org_nodes where kind = 'departemen' order by code limit 1;");
  const seed = [
    "alter table public.profiles disable trigger profiles_end_sessions;",
    ...Object.entries(PEOPLE).map(([k, id]) => `insert into auth.users (id, email, raw_user_meta_data) values ('${id}', '${k}@x.test', '{"full_name":"Orang ${k}"}'); update public.profiles set role = '${k === "admin" ? "super_admin" : "manager"}' where id = '${id}';`),
    ...["F", "T", "R"].map((k) => `insert into public.user_assignments (user_id, org_node_id, position_id) select '${PEOPLE[k]}', '${unit}', id from public.positions where name = 'Manager';`),
    "alter table public.profiles enable trigger profiles_end_sessions;",
    // Rahasia meeting whose only responsible manager is F.
    `begin; insert into public.meetings (id, title, meeting_type_id, org_node_id, classification, mode, location, starts_at, ends_at, leader_id, created_by) select '${MEETING}', 'Rapat Rahasia Uji', id, '${unit}', 'rahasia', 'luring', 'R', now() + interval '1 day', now() + interval '25 hours', '${PEOPLE.F}', '${PEOPLE.F}' from public.meeting_types limit 1; insert into public.meeting_participants (meeting_id, user_id) values ('${MEETING}', '${PEOPLE.F}'); insert into public.meeting_managers (meeting_id, user_id) values ('${MEETING}', '${PEOPLE.F}'); commit;`,
  ];
  psqlOnce("template_yp", seed.join("\n"));
}

let database = 0;
/** An Internal meeting managed only by T, for the case that makes it confidential. */
const internalMeeting = () => `begin; insert into public.meetings (id, title, meeting_type_id, org_node_id, classification, mode, location, starts_at, ends_at, leader_id, created_by) select '${INTERNAL}', 'Rapat Internal Uji', id, '${unit}', 'internal', 'luring', 'R', now() + interval '1 day', now() + interval '25 hours', '${PEOPLE.F}', '${PEOPLE.F}' from public.meeting_types limit 1; insert into public.meeting_managers (meeting_id, user_id) values ('${INTERNAL}', '${PEOPLE.T}'); commit;`;

async function world(extraManagers = [], { internal = false } = {}) {
  const name = `case_${++database}`;
  psqlOnce("postgres", `create database ${name} template template_yp;`);
  if (internal) psqlOnce(name, internalMeeting());
  for (const k of extraManagers) psqlOnce(name, `insert into public.meeting_managers (meeting_id, user_id) values ('${MEETING}', '${PEOPLE[k]}');`);

  const a = new Session(name, "A");
  const b = new Session(name, "B");
  const state = () => JSON.parse(psqlOnce(name, `select jsonb_build_object(
      'orphans', (select count(*) from public.meetings m where m.classification = 'rahasia' and m.deleted_at is null and not public.has_eligible_manager(m.id, m.org_node_id)),
      'managers', (select coalesce(jsonb_agg(p.full_name order by p.full_name), '[]') from public.meeting_managers mm join public.profiles p on p.id = mm.user_id where mm.meeting_id = '${MEETING}' and public.is_eligible_manager(mm.user_id, (select org_node_id from public.meetings where id = mm.meeting_id))),
      'status', (select status from public.meetings where id = '${MEETING}'),
      'notetaker', (select notetaker_id is not null from public.meetings where id = '${MEETING}'));`));
  const waiting = () => Number(psqlOnce("postgres", `select count(*) from pg_stat_activity where datname = '${name}' and wait_event_type = 'Lock';`));

  // What a refused request must leave untouched (apart from the removal itself, which is already uncommitted in A).
  const fingerprint = () => psqlOnce(name, `select md5(coalesce((select string_agg(m::text, '|' order by m.id) from public.meetings m), '') || coalesce((select string_agg(p::text, '|' order by p.meeting_id, p.user_id) from public.meeting_participants p), '') || coalesce((select string_agg(a::text, '|' order by a.meeting_id, a.user_id) from public.meeting_access a), ''));`);

  return { name, a, b, state, waiting, fingerprint, close: () => { a.close(); b.close(); } };
}

/**
 * A runs its change and its commit-time checks (SET CONSTRAINTS ALL IMMEDIATE) without committing; B then runs and tries
 * to commit; then A commits. This is the overlap in which two checks could each miss the other's uncommitted change.
 * `forceA: false` leaves A's deferred checks for its commit, so B commits first.
 */
async function interleave(opts) {
  const w = await world(opts.managers, { internal: opts.internal });
  const first = await w.a.send(`${begin(opts.a.as)} ${opts.a.sql}${opts.forceA ? " set constraints all immediate;" : ""}`);
  const second = w.b.send(`${begin(opts.b.as)} ${opts.b.sql} commit;`);
  await sleep(900);
  const blocked = w.waiting() > 0;
  let aCommit;
  let bOut;

  if (blocked) {
    aCommit = await w.a.send("commit;");
    bOut = await second;
  } else {
    bOut = await second;
    aCommit = await w.a.send("commit;");
  }

  const result = { blocked, a: errorCode(first) ?? errorCode(aCommit) ?? "committed", b: errorCode(bOut) ?? "committed", ...w.state() };
  w.close();

  return result;
}

/* ------------------------------------------------ cases ------------------------------------------------ */

const results = [];
function record(group, name, r, ok) {
  results.push({ group, name, ok, r });
  console.log(`${ok ? "PASS" : "FAIL"} | ${group} | ${name} | A=${r.a} B=${r.b} blocked=${r.blocked} orphans=${r.orphans} managers=${r.managers.join("+") || "-"}${group === "G1" ? ` status=${r.status} notetaker=${r.notetaker}` : ""}`);
}

async function invariantCases() {
  // Pairs that could together remove every eligible manager. Each pair runs in both orders, with overlapping checks and
  // with a plain commit order. The only requirement on the committed state: no orphaned Rahasia meeting.
  const pairs = [
    ["creation of a confidential meeting vs deactivation of its creator", [], { as: "R", sql: SQL.create() }, { as: "admin", sql: SQL.deactivate("R") }],
    ["making a meeting confidential vs deactivation of its only manager", [], { as: "T", sql: SQL.makeConfidential() }, { as: "admin", sql: SQL.deactivate("T") }],
    ["transfer vs deactivation", [], { as: "F", sql: SQL.transfer("F", "T") }, { as: "admin", sql: SQL.deactivate("T") }],
    ["transfer vs role change", [], { as: "F", sql: SQL.transfer("F", "T") }, { as: "admin", sql: SQL.demote("T") }],
    ["transfer vs assignment change", [], { as: "F", sql: SQL.transfer("F", "T") }, { as: "admin", sql: SQL.unassign("T") }],
    ["transfer vs direct assignment delete", [], { as: "F", sql: SQL.transfer("F", "T") }, { as: "admin", sql: SQL.directUnassign("T") }],
    ["transfer vs permanent delete", [], { as: "F", sql: SQL.transfer("F", "T") }, { as: "admin", sql: SQL.deleteUser("T") }],
    ["removal vs deactivation", ["T"], { as: "T", sql: SQL.remove("F") }, { as: "admin", sql: SQL.deactivate("T") }],
    ["removal vs role change", ["T"], { as: "T", sql: SQL.remove("F") }, { as: "admin", sql: SQL.demote("T") }],
    ["removal vs assignment change", ["T"], { as: "T", sql: SQL.remove("F") }, { as: "admin", sql: SQL.unassign("T") }],
    ["two admin changes (deactivate F, demote T)", ["T"], { as: "admin", sql: SQL.deactivate("F") }, { as: "admin", sql: SQL.demote("T") }],
    ["mutual removal", ["T"], { as: "F", sql: SQL.remove("T") }, { as: "T", sql: SQL.remove("F") }],
    ["both remove themselves", ["T"], { as: "F", sql: SQL.remove("F") }, { as: "T", sql: SQL.remove("T") }],
    ["recovery vs transfer to another", [], { as: "F", sql: SQL.transfer("F", "T") }, { as: "admin", sql: SQL.recover("F", "R") }],
    ["recovery vs deactivation of the replacement", [], { as: "admin", sql: SQL.recover("F", "R") }, { as: "admin", sql: SQL.deactivate("R") }],
  ];

  for (const [name, managers, one, two] of pairs) {
    for (const [order, a, b] of [["order 1", one, two], ["order 2", two, one]]) {
      for (const forceA of [true, false]) {
        const r = await interleave({ managers, a, b, forceA, internal: name.startsWith("making a meeting confidential") });
        record("invariant", `${name}, ${order}, ${forceA ? "overlapping checks" : "plain commit order"}`, r, r.orphans === 0);
      }
    }
  }
}

async function authorityCases() {
  // G1: F removes manager T while T's cancel / notetaker request is in flight. T's mutation must be refused.
  for (const [name, sql, unchanged] of [
    ["cancel while being removed", SQL.cancel(), (s) => s.status === "dijadwalkan"],
    ["set notetaker while being removed", SQL.notetaker("R"), (s) => s.notetaker === false],
  ]) {
    const w = await world(["T"]);
    await w.a.send(`${begin("F")} ${SQL.remove("T")}`); // holds the meeting row, not yet committed
    const second = w.b.send(`${begin("T")} ${sql} commit;`); // passes the first check, then waits for the row
    await sleep(900);
    const blocked = w.waiting() > 0;
    const aOut = await w.a.send("commit;");
    const bOut = await second;
    const r = { blocked, a: errorCode(aOut) ?? "committed", b: errorCode(bOut) ?? "committed", ...w.state() };
    record("G1", name, r, blocked && r.a === "committed" && r.b === "42501" && unchanged(r));
    w.close();
  }

  // Every other function that changes a meeting, its visibility, its minute or its managers.
  const snapshot = (w) => w.fingerprint();
  for (const [name, sql] of [
    ["edit while being removed", SQL.save()],
    ["roster change while being removed", SQL.roster()],
    ["start while being removed", SQL.advance()],
    ["set another's attendance while being removed", SQL.attendance()],
    ["grant while being removed", SQL.grant("R")],
    ["revoke while being removed", SQL.revoke("R")],
    ["add manager while being removed", SQL.add("R")],
    ["transfer while being removed", SQL.transfer("F", "R")],
  ]) {
    const w = await world(["T"]);
    if (name.startsWith("revoke")) psqlOnce(w.name, `insert into public.meeting_access (meeting_id, user_id, granted_by) values ('${MEETING}', '${PEOPLE.R}', '${PEOPLE.F}');`);
    await w.a.send(`${begin("F")} ${SQL.remove("T")}`);
    const second = w.b.send(`${begin("T")} ${sql} commit;`);
    await sleep(900);
    const blocked = w.waiting() > 0;
    const before = snapshot(w);
    const aOut = await w.a.send("commit;");
    const bOut = await second;
    const r = { blocked, a: errorCode(aOut) ?? "committed", b: errorCode(bOut) ?? "committed", ...w.state() };
    const after = snapshot(w);
    record("G1", name, r, blocked && r.a === "committed" && r.b === "42501" && before === after);
    w.close();
  }

  // The minute writer is the notetaker: replacing them while they save must refuse the save.
  {
    const w = await world(["T"]);
    psqlOnce(w.name, `update public.meetings set notetaker_id = '${PEOPLE.T}' where id = '${MEETING}'; insert into public.meeting_participants (meeting_id, user_id) values ('${MEETING}', '${PEOPLE.T}') on conflict do nothing;`);
    await w.a.send(`${begin("F")} ${SQL.setNotetaker("R")}`);
    const second = w.b.send(`${begin("T")} ${SQL.minute()} commit;`);
    await sleep(900);
    const blocked = w.waiting() > 0;
    const aOut = await w.a.send("commit;");
    const bOut = await second;
    const r = { blocked, a: errorCode(aOut) ?? "committed", b: errorCode(bOut) ?? "committed", ...w.state() };
    record("G1", "minute save while being replaced as notetaker", r, blocked && r.b === "42501" && Number(psqlOnce(w.name, "select count(*) from public.meeting_minutes;")) === 0);
    w.close();
  }

  // Reverse order: the mutation holds the row first; it was authorised when it ran, and the removal follows it.
  const w = await world(["T"]);
  await w.a.send(`${begin("T")} ${SQL.cancel()}`);
  const second = w.b.send(`${begin("F")} ${SQL.remove("T")} commit;`);
  await sleep(900);
  const blocked = w.waiting() > 0;
  const aOut = await w.a.send("commit;");
  const bOut = await second;
  const r = { blocked, a: errorCode(aOut) ?? "committed", b: errorCode(bOut) ?? "committed", ...w.state() };
  record("G1", "cancel first, removal waits", r, blocked && r.a === "committed" && r.b === "committed" && r.status === "dibatalkan" && r.orphans === 0);
  w.close();
}

/** G2: aturan kehadiran terhadap persetujuan notulen dan dimulainya rapat; keduanya mengunci baris rapat. */
async function attendanceCases() {
  const content = '{"agendaNotes":[],"conclusion":"Isi uji","obstacles":"","recommendations":"","decisions":[]}';
  const version = "(select row_version from public.meeting_minutes where meeting_id = '" + MEETING + "')";
  const approve = `select public.minute_review('${MEETING}', ${version}, 'approve', null);`;
  const attend = (status, note) => `select public.meeting_set_attendance('${MEETING}', '${PEOPLE.F}', '${status}'${note ? `, '${note}'` : ""});`;
  const stored = (w) => psqlOnce(w.name, `select attendance_status from public.meeting_participants where meeting_id = '${MEETING}' and user_id = '${PEOPLE.F}';`);

  /** Rapat dengan notulis T dan notulen yang menunggu tinjauan pimpinan F. */
  const submitted = async () => {
    const w = await world(["T"]);
    psqlOnce(w.name, `update public.meetings set notetaker_id = '${PEOPLE.T}' where id = '${MEETING}'; insert into public.meeting_participants (meeting_id, user_id) values ('${MEETING}', '${PEOPLE.T}') on conflict do nothing;`);
    psqlOnce(w.name, `${begin("F")} ${SQL.advance()} commit;`);
    psqlOnce(w.name, `${begin("T")} select public.minute_submit('${MEETING}', 0, '${content}'::jsonb); commit;`);

    return w;
  };
  const pair = async (name, w, first, second, ok) => {
    const firstOut = await w.a.send(`${begin("F")} ${first}`);
    if (errorCode(firstOut)) console.log(name, "| first statement:", firstOut.slice(0, 300));
    const pending = w.b.send(`${begin("F")} ${second} commit;`);
    await sleep(900);
    const blocked = w.waiting() > 0;
    const aOut = await w.a.send("commit;");
    const bOut = await pending;
    const r = { blocked, a: errorCode(aOut) ?? "committed", b: errorCode(bOut) ?? "committed", ...w.state() };
    record("G2", name, r, blocked && !errorCode(firstOut) && r.a === "committed" && ok(r, w));
    w.close();
  };

  await pair("own attendance waits for minute approval, then is refused", await submitted(), approve, attend("Tidak hadir"), (r, w) => r.b === "55000" && stored(w) === "Belum konfirmasi");
  await pair("roster save waits for minute approval, then is refused", await submitted(), approve, SQL.roster(), (r) => r.b === "55000");
  await pair("minute approval waits for an earlier attendance change", await submitted(), attend("Hadir"), approve, (r, w) => r.b === "committed" && stored(w) === "Hadir");
  await pair("Terlambat waits for the meeting to start, then is accepted", await world(), SQL.advance(), attend("Terlambat"), (r, w) => r.b === "committed" && stored(w) === "Terlambat");
}

/** G3: akses sementara: keputusan, pencabutan, dan penyapuan kedaluwarsa pada permintaan yang sama dari koneksi berbeda. */
async function accessCases() {
  const ACCESS = "00000000-0000-4000-a000-000000000001";
  const row = (status, expires) => `insert into public.meeting_minutes (meeting_id, status, content, created_by, updated_by) values ('${MEETING}', 'draft', '{}'::jsonb, '${PEOPLE.R}', '${PEOPLE.R}') on conflict do nothing; insert into public.temp_access (id, requester_id, meeting_id, reason, status, decided_by, decided_at, expires_at) values ('${ACCESS}', '${PEOPLE.R}', '${MEETING}', 'uji bersamaan', '${status}', ${status === "requested" ? "null" : `'${PEOPLE.admin}'`}, ${status === "requested" ? "null" : "now()"}, ${expires});`;
  const decide = (approve) => `select public.temp_access_decide('${ACCESS}', ${approve}, 4);`;
  const revoke = `select public.temp_access_revoke('${ACCESS}');`;
  const sweep = "select public.temp_access_sweep();";
  const status = (w) => psqlOnce(w.name, `select status from public.temp_access where id = '${ACCESS}';`);
  const endedAudits = (w) => Number(psqlOnce(w.name, "select count(*) from public.audit_logs where action = 'Akses sementara berakhir';"));
  const visible = (w) => psqlOnce(w.name, `${begin("R")} select count(*) from public.meetings where id = '${MEETING}'; rollback;`).split("\n").pop();

  const pair = async (name, setup, first, second, check) => {
    const w = await world();
    psqlOnce(w.name, setup);
    const firstOut = await w.a.send(`${begin("admin")} ${first}`);
    const pending = w.b.send(`${begin("admin")} ${second} commit;`);
    await sleep(900);
    const blocked = w.waiting() > 0;
    const aOut = await w.a.send("commit;");
    const bOut = await pending;
    const r = { blocked, a: errorCode(firstOut) ?? errorCode(aOut) ?? "committed", b: errorCode(bOut) ?? "committed", orphans: 0, managers: [] };
    record("G3", name, r, check(r, w, blocked));
    w.close();
  };

  await pair("two decisions at once: the second is refused", row("requested", "null"), decide(true), decide(false), (r, w, blocked) => blocked && r.a === "committed" && r.b === "YP001" && status(w) === "approved" && visible(w) === "1");
  await pair("approve, then a revoke that waits for it, takes effect", row("requested", "null"), decide(true), revoke, (r, w, blocked) => blocked && r.a === "committed" && r.b === "committed" && status(w) === "revoked" && visible(w) === "0");
  await pair("sweep and a revoke of an expired grant: revoke is refused, one audit", row("approved", "now() - interval '1 minute'"), sweep, revoke, (r, w, blocked) => blocked && r.a === "committed" && r.b === "YP001" && status(w) === "expired" && endedAudits(w) === 1 && visible(w) === "0");
  await pair("two sweeps at once: no waiting, exactly one audit", row("approved", "now() - interval '1 minute'"), sweep, sweep, (r, w, blocked) => !blocked && r.a === "committed" && r.b === "committed" && status(w) === "expired" && endedAudits(w) === 1);
  await pair("an expired grant gives no access even before it is swept", row("approved", "now() - interval '1 minute'"), "select 1;", "select 1;", (r, w) => status(w) === "approved" && visible(w) === "0");
  await pair("a live grant gives read access until it ends", row("approved", "now() + interval '1 hour'"), "select 1;", "select 1;", (r, w) => status(w) === "approved" && visible(w) === "1");

  // Penyerahan draf: dua pengelola menerima bersamaan, dan penerimaan melawan penarikan oleh pengirim.
  const HANDOFF = "00000000-0000-4000-a000-0000000000b1";
  const handoffRace = async (name, firstWho, firstSql, secondWho, secondSql, check) => {
    const w = await world(["T"]);
    psqlOnce(w.name, `insert into public.draft_handoffs (id, sender_id, meeting_id, payload) values ('${HANDOFF}', '${PEOPLE.R}', '${MEETING}', '{"title":"x"}');`);
    const firstOut = await w.a.send(`${begin(firstWho)} ${firstSql}`);
    const pending = w.b.send(`${begin(secondWho)} ${secondSql} commit;`);
    await sleep(900);
    const blocked = w.waiting() > 0;
    const aOut = await w.a.send("commit;");
    const bOut = await pending;
    const r = { blocked, a: errorCode(firstOut) ?? errorCode(aOut) ?? "committed", b: errorCode(bOut) ?? "committed", orphans: 0, managers: [] };
    const state = () => psqlOnce(w.name, `select status || '|' || (select count(*) from public.work_drafts where kind = 'meeting_edit' and subject_id = '${MEETING}') || '|' || payload::text from public.draft_handoffs where id = '${HANDOFF}';`);
    record("G3", name, r, check(r, state(), blocked));
    w.close();
  };
  await handoffRace("two managers accept at once: one wins, one draft", "F", `select public.handoff_accept('${HANDOFF}');`, "T", `select public.handoff_accept('${HANDOFF}');`, (r, st, blocked) => blocked && r.a === "committed" && r.b === "YP001" && st === "accepted|1|{}");
  await handoffRace("accept waits for the sender's withdrawal, then is refused", "R", `select public.handoff_withdraw('${HANDOFF}');`, "F", `select public.handoff_accept('${HANDOFF}');`, (r, st, blocked) => blocked && r.a === "committed" && r.b === "YP001" && st === "withdrawn|0|{}");
  await handoffRace("withdrawal waits for an accept, then is refused", "F", `select public.handoff_accept('${HANDOFF}');`, "R", `select public.handoff_withdraw('${HANDOFF}');`, (r, st, blocked) => blocked && r.a === "committed" && r.b === "YP001" && st === "accepted|1|{}");
}

try {
  await start();
  console.log(`server ${psqlOnce("postgres", "show server_version;")} | isolation ${psqlOnce("postgres", "show default_transaction_isolation;")} | variant ${variant ?? "current migrations"}`);
  await authorityCases();
  await invariantCases();
  await attendanceCases();
  await accessCases();
  const failed = results.filter((x) => !x.ok);
  const codes = results.flatMap((x) => [x.r.a, x.r.b]).reduce((m, c) => ((m[c] = (m[c] ?? 0) + 1), m), {});
  console.log(`\nTOTAL ${results.length} cases: ${results.length - failed.length} passed, ${failed.length} failed | outcomes ${JSON.stringify(codes)}`);
  process.exitCode = failed.length ? 1 : 0;
} finally {
  docker(["rm", "-f", CONTAINER]);
}
