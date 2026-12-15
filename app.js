import {siapkanAI, segmentasi, deteksiWajah, MODEL} from './ai.js';
import {siapkan, hitungAlpha, hitungLatar, buatPotongan, puncakKepala, batasOrang, keJpeg, jpegTarget} from './olah.js';

const $ = s => document.querySelector(s);
const el = (tag, attr = {}, ...anak) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attr)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const a of anak.flat()) if (a != null && a !== false) e.append(a.nodeType ? a : document.createTextNode(a));
  return e;
};
const tunggu = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

// ---------- data ----------
// gaya: kepala = tinggi kepala (puncak rambut sampai dagu) dibanding tinggi foto, atas = jarak puncak kepala ke tepi atas
const GAYA = {
  id: {kepala: 0.5, atas: 0.1},
  icao: {kepala: 0.75, atas: 0.08},
  us: {kepala: 0.6, atas: 0.12},
};
const UKURAN = [
  {id: '2x3', nama: '2×3', ket: 'cm', w: 20, h: 30, gaya: 'id'},
  {id: '3x4', nama: '3×4', ket: 'cm', w: 30, h: 40, gaya: 'id'},
  {id: '4x6', nama: '4×6', ket: 'cm', w: 40, h: 60, gaya: 'id'},
  {id: 'visa', nama: '3,5×4,5', ket: 'visa / ICAO', w: 35, h: 45, gaya: 'icao'},
  {id: 'us', nama: '5×5', ket: 'visa AS', w: 50.8, h: 50.8, gaya: 'us'},
  {id: 'kustom', nama: 'Bebas', ket: 'isi sendiri', w: 30, h: 40, gaya: 'id'},
];
const WARNA = [
  {id: 'merah', nama: 'Merah', hex: '#d1121b'},
  {id: 'biru', nama: 'Biru', hex: '#1f5fbf'},
  {id: 'birumuda', nama: 'Biru muda', hex: '#4a9ee8'},
  {id: 'putih', nama: 'Putih', hex: '#ffffff'},
  {id: 'abu', nama: 'Abu-abu muda', hex: '#e3e5e8'},
];
const KERTAS = [
  {id: '4R', nama: '4R (10,2 × 15,2 cm), kertas foto umum', w: 102, h: 152},
  {id: '3R', nama: '3R (8,9 × 12,7 cm)', w: 89, h: 127},
  {id: '5R', nama: '5R (12,7 × 17,8 cm)', w: 127, h: 178},
  {id: 'A4', nama: 'A4 (21 × 29,7 cm)', w: 210, h: 297},
  {id: 'A5', nama: 'A5 (14,8 × 21 cm)', w: 148, h: 210},
];
const DPI = 300;
const mmKePx = (mm, dpi = DPI) => Math.round(mm / 25.4 * dpi);

// ---------- pengaturan tersimpan ----------
const KUNCI = 'pas-foto';
const BAWAAN = {ukuran: '3x4', kustom: {w: 30, h: 40}, warna: '#d1121b', kertas: '4R', mode: 'penuh', jumlah: {'2x3': 0, '3x4': 4, '4x6': 2, visa: 0, us: 0}, target: '0', model: 'standar', garis: true};
let P;
try { P = {...BAWAAN, ...JSON.parse(localStorage.getItem(KUNCI) || '{}')}; } catch { P = {...BAWAAN}; }
const simpan = () => { try { localStorage.setItem(KUNCI, JSON.stringify(P)); } catch { /* abaikan */ } };

