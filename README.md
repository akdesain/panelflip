# PanelFlip — Pengganti FlipHTML5 Khusus Komik (Bebas Iklan, HP & GitHub Pages)

**PanelFlip** adalah platform pembaca komik & flipbook digital modern yang dirancang untuk menutupi kekurangan FlipHTML5:

| Fitur | FlipHTML5 (Gratis) | PanelFlip |
| :--- | :--- | :--- |
| **Iklan & Watermark** | Ada iklan & logo paksaan | **100% Bebas Iklan & Watermark** |
| **Hosting** | Terikat server berbayar / batas halaman | **Gratis selamanya di GitHub Pages** |
| **Nyaman di HP** | Toolbar kecil, sulit zoom | **Mode Webtoon Scroll + Flip 1 Halaman + Bottom Nav** |
| **Aplikasi HP (Offline)** | Harus bayar paket enterprise | **PWA Installable (Android & iOS) + Cache Offline** |
| **Kontrol Komik** | Tidak ada pengunci zoom | **Smart Zoom Lock (2x/Pinch), LTR/RTL Manga, Auto-Save** |
| **Uji File Lokal** | Harus upload ke cloud | **Buka PDF & Gambar langsung di browser (privat)** |

---

## Cara Menambah Komik Baru ke GitHub

1. Buat folder baru di `comics/<nama-komik>/` (misal: `comics/seri-baru/`).
2. Masukkan gambar halaman secara berurutan (`01.jpg`, `02.jpg`, `03.jpg`, dst — format JPG, WebP, PNG, atau SVG).
3. *(Opsional)* Buat file `meta.json` di dalam folder tersebut untuk judul, kategori, dan sinopsis.
4. Jalankan perintah berikut untuk memperbarui katalog otomatis:
   ```bash
   python scripts/sync_comics.py
   ```

---

## Cara Online-kan ke GitHub Pages (Gratis & Bisa Dibuka di HP)

1. Buat repositori baru di GitHub (misal `komik-saya`).
2. Upload seluruh isi folder `panelflip/` ke repositori tersebut (`git init`, `git add .`, `git commit -m "Initial PanelFlip"`, `git push`).
3. Buka **Settings → Pages** di GitHub, pilih **Source: GitHub Actions** (atau branch `main` / `/root`).
4. Link `https://username.github.io/komik-saya/` langsung aktif!

### Cara Pasang Jadi Aplikasi di HP
- **Android (Chrome)**: Buka link GitHub Pages kamu → ketuk **⋮** → **"Tambahkan ke Layar utama"** / **"Install app"**.
- **iPhone (Safari)**: Buka link → ketuk **Share** → **"Tambahkan ke Layar Utama"**.
