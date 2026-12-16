![Beranda DigiTanah](docs/digitanah-home.png)

# DigiTanah

Alat browser untuk digitasi bidang tanah. Dua alat dalam satu halaman:

- **Surat Ukur PDF → DXF**: susun PDF scan, cocokkan dengan data Excel, lalu hasilkan DXF siap AutoCAD.
- **Titik EGStar → DXF**: CSV/DXF GNSS jadi DXF titik + label, proyeksi TM-3 zona 48.1 (datum WGS84, CGCS2000, atau Beijing 1954).

Dibuat oleh Syafaat Muhammad Bahril Huda untuk pekerjaan pemetaan di ATR/BPN.

## Cara pakai

1. Buka halaman ini (GitHub Pages).
2. Upload file Excel / CSV data bidang.
3. Upload file PDF scan Surat Ukur.
4. Klik **Proses & Unduh ZIP**.
5. Hasil: ZIP berisi DXF hasil digitasi, PDF tersusun, dan script `.scr` (underlay otomatis berukuran sesuai skala digitasi).

Semua diproses di browser — file tidak diunggah ke server.

## Fitur

- Pencocokan halaman ke Excel via OCR (atau menurut urutan, tanpa OCR)
- Skala 1:2500 (bisa diubah), grid susunan bidang, jarak antar bidang
- Layer DXF: batas bidang, NIB, SU, Hak, jalan
- Opsi: sertakan gambar sketsa, bidang tertutup + luas, rapikan garis (termasuk meluruskan kelokan kecil pada garis lurus, mengikuti pengaturan Kerapian), buang tulisan/angka
- Satuan meter

## Struktur

```
index.html            — markup halaman (beranda, alat Surat Ukur, alat EGStar)
css/style.css         — semua gaya tampilan
js/app.js             — logika aplikasi (Surat Ukur, EGStar, navigasi)
vendor/pdf.min.js     — PDF.js (baca PDF)
vendor/pdf.worker.min.js — worker PDF.js
vendor/jszip.min.js   — JSZip (buat file ZIP hasil)
```

SheetJS (`xlsx`) dan Tesseract.js dimuat dari CDN saat dibutuhkan (baca Excel dan OCR).

## Teknologi

- HTML / CSS / JavaScript
- PDF.js untuk membaca PDF
- SheetJS (`xlsx`) untuk membaca Excel
- Tesseract.js untuk OCR (opsional)

## Lisensi library

PDF.js © Mozilla Foundation, Apache License 2.0.