// ---------- status foto ----------
const S = {
  ada: false, kerja: null, W: 0, H: 0, skala: 1, D: null, alpha: null, kuas: null, potong: null, cvPotong: null,
  geo: null, wajahAda: false, user: {zoom: 1, gx: 0, gy: 0, rot: 0}, lurus: true,
  tepi: {geser: 0, lembut: 0.3}, adj: {terang: 0, kontras: 0, jenuh: 0, hangat: 0},
  undo: [], kuasMode: null, ukKuas: 28, asli: false, panduan: true, sumber: null,
};
const ukuranAktif = () => {
  const u = UKURAN.find(x => x.id === P.ukuran) || UKURAN[1];
  return u.id === 'kustom' ? {...u, w: P.kustom.w, h: P.kustom.h, nama: `${P.kustom.w}×${P.kustom.h} mm`} : u;
};
const kecerahanHex = hex => { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
const namaWarna = hex => WARNA.find(w => w.hex.toLowerCase() === hex.toLowerCase())?.nama || hex.toUpperCase();

// ---------- toast & proses ----------
let tToast;
function toast(t, lama = 2800) {
  const e = $('#toast'); e.textContent = t; e.classList.add('tampil');
  clearTimeout(tToast); tToast = setTimeout(() => e.classList.remove('tampil'), lama);
}
function proses(judul, ket = '') {
  if (!judul) { $('#proses').hidden = true; return; }
  $('#prosesJudul').textContent = judul; $('#prosesKet').textContent = ket; $('#proses').hidden = false;
}

// ---------- muat foto ----------
async function bukaFile(file) {
  if (!file) return;
  if (!/^image\//.test(file.type) && !/\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(file.name || '')) { toast('Itu bukan file foto.'); return; }
  let bmp;
  try { bmp = await createImageBitmap(file); }
  catch {
    toast(/heic|heif/i.test(file.type + file.name) ? 'Foto HEIC belum bisa dibuka di browser ini. Ubah ke JPG dulu (atau kirim lewat WhatsApp ke diri sendiri).' : 'Foto tidak bisa dibuka. Coba format JPG atau PNG.', 6000);
    return;
  }
  await olahFoto(bmp);
}

async function olahFoto(bmp) {
  try {
    proses('Menyiapkan AI…', 'Pertama kali perlu mengunduh ±15 MB. Berikutnya langsung jalan.');
    await tunggu();
    await siapkanAI(P.model);
    proses('Mencari wajah…');
    await tunggu();
    // deteksi wajah di versi kecil foto
    const sk = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
    const kecil = gambarKe(bmp, Math.round(bmp.width * sk), Math.round(bmp.height * sk));
    const wajahKecil = await deteksiWajah(kecil, kecil.width, kecil.height);
    // potong area kepala-bahu supaya AI bekerja di resolusi lebih tinggi
    let rx = 0, ry = 0, rw = bmp.width, rh = bmp.height;
    if (wajahKecil.length) {
      const k = wajahKecil[0].kotak, fw = k.w / sk, cx = (k.x + k.w / 2) / sk, ky = k.y / sk;
      rx = Math.max(0, cx - fw * 2.3); ry = Math.max(0, ky - fw * 1.5);
      rw = Math.min(bmp.width, cx + fw * 2.3) - rx; rh = Math.min(bmp.height, ky + fw * 4.8) - ry;
    }
    const panjang = Math.max(rw, rh);
    const skala = panjang > 1600 ? 1600 / panjang : panjang < 900 ? Math.min(2, 900 / panjang) : 1;
    const W = Math.max(1, Math.round(rw * skala)), H = Math.max(1, Math.round(rh * skala));
    const kerja = document.createElement('canvas');
    kerja.width = W; kerja.height = H;
    const kc = kerja.getContext('2d', {willReadFrequently: true});
    kc.imageSmoothingQuality = 'high';
    kc.drawImage(bmp, rx, ry, rw, rh, 0, 0, W, H);
    S.sumber = bmp; S.kerja = kerja; S.W = W; S.H = H; S.skala = skala;
    S.img = kc.getImageData(0, 0, W, H);
    S.kuas = new Int8Array(W * H);
    S.undo = [];
    await jalankanSegmentasi();
    // wajah di foto kerja (lebih presisi)
    const wajah = await deteksiWajah(kerja, W, H);
    S.wajahList = wajah;
    hitungGeometri(wajah[0] || null);
    S.user = {zoom: 1, gx: 0, gy: 0, rot: 0};
    S.ada = true;
    tampilkanPesan(wajah.length, panjang);
    proses(null);
    keEditor();
  } catch (e) {
    console.error(e);
    proses(null);
    toast('Gagal memproses foto: ' + (e?.message || e), 6000);
  }
}
function gambarKe(src, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, w, h);
  return c;
}

async function jalankanSegmentasi() {
  proses('Memisahkan background…', P.model === 'akurat' ? 'Model akurat (16 MB) sedang dipakai.' : '');
  await tunggu();
  const {masker, w, h} = await segmentasi(S.kerja, P.model);
  let m = masker;
  if (w !== S.W || h !== S.H) m = skalakanMasker(masker, w, h, S.W, S.H);
  proses('Merapikan tepi…');
  await tunggu();
  S.D = siapkan(S.img, m);
  S.alpha = hitungAlpha(S.D, S.tepi.geser, S.tepi.lembut, new Int8Array(S.W * S.H));
  hitungLatar(S.D, S.alpha);
  S.alpha = hitungAlpha(S.D, S.tepi.geser, S.tepi.lembut, S.kuas, S.alpha);
  S.potong = buatPotongan(S.D, S.alpha, S.adj);
  S.cvPotong ||= document.createElement('canvas');
  S.cvPotong.width = S.W; S.cvPotong.height = S.H;
  S.cvPotong.getContext('2d').putImageData(S.potong, 0, 0);
}
function skalakanMasker(m, w, h, W, H) {
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const sy = Math.min(h - 1, y * h / H | 0);
    for (let x = 0; x < W; x++) out[y * W + x] = m[sy * w + Math.min(w - 1, x * w / W | 0)];
  }
  return out;
}

// geometri wajah: titik tengah mata, kemiringan, puncak kepala, dagu
function hitungGeometri(f) {
  const {W, H, alpha} = S;
  if (f) {
    const E = {x: (f.mataKiri.x + f.mataKanan.x) / 2, y: (f.mataKiri.y + f.mataKanan.y) / 2};
    const sudut = Math.atan2(f.mataKanan.y - f.mataKiri.y, f.mataKanan.x - f.mataKiri.x);
    const fw = f.kotak.w;
    const dagu = Math.max(f.kotak.y + f.kotak.h, f.mulut.y + (f.mulut.y - E.y) * 0.8);
    const batasAtas = Math.max(0, E.y - fw * 1.6);
    let atas = puncakKepala(alpha, W, H, E.x, fw * 0.6, E.y);
    if (atas < batasAtas) atas = Math.max(atas, f.kotak.y - fw * 0.55);
    if (atas > f.kotak.y) atas = f.kotak.y - fw * 0.25; // masker gagal di atas kepala
    S.geo = {E, sudut, T: atas, C: dagu, Hk: Math.max(10, dagu - atas)};
    S.wajahAda = true;
  } else {
    const b = batasOrang(alpha, W, H);
    if (b) {
      const lebar = b.x1 - b.x0, Hk = Math.min(lebar * 0.55, (b.y1 - b.y0) * 0.6);
      S.geo = {E: {x: (b.x0 + b.x1) / 2, y: b.y0 + Hk * 0.5}, sudut: 0, T: b.y0, C: b.y0 + Hk, Hk};
    } else S.geo = {E: {x: W / 2, y: H * 0.35}, sudut: 0, T: H * 0.15, C: H * 0.5, Hk: H * 0.35};
    S.wajahAda = false;
  }
}

function tampilkanPesan(jmlWajah, panjangAsli) {
  const b = $('#bagPesan');
  const pesan = [];
  if (!jmlWajah) pesan.push(['galat', 'Wajah tidak terdeteksi. Posisi diatur kira-kira; geser dan zoom manual supaya kepala pas di garis panduan.']);
  else if (jmlWajah > 1) pesan.push(['peringatan', `Ada ${jmlWajah} wajah di foto. Yang dipakai wajah paling besar.`]);
  if (panjangAsli < 500) pesan.push(['peringatan', 'Resolusi foto kecil, hasil cetak bisa kurang tajam. Pakai foto asli dari kamera kalau bisa.']);
  b.textContent = '';
  for (const [k, t] of pesan) b.append(el('div', {class: k}, t));
  b.hidden = !pesan.length;
}

// ---------- tampilan ----------
function keEditor() {
  $('#vAwal').hidden = true;
  $('#vEditor').hidden = false;
  $('#bFotoBaru').hidden = false;
  pilihTab('edit');
  sinkronKontrol();
  aturUkuranBingkai();
  window.scrollTo({top: 0});
}
function keAwal() {
  $('#vAwal').hidden = false;
  $('#vEditor').hidden = true;
  $('#bFotoBaru').hidden = true;
  S.ada = false;
}

