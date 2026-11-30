"use client";

/**
 * Store Zustand Mode Demo: SATU sumber kebenaran data demo, dipersistenkan di LocalStorage.
 *
 * Siklus hidup (OFF tidak sama dengan RESET):
 *  - Awal: mode "off", tidak ada data. Data dibuat HANYA saat pengguna menekan Aktifkan untuk pertama kali.
 *  - Aktifkan: memakai data tersimpan bila ada (tidak pernah menimpa dengan seed); bila belum ada, buat dari seed.
 *  - Matikan: keluar dari identitas demo, mode "off". Data, audit, dan versi TETAP tersimpan.
 *  - Reset: (konfirmasi di UI) ganti data dengan seed awal, audit kosong (tanpa peristiwa reset), sesi dibersihkan,
 *    mode tetap "off".
 *
 * Aman untuk SSR: store hanya berisi konstanta awal di server, tidak pernah diubah di server, dan hidrasi dari
 * LocalStorage dilakukan manual setelah mount (skipHydration) agar HTML server dan klien awal sama.
 */

import { useStore } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import { createStore, type Mutate, type StoreApi } from "zustand/vanilla";

import { authenticateDemo, DEMO_OBJECT, recordEnvEvent, type LoginResult } from "@/domain/commands/env";
import { fail } from "@/domain/core";
import { getProfile } from "@/domain/policy";
import type { Actor, CommandResult, DemoDb } from "@/domain/types";
import {
  buildSeed,
  DEMO_DATASET_DESCRIPTION,
  DEMO_DATASET_ID,
  DEMO_DATASET_NAME,
  DEMO_DATASET_VERSION,
} from "@/data/demo/seed";
import { createDemoStorage, DEMO_CORRUPT_BACKUP_KEY, DEMO_STORAGE_KEY } from "@/data/demo/storage";

export const DEMO_STORE_VERSION = 1;

export type DatasetEntry = { id: string; version: number; initializedAt: string; db: DemoDb };

export type DatasetInfo = {
  id: string;
  name: string;
  description: string;
  version: number;
  initialized: boolean;
  /** Versi data tersimpan berbeda dari versi seed pada kode ini. */
  incompatible: boolean;
  active: boolean;
};

export type DemoPersisted = {
  mode: "off" | "on";
  activeDatasetId: string | null;
  session: { userId: string } | null;
  datasets: Record<string, DatasetEntry>;
};

export type DemoState = DemoPersisted & {
  hydrated: boolean;
  storageError: string | null;
  recoveredFromCorruption: boolean;
  hydrate: () => void;
  activate: () => { ok: true } | { ok: false; error: string };
  deactivate: () => void;
  reset: () => void;
  login: (email: string, password: string) => LoginResult;
  logout: () => void;
  switchAccount: (userId: string) => LoginResult;
  run: <T>(command: (db: DemoDb, actor: Actor) => CommandResult<T>) => CommandResult<T>;
  dismissStorageError: () => void;
};

const INITIAL: DemoPersisted = { mode: "off", activeDatasetId: null, session: null, datasets: {} };

/** Bentuk minimal data tersimpan yang aman dipakai. Selain ini dianggap rusak dan tidak dimuat. */
export function isValidPersisted(value: unknown): value is DemoPersisted {
  if (!value || typeof value !== "object") return false;

  const v = value as Partial<DemoPersisted>;

  if (v.mode !== "off" && v.mode !== "on") return false;
  if (v.activeDatasetId !== null && typeof v.activeDatasetId !== "string") return false;
  if (v.session !== null && !(v.session && typeof v.session.userId === "string")) return false;
  if (!v.datasets || typeof v.datasets !== "object") return false;

  return Object.values(v.datasets).every((d) => !!d && typeof d.version === "number" && !!d.db && Array.isArray(d.db.meetings) && Array.isArray(d.db.profiles) && Array.isArray(d.db.audit) && typeof d.db.counters === "object" && !!d.db.settings);
}

export type DemoStoreOptions = { storage?: StateStorage; seed?: () => DemoDb };

export type DemoStore = Mutate<StoreApi<DemoState>, [["zustand/persist", unknown]]>;

