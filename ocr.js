// Sends the image that background.js grabbed to the local 9router and shows the structured text.
const ROUTER = 'http://127.0.0.1:20128/v1/chat/completions';
const DEFAULT_MODEL = 'gh/gpt-4.1';
const PROMPT = `Extract all information from this image. Keep the original language and wording; do not translate or summarize.
Reply with clean Markdown only, structured like the content: headings for sections, tables for tabular data,
lists for lists, code blocks for code, **bold** for labels. If a chart or diagram carries information, state it briefly.
No commentary before or after.`;

const $ = id => document.getElementById(id);
let image, markdown = '';

if (location.hash) init(location.hash.slice(1));

async function init(id) {
  const { [id]: job } = await chrome.storage.session.get(id);
  chrome.storage.session.remove(id); // session storage holds only 10 MB
  $('form').onsubmit = e => (e.preventDefault(), run());
  $('copy').onclick = () => navigator.clipboard.writeText(markdown);
  $('save').onclick = () => download(markdown, 'text/markdown', fileName('OCR') + '.md');
  if (!job) return fail('gambar sudah tidak ada. Klik kanan gambarnya lagi, lalu pilih "Ekstrak info dari gambar (OCR)".');
  if (job.url) offerOriginal(job.url);
  if (job.error) return fail(job.error);
  showImage(job.src); // already cropped and shrunk by background.js
  run();
}

// The page would not hand over the original (no CORS, or inside an iframe): fetch it here once the user allows its host.
function offerOriginal(url) {
  const btn = $('original');
  btn.textContent = `Pakai gambar asli (izinkan akses ke ${new URL(url).hostname})`;
  btn.hidden = false;
  btn.onclick = async () => {
    try {
      if (!await chrome.permissions.request({ origins: [hostPattern(url)] })) return;
      btn.hidden = true;
      showImage(await toModelImage(url));
      run();
    } catch (e) {
      fail(e.message);
    }
  };
}

function showImage(src) {
  $('preview').src = image = src;
  $('preview').hidden = false;
}

function fail(message) {
  $('status').textContent = 'Gagal: ' + message;
}

async function run() {
  if (!image) return;
  // Set in the extension popup ("Pengaturan OCR"); read each run so a change there applies on "Baca ulang".
  const { model: saved, key } = await chrome.storage.local.get(['model', 'key']);
  const model = saved || DEFAULT_MODEL;
  $('status').textContent = `Membaca gambar dengan ${model}…`;
  $('out').replaceChildren();
  markdown = '';
  try {
    markdown = await ask(model, key, image);
    renderMarkdown(markdown, $('out'));
    $('status').textContent = '';
  } catch (e) {
    fail(e.message);
  }
  $('copy').disabled = $('save').disabled = !markdown;
}

async function ask(model, key, url) {
  const content = [{ type: 'text', text: PROMPT }, { type: 'image_url', image_url: { url } }];
  let r;
  try {
    r = await fetch(ROUTER, {
      method: 'POST',
      // 9router treats any browser origin as remote, so it wants an API key.
      headers: { 'content-type': 'application/json', ...(key && { authorization: 'Bearer ' + key }) },
      body: JSON.stringify({ model, stream: false, messages: [{ role: 'user', content }] }),
    });
  } catch {
    throw new Error('9router tidak bisa dihubungi di 127.0.0.1:20128. Sudah berjalan?');
  }
  const data = await r.json().catch(() => ({}));
  const text = data.choices?.[0]?.message?.content;
  if (r.status === 401) throw new Error(`${key ? 'API key ditolak 9router' : '9router minta API key'}. Buat di dashboard 9router (http://127.0.0.1:20128), lalu isi di menu ekstensi > Pengaturan OCR.`);
  if (!r.ok || typeof text !== 'string') throw new Error(String(data.error?.message || data.error || `HTTP ${r.status}`).slice(0, 300));
  return unfence(text);
}

// Models often wrap the whole answer in a ```markdown fence; the page renders Markdown already.
function unfence(text) {
  return text.trim().replace(/^```(?:markdown|md)[ \t]*\n([\s\S]*)\n```$/i, '$1');
}