// ---------- transformasi ----------
function bingkai(uk) {
  const g = GAYA[uk.gaya] || GAYA.id, {E, T, Hk} = S.geo;
  const Fauto = Hk / g.kepala;
  const F = Fauto / S.user.zoom;
  const cyAuto = (T - E.y) - g.atas * Fauto + Fauto / 2;
  return {F, Fw: F * uk.w / uk.h, cx: S.user.gx * Hk, cy: cyAuto + S.user.gy * Hk, theta: (S.lurus ? S.geo.sudut : 0) + S.user.rot * Math.PI / 180};
}
function gambarFoto(ctx, outW, outH, uk, {asli = false, latar = true} = {}) {
  const b = bingkai(uk), s = outH / b.F, {E} = S.geo;
  ctx.save();
  if (latar) { ctx.fillStyle = P.warna; ctx.fillRect(0, 0, outW, outH); } else ctx.clearRect(0, 0, outW, outH);
  ctx.translate(outW / 2, outH / 2);
  ctx.scale(s, s);
  ctx.translate(-b.cx, -b.cy);
  ctx.rotate(-b.theta);
  ctx.translate(-E.x, -E.y);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(asli ? S.kerja : S.cvPotong, 0, 0);
  ctx.restore();
}
// titik pratinjau (piksel kanvas) -> koordinat foto kerja
function keKerja(qx, qy, outW, outH, uk) {
  const b = bingkai(uk), s = outH / b.F, {E} = S.geo;
  const vx = (qx - outW / 2) / s + b.cx, vy = (qy - outH / 2) / s + b.cy;
  const c = Math.cos(b.theta), sn = Math.sin(b.theta);
  return {x: E.x + vx * c - vy * sn, y: E.y + vx * sn + vy * c};
}

