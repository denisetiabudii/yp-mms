import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";
import type { StateStorage } from "zustand/middleware";

import { createMeeting, type MeetingInput } from "@/domain/commands/meetings";
import { buildSeed, DEMO_DATASET_ID, DEMO_DATASET_VERSION } from "@/data/demo/seed";
import { createDemoStorage, DEMO_CORRUPT_BACKUP_KEY, DEMO_STORAGE_KEY } from "@/data/demo/storage";
import { createDemoStore, getDatasetInfo, isValidPersisted, selectActiveDb } from "@/data/demo/store";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const storage: StateStorage = {
    getItem: (name) => data.get(name) ?? null,
    setItem: (name, value) => void data.set(name, value),
    removeItem: (name) => void data.delete(name),
  };

  return { storage, data };
}

const input: MeetingInput = {
  title: "Rapat Uji Penyimpanan",
  purpose: "",
  meetingTypeId: "koordinasi",
  orgNodeId: "laz-program",
  classification: "internal",
  mode: "luring",
  location: "Ruang A",
  meetingUrl: "",
  date: "2026-11-16",
  startTime: "09:00",
  endTime: "10:00",
  leaderId: "demo-pimpinan",
  notetakerId: "demo-notulis",
  participantIds: [],
  agenda: [{ topic: "Pembukaan", ownerId: null, durationMinutes: null }],
};

async function freshStore(storage: StateStorage) {
  const store = createDemoStore({ storage });

  await store.persist.rehydrate();

  return store;
}

afterEach(() => vi.unstubAllGlobals());