export function createDemoStore(options: DemoStoreOptions = {}): DemoStore {
  const seed = options.seed ?? buildSeed;
  let storageRef: StateStorage | undefined;
  // O store dipakai di dalam callback-nya sendiri; pegangan ini menghindari referensi ke variabel yang belum jadi.
  const holder: { store?: DemoStore } = {};

  const store = createStore<DemoState>()(
    persist(
      (set, get) => {
        /** Ubah data dataset aktif dengan menerapkan fungsi pada db saat ini. */
        const mutateDb = (fn: (db: DemoDb) => DemoDb) => {
          const s = get();
          const entry = s.activeDatasetId ? s.datasets[s.activeDatasetId] : undefined;

          if (!entry) return;

          set({ datasets: { ...s.datasets, [entry.id]: { ...entry, db: fn(entry.db) } } });
        };

        return {
          ...INITIAL,
          hydrated: false,
          storageError: null,
          recoveredFromCorruption: false,

          hydrate: () => {
            void holder.store!.persist.rehydrate();
          },

          activate: () => {
            const s = get();
            const existing = s.datasets[DEMO_DATASET_ID];

            if (existing && existing.version !== DEMO_DATASET_VERSION) {
              return { ok: false, error: `Versi data demo tersimpan (${existing.version}) berbeda dari versi aplikasi (${DEMO_DATASET_VERSION}). Reset data demo untuk memuat versi terbaru. Data lama tidak dihapus otomatis.` };
            }

            if (existing) {
              set({ mode: "on", activeDatasetId: DEMO_DATASET_ID, session: null });
              mutateDb((db) => recordEnvEvent(db, null, { action: "Aktifkan", objectType: DEMO_OBJECT, objectLabel: DEMO_DATASET_NAME, summary: "Mode demo diaktifkan kembali dengan data tersimpan." }));

              return { ok: true };
            }

            // Aktivasi pertama: inisialisasi dari seed deterministik, audit mulai kosong lalu mencatat inisialisasi dan aktivasi.
            let db = seed();

            db = recordEnvEvent(db, null, { action: "Buat", objectType: DEMO_OBJECT, objectLabel: DEMO_DATASET_NAME, summary: `Data demo diinisialisasi (versi ${DEMO_DATASET_VERSION}).` });
            db = recordEnvEvent(db, null, { action: "Aktifkan", objectType: DEMO_OBJECT, objectLabel: DEMO_DATASET_NAME, summary: "Mode demo diaktifkan." });

            set({
              mode: "on",
              activeDatasetId: DEMO_DATASET_ID,
              session: null,
              datasets: { ...s.datasets, [DEMO_DATASET_ID]: { id: DEMO_DATASET_ID, version: DEMO_DATASET_VERSION, initializedAt: db.audit[0].at, db } },
            });

            return { ok: true };
          },

          deactivate: () => {
            const s = get();

            if (s.mode !== "on") return;

            // Catat dulu (masih mengetahui pelaku), lalu keluar dari identitas demo. Data TIDAK disentuh.
            mutateDb((db) => recordEnvEvent(db, s.session?.userId ?? null, { action: "Nonaktifkan", objectType: DEMO_OBJECT, objectLabel: DEMO_DATASET_NAME, summary: "Mode demo dimatikan. Data demo tetap tersimpan." }));
            set({ mode: "off", session: null });
          },

          reset: () => {
            const s = get();
            const db = seed();

            // Atomik dalam satu set(): data baru, audit kosong (TANPA peristiwa reset), sesi dibersihkan, mode off.
            set({
              mode: "off",
              session: null,
              activeDatasetId: null,
              datasets: { ...s.datasets, [DEMO_DATASET_ID]: { id: DEMO_DATASET_ID, version: DEMO_DATASET_VERSION, initializedAt: db.settings.referenceDate, db } },
            });
          },

          login: (email, password) => {
            const s = get();
            const entry = s.activeDatasetId ? s.datasets[s.activeDatasetId] : undefined;

            if (s.mode !== "on" || !entry) return { ok: false, error: "Mode demo belum aktif." };

            const result = authenticateDemo(entry.db, email, password);

            if (!result.ok) return result;

            set({ session: { userId: result.userId } });
            mutateDb((db) => recordEnvEvent(db, result.userId, { action: "Masuk", objectType: "Akun", objectLabel: getProfile(db, result.userId)?.fullName ?? result.userId, summary: "Masuk sebagai akun demo." }));

            return result;
          },

          logout: () => {
            const s = get();

            if (!s.session) return;

            mutateDb((db) => recordEnvEvent(db, s.session!.userId, { action: "Keluar", objectType: "Akun", objectLabel: getProfile(db, s.session!.userId)?.fullName ?? s.session!.userId, summary: "Keluar dari akun demo." }));
            set({ session: null });
          },

          switchAccount: (userId) => {
            const s = get();
            const entry = s.activeDatasetId ? s.datasets[s.activeDatasetId] : undefined;

            if (s.mode !== "on" || !entry) return { ok: false, error: "Mode demo belum aktif." };

            const account = entry.db.accounts.find((a) => a.userId === userId);
            const profile = getProfile(entry.db, userId);

            if (!account || !profile?.isActive) return { ok: false, error: "Akun demo tidak ditemukan atau dinonaktifkan." };

            const from = s.session ? (getProfile(entry.db, s.session.userId)?.fullName ?? "") : "";

            set({ session: { userId } });
            mutateDb((db) => recordEnvEvent(db, userId, { action: "Ubah", objectType: "Akun", objectLabel: profile.fullName, summary: from ? `Beralih akun demo dari ${from} ke ${profile.fullName}.` : `Masuk sebagai ${profile.fullName} (pilih akun).` }));

            return { ok: true, userId };
          },

          run: (command) => {
            const s = get();
            const entry = s.activeDatasetId ? s.datasets[s.activeDatasetId] : undefined;
            const profile = entry && s.session ? getProfile(entry.db, s.session.userId) : undefined;

            if (s.mode !== "on" || !entry || !profile) return fail("unauthenticated", "Masuk dengan akun demo terlebih dahulu.");

            const result = command(entry.db, { id: profile.id, role: profile.role });

            if (result.ok) set({ datasets: { ...s.datasets, [entry.id]: { ...entry, db: result.db } } });

            return result;
          },

          dismissStorageError: () => set({ storageError: null }),
        };
      },
      {
        name: DEMO_STORAGE_KEY,
        version: DEMO_STORE_VERSION,
        skipHydration: true,
        storage: createJSONStorage(() => {
          storageRef =
            options.storage ??
            createDemoStorage({
              onError: (message) => holder.store?.setState({ storageError: message }),
              onCorrupt: () => holder.store?.setState({ recoveredFromCorruption: true }),
            });

          return storageRef;
        }),
        partialize: (s): DemoPersisted => ({ mode: s.mode, activeDatasetId: s.activeDatasetId, session: s.session, datasets: s.datasets }),
        // Versi struktur store lebih baru dari yang dikenal: jangan dibuang, biarkan merge menolak bila bentuknya tidak valid.
        migrate: (persisted) => persisted as DemoPersisted,
        merge: (persisted, current) => {
          if (persisted === undefined || persisted === null) return current;

          if (!isValidPersisted(persisted)) {
            // Bentuk tidak dikenal: jangan dimuat dan jangan hilang. Simpan salinan sebelum dapat tertimpa.
            try {
              storageRef?.setItem(DEMO_CORRUPT_BACKUP_KEY, JSON.stringify(persisted));
            } catch {
              // abaikan
            }

            return { ...current, recoveredFromCorruption: true };
          }

          return { ...current, ...persisted };
        },
        onRehydrateStorage: () => () => {
          holder.store?.setState({ hydrated: true });
        },
      },
    ),
  );

  holder.store = store;

  return store;
}