// ---------- pratinjau ----------
const cvP = $('#cvPratinjau'), cvG = $('#cvPanduan'), bingkaiEl = $('#bingkai'), panggung = $('#panggung');
let ukuranCss = {w: 0, h: 0}, dpr = 1;
function aturUkuranBingkai() {
  const uk = ukuranAktif();
  const asp = uk.w / uk.h;
  const maxW = panggung.clientWidth - 48, maxH = panggung.clientHeight - 48;
  let w = Math.min(maxW, maxH * asp), h = w / asp;
  w = Math.max(80, w); h = Math.max(80, h);
  ukuranCss = {w, h};
  dpr = Math.min(3, window.devicePixelRatio || 1);
  bingkaiEl.style.width = w + 'px';
  bingkaiEl.style.height = h + 'px';
  for (const c of [cvP, cvG]) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  $('#labelUkuran').textContent = `${uk.nama}${uk.id === 'kustom' ? '' : ' ' + (uk.ket === 'cm' ? 'cm' : '· ' + uk.ket)}`;
  minta();
}
let raf = 0;
function minta() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; gambarPratinjau(); }); }
let posKuas = null;
function gambarPratinjau() {
  if (!S.ada) return;
  const uk = ukuranAktif();
  const ctx = cvP.getContext('2d');
  gambarFoto(ctx, cvP.width, cvP.height, uk, {asli: S.asli});
  // panduan
  const g = cvG.getContext('2d');
  g.clearRect(0, 0, cvG.width, cvG.height);
  if (S.panduan && !S.asli) {
    const gaya = GAYA[uk.gaya] || GAYA.id, w = cvG.width, h = cvG.height;
    const yAtas = gaya.atas * h, yDagu = (gaya.atas + gaya.kepala) * h;
    const lebarKepala = (yDagu - yAtas) * 0.74;
    g.save();
    g.lineWidth = 1.5 * dpr;
    const terang = kecerahanHex(P.warna) > 0.62;
    const [utama, bayang] = terang ? ['rgba(20,33,61,.75)', 'rgba(255,255,255,.6)'] : ['rgba(255,255,255,.95)', 'rgba(0,0,0,.45)'];
    for (const [warna, geser] of [[bayang, 1], [utama, 0]]) {
      g.strokeStyle = warna;
      g.setLineDash([6 * dpr, 5 * dpr]);
      g.beginPath();
      g.ellipse(w / 2 + geser, (yAtas + yDagu) / 2 + geser, lebarKepala / 2, (yDagu - yAtas) / 2, 0, 0, Math.PI * 2);
      g.moveTo(w / 2 + geser, 0); g.lineTo(w / 2 + geser, h);
      g.moveTo(0, yAtas + geser); g.lineTo(w, yAtas + geser);
      g.moveTo(0, yDagu + geser); g.lineTo(w, yDagu + geser);
      g.stroke();
    }
    g.setLineDash([]);
    g.font = `700 ${11 * dpr}px Manrope, sans-serif`;
    g.fillStyle = utama;
    g.shadowColor = bayang; g.shadowBlur = 3 * dpr;
    g.fillText('puncak kepala', 6 * dpr, yAtas - 5 * dpr);
    g.fillText('dagu', 6 * dpr, yDagu - 5 * dpr);
    g.restore();
  }
  if (S.kuasMode && posKuas) {
    g.save();
    g.lineWidth = 2 * dpr;
    g.strokeStyle = S.kuasMode === 'hapus' ? '#ff4d4f' : '#22c55e';
    g.beginPath(); g.arc(posKuas.x * dpr, posKuas.y * dpr, S.ukKuas / 2 * dpr, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 1 * dpr;
    g.beginPath(); g.arc(posKuas.x * dpr, posKuas.y * dpr, S.ukKuas / 2 * dpr + 2 * dpr, 0, Math.PI * 2); g.stroke();
    g.restore();
  }
  // kualitas
  const b = bingkai(uk);
  const sumberPx = b.F / S.skala, butuh = mmKePx(uk.h);
  const r = sumberPx / butuh, lk = $('#labelKualitas');
  lk.hidden = false;
  lk.className = 'kualitas ' + (r >= 0.9 ? 'baik' : r >= 0.55 ? 'cukup' : 'rendah');
  lk.textContent = r >= 0.9 ? 'Ketajaman baik' : r >= 0.55 ? 'Ketajaman cukup' : 'Kurang tajam';
  lk.title = `Resolusi sumber ±${Math.round(r * DPI)} dpi untuk ukuran ini`;
}

// ---------- interaksi geser/zoom/kuas ----------
const pointer = new Map();
let awalCubit = null, goresan = false;
function titikCss(e) {
  const r = bingkaiEl.getBoundingClientRect();
  return {x: e.clientX - r.left, y: e.clientY - r.top};
}
panggung.addEventListener('pointerdown', e => {
  if (!S.ada) return;
  try { panggung.setPointerCapture(e.pointerId); } catch { /* abaikan */ }
  pointer.set(e.pointerId, {x: e.clientX, y: e.clientY});
  if (pointer.size === 2) {
    const [a, b] = [...pointer.values()];
    awalCubit = {jarak: Math.hypot(a.x - b.x, a.y - b.y), zoom: S.user.zoom};
    goresan = false;
  } else if (S.kuasMode) {
    S.undo.push(S.kuas.slice()); if (S.undo.length > 15) S.undo.shift();
    $('#bUndo').disabled = false;
    goresan = true;
    posKuas = titikCss(e);
    kuas(posKuas);
  }
});
panggung.addEventListener('pointermove', e => {
  if (!S.ada) return;
  if (S.kuasMode) { posKuas = titikCss(e); if (!goresan) minta(); }
  const lama = pointer.get(e.pointerId);
  if (!lama) return;
  const baru = {x: e.clientX, y: e.clientY};
  pointer.set(e.pointerId, baru);
  if (pointer.size === 2 && awalCubit) {
    const [a, b] = [...pointer.values()];
    S.user.zoom = Math.min(4, Math.max(0.4, awalCubit.zoom * Math.hypot(a.x - b.x, a.y - b.y) / awalCubit.jarak));
    geserBingkai((baru.x - lama.x) / 2, (baru.y - lama.y) / 2);
    sinkronPosisi();
  } else if (goresan) {
    kuas(titikCss(e));
  } else if (pointer.size === 1) {
    geserBingkai(baru.x - lama.x, baru.y - lama.y);
  }
});
const lepas = e => {
  pointer.delete(e.pointerId);
  if (pointer.size < 2) awalCubit = null;
  if (goresan && pointer.size === 0) { goresan = false; }
};
panggung.addEventListener('pointerup', lepas);
panggung.addEventListener('pointercancel', lepas);
panggung.addEventListener('pointerleave', () => { if (S.kuasMode && !goresan) { posKuas = null; minta(); } });
panggung.addEventListener('wheel', e => {
  if (!S.ada) return;
  e.preventDefault();
  S.user.zoom = Math.min(4, Math.max(0.4, S.user.zoom * Math.exp(-e.deltaY * 0.0015)));
  sinkronPosisi(); minta();
}, {passive: false});
function geserBingkai(dx, dy) {
  const b = bingkai(ukuranAktif());
  const perCss = b.F / ukuranCss.h;
  S.user.gx -= dx * perCss / S.geo.Hk;
  S.user.gy -= dy * perCss / S.geo.Hk;
  minta();
}
// kuas: ubah lapisan koreksi di sekitar titik
function kuas(p) {
  const uk = ukuranAktif();
  const q = keKerja(p.x * dpr, p.y * dpr, cvP.width, cvP.height, uk);
  const b = bingkai(uk);
  const r = Math.max(2, S.ukKuas / 2 * b.F / ukuranCss.h);
  const {W, H} = S;
  const x0 = Math.max(0, Math.floor(q.x - r)), x1 = Math.min(W, Math.ceil(q.x + r + 1));
  const y0 = Math.max(0, Math.floor(q.y - r)), y1 = Math.min(H, Math.ceil(q.y + r + 1));
  if (x1 <= x0 || y1 <= y0) { minta(); return; }
  const hapus = S.kuasMode === 'hapus';
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const d = Math.hypot(x - q.x, y - q.y) / r;
    if (d >= 1) continue;
    const f = d < 0.55 ? 1 : 1 - (d - 0.55) / 0.45;
    const v = Math.round(127 * f * f * (3 - 2 * f)), i = y * W + x;
    S.kuas[i] = hapus ? Math.min(S.kuas[i], -v) : Math.max(S.kuas[i], v);
  }
  perbaruiArea([x0, y0, x1, y1]);
  minta();
}
function perbaruiArea(rect) {
  hitungAlpha(S.D, S.tepi.geser, S.tepi.lembut, S.kuas, S.alpha, rect);
  buatPotongan(S.D, S.alpha, S.adj, S.potong, rect);
  const [x0, y0, x1, y1] = rect;
  S.cvPotong.getContext('2d').putImageData(S.potong, 0, 0, x0, y0, x1 - x0, y1 - y0);
}
function perbaruiSemua() {
  perbaruiArea([0, 0, S.W, S.H]);
  minta();
}

