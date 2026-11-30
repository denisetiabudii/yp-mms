import type { MeetingQueries } from "@/lib/meeting-data/types";
import { MEETINGS } from "@/lib/meetings";
import { prototypeCanManageMeeting, prototypeCanViewMeeting, type Viewer } from "@/lib/prototype-access";

/**
 * PROTOTIPE: sumber data dummy untuk `MeetingQueries`. BUKAN otorisasi.
 *
 * Perilakunya sama persis dengan penyaringan yang selama ini dilakukan hook `useVisibleMeetings` dan
 * halaman detail, hanya dipindahkan ke satu tempat: `prototypeCanViewMeeting` untuk keterlihatan dan
 * `prototypeCanManageMeeting` untuk `canManage`. Pencocokan memakai NAMA TAMPILAN karena data dummy
 * tidak punya id pengguna; itu hanya berlaku di sini dan tidak boleh dipakai pada data langsung.
 *
 * Modul ini adalah modul prototipe: kode server action, route handler, dan lib/auth tidak boleh
 * mengimpornya (dijaga tests/unit/meeting-data-boundary.test.ts).
 */
export function createDummyMeetingQueries(viewer: Viewer): MeetingQueries {
  return {
    async listVisible() {
      return MEETINGS.filter((meeting) => prototypeCanViewMeeting(meeting, viewer));
    },

    async getById(id) {
      const meeting = MEETINGS.find((candidate) => candidate.id === id);

      // Tidak ada dan tidak boleh dilihat sengaja tidak dibedakan.
      if (!meeting || !prototypeCanViewMeeting(meeting, viewer)) return null;

      return { meeting, canManage: prototypeCanManageMeeting(meeting, viewer) };
    },
  };
}
