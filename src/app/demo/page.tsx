import { redirect } from "next/navigation";

/** /demo -> halaman masuk demo (yang sendiri mengalihkan ke dasbor bila sudah masuk). */
export default function DemoIndexPage() {
  redirect("/demo/login");
}