// ---------- kontrol ----------
function bangunKontrol() {
  const pu = $('#pilihUkuran');
  for (const u of UKURAN) {
    pu.append(el('button', {class: 'chip', type: 'button', 'data-v': u.id, onclick: () => {
      P.ukuran = u.id; simpan(); sinkronKontrol(); aturUkuranBingkai(); if (!$('#pCetak').hidden) renderCetak();
    }}, u.nama, el('small', {}, u.ket)));
  }
  for (const [id, k] of [['#kLebar', 'w'], ['#kTinggi', 'h']]) {
    $(id).addEventListener('change', e => {
      const v = Math.round(Math.min(k === 'w' ? 150 : 200, Math.max(10, Number(e.target.value) || 30)));
      P.kustom = {...P.kustom, [k]: v}; e.target.value = v; simpan(); aturUkuranBingkai(); sinkronKontrol();
    });
  }
  const pw = $('#pilihWarna');
  for (const w of WARNA) {
    pw.append(el('button', {class: 'warna', type: 'button', 'data-v': w.hex, style: `background:${w.hex}`, 'aria-label': w.nama, title: w.nama, onclick: () => { P.warna = w.hex; simpan(); sinkronKontrol(); minta(); }}));
  }
  const inWarna = el('input', {type: 'color', 'aria-label': 'Warna lain', title: 'Warna lain'});
  inWarna.addEventListener('input', e => { P.warna = e.target.value; simpan(); sinkronKontrol(); minta(); });
  pw.append(el('label', {class: 'warna-kustom'}, inWarna, 'Lainnya'));

  const slider = (id, ambil, atur, format, saatUbah) => {
    const s = $('#' + id), o = $('#o' + id.slice(1));
    s.addEventListener('input', () => { atur(Number(s.value)); o.textContent = format(Number(s.value)); saatUbah(); });
    return () => { s.value = ambil(); o.textContent = format(ambil()); };
  };
  let tAdj, tTepi;
  const ubahAdj = () => { clearTimeout(tAdj); tAdj = setTimeout(() => { if (S.ada) perbaruiSemua(); }, 40); };
  const ubahTepi = () => { clearTimeout(tTepi); tTepi = setTimeout(() => { if (S.ada) perbaruiSemua(); }, 40); };
  const pct = v => (v > 0 ? '+' : '') + v;
  sinkronSlider.push(
    slider('sZoom', () => S.user.zoom, v => { S.user.zoom = v; }, v => Math.round(v * 100) + '%', minta),
    slider('sRotasi', () => S.user.rot, v => { S.user.rot = v; }, v => (v > 0 ? '+' : '') + v.toFixed(1).replace('.', ',') + '°', minta),
    slider('sTepi', () => S.tepi.geser, v => { S.tepi.geser = v; }, v => pct(Math.round(v * 100)), ubahTepi),
    slider('sLembut', () => S.tepi.lembut, v => { S.tepi.lembut = v; }, v => Math.round(v * 100) + '%', ubahTepi),
    slider('sKuas', () => S.ukKuas, v => { S.ukKuas = v; }, v => v + ' px', minta),
    slider('sTerang', () => S.adj.terang, v => { S.adj.terang = v; }, pct, ubahAdj),
    slider('sKontras', () => S.adj.kontras, v => { S.adj.kontras = v; }, pct, ubahAdj),
    slider('sJenuh', () => S.adj.jenuh, v => { S.adj.jenuh = v; }, pct, ubahAdj),
    slider('sHangat', () => S.adj.hangat, v => { S.adj.hangat = v; }, pct, ubahAdj),
  );
  $('#cLurus').addEventListener('change', e => { S.lurus = e.target.checked; minta(); });
  $('#bResetWarna').addEventListener('click', () => { S.adj = {terang: 0, kontras: 0, jenuh: 0, hangat: 0}; sinkronKontrol(); perbaruiSemua(); });
  $('#bZoomMasuk').addEventListener('click', () => { S.user.zoom = Math.min(4, S.user.zoom * 1.1); sinkronPosisi(); minta(); });
  $('#bZoomKeluar').addEventListener('click', () => { S.user.zoom = Math.max(0.4, S.user.zoom / 1.1); sinkronPosisi(); minta(); });
  $('#bOtomatis').addEventListener('click', () => { S.user = {zoom: 1, gx: 0, gy: 0, rot: 0}; S.lurus = true; sinkronKontrol(); minta(); toast(S.wajahAda ? 'Posisi diatur ulang sesuai wajah' : 'Wajah tidak terdeteksi, posisi kira-kira'); });
  $('#bPanduan').addEventListener('click', e => { S.panduan = !S.panduan; e.currentTarget.setAttribute('aria-pressed', String(S.panduan)); minta(); });
  const banding = $('#bBanding');
  const mulaiBanding = e => { e.preventDefault(); S.asli = true; minta(); };
  const akhirBanding = () => { if (S.asli) { S.asli = false; minta(); } };
  banding.addEventListener('pointerdown', mulaiBanding);
  banding.addEventListener('pointerup', akhirBanding);
  banding.addEventListener('pointerleave', akhirBanding);
  banding.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') mulaiBanding(e); });
  banding.addEventListener('keyup', akhirBanding);
  for (const [id, mode] of [['#bKuasHapus', 'hapus'], ['#bKuasBalik', 'balik']]) {
    $(id).addEventListener('click', () => {
      S.kuasMode = S.kuasMode === mode ? null : mode;
      sinkronKuas();
    });
  }
  $('#bUndo').addEventListener('click', urungkan);
  $('#pilihModel').addEventListener('click', async e => {
    const b = e.target.closest('.chip');
    if (!b || b.dataset.v === P.model) return;
    P.model = b.dataset.v; simpan(); sinkronKontrol();
    if (!S.ada) return;
    try {
      proses('Menyiapkan model ' + MODEL[P.model].nama + '…', P.model === 'akurat' ? 'Mengunduh 16 MB (sekali saja).' : '');
      await tunggu();
      await siapkanAI(P.model);
      await jalankanSegmentasi();
      const wajah = S.wajahList || [];
      const userLama = S.user;
      hitungGeometri(wajah[0] || null);
      S.user = userLama;
      proses(null); minta();
      toast('Model ' + MODEL[P.model].nama + ' dipakai');
    } catch (err) { proses(null); toast('Gagal memuat model: ' + err.message, 5000); }
  });
}
const sinkronSlider = [];
function sinkronPosisi() { sinkronSlider[0](); }
function sinkronKuas() {
  $('#bKuasHapus').setAttribute('aria-pressed', String(S.kuasMode === 'hapus'));
  $('#bKuasBalik').setAttribute('aria-pressed', String(S.kuasMode === 'balik'));
  $('#ukuranKuas').hidden = !S.kuasMode;
  panggung.classList.toggle('kuas', !!S.kuasMode);
  panggung.classList.toggle('geser', !S.kuasMode);
  $('#petunjuk').textContent = S.kuasMode
    ? (S.kuasMode === 'hapus' ? 'Sapukan di bagian background yang masih tersisa' : 'Sapukan di bagian rambut/bahu yang terpotong') + ' · dua jari untuk geser/zoom'
    : 'Geser foto untuk mengatur posisi · scroll/cubit untuk zoom';
  if (!S.kuasMode) posKuas = null;
  minta();
}
function urungkan() {
  const lama = S.undo.pop();
  if (!lama) return;
  S.kuas = lama;
  $('#bUndo').disabled = !S.undo.length;
  perbaruiSemua();
}
function sinkronKontrol() {
  for (const b of document.querySelectorAll('#pilihUkuran .chip')) b.setAttribute('aria-pressed', String(b.dataset.v === P.ukuran));
  $('#kustomIn').hidden = P.ukuran !== 'kustom';
  $('#kLebar').value = P.kustom.w; $('#kTinggi').value = P.kustom.h;
  for (const b of document.querySelectorAll('#pilihWarna .warna')) b.setAttribute('aria-pressed', String(b.dataset.v.toLowerCase() === P.warna.toLowerCase()));
  $('#pilihWarna input[type=color]').value = P.warna;
  $('#namaWarna').textContent = `Dipilih: ${namaWarna(P.warna)} (${P.warna.toUpperCase()})`;
  for (const b of document.querySelectorAll('#pilihModel .chip')) b.setAttribute('aria-pressed', String(b.dataset.v === P.model));
  $('#cLurus').checked = S.lurus;
  sinkronSlider.forEach(f => f());
  $('#pilihKertas').value = P.kertas;
  $('#pilihTarget').value = P.target;
  $('#cGaris').checked = P.garis;
  for (const b of document.querySelectorAll('#modeLembar .chip')) b.setAttribute('aria-pressed', String(b.dataset.v === P.mode));
  $('#jumlahUkuran').hidden = P.mode !== 'campur';
}