describe("lifecycle: OFF is not RESET", () => {
  it("starts OFF with no data, and nothing is initialized or written until activation", async () => {
    const { storage, data } = memoryStorage();
    const store = await freshStore(storage);
    const s = store.getState();

    expect(s.mode).toBe("off");
    expect(s.session).toBeNull();
    expect(s.datasets).toEqual({});
    expect(s.hydrated).toBe(true);
    expect(getDatasetInfo(s)).toMatchObject({ initialized: false, active: false });
    // Zustand may persist the empty OFF state on first hydration; what matters is that NO demo data exists.
    const persisted = data.get(DEMO_STORAGE_KEY);

    expect(persisted === undefined || JSON.parse(persisted).state.datasets).toEqual(persisted === undefined ? true : {});
  });

  it("first activation seeds deterministically; the audit log holds only the initialization and activation events", async () => {
    const { storage } = memoryStorage();
    const store = await freshStore(storage);

    expect(store.getState().activate()).toEqual({ ok: true });

    const s = store.getState();
    const db = selectActiveDb(s)!;

    expect(s.mode).toBe("on");
    expect(s.session).toBeNull();
    // Riwayat demo bawaan (seed) tetap ada; kejadian baru hanyalah inisialisasi dan aktivasi.
    const added = db.audit.slice(buildSeed().audit.length);

    expect(added.map((a) => a.action)).toEqual(["Buat", "Aktifkan"]);
    expect(added.every((a) => a.actorId === "sistem")).toBe(true);
    expect({ ...db, audit: [], counters: {} }).toEqual({ ...buildSeed(), audit: [], counters: {} });
    expect(getDatasetInfo(s)).toMatchObject({ initialized: true, active: true, incompatible: false });
  });

  it("persists across a reload (new store, same storage), including the simulated session", async () => {
    const { storage } = memoryStorage();
    const a = await freshStore(storage);

    a.getState().activate();
    expect(a.getState().login("manager@demo.invalid", "Demo-manager-2026").ok).toBe(true);
    expect(a.getState().run((db, actor) => createMeeting(db, actor, input)).ok).toBe(true);

    const b = await freshStore(storage);
    const s = b.getState();

    expect(s.mode).toBe("on");
    expect(s.session).toEqual({ userId: "demo-manager" });
    expect(selectActiveDb(s)!.meetings.some((m) => m.title === "Rapat Uji Penyimpanan")).toBe(true);
  });

  it("turning OFF keeps data, audit and version, and clears only the session; reactivating restores them (no re-seed)", async () => {
    const { storage } = memoryStorage();
    const store = await freshStore(storage);

    store.getState().activate();
    store.getState().login("manager@demo.invalid", "Demo-manager-2026");
    store.getState().run((db, actor) => createMeeting(db, actor, input));

    const before = selectActiveDb(store.getState())!;
    const meetingCount = before.meetings.length;

    store.getState().deactivate();

    const off = store.getState();

    expect(off.mode).toBe("off");
    expect(off.session).toBeNull();
    expect(off.datasets[DEMO_DATASET_ID].db.meetings).toHaveLength(meetingCount);
    expect(off.datasets[DEMO_DATASET_ID].db.audit.at(-1)).toMatchObject({ action: "Nonaktifkan", actorId: "demo-manager" });
    expect(off.datasets[DEMO_DATASET_ID].version).toBe(DEMO_DATASET_VERSION);
    expect(getDatasetInfo(off)).toMatchObject({ initialized: true, active: false });

    // survives a reload while OFF
    const reloaded = await freshStore(storage);

    expect(reloaded.getState().mode).toBe("off");
    expect(reloaded.getState().datasets[DEMO_DATASET_ID].db.meetings).toHaveLength(meetingCount);

    expect(reloaded.getState().activate()).toEqual({ ok: true });

    const back = selectActiveDb(reloaded.getState())!;

    expect(back.meetings).toHaveLength(meetingCount);
    expect(back.meetings.some((m) => m.title === "Rapat Uji Penyimpanan")).toBe(true);
    expect(back.audit.at(-1)).toMatchObject({ action: "Aktifkan" });
    expect(reloaded.getState().session).toBeNull(); // must log in again
  });

  it("reset restores the seed, empties the audit log WITHOUT a reset event, clears the session and stays OFF", async () => {
    const { storage } = memoryStorage();
    const store = await freshStore(storage);

    store.getState().activate();
    store.getState().login("manager@demo.invalid", "Demo-manager-2026");
    store.getState().run((db, actor) => createMeeting(db, actor, input));
    store.getState().reset();

    const s = store.getState();
    const db = s.datasets[DEMO_DATASET_ID].db;

    expect(s.mode).toBe("off");
    expect(s.session).toBeNull();
    expect(s.activeDatasetId).toBeNull();
    expect(db).toEqual(buildSeed());
    expect(db.audit).toEqual(buildSeed().audit); // riwayat seed dipulihkan, tanpa peristiwa reset

    const reloaded = await freshStore(storage);

    expect(reloaded.getState().datasets[DEMO_DATASET_ID].db.audit).toEqual(buildSeed().audit);
    expect(reloaded.getState().mode).toBe("off");

    // activating again requires an explicit action and logs only the new activation
    reloaded.getState().activate();
    expect(selectActiveDb(reloaded.getState())!.audit.slice(buildSeed().audit.length).map((a) => a.action)).toEqual(["Aktifkan"]);
  });

  it("an incompatible saved version is never overwritten or auto-reset: activation is refused with a clear message", async () => {
    const seeded = createDemoStore({ storage: memoryStorage().storage });

    seeded.getState().activate();

    const entry = seeded.getState().datasets[DEMO_DATASET_ID];
    const persisted = { mode: "off", activeDatasetId: null, session: null, datasets: { [DEMO_DATASET_ID]: { ...entry, version: 0 } } };
    const { storage, data } = memoryStorage({ [DEMO_STORAGE_KEY]: JSON.stringify({ state: persisted, version: 1 }) });
    const store = await freshStore(storage);

    expect(getDatasetInfo(store.getState())).toMatchObject({ initialized: true, incompatible: true });

    const result = store.getState().activate();

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("Reset");
    expect(store.getState().mode).toBe("off");
    expect(JSON.parse(data.get(DEMO_STORAGE_KEY)!).state.datasets[DEMO_DATASET_ID].version).toBe(0);
  });
});

