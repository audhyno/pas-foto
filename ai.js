// Pembungkus model AI MediaPipe (Google, Apache-2.0). Semua berjalan di perangkat.
// Model & mesin WebAssembly disimpan di folder vendor/mediapipe (tidak memanggil CDN).

const DASAR = new URL('vendor/mediapipe/', import.meta.url).href;
let modul = null, fileset = null;
const cache = {};

async function muatModul() {
  modul ||= await import('./vendor/mediapipe/vision_bundle.mjs');
  fileset ||= {wasmLoaderPath: DASAR + 'vision_wasm_internal.js', wasmBinaryPath: DASAR + 'vision_wasm_internal.wasm'};
  return modul;
}

export const MODEL = {
  standar: {file: 'selfie_segmenter.tflite', nama: 'Standar', ukuran: '0,25 MB'},
  akurat: {file: 'selfie_multiclass_256x256.tflite', nama: 'Akurat', ukuran: '16 MB'},
};

async function segmenter(jenis) {
  if (cache[jenis]) return cache[jenis];
  const {ImageSegmenter} = await muatModul();
  cache[jenis] = await ImageSegmenter.createFromOptions(fileset, {
    baseOptions: {modelAssetPath: DASAR + MODEL[jenis].file, delegate: 'CPU'},
    runningMode: 'IMAGE', outputCategoryMask: false, outputConfidenceMasks: true,
  });
  return cache[jenis];
}

async function detektor() {
  if (cache.wajah) return cache.wajah;
  const {FaceDetector} = await muatModul();
  cache.wajah = await FaceDetector.createFromOptions(fileset, {
    baseOptions: {modelAssetPath: DASAR + 'blaze_face_short_range.tflite', delegate: 'CPU'},
    runningMode: 'IMAGE', minDetectionConfidence: 0.5,
  });
  return cache.wajah;
}

export async function siapkanAI(jenis = 'standar') {
  await Promise.all([segmenter(jenis), detektor()]);
}

/** Keyakinan "orang" 0..1 per piksel, ukuran sama dengan sumber. */
export async function segmentasi(sumber, jenis = 'standar') {
  const seg = await segmenter(jenis);
  const hasil = seg.segment(sumber);
  const masker = hasil.confidenceMasks;
  const w = masker[0].width, h = masker[0].height;
  const out = new Float32Array(w * h);
  if (masker.length === 1) out.set(masker[0].getAsFloat32Array());
  else {
    // multikelas: 0 = latar; sisanya rambut, kulit, wajah, baju, lainnya
    const lat = masker[0].getAsFloat32Array();
    for (let i = 0; i < out.length; i++) out[i] = 1 - lat[i];
  }
  masker.forEach(m => m.close());
  hasil.close?.();
  return {masker: out, w, h};
}

/** Wajah terdeteksi, diurutkan dari yang terbesar. Koordinat piksel sumber. */
export async function deteksiWajah(sumber, lebar, tinggi) {
  const fd = await detektor();
  const r = fd.detect(sumber);
  return r.detections.map(d => {
    const k = d.keypoints.map(p => ({x: p.x * lebar, y: p.y * tinggi}));
    // urutan titik BlazeFace: mata kanan, mata kiri, hidung, mulut, telinga kanan, telinga kiri (dari sudut pandang orang di foto)
    const [m1, m2, hidung, mulut] = k;
    const mataKiri = m1.x < m2.x ? m1 : m2, mataKanan = m1.x < m2.x ? m2 : m1;
    return {
      kotak: {x: d.boundingBox.originX, y: d.boundingBox.originY, w: d.boundingBox.width, h: d.boundingBox.height},
      mataKiri, mataKanan, hidung, mulut, skor: d.categories[0]?.score ?? 0,
    };
  }).sort((a, b) => b.kotak.w * b.kotak.h - a.kotak.w * a.kotak.h);
}
