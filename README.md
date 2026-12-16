# Daily Worklog (Vite)

Aplikasi web ringan untuk mencatat dan memantau laporan kerja harian/mingguan langsung ke Google Sheets,
dengan upload bukti gambar (paste dari clipboard) ke Google Drive.

Versi ini berjalan **sepenuhnya di browser** (React + Vite, tanpa server). Browser berbicara langsung ke
Google Sheets/Drive API memakai akun Google yang login, sehingga bisa di-hosting gratis di Vercel maupun GitHub Pages.

## Fitur

- Form catat aktivitas, draft lokal (IndexedDB), template pada tab `TEMPLATE_APLIKASI` di spreadsheet, kirim batch sampai 100 laporan
- Sheet bulanan otomatis (`Oktober_2026`, dst., atau duplikat dari tab `CONTOH` bila ada), disisipkan kronologis
- Dashboard, Kelola Laporan (edit, hapus, filter), dan "Cari & rapikan data serupa"
- Menu Catatan, To Do, dan Kalender sebagai halaman terpisah. Form Catatan/To Do dapat dikustomisasi (teks, teks panjang, tanggal, pilihan, checkbox); To Do memakai papan Kanban yang mendukung drag-and-drop antara Belum dimulai, Sedang dikerjakan, dan Selesai.
- Kalender bulanan menampilkan Catatan dan To Do pada tanggal khususnya atau, jika tidak ditentukan, tanggal dibuat. To Do bertanggal dapat ditambahkan ke Google Calendar secara manual.
- Tanggal pekerjaan otomatis mengikuti hari ini, dapat diubah, dan laporan tertunda dapat dipantau dari halaman catatan aktivitas
- Navigasi sidebar responsif yang dapat diringkas, dengan menu Aktivitas terpisah untuk input dan tindak lanjut; badge jumlah draft dan laporan tertunda di-cache singkat agar perpindahan halaman tetap ringan
- Mini Game dengan hitung mundur 3-2-1 sebelum permainan berjalan, menu Start/Settings/Quit game, pemeriksaan dan penyegaran sesi Google sebelum Kompetitif, pilihan Main lagi/Settings/Main menu/Quit game pada hasil akhir, Slice & Shred, Bubble Wrap, dan Snake layar penuh, kontrol keyboard/sentuh dan boost Snake, pilihan kecepatan dengan nilai poin berbeda, opsi rintangan pada Freeplay, rintangan wajib dengan pola acak-terstruktur yang sama setiap hari pada Kompetitif, tepi arena yang dapat ditembus pada Freeplay tanpa garis kisi, skor sesi yang tetap terlihat, mode Freeplay atau Kompetitif 60 detik yang berakhir otomatis, pause dengan Settings/Main menu, pengaturan efek visual dan suara, serta leaderboard terpisah untuk high score akhir Freeplay dan Kompetitif
- Upload bukti gambar ke Drive dan pratinjau di detail laporan
- Setup Google per akun (link spreadsheet + folder Drive) dan pemeriksa token
- Dokumen Tools: merge/split/kompres PDF, Image to PDF (upload, drag-and-drop, atau paste clipboard), serta konversi teks PDF dan Word secara lokal di browser
- Urutan file pada Merge PDF dan Image to PDF dapat diubah dengan drag-and-drop atau tombol naik/turun sebelum diproses
- Kartu Merge PDF dan alat PDF/Word lain menampilkan pratinjau halaman pertama (PDF) atau cuplikan teks (Word), dengan aksi ikon pratinjau, putar, duplikat, dan hapus
- Area Dokumen Tools mendukung drag-and-drop file serta kartu berkas bertema aplikasi dengan pengaturan urutan
- Setiap file gambar, PDF, atau Word memiliki aksi pratinjau, putar, duplikat, dan hapus sebelum diproses
- Enam fitur Dokumen Tools tersedia sebagai submenu di sidebar; ikon aksi memiliki keterangan saat diarahkan atau difokuskan
- Split PDF langsung menampilkan pratinjau semua halaman untuk dipilih, diputar, diduplikasi, dihapus, dan diurutkan sebelum diunduh
- Halaman publik [Kebijakan Privasi](/privacy-policy) dan [Ketentuan Layanan](/terms-of-service) tersedia untuk informasi penggunaan dan publikasi aplikasi

Dokumen Tools memproses file di browser dan tidak mengunggahnya ke server. Kompres PDF meraster halaman
sehingga teks tidak lagi dapat dipilih. Konversi PDF/Word mempertahankan teks saja; tata letak dan gambar
asli tidak dipertahankan. Putaran pada PDF-to-Word tidak diterapkan karena hasilnya berupa teks. File maksimal
40 MB per PDF/dokumen, atau 100 MB total gambar untuk Image to PDF.

Kolom sheet (urutan tetap):
`No | Nama Aplikasi & Daerah | Menu | Tgl Mulai | Permasalahan yang Dihadapi | Solusi | Tgl Selesai | Keterangan`

Status laporan mengikuti kolom `Tgl Selesai`: tanggal terisi berarti **Selesai**, sedangkan tanggal kosong berarti **Tertunda**. Format spreadsheet tetap menggunakan delapan kolom.

## 1. Setup Google Cloud

