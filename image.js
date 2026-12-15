// Used by background.js (importScripts), ocr.html and test.html.
var MAX_SIDE = 2048; // enough to read small text, small enough for providers' image limits and session storage

// Crops (screenshot fallback) and shrinks an image before it is stored, and turns webp/gif/bmp into
// PNG, which every vision model takes. Small PNG/JPEG pass through untouched.
async function toModelImage(src, rect) {
  const r = await fetch(src);
  if (!r.ok) throw new Error(`gambar tidak bisa diambil (HTTP ${r.status})`);
  const blob = await r.blob();
  const bmp = await createImageBitmap(blob);
  const { x = 0, y = 0, w = bmp.width, h = bmp.height } = rect || {};
  if (!(w >= 1 && h >= 1)) throw new Error('ukuran gambar tidak dikenal');
  const k = Math.min(1, MAX_SIDE / Math.max(w, h));
  const jpeg = blob.type === 'image/jpeg'; // photos stay JPEG: as PNG they grow several times over
  const keep = !rect && k === 1 && (jpeg || blob.type === 'image/png');
  if (keep && src.startsWith('data:')) return src;
  let out = blob;
  if (!keep) {
    const canvas = new OffscreenCanvas(Math.round(w * k), Math.round(h * k));
    canvas.getContext('2d').drawImage(bmp, x, y, w, h, 0, 0, canvas.width, canvas.height);
    out = await canvas.convertToBlob({ type: jpeg ? 'image/jpeg' : 'image/png', quality: 0.92 });
  }
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = reject;
    fr.readAsDataURL(out);
  });
}

// Host permission pattern for an image's server: any port, same scheme.
function hostPattern(url) {
  const u = new URL(url);
  return `${u.protocol}//${u.hostname}/*`;
}
