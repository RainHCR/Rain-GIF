// ==UserScript==
// @name         YouTube GIF Shortcut v2 (Via)
// @namespace    yt-gif-shortcut
// @version      2.0.0
// @description  Lối tắt mở bộ chọn GIF gốc của YouTube: học nút, từ khóa nhanh, nút trong ô bình luận, kiểm tra tính năng.
// @match        https://www.youtube.com/*
// @match        https://m.youtube.com/*
// @grant        none
// @run-at       document-end
// ==/UserScript==

(function () {
  'use strict';
  if (window.top !== window.self) return;

  // =====================================================================
  // Hằng số & tiện ích
  // =====================================================================
  const VERSION = '2.0.0';
  const LS = { cfg: 'ytgs_cfg', learn: 'ytgs_learn', pos: 'ytgs_pos' };
  const DEFAULT = { size: 'm', theme: 'auto', inline: true, collapse: false, fade: true, snap: true,
    keywords: 'haha\ncảm ơn\nwow\ntuyệt vời\nbuồn cười' };

  const COMMENT_ROOTS = ['ytd-comments', 'ytm-comment-section-renderer', 'ytm-item-section-renderer', 'ytd-comment-simplebox-renderer',
    'ytm-comment-simplebox-renderer', 'ytd-commentbox', 'ytm-commentbox', 'ytm-comment-dialog-renderer',
    'ytd-comment-reply-dialog-renderer', '#comments', '[class*="comment" i]'].join(',');
  const SCOPE_SEL = 'ytd-commentbox,ytm-commentbox,ytm-comment-dialog-renderer,ytd-comment-reply-dialog-renderer,ytd-comment-simplebox-renderer,ytm-comment-simplebox-renderer';
  const ENTRY_POINTS = ['ytm-comments-entry-point-header-renderer', 'ytm-comments-entry-point-teaser-renderer',
    'ytd-comments-header-renderer', 'ytd-comments-entry-point-header-renderer'].join(',');
  const EDITOR_SEL = '#contenteditable-root,[contenteditable="true"][aria-label],ytd-commentbox textarea,ytm-commentbox textarea,' +
    'ytm-comment-dialog-renderer textarea,ytm-comment-dialog-renderer [contenteditable="true"]';
  const CLICKABLE = 'button,[role="button"],a,yt-icon-button,tp-yt-paper-icon-button,ytm-button-renderer,yt-button-shape';
  const GIF_RE = /(^|[^a-z])gif([^a-z]|$)|ảnh động|animated image|imagen animada|image animée|animiert|动图|動圖|움짤|ジフ|гиф/i;
  const BOX_RE = /thêm bình luận|viết bình luận|add a comment|write a comment|agregar un comentario|ajouter un commentaire|kommentar hinzu|添加.{0,4}评论|댓글 추가|コメントを追加/i;
  const SEARCH_RE = /gif|tìm|search|buscar|rechercher|suche|搜索|검색|検索/i;
  const MASTHEAD = 'ytd-masthead,ytm-mobile-topbar-renderer,#masthead-container,header,form[role="search"],#search';

  const IS_MOBILE = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const rj = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const wj = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* bỏ qua */ } };
  const visible = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const isVideoPage = () => /^\/(watch|shorts)/.test(location.pathname);
  const inComments = el => !!el.closest(COMMENT_ROOTS);
  const labelOf = el => [el.getAttribute('aria-label'), el.getAttribute('title'),
    (el.querySelector && el.querySelector('img[alt]') || {}).alt, (el.textContent || '').trim().slice(0, 60)].filter(Boolean).join(' | ');

  function loadCfg() {
    const c = Object.assign({}, DEFAULT, rj(LS.cfg) || {});
    c.size = ['s', 'm', 'l'].indexOf(c.size) >= 0 ? c.size : 'm';
    c.theme = ['auto', 'dark', 'light'].indexOf(c.theme) >= 0 ? c.theme : 'auto';
    ['inline', 'collapse', 'fade', 'snap'].forEach(k => { c[k] = !!c[k]; });
    c.keywords = String(c.keywords || '');
    return c;
  }
  const keywords = () => loadCfg().keywords.split(/[\n,]/).map(x => x.trim()).filter(Boolean).slice(0, 12);

  async function waitFor(fn, timeout, step) {
    const t0 = Date.now();
    for (;;) {
      const v = fn();
      if (v) return v;
      if (Date.now() - t0 > timeout) return null;
      await sleep(step || 200);
    }
  }
  function copyText(text) {
    try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text); return true; } } catch (e) { /* thử cách khác */ }
    try {
      const t = document.createElement('textarea');
      t.value = text; t.style.cssText = 'position:fixed;left:-9999px;top:0;';
      document.body.appendChild(t); t.select();
      const ok = document.execCommand('copy'); t.remove();
      return ok;
    } catch (e) { return false; }
  }

  // =====================================================================
  // Dò phần tử: ô nhập, nút GIF, khung bình luận
  // =====================================================================
  function clickables(scope) {
    return Array.prototype.slice.call((scope || document).querySelectorAll(CLICKABLE)).filter(visible);
  }

  function findEditor() {
    const list = Array.prototype.slice.call(document.querySelectorAll(EDITOR_SEL)).filter(e => visible(e) && inComments(e));
    if (!list.length) return null;
    const ae = document.activeElement;
    return list.find(e => ae && (e === ae || e.contains(ae))) || list[0];
  }
  function activeScope() {
    const ed = findEditor();
    if (!ed) return null;
    return ed.closest(SCOPE_SEL) || (ed.parentElement && ed.parentElement.parentElement) || null;
  }

  // ----- Học nút: dấu vân tay và chấm điểm -----
  function fingerprint(el) {
    const path = []; let p = el.parentElement;
    for (let i = 0; i < 5 && p; i++) { path.push(p.tagName.toLowerCase()); p = p.parentElement; }
    return {
      tag: el.tagName.toLowerCase(), id: el.id || '', aria: el.getAttribute('aria-label') || '', title: el.getAttribute('title') || '',
      text: (el.textContent || '').trim().slice(0, 30),
      cls: Array.prototype.slice.call(el.classList || []).filter(c => !/focus|hover|active|disabled|pressed/i.test(c)).slice(0, 4),
      path: path, inC: inComments(el)
    };
  }
  function score(fp, el) {
    let s = 0;
    if (fp.aria && el.getAttribute('aria-label') === fp.aria) s += 6;
    if (fp.title && el.getAttribute('title') === fp.title) s += 4;
    if (fp.text && (el.textContent || '').trim().slice(0, 30) === fp.text) s += 3;
    if (fp.id && el.id === fp.id) s += 4;
    const cl = Array.prototype.slice.call(el.classList || []);
    s += Math.min(4, fp.cls.filter(c => cl.indexOf(c) >= 0).length);
    let p = el.parentElement;
    for (let i = 0; i < fp.path.length && p; i++, p = p.parentElement) if (p.tagName.toLowerCase() === fp.path[i]) s++;
    if (fp.inC === inComments(el)) s++;
    return s;
  }
  function matchLearned(kind, scope) {
    const fp = (rj(LS.learn) || {})[kind];
    if (!fp) return null;
    let best = null, bs = 0;
    const pool = (scope && scope.querySelectorAll(fp.tag).length) ? scope : document;
    Array.prototype.slice.call(pool.querySelectorAll(fp.tag)).forEach(el => {
      if (!visible(el)) return;
      const sc = score(fp, el);
      if (sc > bs) { bs = sc; best = el; }
    });
    return bs >= 7 ? best : null;
  }

  function findGif(scope) {
    const learned = matchLearned('gif', scope) || (scope ? matchLearned('gif', null) : null);
    if (learned) return learned;
    const pick = list => list.find(el => GIF_RE.test(labelOf(el)) && inComments(el)) || null;
    return (scope && pick(clickables(scope))) || pick(clickables());
  }
  function findBox() {
    const learned = matchLearned('box', null);
    if (learned) return learned;
    const list = clickables().filter(el => inComments(el) && BOX_RE.test(labelOf(el)));
    if (list.length) return list[0];
    const ph = document.querySelector('#simplebox-placeholder,#placeholder-area,ytm-comment-simplebox-renderer,ytd-comment-simplebox-renderer');
    return ph && visible(ph) ? ph : null;
  }
  function findEntry() {
    const el = document.querySelector(ENTRY_POINTS);
    return el && visible(el) ? el : null;
  }
  function searchCandidates() {
    return Array.prototype.slice.call(document.querySelectorAll('input,textarea,[contenteditable="true"]')).filter(el => {
      if (!visible(el) || el.closest(MASTHEAD)) return false;
      const lab = (el.getAttribute('placeholder') || '') + ' ' + (el.getAttribute('aria-label') || '');
      return SEARCH_RE.test(lab) && !BOX_RE.test(lab);
    });
  }
  function setValue(el, v) {
    el.focus();
    if (el.isContentEditable) {
      el.textContent = v;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, data: v, inputType: 'insertText' }));
    } else {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  // =====================================================================
  // Giao diện (Shadow DOM, chỉ dùng DOM API và style qua CSSOM)
  // =====================================================================
  const h = (tag, css, text) => {
    const e = document.createElement(tag);
    e.style.cssText = 'box-sizing:border-box;font-family:system-ui,-apple-system,Roboto,sans-serif;' + (css || '');
    if (text != null) e.textContent = text;
    return e;
  };
  const host = document.createElement('div');
  host.id = 'ytgs-host';
  host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;right:14px;bottom:96px;display:none;width:54px;height:54px;transition:opacity .3s;';
  const root = host.attachShadow({ mode: 'open' });
  const inlHost = document.createElement('div');
  inlHost.id = 'ytgs-inline';
  inlHost.style.cssText = 'all:initial;position:fixed;z-index:2147483646;display:none;left:0;top:0;';
  const inlRoot = inlHost.attachShadow({ mode: 'open' });

  let size = 54, busy = false, panelOpen = false, fadeTimer = null, tipTimer = null, teachStop = null;

  function applyTheme() {
    const c = loadCfg();
    let dark = c.theme === 'dark';
    if (c.theme === 'auto') dark = document.documentElement.hasAttribute('dark') || (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
    const P = dark ? { bg: '#202126', card: '#2c2e36', ln: '#3a3d48', tx: '#f4f5f8', sub: '#a4a9b8' }
      : { bg: '#ffffff', card: '#f1f2f6', ln: '#dfe1e8', tx: '#1a1c24', sub: '#626879' };
    [host, inlHost].forEach(n => {
      n.style.setProperty('--bg', P.bg); n.style.setProperty('--card', P.card); n.style.setProperty('--ln', P.ln);
      n.style.setProperty('--tx', P.tx); n.style.setProperty('--sub', P.sub);
      n.style.setProperty('--a1', '#ff2d55'); n.style.setProperty('--a2', '#ff8a3d'); n.style.setProperty('--ok', '#2bb673');
    });
  }
  function applySize() {
    size = { s: 44, m: 54, l: 64 }[loadCfg().size];
    host.style.width = size + 'px'; host.style.height = size + 'px';
    bubble.style.width = size + 'px'; bubble.style.height = size + 'px';
    bubble.style.fontSize = Math.round(size * 0.3) + 'px';
  }

  const GRAD = 'linear-gradient(135deg,var(--a1),var(--a2))';
  const bubble = h('div', 'position:absolute;left:0;top:0;border-radius:50%;display:flex;align-items:center;justify-content:center;' +
    'background:' + GRAD + ';color:#fff;font-weight:800;letter-spacing:.5px;box-shadow:0 4px 16px rgba(255,45,85,.45),inset 0 0 0 2px rgba(255,255,255,.25);' +
    'cursor:pointer;user-select:none;-webkit-user-select:none;touch-action:none;transition:transform .15s;', 'GIF');
  const tip = h('div', 'position:absolute;display:none;width:max-content;max-width:min(260px,72vw);padding:9px 12px;border-radius:12px;' +
    'background:var(--bg);color:var(--tx);font-size:13px;line-height:1.4;box-shadow:0 4px 18px rgba(0,0,0,.4);border:1px solid var(--ln);');
  const banner = h('div', 'position:fixed;left:50%;top:12px;transform:translateX(-50%);display:none;max-width:88vw;padding:10px 14px;' +
    'border-radius:14px;background:var(--bg);color:var(--tx);font-size:14px;box-shadow:0 6px 24px rgba(0,0,0,.45);border:1px solid var(--a1);text-align:center;');
  const bannerCancel = h('span', 'margin-left:10px;color:var(--a1);font-weight:700;cursor:pointer;', 'Hủy');
  banner.appendChild(h('span', '', ''));
  banner.appendChild(bannerCancel);

  const inlBtn = h('div', 'display:flex;align-items:center;gap:5px;padding:7px 13px;border-radius:999px;background:' + GRAD + ';color:#fff;' +
    'font-weight:800;font-size:13px;box-shadow:0 3px 12px rgba(255,45,85,.45);cursor:pointer;user-select:none;-webkit-user-select:none;touch-action:manipulation;', '🎞 GIF');
  inlRoot.appendChild(inlBtn);

  function positionBy(el) {
    const r = host.getBoundingClientRect();
    const left = r.left < window.innerWidth / 2, low = r.top > window.innerHeight / 2;
    el.style.left = left ? '0' : 'auto'; el.style.right = left ? 'auto' : '0';
    el.style.top = low ? 'auto' : (size + 10) + 'px'; el.style.bottom = low ? (size + 10) + 'px' : 'auto';
  }
  function say(msg, ms) {
    positionBy(tip);
    tip.textContent = msg; tip.style.display = 'block';
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => { tip.style.display = 'none'; }, ms || 4500);
  }
  function setBusy(on) { bubble.style.opacity = on ? '.6' : '1'; bubble.textContent = on ? '…' : 'GIF'; inlBtn.textContent = on ? '…' : '🎞 GIF'; }

  // ----- Bảng điều khiển -----
  const panel = h('div', 'position:absolute;display:none;width:min(310px,88vw);max-height:72vh;overflow-y:auto;padding:14px;border-radius:20px;' +
    'background:var(--bg);color:var(--tx);font-size:14px;line-height:1.4;box-shadow:0 12px 38px rgba(0,0,0,.5);border:1px solid var(--ln);');
  const head = h('div', 'display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;');
  const ttl = h('div', 'display:flex;align-items:baseline;gap:8px;');
  ttl.appendChild(h('div', 'font-weight:800;font-size:16px;', 'GIF Shortcut'));
  ttl.appendChild(h('div', 'font-size:11px;color:var(--sub);', 'v' + VERSION));
  const closeX = h('div', 'font-size:22px;line-height:1;padding:0 4px;color:var(--sub);cursor:pointer;', '×');
  head.appendChild(ttl); head.appendChild(closeX);

  const mainBtn = h('button', 'width:100%;padding:13px;border:0;border-radius:14px;background:' + GRAD + ';color:#fff;font-size:15px;font-weight:800;' +
    'cursor:pointer;box-shadow:0 5px 16px rgba(255,45,85,.35);', '🎞 Mở bộ chọn GIF');
  const status = h('div', 'margin:8px 2px 10px;font-size:12px;color:var(--sub);');
  const chipBox = h('div', 'display:flex;flex-wrap:wrap;gap:7px;margin-bottom:12px;');
  const row = h('div', 'display:flex;gap:7px;margin-bottom:10px;');
  const smallBtn = (label, fn) => {
    const b = h('button', 'flex:1;padding:9px 4px;border:1px solid var(--ln);border-radius:12px;background:var(--card);color:var(--tx);font-size:12.5px;cursor:pointer;', label);
    b.onclick = fn; return b;
  };
  const report = h('div', 'display:none;margin-bottom:10px;padding:10px;border-radius:12px;background:var(--card);font-size:12.5px;');
  const settHead = h('div', 'display:flex;justify-content:space-between;padding:9px 2px;font-weight:700;cursor:pointer;border-top:1px solid var(--ln);', 'Cài đặt');
  const arrow = h('span', 'color:var(--sub);', '▸');
  settHead.appendChild(arrow);
  const sett = h('div', 'display:none;padding-bottom:4px;');
  settHead.onclick = () => { const o = sett.style.display === 'none'; sett.style.display = o ? 'block' : 'none'; arrow.textContent = o ? '▾' : '▸'; };
  const foot = h('div', 'margin-top:8px;font-size:11.5px;color:var(--sub);',
    'Chạm: mở GIF. Giữ: mở bảng này. Chạm đúp: kiểm tra. Kéo: đổi vị trí. Script không đăng bình luận thay bạn.');

  const fields = {};
  const css = 'padding:6px 8px;border-radius:9px;border:1px solid var(--ln);background:var(--card);color:var(--tx);font-size:13px;';
  function srow(label, hint) {
    const r = h('div', 'margin:9px 0;');
    const top = h('div', 'display:flex;justify-content:space-between;align-items:center;gap:8px;');
    top.appendChild(h('span', '', label)); r.appendChild(top);
    if (hint) r.appendChild(h('div', 'font-size:11.5px;color:var(--sub);margin-top:2px;', hint));
    sett.appendChild(r);
    return top;
  }
  function addCheck(key, label, hint) {
    const el = h('input', 'width:21px;height:21px;accent-color:#ff2d55;'); el.type = 'checkbox';
    srow(label, hint).appendChild(el);
    fields[key] = { el: el, get: () => el.checked, set: v => { el.checked = !!v; } };
  }
  function addSelect(key, label, opts) {
    const el = h('select', css);
    opts.forEach(o => { const op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; el.appendChild(op); });
    srow(label).appendChild(el);
    fields[key] = { el: el, get: () => el.value, set: v => { el.value = v; } };
  }
  addSelect('size', 'Cỡ nút', [['s', 'Nhỏ'], ['m', 'Vừa'], ['l', 'Lớn']]);
  addSelect('theme', 'Chủ đề', [['auto', 'Theo YouTube'], ['dark', 'Tối'], ['light', 'Sáng']]);
  addCheck('inline', 'Nút trong ô bình luận', 'Hiện nút GIF cạnh ô nhập khi bạn bình luận hoặc trả lời.');
  addCheck('fade', 'Làm mờ khi để yên');
  addCheck('snap', 'Hít vào mép màn hình');
  addCheck('collapse', 'Thu gọn GIF của người khác', 'Thử nghiệm: ẩn GIF sau nút "Bấm để xem". Có thể không nhận diện hết.');
  const kwRow = srow('Từ khóa nhanh', 'Mỗi dòng một từ. Bấm vào để mở GIF và tự điền từ khóa.');
  const kwArea = h('textarea', css + 'width:100%;height:72px;resize:vertical;margin-top:4px;');
  sett.appendChild(kwArea);
  fields.keywords = { el: kwArea, get: () => kwArea.value, set: v => { kwArea.value = v; } };
  const resetBtn = h('button', 'width:100%;margin-top:10px;padding:9px;border:1px solid var(--ln);border-radius:12px;background:transparent;color:var(--tx);font-size:12.5px;cursor:pointer;', 'Xóa nút đã học');
  sett.appendChild(resetBtn);

  [head, mainBtn, status, chipBox, row, report, settHead, sett, foot].forEach(e => panel.appendChild(e));
  root.appendChild(panel); root.appendChild(bubble); root.appendChild(tip); root.appendChild(banner);
  document.body.appendChild(host);
  document.body.appendChild(inlHost);

  function renderChips() {
    chipBox.textContent = '';
    keywords().forEach(k => {
      const c = h('div', 'padding:6px 12px;border-radius:999px;background:var(--card);border:1px solid var(--ln);font-size:13px;cursor:pointer;', k);
      c.onclick = () => { togglePanel(false); openGifPicker(k); };
      chipBox.appendChild(c);
    });
    if (!chipBox.children.length) chipBox.appendChild(h('div', 'font-size:12px;color:var(--sub);', 'Chưa có từ khóa nhanh. Thêm trong Cài đặt.'));
  }
  function renderStatus() {
    const l = rj(LS.learn) || {};
    status.textContent = 'Nút GIF: ' + (l.gif ? 'đã học ✓' : 'dò tự động') + '  |  Ô bình luận: ' + (l.box ? 'đã học ✓' : 'dò tự động');
  }
  function fillSettings() { const c = loadCfg(); Object.keys(fields).forEach(k => fields[k].set(c[k])); }
  function saveSettings() {
    const o = {}; Object.keys(fields).forEach(k => { o[k] = fields[k].get(); });
    wj(LS.cfg, Object.assign({}, loadCfg(), o)); wj(LS.cfg, loadCfg());
    fillSettings(); applyTheme(); applySize(); renderChips(); refreshInline(); scanGifs();
  }
  Object.keys(fields).forEach(k => fields[k].el.addEventListener('change', saveSettings));
  resetBtn.onclick = () => { wj(LS.learn, {}); renderStatus(); say('Đã xóa nút đã học.', 2500); };

  function togglePanel(open) {
    panelOpen = open != null ? open : !panelOpen;
    if (panelOpen) { positionBy(panel); renderChips(); renderStatus(); fillSettings(); wake(); }
    panel.style.display = panelOpen ? 'block' : 'none';
    if (!panelOpen) scheduleFade();
  }
  closeX.onclick = () => togglePanel(false);

  // ----- Làm mờ & hít mép -----
  function wake() { clearTimeout(fadeTimer); host.style.opacity = '1'; }
  function scheduleFade() {
    clearTimeout(fadeTimer);
    if (!loadCfg().fade) return;
    fadeTimer = setTimeout(() => { if (!panelOpen && !busy) host.style.opacity = '.45'; }, 3500);
  }
  function place(x, y) {
    x = Math.min(Math.max(0, x), window.innerWidth - size);
    y = Math.min(Math.max(0, y), window.innerHeight - size);
    host.style.left = x + 'px'; host.style.top = y + 'px'; host.style.right = 'auto'; host.style.bottom = 'auto';
  }
  function dragEnd() {
    const r = host.getBoundingClientRect();
    if (loadCfg().snap) {
      const x = (r.left + size / 2 < window.innerWidth / 2) ? 8 : window.innerWidth - size - 8;
      host.style.transition = 'left .2s ease, opacity .3s'; place(x, r.top);
      setTimeout(() => { host.style.transition = 'opacity .3s'; const q = host.getBoundingClientRect(); wj(LS.pos, { x: q.left, y: q.top }); }, 230);
    } else wj(LS.pos, { x: r.left, y: r.top });
  }

  // ----- Cử chỉ -----
  function bindGestures(el, o) {
    let st = null, moved = false, long = false, lt = null, tapT = null;
    el.addEventListener('pointerdown', e => {
      wake();
      st = { sx: e.clientX, sy: e.clientY };
      if (o.drag) { const r = host.getBoundingClientRect(); st.dx = e.clientX - r.left; st.dy = e.clientY - r.top; }
      moved = false; long = false;
      try { el.setPointerCapture(e.pointerId); } catch (x) { /* bỏ qua */ }
      lt = setTimeout(() => { if (!moved && st) { long = true; o.onLong(); } }, 600);
    });
    el.addEventListener('pointermove', e => {
      if (!st) return;
      if (Math.abs(e.clientX - st.sx) + Math.abs(e.clientY - st.sy) > 8) { moved = true; clearTimeout(lt); }
      if (moved && o.drag) o.drag(e.clientX - st.dx, e.clientY - st.dy);
    });
    el.addEventListener('pointerup', () => {
      if (!st) return;
      clearTimeout(lt);
      if (moved) { if (o.dragEnd) o.dragEnd(); }
      else if (!long) {
        if (tapT) { clearTimeout(tapT); tapT = null; o.onDouble(); }
        else tapT = setTimeout(() => { tapT = null; o.onTap(); }, 280);
      }
      st = null; scheduleFade();
    });
    el.addEventListener('pointercancel', () => { clearTimeout(lt); st = null; });
  }
  bindGestures(bubble, { drag: place, dragEnd: dragEnd, onTap: () => openGifPicker(), onLong: () => togglePanel(true), onDouble: () => runCheck() });
  bindGestures(inlBtn, { onTap: () => openGifPicker(), onLong: () => togglePanel(true), onDouble: () => runCheck() });

  // =====================================================================
  // Hành động chính
  // =====================================================================
  async function openGifPicker(keyword) {
    if (busy) return;
    busy = true; setBusy(true); wake();
    try {
      let gif = findGif(activeScope());
      if (!gif) {
        let box = findBox();
        if (!box) { const entry = findEntry(); if (entry) { entry.click(); box = await waitFor(findBox, 3000); } }
        if (box) { box.click(); gif = await waitFor(() => findGif(activeScope()), 3000); }
      }
      if (!gif) {
        say('Chưa thấy nút GIF. Hãy bấm "Dạy nút GIF" trong bảng, hoặc chạm đúp để kiểm tra.', 8000);
        return;
      }
      const before = new Set(searchCandidates());
      gif.click();
      if (!keyword) { say('Đã mở bộ chọn GIF.', 2500); return; }
      const inp = await waitFor(() => searchCandidates().find(x => !before.has(x)), 3000);
      if (inp) { setValue(inp, keyword); say('Đã tìm GIF: ' + keyword, 3000); }
      else { copyText(keyword); say('Không thấy ô tìm GIF. Đã sao chép "' + keyword + '", hãy dán vào ô tìm.', 6000); }
    } catch (e) {
      say('Có lỗi khi dò nút GIF.', 3500);
    } finally { busy = false; setBusy(false); scheduleFade(); }
  }

  // ----- Chế độ Dạy -----
  function teach(kind) {
    if (teachStop) teachStop();
    togglePanel(false);
    banner.firstChild.textContent = kind === 'gif'
      ? 'Mở ô bình luận rồi bấm đúng nút GIF của YouTube.'
      : 'Bấm vào ô "Thêm bình luận" của YouTube.';
    banner.style.display = 'block';
    const handler = e => {
      if (e.composedPath().indexOf(host) >= 0 || e.composedPath().indexOf(inlHost) >= 0) return;
      const t = e.target;
      const el = (t && t.closest && t.closest(CLICKABLE)) || t;
      if (!el || el === document.body || el === document.documentElement) return;
      const l = rj(LS.learn) || {};
      l[kind] = fingerprint(el);
      wj(LS.learn, l);
      stopTeach();
      say('Đã học ' + (kind === 'gif' ? 'nút GIF' : 'ô bình luận') + '.', 3000);
    };
    const timer = setTimeout(() => stopTeach(), 90000);
    function stopTeach() {
      document.removeEventListener('click', handler, true);
      clearTimeout(timer); banner.style.display = 'none'; teachStop = null;
    }
    teachStop = stopTeach;
    document.addEventListener('click', handler, true);
  }
  bannerCancel.onclick = () => { if (teachStop) teachStop(); };

  // ----- Kiểm tra tính năng -----
  function runCheck() {
    togglePanel(true);
    const L = [];
    const l = rj(LS.learn) || {};
    const ed = findEditor(), box = findBox(), gif = findGif(activeScope());
    L.push([isVideoPage(), 'Đang ở trang video hoặc Shorts']);
    L.push([!!box || !!ed, 'Tìm thấy ô bình luận' + (ed ? ' (đang mở)' : (box ? ' (đang thu gọn)' : ''))]);
    L.push([!!gif, 'Tìm thấy nút GIF' + (gif ? (matchLearned('gif', null) ? ' (nhờ đã học)' : ' (dò tự động)') : ' (có thể chưa có tính năng)')]);
    L.push([!!l.gif, 'Đã dạy nút GIF']);
    L.push([!!l.box, 'Đã dạy ô bình luận']);
    report.textContent = '';
    L.forEach(x => report.appendChild(h('div', 'margin:3px 0;', (x[0] ? '✅ ' : '⚠️ ') + x[1])));
    const cp = h('div', 'margin-top:8px;color:var(--a1);font-weight:700;cursor:pointer;', 'Sao chép báo cáo');
    cp.onclick = () => {
      const rows = clickables().filter(inComments).slice(0, 60).map(el => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + ' [' + labelOf(el).replace(/\s+/g, ' ') + ']');
      const head0 = 'YT GIF Shortcut v' + VERSION + ' | ' + location.host + location.pathname + ' | ' + (IS_MOBILE ? 'mobile' : 'PC');
      const txt = [head0].concat(L.map(x => (x[0] ? '[ok] ' : '[!] ') + x[1]), rows).join('\n');
      cp.textContent = copyText(txt) ? 'Đã sao chép. Dán vào cuộc trò chuyện để mình chỉnh.' : 'Không sao chép được.';
    };
    report.appendChild(cp);
    report.style.display = 'block';
  }
  mainBtn.onclick = () => { togglePanel(false); openGifPicker(); };
  row.appendChild(smallBtn('Dạy nút GIF', () => teach('gif')));
  row.appendChild(smallBtn('Dạy ô bình luận', () => teach('box')));
  row.appendChild(smallBtn('Kiểm tra', runCheck));

  // =====================================================================
  // Nút trong ô bình luận & thu gọn GIF
  // =====================================================================
  function refreshVisibility() {
    const on = isVideoPage();
    host.style.display = on ? 'block' : 'none';
    if (!on) inlHost.style.display = 'none';
    else refreshInline();
  }
  function refreshInline() {
    if (!loadCfg().inline || !isVideoPage()) { inlHost.style.display = 'none'; return; }
    const ed = findEditor();
    if (!ed) { inlHost.style.display = 'none'; return; }
    const r = ed.getBoundingClientRect();
    let top = r.top - 38; if (top < 6) top = r.bottom + 6;
    top = Math.min(Math.max(6, top), window.innerHeight - 40);
    const left = Math.min(Math.max(6, r.right - 78), window.innerWidth - 90);
    inlHost.style.left = left + 'px'; inlHost.style.top = top + 'px'; inlHost.style.display = 'block';
  }
  let scrollQ = false;
  window.addEventListener('scroll', () => { if (scrollQ) return; scrollQ = true; requestAnimationFrame(() => { scrollQ = false; refreshInline(); }); }, { passive: true });
  window.addEventListener('resize', refreshInline);
  document.addEventListener('focusin', () => setTimeout(refreshInline, 80));
  ['yt-navigate-finish', 'yt-page-data-updated', 'popstate'].forEach(ev => window.addEventListener(ev, () => setTimeout(refreshVisibility, 200)));

  function scanGifs() {
    if (!loadCfg().collapse || !isVideoPage()) return;
    const sel = 'ytd-comment-view-model img,ytd-comment-renderer img,ytm-comment-renderer img,ytm-comment-thread-renderer img,ytm-comment-view-model img';
    Array.prototype.slice.call(document.querySelectorAll(sel)).forEach(img => {
      if (img.dataset.ytgs) return;
      if (img.closest('#author-thumbnail,#avatar,yt-img-shadow,[class*="avatar" i]')) return;
      const src = img.currentSrc || img.src || '';
      const ctx = (img.parentElement && (img.parentElement.className + ' ' + (img.parentElement.id || ''))) || '';
      if (!/\.gif|gif|tenor|giphy|attachment/i.test(src + ' ' + ctx)) return;
      img.dataset.ytgs = '1';
      const ph = h('div', 'display:inline-block;margin:6px 0;padding:6px 12px;border-radius:999px;background:rgba(128,128,128,.25);font-size:13px;cursor:pointer;', '🖼 GIF · Bấm để xem');
      img.style.display = 'none';
      ph.onclick = () => { const hid = img.style.display === 'none'; img.style.display = hid ? '' : 'none'; ph.textContent = hid ? '🖼 GIF · Bấm để ẩn' : '🖼 GIF · Bấm để xem'; };
      if (img.parentNode) img.parentNode.insertBefore(ph, img);
    });
  }

  // =====================================================================
  // Khởi động
  // =====================================================================
  applyTheme(); applySize(); fillSettings(); renderChips(); renderStatus();
  const pos = rj(LS.pos);
  if (pos && typeof pos.x === 'number') place(pos.x, pos.y);
  refreshVisibility(); scheduleFade();
  setInterval(() => { if (document.visibilityState === 'visible') { refreshVisibility(); scanGifs(); applyTheme(); } }, 2000);
})();
