// Injected on demand by popup.js into the active tab. The top level holds only `var` and
// function declarations, so injecting it twice into the same tab is harmless.

// Elements that are UI chrome, not conversation content.
var DROP = 'script, style, noscript, template, svg, button, input, textarea, select, form, nav, header, footer, aside, ' +
  '[aria-hidden="true"]';
// Tags the cleaned copy keeps; any other element is unwrapped (its children are kept).
var KEEP = new Set('P DIV H1 H2 H3 H4 H5 H6 UL OL LI PRE CODE STRONG B EM I S DEL A BLOCKQUOTE BR HR TABLE THEAD TBODY TR TH TD IMG SUP SUB'.split(' '));
var AS_DIV = /^(SECTION|ARTICLE|MAIN|FIGURE|FIGCAPTION|DETAILS|SUMMARY|DL|DT|DD)$/;
var SAFE_LINK = /^(https?|mailto):/i;
var SAFE_IMG = /^(https?:|data:image\/)/i;

async function savePage(fmt) {
  const title = pageTitle();
  if (fmt === 'html') return download(await snapshotHTML(), 'text/html', fileName(title) + '.html');
  const doc = conversationDoc(title);
  if (fmt === 'md') return download(toMarkdown(doc.body), 'text/markdown', fileName(title) + '.md');
  return { title: fileName(title), html: doc.body.innerHTML };
}

// Message containers per chat app. Any other page is saved as a whole.
function chatAdapter(host) {
  if (host === 'chatgpt.com' || host === 'chat.openai.com')
    return { ai: 'ChatGPT', user: '[data-message-author-role="user"]', bot: '[data-message-author-role="assistant"]' };
  if (host === 'gemini.google.com') return { ai: 'Gemini', user: 'user-query .query-text', bot: 'model-response message-content' };
  if (host === 'claude.ai') return { ai: 'Claude', user: '[data-testid="user-message"]', bot: '.font-claude-response, .font-claude-message' };
  return null;
}

function pageTitle() {
  const site = chatAdapter(location.hostname), t = document.title.trim();
  // Some chat apps keep the tab title as just the app name; the first prompt says more.
  const first = site && t.toLowerCase() === site.ai.toLowerCase() && document.querySelector(site.user)?.innerText.trim().slice(0, 80);
  return first || t || location.hostname;
}