// ---------- tab ----------
function pilihTab(t) {
  const edit = t === 'edit';
  $('#tEdit').setAttribute('aria-selected', String(edit));
  $('#tCetak').setAttribute('aria-selected', String(!edit));
  $('#pEdit').hidden = !edit; $('#pCetak').hidden = edit;
  $('#lihatEdit').hidden = !edit; $('#lihatCetak').hidden = edit;
  if (edit) { aturUkuranBingkai(); } else { S.kuasMode = null; sinkronKuas(); renderCetak(); }
}
$('#tEdit').addEventListener('click', () => pilihTab('edit'));
$('#tCetak').addEventListener('click', () => pilihTab('cetak'));
$('#bKeCetak').addEventListener('click', () => { pilihTab('cetak'); window.scrollTo({top: 0, behavior: 'smooth'}); });
$('#bKeEdit').addEventListener('click', () => { pilihTab('edit'); window.scrollTo({top: 0, behavior: 'smooth'}); });

// ---------- render foto ukuran tertentu ----------
function renderUkuran(uk, dpi = DPI, latar = true) {
  const c = document.createElement('canvas');
  c.width = mmKePx(uk.w, dpi); c.height = mmKePx(uk.h, dpi);
  gambarFoto(c.getContext('2d'), c.width, c.height, uk, {latar});
  return c;
}
const kodeUk = uk => (uk.id === 'kustom' ? `${uk.w}x${uk.h}mm` : uk.id);
const namaBerkas = (uk, akhiran) => `pas-foto-${kodeUk(uk)}-${namaWarna(P.warna).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}${akhiran}`;
function unduh(bytesAtauBlob, nama, tipe) {
  const blob = bytesAtauBlob instanceof Blob ? bytesAtauBlob : new Blob([bytesAtauBlob], {type: tipe});
  const a = el('a', {href: URL.createObjectURL(blob), download: nama});
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 8000);
}
const kb = n => n >= 1048576 ? (n / 1048576).toFixed(2).replace('.', ',') + ' MB' : Math.round(n / 1024) + ' KB';

$('#bUnduhJpg').addEventListener('click', async () => {
  const uk = ukuranAktif(), c = renderUkuran(uk);
  const target = Number(P.target) * 1024;
  let bytes, catatan = '';
  if (target) {
    const r = await jpegTarget(c, target);
    bytes = r.bytes;
    catatan = r.lewat ? ` (tidak bisa di bawah ${P.target} KB tanpa merusak foto)` : ` (kualitas ${Math.round(r.q * 100)}%)`;
  } else bytes = await keJpeg(c, 0.95);
  unduh(bytes, namaBerkas(uk, '.jpg'), 'image/jpeg');
  $('#infoSatuan').textContent = `${c.width} × ${c.height} piksel · ${DPI} dpi · ${kb(bytes.length)}${catatan}`;
  toast('Foto diunduh');
});
$('#bUnduhPng').addEventListener('click', async () => {
  const uk = ukuranAktif(), c = renderUkuran(uk, DPI, false);
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  unduh(blob, namaBerkas(uk, '-transparan.png'));
  $('#infoSatuan').textContent = `${c.width} × ${c.height} piksel · PNG transparan · ${kb(blob.size)}`;
});
$('#pilihTarget').addEventListener('change', e => { P.target = e.target.value; simpan(); });