/** Singleton untuk aplikasi (klien). Tidak ada data per-permintaan di dalamnya. */
export const demoStore: DemoStore = createDemoStore();

export function useDemoStore<T>(selector: (state: DemoState) => T): T {
  return useStore(demoStore, selector);
}

export function getDatasetInfo(state: Pick<DemoState, "datasets" | "mode" | "activeDatasetId">): DatasetInfo {
  const entry = state.datasets[DEMO_DATASET_ID];

  return {
    id: DEMO_DATASET_ID,
    name: DEMO_DATASET_NAME,
    description: DEMO_DATASET_DESCRIPTION,
    version: entry?.version ?? DEMO_DATASET_VERSION,
    initialized: !!entry,
    incompatible: !!entry && entry.version !== DEMO_DATASET_VERSION,
    active: state.mode === "on" && state.activeDatasetId === DEMO_DATASET_ID,
  };
}

export function selectActiveDb(state: DemoState): DemoDb | null {
  return state.activeDatasetId ? (state.datasets[state.activeDatasetId]?.db ?? null) : null;
}

export function selectActor(state: DemoState): Actor | null {
  const db = selectActiveDb(state);
  const profile = db && state.session ? getProfile(db, state.session.userId) : undefined;

  return profile ? { id: profile.id, role: profile.role } : null;
}
