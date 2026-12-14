/** Isi popup lonceng: ringkasan notifikasi terbaru beserta tombol tujuannya. */
export type NotificationPreview = {
  unread: number;
  items: { id: string; title: string; body: string; at: string; read: boolean; links: { label: string; href: string }[]; note?: string }[];
};
