/** Tautan "click to chat" WhatsApp (tanpa kredensial): pengguna memilih penerima sendiri di WhatsApp. */
export function whatsappShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text.slice(0, 1000))}`;
}
