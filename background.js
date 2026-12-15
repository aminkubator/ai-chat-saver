// Right-click an image -> grab its pixels here (while the page is still the active tab),
// then ocr.html sends them to the local 9router.
importScripts('image.js');

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: 'ocr', title: 'Ekstrak info dari gambar (OCR)', contexts: ['image'] });
  chrome.contextMenus.create({ id: 'video', title: 'Simpan video', contexts: ['video', 'link', 'page', 'frame'] });
});

chrome.contextMenus.onClicked.addListener((info, tab) => (info.menuItemId === 'video' ? saveVideo : ocr)(info, tab));

// yt-dlp (via video_host.py) does the download: YouTube, X, Facebook etc. stream through blob: URLs no extension can save.
// Most specific URL first: a link to a post, a direct video file, an embedded player (iframe), then the page itself.
let active = 0;
function saveVideo({ linkUrl, srcUrl, frameUrl, pageUrl }) {
  const url = [linkUrl, srcUrl, frameUrl, pageUrl].find(u => /^https?:/i.test(u || ''));
  if (!url) return badge('!', 'Simpan video: tidak ada URL http(s) di sini');
  badge(String(++active), 'Mengunduh video…');
  // A port (not sendNativeMessage) keeps the service worker alive for the whole download.
  const port = chrome.runtime.connectNative('com.ai_chat_saver.video');
  let reply;
  port.onMessage.addListener(r => reply = r);
  port.onDisconnect.addListener(() => {
    const error = reply ? reply.error : chrome.runtime.lastError?.message + ' (jalankan: python3 video_host.py install ' + chrome.runtime.id + ')';
    --active;
    if (error) badge('!', 'Gagal simpan video: ' + error);
    else badge(active ? String(active) : '✓', 'Video tersimpan: ' + reply.file);
  });
  port.postMessage({ url });
}

function badge(text, title) {
  chrome.action.setBadgeText({ text });
  chrome.action.setTitle({ title });
}

async function ocr({ srcUrl, frameId }, tab) {
  const id = crypto.randomUUID(); // one key per tab, so two quick clicks never swap images
  let job;
  try {
    job = await grab(srcUrl, frameId, tab);
  } catch (e) {
    job = { error: e.message, partial: true };
  }
  // ocr.html can still fetch the original of an http(s) image, once the user allows its host.
  if (job.partial && /^https?:/i.test(srcUrl)) job.url = srcUrl;
  await chrome.storage.session.set({ [id]: job })
    .catch(e => chrome.storage.session.set({ [id]: { error: e.message, url: job.url } }));
  chrome.tabs.create({ url: 'ocr.html#' + id, index: tab.index + 1 });
}

async function grab(srcUrl, frameId, tab) {
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [frameId] }, func: readImage, args: [srcUrl] });
  if (typeof result === 'string' && result.startsWith('data:image/')) return { src: await toModelImage(result) };
  // The page could not hand it over: use the original if the user already allowed its host.
  if (/^https?:/i.test(srcUrl) && await chrome.permissions.contains({ origins: [hostPattern(srcUrl)] }))
    return { src: await toModelImage(srcUrl) };
  if (!result) throw new Error('gambar tidak bisa dibaca dari halaman');
  return { src: await toModelImage(await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' }), result), partial: true };
}

// Runs in the page, so it can read same-origin, CORS, data: and blob: images with the page's own access.
// Self-contained on purpose: executeScript serializes this one function.
async function readImage(src) {
  try {
    const r = await fetch(src);
    const blob = r.ok && await r.blob();
    // SVG has no pixels to decode in the worker; the screenshot below has them.
    if (blob?.type.startsWith('image/') && blob.type !== 'image/svg+xml') {
      return await new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(fr.result);
        fr.onerror = reject;
        fr.readAsDataURL(blob);
      });
    }
  } catch {} // cross-origin without CORS: fall back to the pixels on screen
  // The screenshot sees only the visible part, and is off inside iframes; ocr.html offers the original instead.
  const img = [...document.images].find(i => i.currentSrc === src || i.src === src);
  if (!img || window !== top) return null;
  const r = img.getBoundingClientRect(), k = devicePixelRatio;
  return { x: r.x * k, y: r.y * k, w: r.width * k, h: r.height * k };
}
