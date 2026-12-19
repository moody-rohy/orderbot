/**
 * Bahasa Melayu for the dashboard's long-tail text (settings, stats, poster…), keyed by the
 * English phrase. Components call `t.tr("English")`; a phrase missing here shows in English, and
 * dash-i18n.test.ts fails so it gets added.
 */
export const MS_PHRASES: Record<string, string> = {
  // Settings: business
  Business: "Perniagaan",
  "Shown to customers in the chat.": "Dipaparkan kepada pelanggan dalam chat.",
  "Business name": "Nama perniagaan",
  "Payment methods": "Kaedah pembayaran",
  "Text only — e.g. DuitNow QR · Touch 'n Go · Cash": "Teks sahaja — cth. DuitNow QR · Touch 'n Go · Tunai",
  "DuitNow QR payment": "Bayaran DuitNow QR",
  "Upload QR image": "Muat naik gambar QR",
  "JPG, PNG or WebP, under 1 MB.": "JPG, PNG atau WebP, bawah 1 MB.",
  "QR image link": "Pautan gambar QR",
  "Or paste a public https:// link.": "Atau tampal pautan https:// awam.",
  "A public https:// link to your QR image.": "Pautan https:// awam ke gambar QR anda.",
  "After confirming, show the QR and ask customers for a payment screenshot":
    "Selepas pengesahan, tunjuk QR dan minta pelanggan hantar tangkapan skrin bayaran",
  "Welcome message (English)": "Mesej alu-aluan (English)",
  "Welcome message (Bahasa Melayu)": "Mesej alu-aluan (Bahasa Melayu)",
  "Welcome message (中文, optional)": "Mesej alu-aluan (中文, tidak wajib)",
  "Used when Chinese is on. Empty: the English one.": "Digunakan bila bahasa Cina dihidupkan. Kosong: guna yang English.",
  "Location / address": "Lokasi / alamat",
  "Google Maps link (optional)": "Pautan Google Maps (tidak wajib)",
  "Shop phone (optional)": "Telefon kedai (tidak wajib)",
  "The bot offers it to customers who are stuck (after two messages it didn't understand).":
    "Bot memberikannya kepada pelanggan yang tersekat (selepas dua mesej yang tidak difahami).",
  "Privacy notice link (optional)": "Pautan notis privasi (tidak wajib)",
  "Shown with the bot's one-time PDPA notice, before it asks for a name.":
    "Dipaparkan bersama notis PDPA sekali sahaja, sebelum bot bertanya nama.",
  "Keep customer details for (days)": "Simpan butiran pelanggan selama (hari)",
  "Older orders lose name, phone and address (totals stay for stats). 30–3650.":
    "Pesanan lebih lama dibuang nama, telefon dan alamat (jumlah kekal untuk statistik). 30–3650.",
  Languages: "Bahasa",
  "With one language, the bot skips the language question.": "Dengan satu bahasa, bot tidak bertanya pilihan bahasa.",
  "中文 (Chinese)": "中文 (Cina)",

  // Settings: hours
  "Opening hours": "Waktu operasi",
  "The bot only takes orders while you're open; customers can still browse the menu. Times are Malaysia time. A closing time earlier than the opening time runs past midnight (e.g. 18:00 → 02:00). Leave a day empty to close all day.":
    "Bot hanya menerima pesanan semasa kedai buka; pelanggan masih boleh melihat menu. Waktu ikut waktu Malaysia. Waktu tutup lebih awal daripada waktu buka bermaksud melepasi tengah malam (cth. 18:00 → 02:00). Biarkan hari kosong untuk tutup sepanjang hari.",
  "Open 24 hours, every day (ignore the times below)": "Buka 24 jam, setiap hari (abaikan waktu di bawah)",
  Monday: "Isnin",
  Tuesday: "Selasa",
  Wednesday: "Rabu",
  Thursday: "Khamis",
  Friday: "Jumaat",
  Saturday: "Sabtu",
  Sunday: "Ahad",
  "Closed dates": "Tarikh tutup",
  "One per line: date, then an optional reason. e.g. 2026-03-20 Hari Raya Aidilfitri":
    "Satu setiap baris: tarikh, kemudian sebab (tidak wajib). cth. 2026-03-20 Hari Raya Aidilfitri",
  "Extra note about hours (optional)": "Nota tambahan tentang waktu (tidak wajib)",
  "Shown under the hours, e.g. Including public holidays.": "Dipaparkan di bawah waktu, cth. Termasuk cuti umum.",
  "Message when orders are paused (English)": "Mesej semasa pesanan dihentikan (English)",
  "Leave blank for the default message.": "Biarkan kosong untuk mesej asal.",
  "Message when orders are paused (Bahasa Melayu)": "Mesej semasa pesanan dihentikan (Bahasa Melayu)",
  "Message when orders are paused (中文, optional)": "Mesej semasa pesanan dihentikan (中文, tidak wajib)",
  "Empty: the English message.": "Kosong: guna mesej English.",

  // Settings: pickup & delivery
  "Pickup & delivery": "Ambil sendiri & penghantaran",
  "Pickup ready in (min)": "Siap untuk diambil dalam (min)",
  "Delivery time (min)": "Masa penghantaran (min)",
  "Extra min per order in the kitchen": "Minit tambahan bagi setiap pesanan di dapur",
  "Added to the ready time for each order still New or Preparing. 0 = always the times above.":
    "Ditambah pada masa siap bagi setiap pesanan yang masih Baru atau Disediakan. 0 = sentiasa ikut masa di atas.",
  "Customers can cancel within (min)": "Pelanggan boleh batal dalam (min)",
  "While the order is still New. 0 = customers can't cancel.": "Semasa pesanan masih Baru. 0 = pelanggan tidak boleh batal.",
  "Delivery fee (RM)": "Caj penghantaran (RM)",
  "Free delivery from (RM)": "Penghantaran percuma dari (RM)",
  "Subtotal that makes delivery free. 0 = never free.": "Subjumlah untuk penghantaran percuma. 0 = tidak pernah percuma.",
  "Minimum order (RM)": "Pesanan minimum (RM)",
  "Smallest subtotal customers can check out. 0 = no minimum.": "Subjumlah terkecil untuk membuat pesanan. 0 = tiada minimum.",
  Delivery: "Penghantaran",
  "Offer delivery": "Tawarkan penghantaran",

  // Settings: connections
  Connections: "Sambungan",
  "Leave secret fields blank to keep the current value.": "Biarkan medan rahsia kosong untuk kekalkan nilai semasa.",
  "Telegram bot token": "Token bot Telegram",
  "✔ A token is saved. Paste a new one to replace it.": "✔ Token telah disimpan. Tampal yang baru untuk menggantikannya.",
  "From @BotFather. Saving connects the bot automatically.": "Dari @BotFather. Menyimpan akan menyambung bot secara automatik.",
  "Send a summary of the day to owner Telegram chats at 10:30 pm": "Hantar ringkasan hari ini ke chat Telegram pemilik pada 10:30 malam",
  "Google Sheet ID (optional)": "ID Google Sheet (tidak wajib)",
  "Each new order is appended as a row when Sheets sync is enabled.": "Setiap pesanan baru ditambah sebagai satu baris bila segerak Sheets dihidupkan.",
  "WhatsApp number for customers": "Nombor WhatsApp untuk pelanggan",
  "With country code, e.g. 60123456789. Used for the wa.me link on your poster.":
    "Dengan kod negara, cth. 60123456789. Digunakan untuk pautan wa.me pada poster anda.",
  "WhatsApp phone number ID": "ID nombor telefon WhatsApp",
  "From Meta → WhatsApp → API Setup.": "Dari Meta → WhatsApp → API Setup.",
  "WhatsApp access token": "Token akses WhatsApp",
  "✔ A token is saved.": "✔ Token telah disimpan.",
  "Not set — uses the deployment default if any.": "Belum ditetapkan — guna tetapan asal jika ada.",
  "New dashboard password": "Kata laluan papan pemuka baru",
  "At least 8 characters. Leave blank to keep it.": "Sekurang-kurangnya 8 aksara. Biarkan kosong untuk kekalkan.",
  "Saving…": "Menyimpan…",
  "Save settings": "Simpan tetapan",

  // Messages from dashboard actions (src/app/dashboard/actions.ts)
  "Add your DuitNow QR image before asking customers for payment proof.": "Tambah gambar DuitNow QR anda sebelum meminta bukti bayaran daripada pelanggan.",
  "Category saved": "Kategori disimpan",
  "Connect your Telegram bot first (paste its token above).": "Sambungkan bot Telegram anda dahulu (tampal tokennya di atas).",
  "Delivery fee must be a number like 4.00": "Caj penghantaran mesti nombor seperti 4.00",
  "Extra price must be a number like 0.50": "Harga tambahan mesti nombor seperti 0.50",
  "Free delivery amount must be a number like 30.00": "Jumlah penghantaran percuma mesti nombor seperti 30.00",
  "Item deleted": "Item dipadam",
  "Item not found": "Item tidak dijumpai",
  "Item saved": "Item disimpan",
  "Marked paid, but the customer could not be messaged.": "Ditanda dibayar, tetapi pelanggan tidak dapat dihubungi.",
  "Minimum order must be a number like 15.00": "Pesanan minimum mesti nombor seperti 15.00",
  "New password made. The old one, and any open session, stopped working.": "Kata laluan baru dibuat. Yang lama, dan semua sesi terbuka, tidak lagi berfungsi.",
  "New password must be at least 8 characters.": "Kata laluan baru mesti sekurang-kurangnya 8 aksara.",
  "Option not found": "Opsyen tidak dijumpai",
  "Price must be a number like 4.50": "Harga mesti nombor seperti 4.50",
  "Settings saved.": "Tetapan disimpan.",
  "Status saved, but the customer could not be messaged.": "Status disimpan, tetapi pelanggan tidak dapat dihubungi.",
  "That doesn't look like a Telegram bot token (123456:ABC…).": "Itu bukan seperti token bot Telegram (123456:ABC…).",
  "The QR image link must start with https://": "Pautan gambar QR mesti bermula dengan https://",
  "Uploading needs Supabase Storage. Paste a link to the image instead.": "Muat naik memerlukan Supabase Storage. Tampal pautan gambar sebagai ganti.",
  "This is the public demo shop, so menu and settings changes are switched off. Orders, Preparing/Ready, sold-out and pause still work.":
    "Ini kedai demo awam, jadi perubahan menu dan tetapan dimatikan. Pesanan, Disediakan/Siap, habis dan henti pesanan masih berfungsi.",
};
