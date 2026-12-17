/**
 * Skenario wewenang akses dan penanggung jawab rapat. SATU daftar, dijalankan terhadap Mode Demo (tests/unit) dan
 * terhadap database (tests/db): hasil bisnisnya harus sama.
 *
 * Pelaku: creator = Manager Program (pembuat); second = Direktur LAZ; grantee = Manager Program yang hanya diberi izin;
 * member = Manager Program yang hanya peserta; outsider = Manager Keuangan (di luar cakupan); leader = Pimpinan Rapat;
 * staff = peserta; other = Staff tak terlibat; admin = Super Admin; ceo = CEO.
 */
export const CAST = ["creator", "second", "grantee", "member", "outsider", "leader", "staff", "other", "admin", "ceo"] as const;
export type Who = (typeof CAST)[number];

export type Outcome = "ok" | "forbidden" | "not_found" | "invalid" | "last_manager";

export type Step =
  | { do: "grant" | "grantEdit" | "revoke" | "add" | "remove" | "primary"; by: Who; target: Who; expect: Outcome; why: string }
  | { do: "transfer"; by: Who; from: Who; target: Who; expect: Outcome; why: string }
  | { do: "cancel" | "removeParticipant"; by: Who; expect: Outcome; why: string }
  | { do: "deactivate" | "reactivate" | "demote" | "unassign"; target: Who; expect: Outcome; why: string }
  | { do: "recover"; by: Who; target: Who; replacement: Who | null; expect: Outcome; why: string }
  | { do: "views" | "managesAccess" | "manages"; target: Who; expect: boolean; why: string };

/** Rapat Rahasia dibuat creator; leader memimpin; member dan staff peserta. */
export const CONFIDENTIAL: Step[] = [
  { do: "managesAccess", target: "creator", expect: true, why: "creator is responsible" },
  { do: "views", target: "creator", expect: true, why: "responsibility gives view without being a participant" },
  { do: "grant", by: "creator", target: "grantee", expect: "ok", why: "responsible manager grants" },
  { do: "grant", by: "creator", target: "other", expect: "ok", why: "responsible manager grants" },
  { do: "views", target: "grantee", expect: true, why: "grant gives view" },
  { do: "managesAccess", target: "grantee", expect: false, why: "grant never gives access authority" },
  { do: "manages", target: "grantee", expect: false, why: "grant never gives meeting management" },
  { do: "grant", by: "grantee", target: "ceo", expect: "forbidden", why: "grant-only manager cannot delegate" },
  { do: "revoke", by: "grantee", target: "other", expect: "forbidden", why: "grant-only manager cannot revoke" },
  { do: "add", by: "grantee", target: "grantee", expect: "forbidden", why: "grant-only manager cannot take responsibility" },
  { do: "remove", by: "grantee", target: "creator", expect: "forbidden", why: "grant-only manager cannot remove" },
  { do: "cancel", by: "grantee", expect: "forbidden", why: "grant-only manager cannot cancel" },
  { do: "removeParticipant", by: "grantee", expect: "forbidden", why: "grant-only manager cannot change the roster" },
  { do: "views", target: "member", expect: true, why: "participant views" },
  { do: "grant", by: "member", target: "ceo", expect: "forbidden", why: "participating manager cannot manage access" },
  { do: "removeParticipant", by: "member", expect: "forbidden", why: "confidential roster belongs to responsible managers" },
  { do: "cancel", by: "member", expect: "forbidden", why: "confidential meeting is managed by responsible managers only" },
  { do: "grant", by: "staff", target: "ceo", expect: "forbidden", why: "ordinary participant" },
  { do: "grant", by: "leader", target: "ceo", expect: "forbidden", why: "leader without responsibility" },
  { do: "grant", by: "admin", target: "admin", expect: "not_found", why: "super admin has no workflow authority" },
  { do: "grant", by: "ceo", target: "ceo", expect: "forbidden", why: "ceo sees every meeting but does not manage its access" },
  { do: "grant", by: "outsider", target: "ceo", expect: "not_found", why: "out of scope and uninvolved" },
  { do: "grant", by: "creator", target: "outsider", expect: "invalid", why: "access stays inside the meeting's unit" },
  { do: "grant", by: "outsider", target: "ceo", expect: "not_found", why: "a refused grant gives nothing" },
  { do: "add", by: "creator", target: "outsider", expect: "invalid", why: "out-of-scope manager is not eligible" },
  { do: "add", by: "creator", target: "admin", expect: "invalid", why: "super admin is not eligible" },
  { do: "add", by: "creator", target: "leader", expect: "invalid", why: "role is not a manager role" },
  { do: "remove", by: "creator", target: "creator", expect: "invalid", why: "nobody removes themselves" },
  { do: "managesAccess", target: "creator", expect: true, why: "refused removal changes nothing" },
  { do: "add", by: "creator", target: "second", expect: "ok", why: "designate a second responsible manager" },
  { do: "revoke", by: "second", target: "other", expect: "ok", why: "designated manager revokes" },
  { do: "views", target: "other", expect: false, why: "revoked" },
  { do: "remove", by: "second", target: "creator", expect: "forbidden", why: "an ordinary manager cannot remove the primary" },
  { do: "remove", by: "second", target: "second", expect: "forbidden", why: "an ordinary manager cannot remove anyone, themselves included" },
  { do: "add", by: "second", target: "member", expect: "forbidden", why: "only the primary appoints managers" },
  { do: "primary", by: "second", target: "second", expect: "forbidden", why: "only the primary moves the primary role" },
  { do: "primary", by: "creator", target: "outsider", expect: "invalid", why: "ineligible primary" },
  { do: "primary", by: "creator", target: "second", expect: "ok", why: "primary hands the role over" },
  { do: "managesAccess", target: "creator", expect: true, why: "former primary stays an ordinary manager" },
  { do: "remove", by: "creator", target: "second", expect: "forbidden", why: "former primary cannot remove the new one" },
  { do: "remove", by: "second", target: "creator", expect: "ok", why: "the new primary removes an ordinary manager" },
  { do: "views", target: "creator", expect: false, why: "creator without responsibility, grant or involvement" },
  { do: "remove", by: "second", target: "second", expect: "invalid", why: "the primary cannot remove self" },
  { do: "transfer", by: "second", from: "second", target: "outsider", expect: "invalid", why: "ineligible replacement" },
  { do: "managesAccess", target: "second", expect: true, why: "failed transfer changes nothing" },
  { do: "transfer", by: "second", from: "second", target: "member", expect: "ok", why: "atomic transfer" },
  { do: "managesAccess", target: "member", expect: true, why: "replacement has authority" },
  { do: "managesAccess", target: "second", expect: false, why: "previous manager lost authority" },
  { do: "deactivate", target: "member", expect: "last_manager", why: "sole manager cannot be deactivated" },
  { do: "demote", target: "member", expect: "invalid", why: "the role follows the position and cannot be lowered by hand (losing it needs the assignment removed: see unassign)" },
  { do: "unassign", target: "member", expect: "last_manager", why: "sole manager cannot lose the scope" },
  { do: "add", by: "member", target: "second", expect: "ok", why: "cover before the change" },
  { do: "deactivate", target: "member", expect: "ok", why: "another manager covers" },
  { do: "managesAccess", target: "member", expect: false, why: "deactivated account keeps no authority" },
  { do: "views", target: "member", expect: false, why: "deactivated account sees nothing" },
  { do: "remove", by: "second", target: "second", expect: "invalid", why: "still cannot remove self, even as stand-in primary" },
  { do: "deactivate", target: "second", expect: "last_manager", why: "now the only active manager" },
  { do: "reactivate", target: "member", expect: "ok", why: "reactivation" },
  { do: "managesAccess", target: "member", expect: true, why: "responsibility returns with the account (like its role)" },
];

