/** Isi halaman mana yang sedang dibuka, untuk pengawas akses. Halaman daftar atau "baru" tidak punya sasaran. */
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

export function pageTarget(pathname: string): { kind: "meeting" | "action"; id: string } | null {
  const meeting = new RegExp(`^/(?:meetings|minutes|shared-meetings)/(${UUID})(?:/edit)?$`, "i").exec(pathname);

  if (meeting) return { kind: "meeting", id: meeting[1] };

  const action = new RegExp(`^/action-items/(${UUID})$`, "i").exec(pathname);

  return action ? { kind: "action", id: action[1] } : null;
}
