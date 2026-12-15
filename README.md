# Pas Foto

Bikin pas foto dari selfie atau foto biasa, langsung di browser. Background diganti otomatis (merah, biru, putih, dll.), kepala diposisikan sesuai ukuran, lalu bisa diunduh satuan atau disusun jadi lembar cetak 4R/A4.

**Demo:** https://pas-foto-dun.vercel.app (Vercel)

Foto **tidak diunggah ke server mana pun**. Pemisahan background memakai model AI yang berjalan di perangkatmu.

## Fitur

- **Ambil foto**: pilih file, seret ke halaman, atau pakai kamera (panduan oval wajah, timer 3 detik, ganti kamera depan/belakang).
- **Background otomatis**: AI memisahkan orang dari latar, lalu tepinya dihaluskan dengan *guided filter* dan warna latar lama yang "bocor" di tepi rambut dibersihkan.
- **Warna latar**: merah, biru, biru muda, putih, abu-abu, atau warna bebas.
- **Ukuran**:
  - 2×3, 3×4, 4×6 cm.
  - Visa/paspor 35×45 mm (ICAO).
  - US 2×2 inci.
  - Ukuran bebas (mm).
- **Posisi otomatis**: wajah dideteksi, foto diluruskan sesuai garis mata, dan kepala ditempatkan sesuai proporsi tiap ukuran (puncak kepala sampai dagu).
- **Atur manual**:
  - Geser, pinch/scroll untuk zoom, rotasi.
  - Garis panduan puncak kepala, dagu, dan oval wajah.
  - Tombol "Tahan" untuk membandingkan dengan foto asli.
- **Rapikan tepi**:
  - Slider batas dan kelembutan tepi.
  - Kuas untuk menambah atau menghapus bagian (misalnya rambut atau bahu), dengan undo.
  - Model **Akurat** (multiclass, lebih bagus di rambut) sebagai alternatif model Standar.
- **Warna foto**: kecerahan, kontras, saturasi, kehangatan.
- **Peringatan**: wajah tidak terdeteksi, lebih dari satu wajah, atau resolusi terlalu kecil untuk dicetak tajam.
- **Unduh satuan**:
  - JPG 300 dpi, bisa dibatasi ukuran file (100 KB–1 MB) untuk upload ke situs pendaftaran.
  - PNG tanpa background.
- **Lembar cetak**:
  - Kertas 4R, 3R, 5R, A4, A5.
  - Mode "penuhi 1 lembar" atau atur jumlah per ukuran (bisa campur, misalnya 4× 3×4 + 2× 4×6).
  - Garis bantu potong.
  - Unduh JPG 300 dpi, PDF ukuran asli, atau cetak langsung.
- **PWA**: bisa dipasang ke layar utama. Setelah dibuka sekali, jalan tanpa internet.
- Pengaturan terakhir (ukuran, warna, kertas) diingat.

## AI yang dipakai

[MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe) dari Google (lisensi Apache-2.0), berjalan lewat WebAssembly di browser:

| Model | Fungsi | Ukuran |
|---|---|---|
| `selfie_segmenter.tflite` | pisah orang dan latar (Standar) | 250 KB |
| `selfie_multiclass_256x256.tflite` | pisah rambut/kulit/baju/latar (Akurat) | 16 MB |
| `blaze_face_short_range.tflite` | deteksi wajah dan titik mata, hidung, mulut | 230 KB |

Semua file model dan runtime disimpan di folder `vendor/mediapipe/`, jadi tidak ada panggilan ke CDN atau API, dan tidak butuh API key.

Runtime MediaPipe bawaannya mengirim statistik pemakaian (bukan foto) ke server Google. Di aplikasi ini pengiriman itu **diblokir** lewat Content-Security-Policy (`connect-src 'self' blob: data:`). Satu-satunya permintaan ke luar adalah font dari Google Fonts.

## Cara kerja singkat

1. Wajah dideteksi pada foto yang diperkecil, lalu area kepala–bahu dipotong supaya AI bekerja di resolusi yang cukup.
2. Segmentasi menghasilkan peta kepercayaan (0–1) untuk tiap piksel.
3. Peta itu dihaluskan dengan *guided filter* (berpanduan foto asli) supaya tepi mengikuti rambut, lalu dipertajam dengan *smoothstep*.
4. Warna latar di sekitar tepi diperkirakan, lalu dikeluarkan dari piksel tepi (*decontamination*) supaya tidak ada pinggiran warna lama.
5. Posisi dihitung dari titik mata (kemiringan dan tengah), dagu (dari kotak wajah dan mulut), dan puncak kepala (dari hasil segmentasi).
6. Ekspor JPG menulis resolusi 300 dpi ke header JFIF, supaya ukuran cetak sesuai.

## Struktur

```
index.html            tampilan + CSS
app.js                alur aplikasi, editor, kamera, cetak, unduh
ai.js                 pemanggil MediaPipe (segmentasi + deteksi wajah)
olah.js               pengolahan gambar: guided filter, alpha, dekontaminasi, JPEG dpi
sw.js, manifest.webmanifest, ikon/   PWA
vendor/mediapipe/     runtime WASM + model (Apache-2.0)
vendor/pdf-lib.min.js pembuat PDF (MIT)
```

## Menjalankan

Situs statis, tanpa build. Contoh: `npx serve .` lalu buka `http://localhost:3000`. Harus lewat server (bukan `file://`) karena memakai ES module dan WebAssembly. Kamera hanya jalan di `https://` atau `localhost`.

## Batasan

- Pembukaan pertama mengunduh sekitar 15 MB (runtime + model). Model Akurat menambah 16 MB saat dipilih. Setelah itu tersimpan di cache.
- Hasil terbaik dari foto menghadap depan dengan cahaya rata dan latar polos. Rambut tipis atau latar yang warnanya mirip baju kadang perlu dirapikan dengan kuas.
- Aturan pas foto tiap instansi berbeda (warna latar, proporsi wajah, pakaian). Selalu cek lagi persyaratan tujuanmu.
- Ukuran cetak tepat hanya jika dicetak dengan skala 100% / ukuran sebenarnya (bukan "fit to page").

## Lisensi pihak ketiga

- MediaPipe: Apache-2.0, lihat `vendor/mediapipe/LICENSE` dan `NOTICE`.
- pdf-lib: MIT, lihat `vendor/LICENSE-pdf-lib.md`.
