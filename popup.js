for (const b of document.querySelectorAll('button[data-fmt]')) b.onclick = () => save(b.dataset.fmt);

// OCR settings: saved as typed; ocr.html reads them on every run. Local storage is readable by this extension only.
chrome.storage.local.get(['model', 'key']).then(saved => {
  for (const id of ['model', 'key']) {
    const input = document.getElementById(id);
    input.value = saved[id] || '';
    input.oninput = () => chrome.storage.local.set({ [id]: input.value.trim() });
  }
});

async function save(fmt) {
  const status = document.getElementById('status');
  status.textContent = 'Menyimpan…';
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const target = { tabId: tab.id };
    await chrome.scripting.executeScript({ target, files: ['extract.js'] });
    const [{ result }] = await chrome.scripting.executeScript({ target, func: f => savePage(f), args: [fmt] });
    if (!result) throw new Error('halaman ini tidak bisa dibaca');
    if (fmt === 'pdf') {
      await chrome.storage.session.set({ print: result });
      await chrome.tabs.create({ url: 'print.html' });
    }
    window.close();
  } catch (e) {
    status.textContent = 'Gagal: ' + e.message;
  }
}