// ---------- lembar cetak ----------
function bangunCetak() {
  const sk = $('#pilihKertas');
  for (const k of KERTAS) sk.append(el('option', {value: k.id}, k.nama));
  sk.addEventListener('change', () => { P.kertas = sk.value; simpan(); renderCetak(); });
  $('#modeLembar').addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    P.mode = b.dataset.v; simpan(); sinkronKontrol(); renderCetak();
  });
  $('#cGaris').addEventListener('change', e => { P.garis = e.target.checked; simpan(); renderCetak(); });
  const j = $('#jumlahUkuran');
  for (const u of UKURAN.filter(x => x.id !== 'kustom')) {
    const inp = el('input', {type: 'number', min: 0, max: 60, inputmode: 'numeric', 'aria-label': `Jumlah ${u.nama}`});
    const ubah = v => { P.jumlah = {...P.jumlah, [u.id]: Math.max(0, Math.min(60, Math.round(v) || 0))}; inp.value = P.jumlah[u.id]; simpan(); renderCetak(); };
    inp.addEventListener('change', () => ubah(Number(inp.value)));
    j.append(el('label', {}, el('span', {}, `${u.nama} ${u.ket === 'cm' ? 'cm' : ''}`, el('small', {}, u.ket === 'cm' ? GAYA_KET : u.ket)),
      el('div', {class: 'stepper'},
        el('button', {type: 'button', 'aria-label': 'Kurangi', onclick: () => ubah((P.jumlah[u.id] || 0) - 1)}, '−'), inp,
        el('button', {type: 'button', 'aria-label': 'Tambah', onclick: () => ubah((P.jumlah[u.id] || 0) + 1)}, '+'))));
  }
}
const GAYA_KET = 'standar Indonesia';
const MARGIN = 3, CELAH = 2;
function muatDalam(W, H, w, h) {
  const kol = Math.floor((W - 2 * MARGIN + CELAH) / (w + CELAH)), bar = Math.floor((H - 2 * MARGIN + CELAH) / (h + CELAH));
  return Math.max(0, kol) * Math.max(0, bar);
}
// susun foto ke lembar (rak per baris)
function kemas(item, W, H) {
  const sisa = [...item].sort((a, b) => b.h - a.h || b.w - a.w);
  const lembar = [];
  while (sisa.length) {
    const tempat = [];
    let y = MARGIN;
    while (sisa.length) {
      const baris = [];
      let x = MARGIN, tinggi = 0;
      for (let i = 0; i < sisa.length;) {
        const it = sisa[i];
        if (x + it.w <= W - MARGIN + 1e-6 && y + it.h <= H - MARGIN + 1e-6 && (!baris.length || it.h <= tinggi + 1e-6)) {
          baris.push({...it, x, y}); x += it.w + CELAH; tinggi = Math.max(tinggi, it.h); sisa.splice(i, 1);
        } else i++;
      }
      if (!baris.length) break;
      tempat.push(...baris);
      y += tinggi + CELAH;
    }
    if (!tempat.length) return null; // ada foto yang lebih besar dari kertas
    // tengahkan
    const maxX = Math.max(...tempat.map(t => t.x + t.w)), maxY = Math.max(...tempat.map(t => t.y + t.h));
    const dx = (W - maxX - MARGIN) / 2, dy = (H - maxY - MARGIN) / 2;
    lembar.push(tempat.map(t => ({...t, x: t.x + dx, y: t.y + dy})));
  }
  return lembar;
}
function rencanaLembar() {
  const k = KERTAS.find(x => x.id === P.kertas) || KERTAS[0];
  let item = [];
  if (P.mode === 'penuh') {
    const uk = ukuranAktif();
    const n = Math.max(muatDalam(k.w, k.h, uk.w, uk.h), muatDalam(k.h, k.w, uk.w, uk.h));
    item = Array.from({length: n}, () => ({uk, w: uk.w, h: uk.h}));
  } else {
    for (const u of UKURAN) {
      if (u.id === 'kustom') continue;
      for (let i = 0; i < (P.jumlah[u.id] || 0); i++) item.push({uk: u, w: u.w, h: u.h});
    }
  }
  if (!item.length) return {k, lembar: [], W: k.w, H: k.h, item};
  const a = kemas(item, k.w, k.h), b = kemas(item, k.h, k.w);
  let pilih = a, W = k.w, H = k.h;
  if (!a || (b && b.length < a.length)) { pilih = b; W = k.h; H = k.w; }
  return {k, lembar: pilih || [], W, H, item, terlaluBesar: !pilih};
}
function gambarLembar(rencana, idx, dpi) {
  const {W, H} = rencana;
  const c = document.createElement('canvas');
  c.width = mmKePx(W, dpi); c.height = mmKePx(H, dpi);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  const cache = new Map();
  for (const t of rencana.lembar[idx]) {
    const key = t.uk.id + (t.uk.id === 'kustom' ? t.uk.w + 'x' + t.uk.h : '');
    if (!cache.has(key)) cache.set(key, renderUkuran(t.uk, dpi));
    const x = Math.round(t.x / 25.4 * dpi), y = Math.round(t.y / 25.4 * dpi);
    const foto = cache.get(key);
    ctx.drawImage(foto, x, y, foto.width, foto.height);
    if (P.garis) {
      ctx.strokeStyle = '#b8bfcc';
      ctx.lineWidth = Math.max(1, dpi / 300);
      const g = Math.max(1, Math.round(dpi * 0.4 / 25.4)); // 0,4 mm di luar foto
      ctx.strokeRect(x - g, y - g, foto.width + 2 * g, foto.height + 2 * g);
    }
  }
  return c;
}
let tCetak;
function renderCetak() {
  clearTimeout(tCetak);
  tCetak = setTimeout(() => {
    if (!S.ada) return;
    const r = rencanaLembar(), wadah = $('#lembarWrap');
    wadah.textContent = '';
    const ring = $('#ringkasLembar');
    if (r.terlaluBesar) { ring.innerHTML = '<b>Ukuran foto lebih besar dari kertas.</b> Pilih kertas yang lebih besar.'; return; }
    if (!r.lembar.length) { ring.textContent = 'Belum ada foto yang disusun. Tambah jumlah per ukuran.'; return; }
    for (let i = 0; i < r.lembar.length; i++) {
      const c = gambarLembar(r, i, 110);
      c.setAttribute('aria-label', `Pratinjau lembar ${i + 1}`);
      wadah.append(c);
    }
    const hit = {};
    for (const t of r.item) hit[t.uk.nama] = (hit[t.uk.nama] || 0) + 1;
    ring.innerHTML = `<b>${r.item.length} foto</b> (${Object.entries(hit).map(([n, j]) => `${j}× ${n}`).join(', ')}) di <b>${r.lembar.length} lembar ${r.k.id}</b>${r.W > r.H ? ' (posisi mendatar)' : ''}.`;
  }, 30);
}
async function semuaLembarJpeg() {
  const r = rencanaLembar();
  if (!r.lembar.length) { toast('Belum ada foto untuk dicetak'); return null; }
  proses('Menyusun lembar cetak…', `${r.lembar.length} lembar, ${DPI} dpi`);
  await tunggu();
  const hasil = [];
  for (let i = 0; i < r.lembar.length; i++) hasil.push(await keJpeg(gambarLembar(r, i, DPI), 0.95));
  proses(null);
  return {r, hasil};
}
$('#bUnduhLembar').addEventListener('click', async () => {
  const x = await semuaLembarJpeg(); if (!x) return;
  x.hasil.forEach((b, i) => setTimeout(() => unduh(b, `lembar-pas-foto-${x.r.k.id}${x.hasil.length > 1 ? '-' + (i + 1) : ''}.jpg`, 'image/jpeg'), i * 400));
  toast(`${x.hasil.length} lembar diunduh`);
});
let pdfLib = null;
function muatPdfLib() {
  if (window.PDFLib) return Promise.resolve(window.PDFLib);
  pdfLib ||= new Promise((ok, gagal) => {
    const s = el('script', {src: 'vendor/pdf-lib.min.js'});
    s.onload = () => ok(window.PDFLib); s.onerror = () => gagal(new Error('pdf-lib gagal dimuat'));
    document.head.append(s);
  });
  return pdfLib;
}
$('#bUnduhPdf').addEventListener('click', async () => {
  try {
    const [lib, x] = await Promise.all([muatPdfLib(), semuaLembarJpeg()]);
    if (!x) return;
    const doc = await lib.PDFDocument.create();
    doc.setTitle('Pas foto'); doc.setCreator('Pas Foto');
    const pt = mm => mm / 25.4 * 72;
    for (const b of x.hasil) {
      const img = await doc.embedJpg(b);
      const hal = doc.addPage([pt(x.r.W), pt(x.r.H)]);
      hal.drawImage(img, {x: 0, y: 0, width: pt(x.r.W), height: pt(x.r.H)});
    }
    unduh(await doc.save(), `pas-foto-${x.r.k.id}.pdf`, 'application/pdf');
    toast('PDF diunduh');
  } catch (e) { proses(null); toast('Gagal membuat PDF: ' + e.message, 5000); }
});
$('#bCetakLangsung').addEventListener('click', async () => {
  const x = await semuaLembarJpeg(); if (!x) return;
  const url = x.hasil.map(b => URL.createObjectURL(new Blob([b], {type: 'image/jpeg'})));
  const f = el('iframe', {style: 'position:fixed;width:0;height:0;border:0;right:0;bottom:0', 'aria-hidden': 'true'});
  document.body.append(f);
  const d = f.contentDocument;
  d.open();
  d.write(`<!doctype html><html><head><style>@page{size:${x.r.W}mm ${x.r.H}mm;margin:0}html,body{margin:0}img{display:block;width:${x.r.W}mm;height:${x.r.H}mm;page-break-after:always}</style></head><body>${url.map(u => `<img src="${u}">`).join('')}</body></html>`);
  d.close();
  const imgs = [...d.images];
  await Promise.all(imgs.map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; })));
  f.contentWindow.focus();
  f.contentWindow.print();
  setTimeout(() => { f.remove(); url.forEach(u => URL.revokeObjectURL(u)); }, 60000);
});