// ---- Markdown -> DOM. Built with createElement/textContent only (never innerHTML): the text comes from
// an image anyone could have made, so it must stay text. Covers what the prompt asks the model for.

const FENCE = /^\s*(`{3,}|~{3,})/;
const HEADING = /^(#{1,6})\s+(.*?)[\s#]*$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const TABLE_SEP = /^\s*\|?(\s*:?-+:?\s*\|)+\s*(:?-+:?)?\s*$/;
const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)/;
const INLINE = /(?<tick>`+)(?<code>.+?)\k<tick>|\*\*(?<b>.+?)\*\*|(?<![\w*])(?<mark>[*_])(?![\s*_])(?<em>.+?)(?<!\s)\k<mark>(?![\w*])|\[(?<label>[^\]]+)\]\((?<href>[^)\s]+)\)/g;

function renderMarkdown(text, root) {
  const doc = root.ownerDocument;
  const add = (parent, tag, md) => {
    const el = parent.appendChild(doc.createElement(tag));
    if (md != null) inline(el, md);
    return el;
  };
  const startsBlock = l => FENCE.test(l) || HEADING.test(l) || RULE.test(l) || LIST.test(l) || /^\s*[>|]/.test(l);
  const lines = text.split('\n');
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    let m;
    if (!line.trim()) {
      i++;
    } else if ((m = FENCE.exec(line))) {
      let end = i + 1;
      while (end < lines.length && !lines[end].trim().startsWith(m[1])) end++;
      add(add(root, 'pre'), 'code').textContent = lines.slice(i + 1, end).join('\n');
      i = end + 1;
    } else if ((m = HEADING.exec(line))) {
      add(root, 'h' + m[1].length, m[2]);
      i++;
    } else if (RULE.test(line)) {
      add(root, 'hr');
      i++;
    } else if (line.includes('|') && TABLE_SEP.test(lines[i + 1] || '')) {
      const table = add(root, 'table');
      const row = (l, tag) => {
        const tr = add(table, 'tr');
        for (const c of cells(l)) add(tr, tag, c);
      };
      row(line, 'th');
      for (i += 2; i < lines.length && lines[i].includes('|'); i++) row(lines[i], 'td');
    } else if ((m = LIST.exec(line))) {
      const ordered = /\d/.test(m[2]);
      const list = add(root, ordered ? 'ol' : 'ul');
      if (ordered && parseInt(m[2]) > 1) list.start = parseInt(m[2]);
      // shortcut: nested items are indented, not nested lists; nest them if deep outlines show up.
      for (; i < lines.length && (m = LIST.exec(lines[i])) && /\d/.test(m[2]) === ordered; i++) {
        const li = add(list, 'li', m[3]);
        if (m[1]) li.style.marginLeft = m[1].length / 2 + 'em';
      }
    } else if (/^\s*>/.test(line)) {
      let end = i;
      while (end < lines.length && /^\s*>/.test(lines[end])) end++;
      renderMarkdown(lines.slice(i, end).map(l => l.replace(/^\s*>\s?/, '')).join('\n'), add(root, 'blockquote'));
      i = end;
    } else {
      // Keep the image's own line breaks: OCR text is laid out line by line.
      const p = add(root, 'p');
      for (let first = true; i < lines.length && lines[i].trim() && (first || !startsBlock(lines[i])); i++, first = false) {
        if (!first) p.append(doc.createElement('br'));
        inline(p, lines[i].trim());
      }
    }
  }
}

function cells(line) {
  return line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));
}

function inline(el, text) {
  const doc = el.ownerDocument;
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    el.append(text.slice(last, m.index));
    last = m.index + m[0].length;
    const g = m.groups;
    if (g.code != null) el.appendChild(doc.createElement('code')).textContent = g.code;
    else if (g.b != null) inline(el.appendChild(doc.createElement('strong')), g.b);
    else if (g.em != null) inline(el.appendChild(doc.createElement('em')), g.em);
    else if (/^https?:\/\//i.test(g.href)) {
      const a = el.appendChild(doc.createElement('a'));
      a.href = g.href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      inline(a, g.label);
    } else el.append(m[0]); // any other scheme (javascript:, data:) stays plain text
  }
  el.append(text.slice(last));
}
