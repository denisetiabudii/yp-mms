/** Usulan unit ke CEO (migrasi 20270125000000). Padanan jenis di fungsi unit_propose. */
export const PROPOSAL_KINDS = [
  { value: "beri_jabatan", label: "Beri jabatan", needsPerson: true, needsPosition: true },
  { value: "lepas_jabatan", label: "Lepas jabatan", needsPerson: true, needsPosition: true },
  { value: "undang", label: "Undang orang baru", needsPerson: false, needsPosition: true },
  { value: "nonaktifkan", label: "Nonaktifkan akun", needsPerson: true, needsPosition: false },
  { value: "aktifkan", label: "Aktifkan akun", needsPerson: true, needsPosition: false },
  { value: "hapus", label: "Hapus akun", needsPerson: true, needsPosition: false },
] as const;

export type ProposalKind = (typeof PROPOSAL_KINDS)[number]["value"];

export type ProposalInput = { kind: ProposalKind; node: string; position: string; user: string; email: string; name: string; reason: string };

export type ProposalPerson = { id: string; name: string; isActive: boolean; onlyHere: boolean; assignments: { nodeId: string; positionId: string; positionName: string }[] };

export type ProposalOptions = {
  nodes: { id: string; path: string }[];
  positions: { nodeId: string; positionId: string; name: string }[];
  people: ProposalPerson[];
};
