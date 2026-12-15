# AI Chat Saver

Ekstensi Chrome (MV3) untuk menyimpan halaman web, terutama percakapan dengan AI, sebagai:

- **HTML**: salinan utuh halaman seperti yang terlihat (gaya CSS dan gambar disematkan, script dibuang). Mirip Save Page WE, tapi jauh lebih ringkas.
- **Markdown**: isi percakapan saja, dengan judul `## You` dan `## ChatGPT`/`Gemini`/`Claude` per pesan. Blok kode, tabel, daftar, tautan dan rumus (TeX) ikut tersimpan.
- **PDF**: percakapan bersih dibuka di tab cetak, lalu pilih **Save as PDF** di dialog cetak Chrome.

- **OCR gambar**: klik kanan gambar mana pun (termasuk screenshot yang dibuka di browser), pilih **Ekstrak info dari gambar (OCR)**. Tab baru menampilkan isi gambar dengan rapi (judul, tabel, daftar, blok kode). Markdown-nya bisa disalin atau disimpan sebagai `.md`.

- **Simpan video**: klik kanan video, tautan ke postingan, atau di mana saja di halaman (YouTube, X/Twitter, Facebook, Instagram, TikTok, Vimeo, dan [ribuan situs lain](https://github.com/yt-dlp/yt-dlp/blob/master/supportedsites.md)), lalu pilih **Simpan video**. File masuk ke folder Downloads (mp4 bila tersedia). Ikon ekstensi menampilkan jumlah unduhan yang sedang berjalan, lalu `✓` atau `!`. Arahkan kursor ke ikon untuk melihat nama file atau pesan galatnya.

Situs yang dikenali per pesan: ChatGPT, Gemini, Claude. Situs lain (Google AI Mode, Perplexity, DeepSeek, dll.) disimpan dari area `<main>` halaman.

## Pasang

1. Buka `chrome://extensions`, nyalakan **Developer mode**.
2. **Load unpacked**, lalu pilih folder ini.
3. Klik ikon ekstensi (atau `Alt+S`), lalu pilih format.

## OCR lewat 9router

OCR memakai model vision lewat [9router](http://127.0.0.1:20128) lokal (API `/v1/chat/completions`), jadi 9router harus berjalan. Model default `gh/gpt-4.1`; ganti di popup ekstensi > **Pengaturan OCR**. Bisa juga nama combo 9router, misalnya combo berisi beberapa model vision sebagai cadangan. Model harus bisa membaca gambar.

9router menganggap permintaan dari browser (termasuk ekstensi) sebagai akses *remote*, jadi butuh **API key**: buat di dashboard 9router, lalu isi di popup ekstensi > **Pengaturan OCR** (cukup sekali). Key disimpan di `chrome.storage.local` (hanya bisa dibaca ekstensi ini) dan hanya dikirim ke 9router lokal.

Gambar diambil langsung dari halaman (asli, resolusi penuh). Kalau servernya menolak (tanpa CORS) atau gambarnya ada di dalam iframe, dipakai potongan screenshot tab (hanya bagian yang terlihat di layar), dan tab hasil menawarkan tombol **Pakai gambar asli**. Tombol itu meminta izin akses ke host gambar itu saja; setelah diizinkan, gambar dari host itu selalu diambil asli. Izin bisa dicabut di halaman detail ekstensi. Gambar di atas 2048 px diperkecil dulu agar hemat dan diterima semua penyedia. Screenshot `file://` butuh **Izinkan akses ke URL file** di `chrome://extensions`.

## Simpan video lewat yt-dlp

YouTube, X dan Facebook memutar video lewat stream `blob:` yang tidak bisa diunduh langsung oleh ekstensi, jadi unduhan dikerjakan [yt-dlp](https://github.com/yt-dlp/yt-dlp) di komputermu lewat *native messaging* (hanya Linux: Chrome, Chromium, Brave, Brave Origin). Pasang sekali:

```sh
pipx install yt-dlp            # atau: pip install --user yt-dlp; ffmpeg juga dibutuhkan untuk menggabung video+audio
python3 video_host.py install <ID-ekstensi>   # ID ada di chrome://extensions
```

Kalau folder ekstensi dipindah, jalankan perintah `install` lagi. Untuk YouTube, yt-dlp butuh runtime JavaScript (Node atau Deno).

URL yang dipakai, berurutan: tautan yang diklik kanan, file video langsung, iframe pemutar (misalnya YouTube embed), lalu URL halaman. Di timeline X/Facebook, klik kanan tautan waktu postingan (atau buka postingannya dulu) agar yang diunduh video itu, bukan timeline-nya. Video yang butuh login (privat, grup) tidak bisa diunduh, karena yt-dlp tidak memakai cookie browser.

## Ringan dan aman

- Tidak ada script yang berjalan di halaman mana pun sampai kamu menekan tombol simpan atau memilih OCR (`activeTab` + `scripting`). Service worker hanya bangun saat menu OCR diklik.
- Izin host yang wajib hanya 9router lokal (`http://127.0.0.1:20128`). Gambar hanya dikirim ke sana, dan hanya saat kamu memilih OCR; 9router lalu meneruskannya ke penyedia model yang kamu atur.
- Video: ekstensi hanya mengirim URL `http(s)` ke `video_host.py`, dan host itu hanya bisa dipanggil oleh ID ekstensi ini. Host memeriksa ulang URL, menjalankan yt-dlp tanpa shell, dan URL ditaruh setelah `--`, jadi tidak bisa disisipi opsi.
- Izin host lain bersifat opsional, per host, dan hanya diminta saat kamu menekan **Pakai gambar asli**.
- Hasil OCR dirender dengan DOM (`textContent`, tanpa `innerHTML`); tautan hanya `http(s)`. Isi gambar tidak bisa menjalankan apa pun.
- File HTML yang disimpan tidak bisa menjalankan script (script dan handler `on*` dibuang, plus CSP `script-src 'none'`).
- Markdown/PDF dibuat dari daftar tag dan skema URL yang diizinkan saja.

## Batasan

- Gemini memuat pesan lama saat digulir ke atas: gulir ke awal percakapan dulu sebelum menyimpan.
- Font dan gambar latar CSS di HTML tetap berupa URL online. Gambar dari server tanpa CORS juga tetap online.
- Konten di dalam shadow DOM tidak tersimpan di HTML.
- Selector ChatGPT/Gemini/Claude bisa berubah jika situsnya mengganti tampilan. Kalau begitu, ekstensi otomatis jatuh ke mode `<main>`.

## Tes

```sh
CHROME=/path/to/chrome-headless-shell node test.js
python3 -I test_video_host.py
```