1. Di [Google Cloud Console](https://console.cloud.google.com/) aktifkan **Google Sheets API**, **Google Drive API**, dan **Google Calendar API** jika ingin memakai integrasi kalender.
2. Google Auth Platform → Audience: bila status **Testing**, tambahkan akun Google Anda di **Test users**.
3. Buat/ubah **OAuth Client** bertipe **Web application**. Isi **Authorized JavaScript origins**:
   - `http://localhost:3000` (pengembangan lokal)
   - `https://nama-proyek.vercel.app` dan/atau `https://username.github.io` (produksi)

   Redirect URI dan Client Secret **tidak diperlukan** di versi ini. Client ID lama boleh dipakai ulang.
4. Salin Client ID.

## 2. Jalankan lokal

```bash
npm install
cp .env.example .env.local # isi VITE_GOOGLE_CLIENT_ID dan VITE_NOTES_TODOS_SPREADSHEET_ID
npm run dev               # http://localhost:3000
```

Lalu buka menu **Setup Google**, tempel link spreadsheet laporan (dan folder Drive jika ingin mengunggah bukti gambar), tekan **Simpan setup**. Menu **Catatan**, **To Do**, dan Kalender menggunakan spreadsheet bersama [Catatan & To Do](https://docs.google.com/spreadsheets/d/1BLIZ5YU5GaOZrTiRzjMJVb1Pe33gep3QRUBmTDid5mo/edit), dengan ID yang diatur melalui `VITE_NOTES_TODOS_SPREADSHEET_ID`. Setiap akun yang login menyimpan form dan item pada tab terpisah berdasarkan Gmail. Berikan izin Editor pada spreadsheet tersebut kepada setiap akun yang perlu menggunakannya.

Untuk menghubungkan To Do ke kalender, isi field tanggal pada tugas lalu pilih ikon kalender. Izin Google Calendar diminta hanya saat fitur ini digunakan; item dijadwalkan sebagai acara sepanjang hari dan dapat diperbarui dari item yang sama. Bila spreadsheet yang sama dibagikan ke beberapa akun, semua editor spreadsheet tetap dapat melihat semua tab—gunakan spreadsheet dengan izin Google terpisah untuk isolasi akses yang sebenarnya.

Menu **Mini Game** menampilkan leaderboard tiap game pada pemilih game dan menu awal game, lengkap dengan
peringkat teratas, ikon mahkota, waktu pembaruan, dan tombol muat ulang. Ranking diperbarui otomatis setiap
menit selama halaman terbuka. Leaderboard memakai spreadsheet bersama yang dikonfigurasi di
`src/lib/miniGameScores.js`; tab `MINI_GAME_HIGHSCORES` dibuat otomatis saat leaderboard dibuka. Bagikan
spreadsheet tersebut dengan izin Editor kepada setiap akun Google yang boleh menyimpan skor; nama di ranking
memakai bagian email sebelum `@`. Setiap game memiliki ranking Freeplay dan Kompetitif tersendiri. Skor sesi
hanya dibandingkan dan disimpan sebagai high score setelah sesi berakhir (termasuk saat memilih Main menu atau
Quit game), bukan pada setiap perubahan skor. Kolom `Mode` ditambahkan di kolom G; data lama tanpa mode tetap
dihitung sebagai skor Kompetitif.

## 3. Deploy gratis

**Vercel**: import repository, framework terdeteksi otomatis (Vite). Tambahkan Environment Variable
`VITE_GOOGLE_CLIENT_ID` dan `VITE_NOTES_TODOS_SPREADSHEET_ID` (serta `VITE_ALLOWED_EMAIL_DOMAIN` bila perlu), lalu Deploy. `vercel.json` sudah mengatur
fallback SPA dan cache aset.

**GitHub Pages**: push ke branch `main`. Di repository: Settings → Pages → Source = **GitHub Actions**, lalu
Settings → Secrets and variables → Actions: tambahkan `VITE_GOOGLE_CLIENT_ID` (serta
`VITE_ALLOWED_EMAIL_DOMAIN` bila perlu) di **Repository secrets** dan
`VITE_NOTES_TODOS_SPREADSHEET_ID` di **Variables**. Workflow
`.github/workflows/deploy.yml` akan build dan publish. (Paket gratis GitHub Pages memerlukan repository publik.)

Tambahkan URL hasil deploy ke **Authorized JavaScript origins** (langkah 1).

## Catatan penting

- **Sesi Google ±1 jam.** Tanpa server tidak ada refresh token. Saat token habis, aplikasi mencoba memperbarui
  diam-diam setelah Anda mengklik sesuatu; bila gagal, tombol **Sambungkan ulang** muncul di header.
  Pengiriman otomatis terjadwal hanya berhasil selama token masih aktif; draft yang gagal tetap aman di antrean.
- **Data lokal terikat origin.** Draft dan setup tersimpan di browser per alamat situs; template tersimpan di spreadsheet yang dipilih. Template lama di IndexedDB dipindahkan otomatis saat spreadsheet terhubung.
- **Jangan commit kredensial.** `.gitignore` sudah memblokir `.env*` dan file kunci service account.
  Client ID bersifat publik; keamanan data dijaga oleh izin Google pada spreadsheet dan folder.
- Scope `drive` penuh dipakai agar folder dan spreadsheet yang sudah ada bisa diakses. Untuk pemakaian pribadi,
  biarkan status Testing dan daftarkan akun sebagai test user.

## Struktur

```
src/
  lib/auth.js           login Google (Identity Services) + useSession/signIn/signOut
  lib/googleClient.js   klien REST Sheets/Drive dengan Bearer token
  lib/googleSheets.js   logika sheet bulanan, sisip kronologis, edit, hapus, samakan data
  lib/googleDrive.js    upload bukti & pratinjau gambar
  lib/api.js            validasi + router (pengganti folder app/api Next.js)
  components/, pages/   UI (komponen asli, diadaptasi ke react-router)
```
