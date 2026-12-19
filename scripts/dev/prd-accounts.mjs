// Daftar akun uji berbasis struktur PRD (unit LAZ, Badan Wakaf, TKQ, RTQ, Kemasjidan). Nama fiktif; dipakai oleh seed-prd-accounts.mjs dan
// oleh skrip SQL pembersihan (supabase/data-fixes). Tidak ada kata sandi di sini.
// `node`: nama node di database; `parent`: nama induk (untuk node yang namanya kembar, mis. CRM departemen dan divisi).

export const PRD_ACCOUNTS = [
  { name: "Hasan Basri", email: "hasan.basri@yp-mms.test", position: "Mudir", node: "Badan Wakaf Yuk Peduli" },
  { name: "Sari Wulandari", email: "sari.wulandari@yp-mms.test", position: "Staff", node: "Badan Wakaf Yuk Peduli" },
  { name: "Anisa Putri", email: "anisa.putri@yp-mms.test", position: "Notulis", node: "Badan Wakaf Yuk Peduli" },
  { name: "Fatimah Azzahra", email: "fatimah.azzahra@yp-mms.test", position: "Mudir", node: "TKQ Madinatul Quran" },
  { name: "Ilham Ramadhan", email: "ilham.ramadhan@yp-mms.test", position: "Staff", node: "TKQ Madinatul Quran" },
  { name: "Yusuf Maulana", email: "yusuf.maulana@yp-mms.test", position: "Mudir", node: "RTQ Madinatul Quran" },
  { name: "Maryam Zahra", email: "maryam.zahra@yp-mms.test", position: "Staff", node: "RTQ Madinatul Quran" },
  { name: "Umar Faruq", email: "umar.faruq@yp-mms.test", position: "Koordinator", node: "Kemasjidan" },
  { name: "Fikri Hakim", email: "fikri.hakim@yp-mms.test", position: "Staff", node: "Kemasjidan" },
  { name: "Nurul Hidayah", email: "nurul.hidayah@yp-mms.test", position: "Notulis", node: "LAZ Yuk Peduli" },
  { name: "Budi Santoso", email: "budi.santoso@yp-mms.test", position: "Manager", node: "Keuangan", parent: "LAZ Yuk Peduli" },
  { name: "Tri Wahyuni", email: "tri.wahyuni@yp-mms.test", position: "Staff", node: "Keuangan", parent: "LAZ Yuk Peduli" },
  { name: "Dewi Lestari", email: "dewi.lestari@yp-mms.test", position: "Kepala Divisi", node: "CRM", parent: "LAZ Yuk Peduli" },
  { name: "Ahmad Fauzi", email: "ahmad.fauzi@yp-mms.test", position: "Manager", node: "Fundraising", parent: "LAZ Yuk Peduli" },
  { name: "Rizky Pratama", email: "rizky.pratama@yp-mms.test", position: "Staff", node: "Fundraising", parent: "LAZ Yuk Peduli" },
  { name: "Rahmat Hidayat", email: "rahmat.hidayat@yp-mms.test", position: "Kepala Divisi", node: "ADS", parent: "Fundraising" },
  { name: "Lina Marlina", email: "lina.marlina@yp-mms.test", position: "Manager", node: "Marketing", parent: "LAZ Yuk Peduli" },
  { name: "Eko Prasetyo", email: "eko.prasetyo@yp-mms.test", position: "Staff", node: "Program", parent: "LAZ Yuk Peduli" },
];  
