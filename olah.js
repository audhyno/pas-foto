// Pengolahan gambar: perhalus masker AI, bersihkan warna tepi, gabungkan dengan latar, dan ekspor.
// Semua jalan di browser tanpa dependensi.

// ---------- filter kotak (rata-rata jendela) yang cepat, O(n) ----------
function kotakBaris(src, dst, w, h, r) {
  const k = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let s = 0;
    for (let i = -r - 1; i < r; i++) s += src[o + Math.min(w - 1, Math.max(0, i))];
    for (let x = 0; x < w; x++) {
      s += src[o + Math.min(w - 1, x + r)] - src[o + Math.max(0, x - r - 1)];
      dst[o + x] = s / k;
    }
  }
}
function kotakKolom(src, dst, w, h, r) {
  const k = 2 * r + 1;
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let i = -r - 1; i < r; i++) s += src[Math.min(h - 1, Math.max(0, i)) * w + x];
    for (let y = 0; y < h; y++) {
      s += src[Math.min(h - 1, y + r) * w + x] - src[Math.max(0, y - r - 1) * w + x];
      dst[y * w + x] = s / k;
    }
  }
}
export function kotak(src, w, h, r, tmp = new Float32Array(w * h), out = new Float32Array(w * h)) {
  kotakBaris(src, tmp, w, h, r);
  kotakKolom(tmp, out, w, h, r);
  return out;
}

// ---------- guided filter (He dkk.): tepi masker mengikuti tepi foto ----------
export function guidedFilter(I, p, w, h, r, eps) {
  const n = w * h, tmp = new Float32Array(n);
  const mI = kotak(I, w, h, r, tmp), mp = kotak(p, w, h, r, tmp);
  const Ip = new Float32Array(n), II = new Float32Array(n);
  for (let i = 0; i < n; i++) { Ip[i] = I[i] * p[i]; II[i] = I[i] * I[i]; }
  const mIp = kotak(Ip, w, h, r, tmp), mII = kotak(II, w, h, r, tmp);
  const a = Ip, b = II; // pakai ulang memori
  for (let i = 0; i < n; i++) {
    const v = mII[i] - mI[i] * mI[i], c = mIp[i] - mI[i] * mp[i];
    a[i] = c / (v + eps);
    b[i] = mp[i] - a[i] * mI[i];
  }
  const ma = kotak(a, w, h, r, tmp), mb = kotak(b, w, h, r, tmp);
  const q = new Float32Array(n);
  for (let i = 0; i < n; i++) q[i] = Math.min(1, Math.max(0, ma[i] * I[i] + mb[i]));
  return q;
}

/**
 * Siapkan data dasar dari foto dan masker AI.
 * @param {ImageData} img foto kerja
 * @param {Float32Array} masker keyakinan "orang" 0..1, ukuran sama dengan foto
 */
export function siapkan(img, masker) {
  const {width: w, height: h, data} = img, n = w * h;
  const abu = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) abu[i] = (data[j] * 0.299 + data[j + 1] * 0.587 + data[j + 2] * 0.114) / 255;
  const r = Math.max(2, Math.round(Math.max(w, h) * 0.012));
  const halus = guidedFilter(abu, masker, w, h, r, 0.002);
  return {w, h, img, abu, halus, latar: null};
}

const smooth = (lo, hi, x) => { const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo))); return t * t * (3 - 2 * t); };

/**
 * Hitung alpha akhir dari masker halus + geser tepi + koreksi kuas.
 * geser: -1..1 (negatif = menipiskan tepi), lembut: 0..1
 */
export function hitungAlpha(D, geser, lembut, kuas, alpha = new Float32Array(D.w * D.h), rect = null) {
  const pusat = 0.5 - geser * 0.3, lebar = 0.06 + lembut * 0.3;
  const lo = pusat - lebar, hi = pusat + lebar;
  const {w} = D;
  const [x0, y0, x1, y1] = rect || [0, 0, D.w, D.h];
  for (let y = y0; y < y1; y++) {
    for (let x = x0, i = y * w + x0; x < x1; x++, i++) {
      let a = smooth(lo, hi, D.halus[i]);
      const k = kuas[i];
      if (k) a = k > 0 ? a + (1 - a) * (k / 127) : a * (1 + k / 127);
      alpha[i] = a;
    }
  }
  return alpha;
}

// Perkiraan warna latar lama di sekitar tiap piksel (untuk membersihkan "rembesan" warna di tepi rambut)
export function hitungLatar(D, alpha) {
  const {w, h, img} = D, n = w * h, d = img.data;
  const R = Math.max(4, Math.round(Math.max(w, h) * 0.035));
  const wb = new Float32Array(n);
  for (let i = 0; i < n; i++) { const b = 1 - alpha[i]; wb[i] = b * b; }
  const tmp = new Float32Array(n), bw = kotak(wb, w, h, R, tmp);
  const lat = new Uint8ClampedArray(n * 3), ch = new Float32Array(n);
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < n; i++) ch[i] = d[i * 4 + c] * wb[i];
    const m = kotak(ch, w, h, R, tmp);
    for (let i = 0; i < n; i++) lat[i * 3 + c] = bw[i] > 1e-4 ? m[i] / bw[i] : d[i * 4 + c];
  }
  D.latar = lat;
}