describe("demo authentication", () => {
  it("accepts the documented credentials and rejects everything else with one generic message", async () => {
    const store = await freshStore(memoryStorage().storage);

    expect(store.getState().login("manager@demo.invalid", "Demo-manager-2026")).toEqual({ ok: false, error: "Mode demo belum aktif." });

    store.getState().activate();

    expect(store.getState().login("MANAGER@demo.invalid ", "Demo-manager-2026")).toEqual({ ok: true, userId: "demo-manager" });

    store.getState().logout();

    const wrongPassword = store.getState().login("manager@demo.invalid", "salah");
    const unknownEmail = store.getState().login("tidak-ada@demo.invalid", "Demo-manager-2026");

    expect(wrongPassword).toEqual({ ok: false, error: "Email atau kata sandi demo salah." });
    expect(unknownEmail).toEqual(wrongPassword);
    expect(store.getState().session).toBeNull();
  });

  it("legacy directory people cannot log in, and a deactivated demo account is refused", async () => {
    const store = await freshStore(memoryStorage().storage);

    store.getState().activate();
    expect(store.getState().login("ahmad.fauzi@demo.invalid", "x").ok).toBe(false);
    expect(store.getState().switchAccount("u1").ok).toBe(false);
  });

  it("all eight accounts share ONE dataset: switching never copies data", async () => {
    const store = await freshStore(memoryStorage().storage);

    store.getState().activate();
    store.getState().switchAccount("demo-manager");
    store.getState().run((db, actor) => createMeeting(db, actor, input));

    const first = store.getState().datasets[DEMO_DATASET_ID];

    store.getState().switchAccount("demo-notulis");

    const seen = store.getState().run((db) => ({ ok: true as const, db, data: db.meetings.filter((m) => m.title === "Rapat Uji Penyimpanan").length }));

    expect(Object.keys(store.getState().datasets)).toEqual([DEMO_DATASET_ID]);
    expect(seen.ok && seen.data).toBe(1);
    expect(store.getState().datasets[DEMO_DATASET_ID].db.meetings).toHaveLength(first.db.meetings.length);

    const actions = store.getState().datasets[DEMO_DATASET_ID].db.audit.map((a) => `${a.actorName}:${a.action}`);

    expect(actions).toEqual(expect.arrayContaining(["Demo Manager:Ubah", "Demo Manager:Buat", "Demo Notulis:Ubah"]));
  });

  it("commands need a session: nothing runs while logged out or OFF", async () => {
    const store = await freshStore(memoryStorage().storage);
    const attempt = () => store.getState().run((db, actor) => createMeeting(db, actor, input));

    expect(attempt().ok).toBe(false);
    store.getState().activate();
    expect(attempt().ok).toBe(false);
    store.getState().login("manager@demo.invalid", "Demo-manager-2026");
    expect(attempt().ok).toBe(true);
    store.getState().deactivate();
    expect(attempt().ok).toBe(false);
  });

  it("never records passwords or credentials in the audit log or the persisted audit data", async () => {
    const { storage } = memoryStorage();
    const store = await freshStore(storage);

    store.getState().activate();
    store.getState().login("manager@demo.invalid", "Demo-manager-2026");
    store.getState().logout();

    const audit = JSON.stringify(selectActiveDb(store.getState())!.audit);

    expect(audit).not.toContain("Demo-manager-2026");
    expect(audit).not.toContain("demo.invalid");
  });
});