// ---------- masukan file ----------
const inFile = $('#inFile');
$('#bPilih').addEventListener('click', () => inFile.click());
inFile.addEventListener('change', () => { const f = inFile.files[0]; inFile.value = ''; bukaFile(f); });
$('#bFotoBaru').addEventListener('click', () => { keAwal(); inFile.click(); });
const drop = $('#drop');
for (const t of ['dragenter', 'dragover']) document.addEventListener(t, e => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); drop.classList.add('aktif'); } });
for (const t of ['dragleave', 'drop']) document.addEventListener(t, e => { if (t === 'drop' || e.target === document.documentElement) drop.classList.remove('aktif'); });
document.addEventListener('drop', e => {
  const f = [...(e.dataTransfer?.files || [])].find(x => x.type.startsWith('image/'));
  if (f) { e.preventDefault(); drop.classList.remove('aktif'); bukaFile(f); }
});
document.addEventListener('paste', e => {
  const f = [...(e.clipboardData?.files || [])].find(x => x.type.startsWith('image/'));
  if (f) bukaFile(f);
});
document.addEventListener('keydown', e => {
  if (!S.ada || $('#vEditor').hidden) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); urungkan(); }
  if (e.key === 'Escape' && S.kuasMode) { S.kuasMode = null; sinkronKuas(); }
});
let tResize;
window.addEventListener('resize', () => { clearTimeout(tResize); tResize = setTimeout(() => { if (S.ada && !$('#lihatEdit').hidden) aturUkuranBingkai(); }, 120); });

// ---------- kamera ----------
const dKam = $('#dKamera'), video = $('#video');
let aliran = null, hadap = 'user', timer = false;
async function nyalakanKamera() {
  matikanKamera();
  $('#kamPesan').textContent = 'Masukkan wajah ke dalam oval, bahu kelihatan, lalu tekan Ambil.';
  try {
    aliran = await navigator.mediaDevices.getUserMedia({video: {facingMode: hadap, width: {ideal: 1920}, height: {ideal: 1440}}, audio: false});
    video.srcObject = aliran;
    video.classList.toggle('cermin', hadap === 'user');
    await video.play().catch(() => {});
  } catch (e) {
    $('#kamPesan').textContent = e.name === 'NotAllowedError' ? 'Izin kamera ditolak. Izinkan kamera untuk situs ini di pengaturan browser.' : 'Kamera tidak bisa dibuka di perangkat ini. Pakai "Pilih foto" saja.';
  }
}
function matikanKamera() { aliran?.getTracks().forEach(t => t.stop()); aliran = null; }
$('#bKamera').addEventListener('click', () => {
  if (!navigator.mediaDevices?.getUserMedia) { toast('Browser ini tidak mendukung kamera. Pakai "Pilih foto".'); return; }
  dKam.showModal(); nyalakanKamera();
});
$('#bKamTutup').addEventListener('click', () => dKam.close());
dKam.addEventListener('close', matikanKamera);
$('#bKamBalik').addEventListener('click', () => { hadap = hadap === 'user' ? 'environment' : 'user'; nyalakanKamera(); });
$('#bKamTimer').addEventListener('click', e => { timer = !timer; e.currentTarget.setAttribute('aria-pressed', String(timer)); });
$('#bKamAmbil').addEventListener('click', async () => {
  if (!aliran || !video.videoWidth) return;
  if (timer) {
    const h = $('#hitungMundur'); h.hidden = false;
    for (let i = 3; i > 0; i--) { h.textContent = i; await new Promise(r => setTimeout(r, 1000)); }
    h.hidden = true;
  }
  const c = document.createElement('canvas');
  c.width = video.videoWidth; c.height = video.videoHeight;
  c.getContext('2d').drawImage(video, 0, 0);
  dKam.close();
  const bmp = await createImageBitmap(c);
  olahFoto(bmp);
});

// ---------- PWA ----------
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

// ---------- mulai ----------
bangunKontrol();
bangunCetak();
sinkronKontrol();
sinkronKuas();
// unduh model di latar belakang supaya proses pertama lebih cepat
if ('requestIdleCallback' in window) requestIdleCallback(() => siapkanAI(P.model).catch(() => {}), {timeout: 4000});
else setTimeout(() => siapkanAI(P.model).catch(() => {}), 2000);
window.__pasFoto = {S, get P() { return P; }, olahFoto, bukaFile, rencanaLembar, renderUkuran, ukuranAktif, bingkai};