/** Rapat Internal yang sama susunannya: pengelola dalam cakupan tetap mengelola rapat, tetapi bukan akses. */
export const INTERNAL: Step[] = [
  { do: "manages", target: "second", expect: false, why: "only the meeting's managers change it, even when not confidential" },
  { do: "managesAccess", target: "second", expect: false, why: "but is not responsible for access" },
  { do: "grant", by: "second", target: "other", expect: "forbidden", why: "access needs responsibility" },
  { do: "grant", by: "creator", target: "outsider", expect: "invalid", why: "access stays inside the meeting's unit" },
  { do: "grant", by: "creator", target: "other", expect: "ok", why: "creator grants" },
  { do: "manages", target: "other", expect: false, why: "grant gives view only" },
  { do: "cancel", by: "other", expect: "forbidden", why: "grant gives view only" },
  { do: "cancel", by: "second", expect: "forbidden", why: "a manager of the unit is not a manager of this meeting" },
  { do: "grantEdit", by: "creator", target: "member", expect: "ok", why: "edit permission is given explicitly" },
  { do: "manages", target: "member", expect: true, why: "an edit grant may change the meeting" },
  { do: "managesAccess", target: "member", expect: false, why: "but never manages access" },
  { do: "revoke", by: "member", target: "other", expect: "forbidden", why: "an editor cannot revoke" },
  { do: "cancel", by: "member", expect: "forbidden", why: "an editor never cancels" },
  { do: "add", by: "creator", target: "second", expect: "ok", why: "a second manager" },
  { do: "manages", target: "second", expect: true, why: "a second manager changes the meeting" },
  { do: "cancel", by: "second", expect: "forbidden", why: "only the primary cancels" },
  { do: "cancel", by: "creator", expect: "ok", why: "the primary cancels" },
];

/** Pemulihan: creator adalah satu-satunya penanggung jawab rapat Rahasia dan akunnya tidak tersedia atau diretas. */
export const RECOVERY: Step[] = [
  { do: "deactivate", target: "creator", expect: "last_manager", why: "plain deactivation is refused" },
  { do: "recover", by: "member", target: "creator", replacement: "second", expect: "forbidden", why: "only a super admin can recover" },
  { do: "recover", by: "admin", target: "creator", replacement: null, expect: "invalid", why: "a replacement is mandatory" },
  { do: "recover", by: "admin", target: "creator", replacement: "outsider", expect: "invalid", why: "out-of-scope replacement" },
  { do: "recover", by: "admin", target: "creator", replacement: "staff", expect: "invalid", why: "role not eligible" },
  { do: "recover", by: "admin", target: "creator", replacement: "admin", expect: "invalid", why: "super admin cannot take it" },
  { do: "managesAccess", target: "creator", expect: true, why: "refused recoveries change nothing" },
  { do: "recover", by: "admin", target: "creator", replacement: "second", expect: "ok", why: "replacement and deactivation together" },
  { do: "managesAccess", target: "second", expect: true, why: "replacement has authority" },
  { do: "views", target: "creator", expect: false, why: "deactivated" },
  { do: "managesAccess", target: "admin", expect: false, why: "super admin gains no authority" },
  { do: "manages", target: "admin", expect: false, why: "super admin gains no workflow" },
  { do: "views", target: "admin", expect: false, why: "super admin gains no view" },
  { do: "grant", by: "admin", target: "admin", expect: "not_found", why: "super admin cannot grant" },
  { do: "reactivate", target: "creator", expect: "ok", why: "reactivation" },
  { do: "managesAccess", target: "creator", expect: false, why: "transferred responsibility does not come back" },
  { do: "views", target: "creator", expect: false, why: "no longer responsible, involved or granted" },
];