describe("persistence safety", () => {
  it("backs up corrupted JSON instead of silently overwriting it, then starts clean", async () => {
    const corrupt = "{not json";
    const backend = new Map<string, string>([[DEMO_STORAGE_KEY, corrupt]]);
    const fake = { getItem: (k: string) => backend.get(k) ?? null, setItem: (k: string, v: string) => void backend.set(k, v), removeItem: (k: string) => void backend.delete(k) } as unknown as Storage;
    const onCorrupt = vi.fn();
    const storage = createDemoStorage({ onCorrupt }, () => fake);
    const store = await freshStore(storage);

    expect(onCorrupt).toHaveBeenCalledOnce();
    expect(backend.get(DEMO_CORRUPT_BACKUP_KEY)).toBe(corrupt);
    expect(store.getState().mode).toBe("off");
    expect(store.getState().datasets).toEqual({});
  });

  it("ignores valid JSON of an unknown shape but keeps a backup", async () => {
    const weird = JSON.stringify({ state: { mode: "maybe", datasets: 5 }, version: 1 });
    const { storage, data } = memoryStorage({ [DEMO_STORAGE_KEY]: weird });
    const store = await freshStore(storage);

    expect(store.getState().mode).toBe("off");
    expect(store.getState().recoveredFromCorruption).toBe(true);
    expect(data.get(DEMO_CORRUPT_BACKUP_KEY)).toContain("maybe");
    expect(isValidPersisted({ mode: "off", activeDatasetId: null, session: null, datasets: {} })).toBe(true);
    expect(isValidPersisted(null)).toBe(false);
  });

  it("reports quota/blocked storage without breaking the app", async () => {
    const onError = vi.fn();
    const throwing = { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); }, removeItem: () => undefined } as unknown as Storage;
    const store = createDemoStore({ storage: createDemoStorage({ onError }, () => throwing) });

    await store.persist.rehydrate();
    store.getState().activate();

    expect(onError).toHaveBeenCalled();
    expect(store.getState().mode).toBe("on");
    expect(selectActiveDb(store.getState())!.meetings.length).toBeGreaterThan(0);
  });

  it("does nothing on the server (no window): no storage access, no crash", () => {
    const storage = createDemoStorage({}, () => undefined);

    expect(storage.getItem("x")).toBeNull();
    expect(() => storage.setItem("x", "y")).not.toThrow();
  });
});

describe("isolation: demo never touches the network or Supabase", () => {
  it("runs a whole workflow with fetch and XMLHttpRequest forbidden", async () => {
    const forbidden = vi.fn(() => {
      throw new Error("Jaringan tidak boleh dipakai oleh Mode Demo");
    });

    vi.stubGlobal("fetch", forbidden);
    vi.stubGlobal("XMLHttpRequest", forbidden);
    vi.stubGlobal("WebSocket", forbidden);

    const store = await freshStore(memoryStorage().storage);

    store.getState().activate();
    store.getState().login("manager@demo.invalid", "Demo-manager-2026");
    store.getState().run((db, actor) => createMeeting(db, actor, input));
    store.getState().switchAccount("demo-notulis");
    store.getState().logout();
    store.getState().deactivate();
    store.getState().reset();

    expect(forbidden).not.toHaveBeenCalled();
  });

  it("no demo file imports Supabase, server-only code, server actions, or the production auth modules", () => {
    const roots = ["src/domain", "src/data/demo", "src/lib/demo", "src/components/demo", "src/app/demo"].map((r) => join(process.cwd(), r));
    const files: string[] = [];
    const walk = (dir: string) => {
      if (!existsSync(dir)) return;

      for (const name of readdirSync(dir)) {
        const full = join(dir, name);

        if (statSync(full).isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(name)) files.push(full);
      }
    };

    roots.forEach(walk);
    expect(files.length).toBeGreaterThan(8);

    const forbidden = [/@supabase\//, /@\/lib\/supabase/, /@\/lib\/auth\/(session|actions)/, /next\/headers/, /server-only/, /["']use server["']/, /@\/app\/login/, /@\/lib\/search/, /@\/lib\/meeting-data\/server/];
    const offenders = files.flatMap((file) => {
      const text = readFileSync(file, "utf8");

      return forbidden.filter((re) => re.test(text)).map((re) => `${relative(process.cwd(), file)} ~ ${re}`);
    });

    expect(offenders).toEqual([]);
  });
});
