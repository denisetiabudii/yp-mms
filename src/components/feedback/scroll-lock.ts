/**
 * Kunci gulir bertingkat (dipakai SEMUA modal pemblokir: umpan balik dan konfirmasi).
 *  - Dihitung referensinya: kunci baru dilepas setelah modal TERAKHIR tertutup (antrean/modal berurutan tidak melepasnya lebih awal).
 *  - Dokumen + wadah gulir aplikasi (`main`, `[data-scroll-container]`) dibuat overflow:hidden; lebar bilah gulir diganti padding
 *    agar tata letak tidak bergeser.
 *  - Roda mouse / trackpad / sentuhan di luar kartu modal dan tombol gulir papan ketik dicegah (non-pasif), sehingga wadah
 *    bersarang dan iOS Safari (yang mengabaikan overflow:hidden pada body) pun tidak bergulir.
 *  - Posisi gulir disimpan dan dipulihkan.
 * Logika murni dengan antarmuka minimal (`ScrollEnv`) agar dapat diuji tanpa DOM.
 */
type StyleBox = { style: { overflow: string; paddingRight: string; overscrollBehavior: string } };
type GuardEvent = { type: string; key?: string; target: unknown; preventDefault: () => void };

export type ScrollEnv = {
  doc: { documentElement: StyleBox & { clientWidth: number }; body: StyleBox; querySelectorAll: (selector: string) => ArrayLike<StyleBox> };
  win: {
    scrollX: number;
    scrollY: number;
    innerWidth: number;
    scrollTo: (x: number, y: number) => void;
    addEventListener: (type: string, listener: (event: GuardEvent) => void, options: { capture: boolean; passive: boolean }) => void;
    removeEventListener: (type: string, listener: (event: GuardEvent) => void, options: { capture: boolean }) => void;
  };
};

const GUARDED_EVENTS = ["wheel", "touchmove", "keydown"] as const;
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"]);

/** Gulir hanya boleh lolos bila berasal dari kartu modal yang memang dapat digulir (`data-modal-scroll`). */
export function insideScrollableModal(target: unknown): boolean {
  const el = target as { closest?: (selector: string) => { scrollHeight: number; clientHeight: number } | null } | null;
  const region = el?.closest?.("[data-modal-scroll]");

  return !!region && region.scrollHeight > region.clientHeight;
}

export function isScrollKey(key: string | undefined, target: unknown): boolean {
  if (!key) return false;
  if (SCROLL_KEYS.has(key)) return true;

  // Spasi pada tombol/field = aktivasi, bukan gulir; hanya spasi pada badan halaman yang menggulir.
  const tag = (target as { tagName?: string } | null)?.tagName?.toLowerCase();

  return key === " " && tag !== "button" && tag !== "input" && tag !== "textarea" && tag !== "select";
}

export function createScrollLockManager(env: ScrollEnv) {
  let count = 0;
  let restore: (() => void) | null = null;

  function engage() {
    const { doc, win } = env;
    const html = doc.documentElement;
    const body = doc.body;
    const saved = {
      x: win.scrollX,
      y: win.scrollY,
      htmlOverflow: html.style.overflow,
      htmlOverscroll: html.style.overscrollBehavior,
      bodyOverflow: body.style.overflow,
      bodyPadding: body.style.paddingRight,
    };
    const scrollbar = Math.max(0, win.innerWidth - html.clientWidth);
    const containers = Array.from(doc.querySelectorAll("main, [data-scroll-container]")).map((el) => ({ el, overflow: el.style.overflow }));

    html.style.overflow = "hidden";
    html.style.overscrollBehavior = "none";
    body.style.overflow = "hidden";
    if (scrollbar > 0) body.style.paddingRight = `calc(${saved.bodyPadding || "0px"} + ${scrollbar}px)`;
    for (const c of containers) c.el.style.overflow = "hidden";

    const block = (event: GuardEvent) => {
      if (event.type === "keydown") {
        if (isScrollKey(event.key, event.target)) event.preventDefault();

        return;
      }

      if (!insideScrollableModal(event.target)) event.preventDefault();
    };

    for (const type of GUARDED_EVENTS) win.addEventListener(type, block, { capture: true, passive: false });

    return () => {
      for (const type of GUARDED_EVENTS) win.removeEventListener(type, block, { capture: true });
      html.style.overflow = saved.htmlOverflow;
      html.style.overscrollBehavior = saved.htmlOverscroll;
      body.style.overflow = saved.bodyOverflow;
      body.style.paddingRight = saved.bodyPadding;
      for (const c of containers) c.el.style.overflow = c.overflow;
      win.scrollTo(saved.x, saved.y); // posisi gulir semula
    };
  }

  return {
    acquire(): () => void {
      if (count === 0) restore = engage();
      count += 1;

      let released = false;

      return () => {
        if (released) return;
        released = true;
        count -= 1;

        if (count === 0) {
          restore?.();
          restore = null;
        }
      };
    },
    get active() {
      return count;
    },
  };
}

let shared: ReturnType<typeof createScrollLockManager> | null = null;

/** Kunci gulir bersama pada dokumen/jendela nyata (hanya di peramban). Mengembalikan fungsi pelepas. */
export function acquireScrollLock(): () => void {
  shared ??= createScrollLockManager({ doc: document as unknown as ScrollEnv["doc"], win: window as unknown as ScrollEnv["win"] });

  return shared.acquire();
}