function fileName(title) {
  const base = title.replace(/[\\/:*?"<>|~\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, '').slice(0, 100);
  return `${base || 'page'} ${new Date().toLocaleDateString('sv')}`; // 'sv' gives YYYY-MM-DD
}

function download(text, type, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return true;
}

// ---- Conversation: a clean, inert copy with only allowlisted tags and URLs ----

function conversationDoc(title, host = location.hostname) {
  const doc = document.implementation.createHTMLDocument(title);
  const body = doc.body;
  body.appendChild(doc.createElement('h1')).textContent = title;
  const meta = body.appendChild(doc.createElement('p'));
  const src = meta.appendChild(doc.createElement('a'));
  src.href = src.textContent = location.href;
  meta.append(` · ${new Date().toLocaleString()}`);

  const site = chatAdapter(host);
  const sel = site && `${site.user}, ${site.bot}`;
  const msgs = sel ? [...document.querySelectorAll(sel)].filter(el => !el.parentElement.closest(sel)) : [];
  for (const el of msgs) {
    const user = el.matches(site.user);
    const h = body.appendChild(doc.createElement('h2'));
    h.className = user ? 'user' : 'ai';
    h.textContent = user ? 'You' : site.ai;
    cleanChildren(el, body, 2);
  }
  // Unknown site, or the app changed its markup: keep the whole main area.
  if (!msgs.length) cleanChildren(document.querySelector('main, [role="main"]') || document.body, body, 1);
  dropRepeats(body);
  return doc;
}

// Chat pages often label a turn with a hidden heading that already holds the prompt shown right
// below it ("Anda mengucapkan: <prompt>"). Keep the heading, drop the copy that follows.
function dropRepeats(body) {
  const squash = s => s.replace(/\s+/g, ''); // <br> line breaks vanish from textContent
  const walker = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT,
    n => (squash(n.data) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP));
  for (const h of body.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
    const label = squash(h.textContent);
    walker.currentNode = h;
    let next;
    while ((next = walker.nextNode()) && h.contains(next));
    if (!next || next.parentElement.closest('h1, h2, h3, h4, h5, h6')) continue; // a sub-heading is never a copy
    // Climb to the largest block whose text still sits inside the heading (a prompt with <br>s spans
    // several text nodes), then remove it if it is exactly the heading's tail.
    let copy = next;
    while (copy.parentNode !== body && !copy.parentNode.contains(h) && label.includes(squash(copy.parentNode.textContent))) copy = copy.parentNode;
    const text = squash(copy.textContent);
    if (label.endsWith(text) && label !== text) copy.remove();
  }
}

function cleanChildren(src, dest, shift) {
  for (const n of src.childNodes) {
    if (n.nodeType === Node.TEXT_NODE) cleanText(n, dest);
    else if (n.nodeType === Node.ELEMENT_NODE) cleanElement(n, dest, shift);
  }
}

function cleanText(n, dest) {
  // Typed prompts sit in pre-wrap blocks: keep their line breaks.
  if (n.data.trim() && n.data.includes('\n') && /^pre/.test(getComputedStyle(n.parentElement).whiteSpace)) {
    n.data.split('\n').forEach((line, i) => {
      if (i) dest.append(dest.ownerDocument.createElement('br'));
      dest.append(line);
    });
  } else dest.append(n.data);
}

function cleanElement(el, dest, shift) {
  if (el.matches(DROP)) return;
  // Collapsed "show code" panels still hold real content (e.g. the ASCII source of a diagram).
  if (hidden(el)) return el.querySelectorAll('pre').forEach(pre => cleanPre(pre, dest));
  const doc = dest.ownerDocument;

  // Math (KaTeX on ChatGPT/Claude, data-math on Gemini) is kept as TeX source.
  const tex = el.matches('.katex') ? el.querySelector('annotation')?.textContent : el.getAttribute('data-math');
  if (tex != null) {
    if (el.closest('.katex-display, .math-block')) dest.appendChild(doc.createElement('p')).textContent = `$$${tex}$$`;
    else dest.append(`$${tex}$`);
    return;
  }

  const tag = AS_DIV.test(el.tagName) ? 'DIV' : el.tagName;
  if (!KEEP.has(tag)) return cleanChildren(el, dest, shift);

  if (tag === 'IMG') {
    const src = el.currentSrc || el.src;
    if (!SAFE_IMG.test(src)) return;
    const img = dest.appendChild(doc.createElement('img'));
    img.src = src;
    img.alt = el.alt;
    return;
  }

  if (tag === 'PRE') return cleanPre(el, dest);
  const heading = /^H(\d)$/.exec(tag);
  const out = dest.appendChild(doc.createElement(heading ? 'H' + Math.min(6, +heading[1] + shift) : tag));
  if (tag === 'A' && SAFE_LINK.test(el.href)) out.href = el.href;
  if (tag === 'OL' && el.start > 1) out.start = el.start; // ChatGPT splits numbered lists around code blocks
  cleanChildren(el, out, shift);
  // Citation chips are links whose only content was an icon: give them a short label instead of nothing.
  if (out.href && !out.textContent.trim() && !out.querySelector('img')) out.textContent = '↗';
}

function cleanPre(el, dest) {
  const doc = dest.ownerDocument;
  const code = el.querySelector('code');
  const c = dest.appendChild(doc.createElement('pre')).appendChild(doc.createElement('code'));
  c.textContent = (code || el).innerText; // for a hidden block innerText falls back to textContent
  const lang = /language-([\w+#.-]+)/.exec(code?.className || '')?.[1];
  if (lang) c.className = 'language-' + lang;
}

function hidden(el) {
  // display:contents has no box of its own, so checkVisibility() calls it hidden; its children still show.
  if (!el.checkVisibility()) return getComputedStyle(el).display !== 'contents';
  // Screen-reader-only text (a clipped 1px box): "Copy code", "[Awal sorotan]", ...
  // Headings stay: chat pages use them to mark who is speaking ("Anda mengucapkan: ...").
  const s = getComputedStyle(el);
  return s.position === 'absolute' && s.overflow !== 'visible' && el.offsetWidth <= 1 && el.offsetHeight <= 1 && !/^H\d$/.test(el.tagName);
}

// ---- Markdown from the clean copy ----

function toMarkdown(root) {
  // Blocks pad themselves with blank lines; squeeze runs of them, but leave fenced code as written.
  return md(root).replace(/^[ \t]*(`{3,}).*\n[\s\S]*?\n[ \t]*\1$|\n[ \t\n]*\n/gm, (m, fence) => (fence ? m : '\n\n')).trim() + '\n';
}

function md(n) {
  // `<` is escaped so page text can never become live HTML in a Markdown viewer.
  // shortcut: other Markdown syntax (`*`, `[`) in prose is not escaped and may render; chats rarely need it.
  if (n.nodeType === Node.TEXT_NODE) return n.data.replace(/\s+/g, ' ').replace(/</g, '\\<');
  const t = n.tagName, inner = () => [...n.childNodes].map(md).join('');
  if (/^H\d$/.test(t)) return `\n\n${'#'.repeat(+t[1])} ${inner().trim()}\n\n`;
  switch (t) {
    case 'P': case 'DIV': return `\n\n${inner().trim()}\n\n`;
    case 'BR': return '  \n';
    case 'HR': return '\n\n---\n\n';
    case 'STRONG': case 'B': return wrap(inner(), '**');
    case 'EM': case 'I': return wrap(inner(), '_');
    case 'S': case 'DEL': return wrap(inner(), '~~');
    case 'CODE': {
      const code = n.textContent, f = fence(code, 1);
      return f.length > 1 ? `${f} ${code} ${f}` : f + code + f;
    }
    case 'PRE': {
      const code = n.textContent.replace(/\n$/, ''), f = fence(code, 3);
      const lang = n.firstChild?.className.slice('language-'.length) || '';
      return `\n\n${f}${lang}\n${code}\n${f}\n\n`;
    }
    case 'A': {
      const text = inner().trim(), href = n.getAttribute('href');
      return href ? `[${text || href}](${href.replace(/[()]/g, c => (c === '(' ? '%28' : '%29'))})` : text;
    }
    case 'IMG': { // most Markdown viewers will not show an embedded data: image, only its base64 text
      const src = n.getAttribute('src'), alt = n.alt.replace(/</g, '\\<'); // alt is page text too
      return src.startsWith('data:') ? `_[image: ${alt || 'embedded'}]_` : `![${alt}](${src})`;
    }
    case 'BLOCKQUOTE': return '\n\n' + inner().trim().replace(/^/gm, '> ') + '\n\n';
    case 'UL': case 'OL': {
      let i = (n.start || 1) - 1, s = '';
      for (const li of n.children) {
        const mark = t === 'OL' ? `${++i}. ` : '- ';
        s += mark + md(li).trim().replace(/\n/g, '\n' + ' '.repeat(mark.length)) + '\n';
      }
      return `\n\n${s}\n\n`;
    }
    case 'TABLE': {
      const rows = [...n.querySelectorAll('tr')].map(tr =>
        [...tr.children].map(c => md(c).trim().replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|')));
      if (!rows.length) return '';
      const width = Math.max(...rows.map(r => r.length));
      const line = r => '| ' + Array.from({ length: width }, (_, i) => r[i] ?? '').join(' | ') + ' |';
      return '\n\n' + [rows[0], Array(width).fill('---'), ...rows.slice(1)].map(line).join('\n') + '\n\n';
    }
    default: return inner();
  }
}

// A backtick fence one longer than any backtick run inside the code.
function fence(code, min) {
  const longest = Math.max(0, ...(code.match(/`+/g) || []).map(run => run.length));
  return '`'.repeat(Math.max(min, longest + 1));
}

function wrap(s, mark) {
  const [, lead, body, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
  return body ? lead + mark + body + mark + trail : s;
}

// ---- Whole-page HTML snapshot (what Save Page WE does, trimmed down) ----

async function snapshotHTML() {
  const doc = document.implementation.createHTMLDocument(''); // inert: nothing in it loads or runs
  const root = doc.importNode(document.documentElement, true);
  // Both lists come from identical trees, so index i pairs an original with its copy.
  // shortcut: shadow DOM content is not saved; walk shadowRoots if a target site needs it.
  const pairs = 'img, canvas, link[rel~="stylesheet"], style';
  const copies = root.querySelectorAll(pairs);
  const images = new Map(); // URL -> data URL promise, so repeated avatars/icons are fetched once
  await Promise.all([...document.querySelectorAll(pairs)].map((el, i) => inlineResource(el, copies[i], doc, images)));

  const head = root.querySelector('head');
  for (const sheet of document.adoptedStyleSheets) {
    const css = await sheetText(sheet);
    if (css != null) head.append(styleElement(doc, css, ''));
  }

  // The saved file must never run code: drop scripts, frames, handlers and javascript: URLs, then forbid scripts by CSP.
  root.querySelectorAll('script, noscript, iframe, frame, object, embed, base, meta[http-equiv], picture > source, link:not([rel~="stylesheet"])')
    .forEach(e => e.remove());
  for (const e of root.querySelectorAll('*'))
    for (const a of [...e.attributes])
      // Browsers ignore tabs and newlines inside URLs, so "java\tscript:" must count too.
      if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value.replace(/[\t\n\r]/g, ''))) e.removeAttribute(a.name);

  const charset = doc.createElement('meta');
  charset.setAttribute('charset', 'utf-8');
  const csp = Object.assign(doc.createElement('meta'), { httpEquiv: 'Content-Security-Policy', content: "script-src 'none'; object-src 'none'" });
  const base = doc.createElement('base');
  base.href = location.href; // relative URLs left in the page keep pointing at the live site
  head.prepend(charset, csp, base);
  return '<!DOCTYPE html>\n' + root.outerHTML;
}

async function inlineResource(el, copy, doc, images) {
  if (el.tagName === 'IMG') {
    copy.removeAttribute('srcset');
    copy.removeAttribute('loading');
    const src = el.currentSrc || el.src;
    if (!src) return;
    if (!images.has(src)) images.set(src, toDataURL(src));
    copy.setAttribute('src', await images.get(src));
  } else if (el.tagName === 'CANVAS') {
    const img = doc.createElement('img');
    for (const a of copy.attributes) img.setAttribute(a.name, a.value);
    try { img.src = el.toDataURL(); } catch { return; } // tainted canvas: leave it blank
    copy.replaceWith(img);
  } else if (el.sheet?.disabled) {
    copy.remove();
  } else if (el.sheet) {
    const css = await sheetText(el.sheet);
    if (css != null) copy.replaceWith(styleElement(doc, el.sheet.href ? rebase(css, el.sheet.href) : css, el.media));
  }
}

async function sheetText(sheet) {
  try {
    return [...sheet.cssRules].map(r => r.cssText).join('\n');
  } catch { // cross-origin sheet: readable only if its server allows CORS, else the <link> stays
    try {
      const r = await fetch(sheet.href);
      return r.ok ? await r.text() : null;
    } catch { return null; }
  }
}

function styleElement(doc, css, media) {
  const s = doc.createElement('style');
  if (media) s.media = media;
  s.textContent = css.replace(/<\/style/gi, '<\\/style'); // CSS text must not close the <style> element
  return s;
}

// Sheet-relative url()s would otherwise resolve against the page once the CSS is inlined.
// shortcut: fonts and CSS images stay remote URLs, so they need a connection to show; inline them if offline use matters.
function rebase(css, base) {
  return css.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/g, (m, q, u) => {
    if (/^data:/i.test(u)) return m;
    try { return `url("${new URL(u, base).href}")`; } catch { return m; }
  });
}

async function toDataURL(url) {
  if (!/^(https?|blob):/i.test(url)) return url;
  try {
    const r = await fetch(url);
    if (!r.ok) return url;
    const blob = await r.blob();
    return await new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = reject;
      fr.readAsDataURL(blob);
    });
  } catch { return url; } // cross-origin without CORS: keep the remote URL
}