/**
 * Buat potongan RGBA (latar transparan) dengan warna tepi dibersihkan dan penyesuaian warna.
 * adj: {terang, kontras, jenuh, hangat} -100..100
 */
export function buatPotongan(D, alpha, adj, out = null, rect = null) {
  const {w, h, img, latar} = D, d = img.data;
  out ||= new ImageData(w, h);
  const o = out.data;
  const kt = 1 + adj.kontras / 100 * 0.6, tr = adj.terang * 0.9, js = 1 + adj.jenuh / 100, hg = adj.hangat * 0.35;
  const [x0, y0, x1, y1] = rect || [0, 0, w, h];
  for (let y = y0; y < y1; y++) {
    for (let x = x0, i = y * w + x0; x < x1; x++, i++) {
      const a = alpha[i], j = i * 4;
      let r = d[j], g = d[j + 1], b = d[j + 2];
      if (a < 0.995 && a > 0.004) {
        const ia = 1 - a, k = 1 / Math.max(a, 0.15), l = i * 3;
        r = (r - ia * latar[l]) * k; g = (g - ia * latar[l + 1]) * k; b = (b - ia * latar[l + 2]) * k;
        r = r < 0 ? 0 : r > 255 ? 255 : r; g = g < 0 ? 0 : g > 255 ? 255 : g; b = b < 0 ? 0 : b > 255 ? 255 : b;
      }
      // penyesuaian warna
      r = (r - 128) * kt + 128 + tr + hg; g = (g - 128) * kt + 128 + tr; b = (b - 128) * kt + 128 + tr - hg;
      if (js !== 1) { const l2 = 0.299 * r + 0.587 * g + 0.114 * b; r = l2 + (r - l2) * js; g = l2 + (g - l2) * js; b = l2 + (b - l2) * js; }
      o[j] = r; o[j + 1] = g; o[j + 2] = b; o[j + 3] = a * 255;
    }
  }
  return out;
}

// ---------- titik teratas kepala (dari alpha) di sekitar kolom tertentu ----------
export function puncakKepala(alpha, w, h, xPusat, lebar, yMulai) {
  const x0 = Math.max(0, Math.round(xPusat - lebar / 2)), x1 = Math.min(w, Math.round(xPusat + lebar / 2));
  let atas = Math.max(0, Math.round(yMulai));
  for (let y = 0; y < yMulai; y++) {
    let isi = 0;
    for (let x = x0; x < x1; x++) if (alpha[y * w + x] > 0.5) isi++;
    if (isi > (x1 - x0) * 0.08) { atas = y; break; }
  }
  return atas;
}
// kotak pembatas area orang
export function batasOrang(alpha, w, h) {
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    if (alpha[y * w + x] > 0.5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  return x1 > x0 ? {x0, y0, x1, y1} : null;
}

// ---------- JPEG dengan informasi DPI ----------
export async function keJpeg(canvas, kualitas, dpi = 300) {
  const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', kualitas));
  return aturDpi(new Uint8Array(await blob.arrayBuffer()), dpi);
}
export function aturDpi(b, dpi) {
  if (b[0] !== 0xFF || b[1] !== 0xD8) return b;
  // APP0 JFIF sudah ada: ubah satuan dan kerapatan
  if (b[2] === 0xFF && b[3] === 0xE0 && b[6] === 0x4A && b[7] === 0x46 && b[8] === 0x49 && b[9] === 0x46) {
    b[13] = 1; b[14] = dpi >> 8; b[15] = dpi & 255; b[16] = dpi >> 8; b[17] = dpi & 255;
    return b;
  }
  // sisipkan segmen JFIF baru
  const app0 = new Uint8Array([0xFF, 0xE0, 0, 16, 0x4A, 0x46, 0x49, 0x46, 0, 1, 1, 1, dpi >> 8, dpi & 255, dpi >> 8, dpi & 255, 0, 0]);
  const out = new Uint8Array(b.length + app0.length);
  out.set(b.subarray(0, 2)); out.set(app0, 2); out.set(b.subarray(2), 2 + app0.length);
  return out;
}
// Cari kualitas JPEG tertinggi yang ukurannya tidak melewati target
export async function jpegTarget(canvas, targetByte, dpi = 300) {
  let terbaik = null, lo = 0.3, hi = 0.95;
  const awal = await keJpeg(canvas, hi, dpi);
  if (awal.length <= targetByte) return {bytes: awal, q: hi};
  for (let i = 0; i < 7; i++) {
    const q = (lo + hi) / 2, b = await keJpeg(canvas, q, dpi);
    if (b.length <= targetByte) { terbaik = {bytes: b, q}; lo = q; } else hi = q;
  }
  if (terbaik) return terbaik;
  const b = await keJpeg(canvas, 0.3, dpi);
  return {bytes: b, q: 0.3, lewat: b.length > targetByte};
}
