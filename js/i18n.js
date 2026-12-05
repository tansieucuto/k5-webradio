// Tiny i18n: Vietnamese text is the key, English comes from i18n-en.js.
import { EN } from './i18n-en.js';

const KEY = 'k5wr.lang';
function detect() {
  try { const v = JSON.parse(localStorage.getItem(KEY)); if (v === 'vi' || v === 'en') return v; } catch { /* no storage */ }
  const n = (typeof navigator !== 'undefined' && navigator.language) || 'vi';
  return n.toLowerCase().startsWith('vi') ? 'vi' : 'en';
}
export const LANG = typeof localStorage !== 'undefined' ? detect() : 'vi';
export function setLang(l) { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* ignore */ } }

// T('Vietnamese text {x}', {x: 1})
export function T(s, vars) {
  let r = LANG === 'en' ? (EN[s] ?? s) : s;
  if (vars) r = r.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  return r;
}
// L(vi, en): for longer blocks written inline in both languages
export const L = (vi, en) => (LANG === 'en' ? en : vi);

// Translate static HTML: text nodes and a few attributes whose whole text is a key,
// and elements marked data-i18n="key" whose innerHTML is EN['@key'].
export function translateDom(root = document.body) {
  document.documentElement.lang = LANG;
  if (LANG !== 'en') return;
  for (const e of root.querySelectorAll('[data-i18n]')) { const h = EN['@' + e.dataset.i18n]; if (h) e.innerHTML = h; }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const n of nodes) {
    const raw = n.nodeValue, key = raw.trim();
    if (key && EN[key]) n.nodeValue = raw.replace(key, EN[key]);
  }
  for (const e of root.querySelectorAll('[title],[placeholder],[aria-label]')) {
    for (const a of ['title', 'placeholder', 'aria-label']) { const v = e.getAttribute(a); if (v && EN[v]) e.setAttribute(a, EN[v]); }
  }
  for (const o of root.querySelectorAll('option')) { const v = o.textContent.trim(); if (EN[v]) o.textContent = EN[v]; }
}
