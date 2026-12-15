/* GéoTerrain — application */
(function () {
  'use strict';
  const VERSION = '2.0.0';
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const t = (k, v) => I18N.t(k, v), ic = Icon;
  const uid = () => Math.random().toString(36).slice(2, 10);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = (v, d = 0) => v == null || isNaN(v) ? '—' : Number(v).toLocaleString(I18N.locale(), { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/ /g, ' ');
  const isMobile = () => matchMedia('(max-width: 899px)').matches;
  const COLORS = ['#e4572e', '#f3a712', '#29bf8a', '#3a86ff', '#c2399b', '#a8d14f', '#17becf', '#ff7f50', '#8e7dff', '#e0b04a'];
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const debounce = (fn, ms) => { let h; return (...a) => { clearTimeout(h); h = setTimeout(() => fn(...a), ms); }; };

  /* ================= Données ================= */
  const KEY = 'geoterrain.v2';
  const newProfile = () => ({ name: '', title: '', org: '', phone: '', email: '', logo: '', stamp: '' });
  function freshDB() { return { v: 2, prefs: { lang: 'auto', theme: 'auto', base: 'sat', lengths: true, profile: newProfile() }, projects: [] }; }
  function newProject(name) {
    return { id: uid(), name: name || t('proj.untitled'), named: !!name, created: Date.now(), updated: Date.now(), parcels: [],
      report: { title: '', place: '', client: '', date: today(), ref: '', method: '', notes: '', useLogo: true, useStamp: true, useSat: true },
      settings: { zone: null, north: true, ref: 'utm', tol: 5, prec: 3 }, ui: { open: {}, active: null } };
  }
  let DB = load();
  function load() {
    let db;
    try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) { }
    if (!db || !Array.isArray(db.projects)) db = freshDB();
    const d = freshDB(); db.prefs = { ...d.prefs, ...db.prefs, profile: { ...newProfile(), ...(db.prefs || {}).profile } };
    try {
      const v1 = JSON.parse(localStorage.getItem('geoterrain.v1'));
      if (v1 && v1.parcels && v1.parcels.length && !db.migratedV1) {
        I18N.setLang(db.prefs.lang);
        const p = newProject(v1.project?.title || null);
        p.parcels = v1.parcels.map(pc => ({ id: pc.id || uid(), name: pc.name, color: pc.color, points: pc.points.map(q => ({ id: q.id || uid(), label: q.label, lat: q.lat, lon: q.lon, utm: q.utm })) }));
        if (!p.named) { p.name = p.parcels.map(x => x.name).join(' · ').slice(0, 48); p.named = true; }
        Object.assign(p.report, { title: v1.project?.title || '', place: v1.project?.place || '', client: v1.project?.client || '', ref: v1.project?.ref || '', method: v1.project?.method || '', notes: v1.project?.notes || '' });
        if (v1.settings) Object.assign(p.settings, { zone: v1.settings.zone || null, north: v1.settings.north !== false, ref: v1.settings.ref || 'utm', tol: v1.settings.tol || 5, prec: v1.settings.prec || 3 });
        db.projects.unshift(p);
      }
      db.migratedV1 = true;
    } catch (e) { }
    return db;
  }
  let saveTimer;
  function save(now) {
    clearTimeout(saveTimer);
    const run = () => { try { localStorage.setItem(KEY, JSON.stringify(DB)); } catch (e) { toast('⚠ ' + e.message, { type: 'err' }); } };
    if (now) run(); else saveTimer = setTimeout(run, 150);
  }
  window.addEventListener('pagehide', () => save(true));
  const getProject = id => DB.projects.find(p => p.id === id);
  const touch = p => { p.updated = Date.now(); };

  /* ================= Calculs ================= */
  function zoneOf(p) {
    const st = p.settings;
    if (st.zone) return { zone: st.zone, north: st.north, auto: false };
    for (const pc of p.parcels) for (const q of pc.points) if (q.lon != null && q.lat != null && !isNaN(q.lon)) return { zone: Geo.zoneFromLon(q.lon), north: q.lat >= 0, auto: true };
    return { zone: 32, north: st.north, auto: true };
  }
  function resolvePoint(q, Z, st) {
    const hasGeo = q.lat != null && q.lon != null && !isNaN(q.lat) && !isNaN(q.lon);
    const hasUtm = !!(q.utm && isFinite(q.utm.e) && isFinite(q.utm.n));
    const r = { ...q, hasGeo, hasUtm, valid: hasGeo || hasUtm };
    if (!r.valid) return r;
    if (hasUtm && (st.ref === 'utm' || !hasGeo)) { r.e = q.utm.e; r.n = q.utm.n; const g = Geo.fromUTM(r.e, r.n, Z.zone, Z.north); r.rlat = g.lat; r.rlon = g.lon; }
    else { const u = Geo.toUTM(q.lat, q.lon, Z.zone, Z.north); r.e = u.e; r.n = u.n; r.rlat = q.lat; r.rlon = q.lon; }
    if (hasGeo && hasUtm) {
      const u = Geo.toUTM(q.lat, q.lon, Z.zone, Z.north);
      r.dE = q.utm.e - u.e; r.dN = q.utm.n - u.n; r.gap = Math.hypot(r.dE, r.dN); r.mismatch = r.gap > st.tol;
      if (r.mismatch) r.utmGeo = Geo.fromUTM(q.utm.e, q.utm.n, Z.zone, Z.north);
    }
    return r;
  }
  function computeParcel(pc, Z, st) {
    const pts = pc.points.map(q => resolvePoint(q, Z, st)), valid = pts.filter(q => q.valid), an = Geo.analyse(valid), alerts = [];
    const P = pc.name;
    const inc = pts.filter(q => !q.valid);
    if (inc.length) alerts.push({ t: 'err', code: 'incomplete', pc: pc.id, m: t('al.incomplete', { p: esc(P), l: inc.map(q => esc(q.label)).join(', ') }) });
    const gaps = pts.filter(q => q.gap != null), mis = pts.filter(q => q.mismatch);
    if (mis.length && gaps.length >= 3 && mis.length === gaps.length) {
      const d = Math.hypot(gaps.reduce((s, q) => s + q.dE, 0) / gaps.length, gaps.reduce((s, q) => s + q.dN, 0) / gaps.length);
      alerts.push({ t: 'warn', code: 'systematic', pc: pc.id, m: t('al.systematic', { p: esc(P), d: nf(d), z: `${Z.zone}${Z.north ? 'N' : 'S'}` }) });
    } else for (const q of mis) {
      const latBad = Math.abs(q.dN) > st.tol && Math.abs(q.dE) <= st.tol, lonBad = Math.abs(q.dE) > st.tol && Math.abs(q.dN) <= st.tol;
      const key = latBad ? 'al.mismatch.lat' : lonBad ? 'al.mismatch.lon' : 'al.mismatch.both';
      const given = latBad ? Geo.fmtDMS(q.lat, true) : Geo.fmtDMS(q.lon, false);
      const sug = latBad ? Geo.fmtDMS(q.utmGeo.lat, true) : lonBad ? Geo.fmtDMS(q.utmGeo.lon, false) : `${Geo.fmtDMS(q.utmGeo.lat, true)} ${Geo.fmtDMS(q.utmGeo.lon, false)}`;
      alerts.push({ t: 'err', code: 'mismatch', pid: q.id, pc: pc.id, m: t(key, { l: `<b>${esc(q.label)}</b>`, p: esc(P), given: `<b>${given}</b>`, gap: nf(q.gap), sug: `<b>${sug}</b>` }) });
    }
    if (an.ok) {
      if (an.selfX.length) alerts.push({ t: 'err', code: 'selfX', pc: pc.id, m: t('al.selfX', { p: esc(P) }) });
      const dup = []; for (let i = 0; i < valid.length; i++) for (let j = i + 1; j < valid.length; j++) if (Geo.dist(valid[i], valid[j]) < 0.5) dup.push(`${esc(valid[i].label)}/${esc(valid[j].label)}`);
      if (dup.length) alerts.push({ t: 'warn', code: 'dup', pc: pc.id, m: t('al.dup', { p: esc(P), l: dup.join(', ') }) });
      if (!an.selfX.length) an.angles.forEach((a, i) => { if (a < 15 || a > 345) alerts.push({ t: 'warn', code: 'sharp', pc: pc.id, pid: valid[i].id, m: t('al.sharp', { p: esc(P), l: esc(valid[i].label), a: nf(a, 1) }) }); });
      if (an.shortest.d < 1) alerts.push({ t: 'warn', code: 'short', pc: pc.id, m: t('al.short', { p: esc(P), d: nf(an.shortest.d, 2), a: esc(valid[an.shortest.from].label), b: esc(valid[an.shortest.to].label) }) });
    } else if (valid.length) alerts.push({ t: 'info', code: 'need3', pc: pc.id, m: t('al.need3', { p: esc(P) }) });
    const dmsMax = gaps.length && !mis.length ? Math.max(...gaps.map(q => q.gap)) : null;
    return { pc, pts, valid, an, alerts, dmsMax };
  }
  function computeProject(p) {
    const Z = zoneOf(p), st = p.settings, res = p.parcels.map(pc => computeParcel(pc, Z, st)), rel = [];
    for (let i = 0; i < res.length; i++) for (let j = i + 1; j < res.length; j++) {
      const a = res[i], b = res[j]; if (!a.an.ok || !b.an.ok) continue;
      const over = Geo.polysOverlap(a.valid, b.valid), ov = over ? Geo.overlapArea(a.valid, b.valid) : 0;
      rel.push({ a, b, over: over && ov > 0.5, ov, md: over ? 0 : Geo.polyMinDist(a.valid, b.valid), dc: Geo.dist(a.an.centroid, b.an.centroid), g: Geo.bearing(a.an.centroid, b.an.centroid) });
    }
    const total = res.reduce((s, r) => s + (r.an.ok ? r.an.area : 0), 0), nPts = res.reduce((s, r) => s + r.valid.length, 0);
    const issues = res.flatMap(r => r.alerts.filter(a => a.t === 'err' || a.t === 'warn')).concat(rel.filter(x => x.over).map(x => ({ t: 'err', code: 'overlap', pc: x.a.pc.id, m: t('al.overlap', { a: esc(x.a.pc.name), b: esc(x.b.pc.name), s: nf(x.ov) }) })));
    return { p, Z, res, rel, total, nPts, issues };
  }
  const dirName = g => t('dirs')[Geo.orientIndex(g)];
  const dirTo = g => t('dirsTo')[Geo.orientIndex(g)];

  /* ================= UI : utilitaires ================= */
  function toast(msg, o = {}) {
    const host = $('#toasts'), el = document.createElement('div');
    el.className = 'toast' + (o.type === 'err' ? ' err' : '');
    el.innerHTML = `${ic(o.type === 'err' ? 'alert' : o.icon || 'checkCircle')}<span>${esc(msg)}</span>${o.action ? `<button>${esc(o.action.label)}</button>` : ''}`;
    host.appendChild(el);
    const close = () => { el.classList.add('out'); setTimeout(() => el.remove(), 260); };
    if (o.action) el.querySelector('button').onclick = () => { o.action.fn(); close(); };
    setTimeout(close, o.duration || (o.action ? 5500 : 2800));
    while (host.children.length > 3) host.firstChild.remove();
  }
  let sheetStack = [];
  function openSheet({ title, body, foot, cls = '', onMount, onClose }) {
    const root = $('#sheetRoot');
    const bd = document.createElement('div'); bd.className = 'backdrop';
    const sh = document.createElement('div'); sh.className = 'sheet ' + cls; sh.setAttribute('role', 'dialog'); sh.setAttribute('aria-modal', 'true');
    sh.innerHTML = `<div class="grab"></div><div class="sheet-head"><h2>${title}</h2><button class="iconbtn" data-close aria-label="${t('act.close')}">${ic('x')}</button></div><div class="sheet-body">${body}</div>${foot ? `<div class="sheet-foot">${foot}</div>` : ''}`;
    root.append(bd, sh);
    let closed = false;
    const api = { el: sh, close(result) {
      if (closed) return; closed = true; bd.classList.add('out'); sh.style.transform = ''; sh.classList.add('out');
      setTimeout(() => { bd.remove(); sh.remove(); }, 270);
      sheetStack = sheetStack.filter(x => x !== api); onClose && onClose(result);
    } };
    bd.onclick = () => api.close(); sh.querySelector('[data-close]').onclick = () => api.close();
    sheetStack.push(api); onMount && onMount(sh, api);
    let y0 = null, dy = 0; const head = sh.querySelector('.sheet-head'), grab = sh.querySelector('.grab');
    [head, grab].forEach(h => {
      h.addEventListener('touchstart', e => { y0 = e.touches[0].clientY; dy = 0; sh.style.transition = 'none'; }, { passive: true });
      h.addEventListener('touchmove', e => { if (y0 == null) return; dy = Math.max(0, e.touches[0].clientY - y0); sh.style.transform = `translateY(${dy}px)`; }, { passive: true });
      h.addEventListener('touchend', () => { sh.style.transition = 'transform .25s ease'; if (dy > 110) api.close(); else sh.style.transform = ''; y0 = null; });
    });
    return api;
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && sheetStack.length) sheetStack[sheetStack.length - 1].close(); });
  function confirmSheet(msg, okLabel, danger) {
    return new Promise(res => {
      openSheet({ title: t('act.confirm'), body: `<p style="margin:4px 0 6px;font-size:15px">${msg}</p>`,
        foot: `<button class="btn" data-no>${t('act.cancel')}</button><button class="btn ${danger ? 'danger-fill' : 'primary'}" data-yes>${esc(okLabel || t('act.ok'))}</button>`,
        onMount: (el, api) => { el.querySelector('[data-no]').onclick = () => api.close(false); el.querySelector('[data-yes]').onclick = () => api.close(true); },
        onClose: r => res(!!r) });
    });
  }
  function promptSheet(title, value) {
    return new Promise(res => {
      openSheet({ title: esc(title), body: `<input class="input" id="pr-in" value="${esc(value || '')}" maxlength="80">`,
        foot: `<button class="btn" data-no>${t('act.cancel')}</button><button class="btn primary" data-yes>${t('act.save')}</button>`,
        onMount: (el, api) => {
          const inp = el.querySelector('#pr-in'); setTimeout(() => { inp.focus(); inp.select(); }, 120);
          const ok = () => api.close(inp.value.trim() || null);
          el.querySelector('[data-no]').onclick = () => api.close(null); el.querySelector('[data-yes]').onclick = ok;
          inp.onkeydown = e => { if (e.key === 'Enter') ok(); };
        }, onClose: r => res(typeof r === 'string' ? r : null) });
    });
  }
  function segHTML(name, opts, val) {
    return `<div class="seg" data-seg="${name}"><span class="seg-ind"></span>${opts.map(o => `<button type="button" data-v="${o.v}" class="${String(o.v) === String(val) ? 'on' : ''}">${o.i ? ic(o.i) : ''}${o.l}</button>`).join('')}</div>`;
  }
  function placeSeg(seg) {
    const on = seg.querySelector('button.on'), ind = seg.querySelector('.seg-ind'); if (!on || !ind) return;
    ind.style.width = on.offsetWidth + 'px'; ind.style.transform = `translateX(${on.offsetLeft - 4}px)`;
  }
  function bindSegs(root, handlers) {
    $$('.seg', root).forEach(seg => {
      requestAnimationFrame(() => placeSeg(seg)); setTimeout(() => placeSeg(seg), 450);
      seg.addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b) return;
        $$('button', seg).forEach(x => x.classList.toggle('on', x === b)); placeSeg(seg);
        handlers && handlers[seg.dataset.seg] && handlers[seg.dataset.seg](b.dataset.v);
      });
    });
  }
  function countUp(root) {
    $$('[data-count]', root).forEach(el => {
      const to = +el.dataset.count, d = +(el.dataset.dec || 0), suf = el.dataset.suf || '', key = el.dataset.ck;
      const from = key && countUp.mem[key] != null ? countUp.mem[key] : 0; if (key) countUp.mem[key] = to;
      if (from === to || matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = nf(to, d) + suf; return; }
      const t0 = performance.now(), dur = 850;
      const step = now => { const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = nf(from + (to - from) * e, d) + suf; if (k < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    });
  }
  countUp.mem = {};
  function relTime(ts) {
    const s = (Date.now() - ts) / 1000;
    if (s < 60) return t('time.now'); if (s < 3600) return t('time.min', { n: Math.round(s / 60) });
    if (s < 86400) return t('time.h', { n: Math.round(s / 3600) }); if (s < 86400 * 7) return t('time.d', { n: Math.round(s / 86400) });
    return new Date(ts).toLocaleDateString(I18N.locale(), { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function areaShort(m2) { return m2 >= 10000 ? nf(m2 / 10000, 2) + ' ha' : nf(m2) + ' m²'; }
  let undoBuf = null;
  function snapshot(p) { undoBuf = { id: p.id, data: JSON.stringify(p) }; }
  function undoAction() { return { label: t('act.undo'), fn: () => {
    if (!undoBuf) return; const p = JSON.parse(undoBuf.data), i = DB.projects.findIndex(x => x.id === p.id);
    if (i >= 0) DB.projects[i] = p; else DB.projects.unshift(p); undoBuf = null; save(); render({ quiet: true });
  } }; }
  function download(name, data, type) {
    const blob = data instanceof Blob ? data : new Blob([data], { type });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }
  const fileBase = p => (p.name || 'GeoTerrain').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'GeoTerrain';

  /* ================= Thème & langue ================= */
  function applyTheme() {
    const th = DB.prefs.theme;
    if (th === 'light' || th === 'dark') document.documentElement.dataset.theme = th; else delete document.documentElement.dataset.theme;
  }
  function applyLang() { const l = I18N.setLang(DB.prefs.lang); Geo.setDecimal(l === 'en' ? '.' : ','); }

  /* ================= Routage ================= */
  let route = { name: 'home' }, lastDepth = 0;
  function parseHash() {
    const h = location.hash.replace(/^#\/?/, '').split('/');
    if (h[0] === 'p' && getProject(h[1])) return { name: 'project', id: h[1], tab: ['points', 'map', 'analysis', 'report'].includes(h[2]) ? h[2] : 'points' };
    if (h[0] === 'settings') return { name: 'settings' };
    return { name: 'home' };
  }
  function go(hash) { if (location.hash === hash) render(); else location.hash = hash; }
  window.addEventListener('hashchange', () => { while (sheetStack.length) sheetStack[sheetStack.length - 1].close(); render(); });
  const depth = r => r.name === 'home' ? 0 : 1;

  /* ================= Rendu principal ================= */
  let lastKey = '';
  function render(o = {}) {
    const prev = route; route = parseHash();
    if (route.name === 'project' && route.tab === 'map' && !isMobile()) { history.replaceState(null, '', `#/p/${route.id}/points`); route.tab = 'points'; }
    const key = route.name + '/' + (route.id || '') + '/' + (route.tab || '');
    const anim = !o.quiet && key !== lastKey; lastKey = key;
    const back = depth(route) < lastDepth; lastDepth = depth(route);
    document.body.classList.toggle('inproject', route.name === 'project');
    document.body.classList.toggle('mapmode', route.name === 'project' && route.tab === 'map');
    renderAppbar(); renderTabs();
    const views = $('#views'), scroll = views.scrollTop;
    const p = route.name === 'project' ? getProject(route.id) : null;
    const C = p ? computeProject(p) : null;
    let html = '';
    if (route.name === 'home') html = viewHome();
    else if (route.name === 'settings') html = viewSettings();
    else if (route.tab === 'analysis') html = viewAnalysis(C);
    else if (route.tab === 'report') html = viewReport(C);
    else html = viewPoints(C);
    views.innerHTML = `<div class="view${back ? ' back-anim' : ''}">${html}</div>`;
    if (!anim) { views.scrollTop = scroll; $$('.stagger', views).forEach(s => s.classList.remove('stagger')); views.firstChild.style.animation = 'none'; } else views.scrollTop = 0;
    bindView(C);
    countUp(views);
    MapCtl.update(C);
  }

  function renderAppbar() {
    const bar = $('#appbar');
    if (route.name === 'project') {
      const p = getProject(route.id), C = computeProject(p);
      bar.innerHTML = `<button class="iconbtn" data-act="home" aria-label="${t('act.back')}">${ic('back')}</button>
        <div class="appbar-title"><button data-act="rename" title="${t('act.rename')}">${esc(p.name)}</button><small>${t('proj.stats', { p: p.parcels.length, b: C.nPts })}${C.total ? ' · ' + areaShort(C.total) : ''}</small></div>
        <button class="iconbtn" data-act="pmenu" aria-label="${t('act.more')}">${ic('more')}</button>`;
    } else if (route.name === 'settings') {
      bar.innerHTML = `<button class="iconbtn" data-act="home" aria-label="${t('act.back')}">${ic('back')}</button><div class="appbar-title"><button style="pointer-events:none">${t('set.title')}</button></div>`;
    } else {
      bar.innerHTML = `<div class="brand"><div class="brand-logo">${ic('shape')}</div><div><div class="brand-name">GéoTerrain</div><div class="brand-sub">${t('app.tagline')}</div></div></div>
        <button class="iconbtn" data-act="settings" aria-label="${t('act.settings')}">${ic('settings')}</button>`;
    }
  }
  $('#appbar').addEventListener('click', async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const a = b.dataset.act, p = route.id && getProject(route.id);
    if (a === 'home') go('#/');
    if (a === 'settings') go('#/settings');
    if (a === 'rename' && p) renameProject(p);
    if (a === 'pmenu' && p) projectMenu(p);
  });
  async function renameProject(p) { const n = await promptSheet(t('proj.renamePrompt'), p.name); if (n) { p.name = n; p.named = true; touch(p); save(); render({ quiet: true }); } }
  function projectMenu(p) {
    openSheet({ title: esc(p.name), body: `<div class="menu-list">
      <button data-m="rename">${ic('edit')}${t('act.rename')}</button>
      <button data-m="dup">${ic('copy')}${t('act.duplicate')}</button>
      <button data-m="report">${ic('file')}${t('tab.report')}</button>
      <button data-m="del" class="danger">${ic('trash')}${t('act.delete')}</button></div>`,
      onMount: (el, api) => el.addEventListener('click', async e => {
        const b = e.target.closest('[data-m]'); if (!b) return; api.close();
        const m = b.dataset.m;
        if (m === 'rename') renameProject(p);
        if (m === 'dup') { const c = JSON.parse(JSON.stringify(p)); c.id = uid(); c.name = t('proj.copy', { n: p.name }); c.created = c.updated = Date.now(); DB.projects.unshift(c); save(); toast(t('proj.duplicated')); go(`#/p/${c.id}/points`); }
        if (m === 'report') location.replace(`#/p/${p.id}/report`);
        if (m === 'del') { if (await confirmSheet(t('proj.confirmDelete', { n: esc(p.name) }), t('act.delete'), true)) { snapshot(p); DB.projects = DB.projects.filter(x => x !== p); save(); go('#/'); toast(t('proj.deleted'), { action: undoAction() }); } }
      }) });
  }

  function renderTabs() {
    const tabs = $('#tabs');
    if (route.name !== 'project') { tabs.classList.remove('on'); tabs.innerHTML = ''; return; }
    const p = getProject(route.id), n = computeProject(p).issues.filter(a => a.t === 'err').length;
    const T = [['points', 'list', t('tab.points')], ['map', 'map', t('tab.map')], ['analysis', 'chart', t('tab.analysis')], ['report', 'file', t('tab.report')]];
    const had = tabs.classList.contains('on') && tabs.dataset.pid === p.id;
    const oldInd = had ? $('.tab-ind', tabs).getAttribute('style') : null;
    tabs.classList.add('on'); tabs.dataset.pid = p.id;
    tabs.innerHTML = `<span class="tab-ind" ${oldInd ? `style="${oldInd}"` : ''}></span>` + T.map(([k, i, l]) => `<button class="tab ${route.tab === k ? 'active' : ''}" data-tab="${k}" role="tab">${ic(i)}<span>${l}</span>${k === 'analysis' && n ? `<span class="badge">${n}</span>` : ''}</button>`).join('');
    if (!had) $('.tab-ind', tabs).style.transition = 'none';
    requestAnimationFrame(() => { placeTabInd(); requestAnimationFrame(() => { const ind = $('.tab-ind', tabs); if (ind) ind.style.transition = ''; }); });
  }
  function placeTabInd() {
    const tabs = $('#tabs'), on = $('.tab.active', tabs), ind = $('.tab-ind', tabs); if (!on || !ind) return;
    ind.style.width = on.offsetWidth + 'px'; ind.style.left = '0px'; ind.style.transform = `translateX(${on.offsetLeft}px)`;
  }
  $('#tabs').addEventListener('click', e => { const b = e.target.closest('.tab'); if (b) location.replace(`#/p/${route.id}/${b.dataset.tab}`); });
  let wasMobile = isMobile();
  window.addEventListener('resize', debounce(() => { placeTabInd(); $$('.seg').forEach(placeSeg); if (wasMobile !== isMobile()) { wasMobile = isMobile(); render({ quiet: true }); } }, 120));

  /* ================= Vue : accueil ================= */
  function thumb(p) {
    const Z = zoneOf(p), polys = p.parcels.map(pc => ({ c: pc.color, pts: pc.points.map(q => resolvePoint(q, Z, p.settings)).filter(q => q.valid) })).filter(x => x.pts.length);
    const all = polys.flatMap(x => x.pts); if (!all.length) return ic('shape');
    const minE = Math.min(...all.map(q => q.e)), maxE = Math.max(...all.map(q => q.e)), minN = Math.min(...all.map(q => q.n)), maxN = Math.max(...all.map(q => q.n));
    const s = 46 / Math.max(maxE - minE, maxN - minN, 1), ox = 32 - (maxE - minE) * s / 2, oy = 32 + (maxN - minN) * s / 2;
    const P = q => `${(ox + (q.e - minE) * s).toFixed(1)},${(oy - (q.n - minN) * s).toFixed(1)}`;
    return `<svg viewBox="0 0 64 64">${polys.map(x => `<polygon points="${x.pts.map(P).join(' ')}" fill="${x.c}" fill-opacity=".28" stroke="${x.c}" stroke-width="1.8" stroke-linejoin="round"/>`).join('')}</svg>`;
  }
  let homeQuery = '';
  function viewHome() {
    const prof = DB.prefs.profile, first = (prof.name || '').trim().split(/\s+/)[0];
    const list = DB.projects.slice().sort((a, b) => b.updated - a.updated);
    const q = homeQuery.trim().toLowerCase(), shown = q ? list.filter(p => p.name.toLowerCase().includes(q) || p.parcels.some(pc => pc.name.toLowerCase().includes(q)) || (p.report.place || '').toLowerCase().includes(q)) : list;
    let h = `<div class="hero stagger"><h1 style="--i:0">${first ? t('home.helloName', { name: esc(first) }) : t('home.hello')} 👋</h1><p style="--i:1">${t('home.sub')}</p></div>
      <button class="cta" data-act="new" style="animation:fadeUp .55s var(--ease-out) .08s both"><span class="cta-ic">${ic('plus')}</span><span><b>${t('home.new')}</b><span>${t('home.newHint')}</span></span></button>`;
    if (!list.length) {
      h += `<div class="empty stagger"><div class="empty-art" style="--i:1">${ic('map')}</div><h3 style="--i:2">${t('home.empty.title')}</h3><p style="--i:3">${t('home.empty.text')}</p><button class="btn soft" data-act="example" style="--i:4">${ic('sparkles')}${t('home.example')}</button></div>`;
      return h;
    }
    h += `<div class="sect"><span>${t('home.projects')} · ${list.length}</span></div>`;
    if (list.length > 3) h += `<div class="search" style="margin-bottom:12px">${ic('search')}<input class="input" id="homeSearch" placeholder="${t('home.search')}" value="${esc(homeQuery)}"></div>`;
    h += `<div class="plist stagger" id="plist">` + (shown.length ? shown.map((p, i) => {
      const C = computeProject(p), nErr = C.issues.filter(a => a.t === 'err').length;
      return `<button class="pitem" data-open="${p.id}" style="--i:${Math.min(i, 10)}"><span class="pthumb">${thumb(p)}</span>
        <span class="pmeta"><b>${esc(p.name)}</b><small>${t('proj.stats', { p: p.parcels.length, b: C.nPts })}${p.report.place ? ' · ' + esc(p.report.place) : ''}</small><small>${relTime(p.updated)}${nErr ? ` · <span style="color:var(--danger);font-weight:700">${t('parcel.issues', { n: nErr })}</span>` : ''}</small></span>
        <span class="parea"><b>${C.total ? areaShort(C.total) : '—'}</b></span></button>`;
    }).join('') : `<p class="hint" style="text-align:center;padding:20px">${t('home.noResult')}</p>`) + `</div>`;
    return h;
  }

  /* ================= Vue : bornes ================= */
  function viewPoints(C) {
    const p = C.p, nErr = C.issues.filter(a => a.t === 'err').length;
    let h = `<div class="quick stagger">
      <button class="qbtn" data-act="paste" style="--i:0"><span class="qi">${ic('clipboard')}</span><span>${t('act.paste')}</span></button>
      <button class="qbtn alt" data-act="addpt" style="--i:1"><span class="qi">${ic('pinPlus')}</span><span>${t('act.addPoint')}</span></button></div>`;
    if (p.parcels.length) {
      h += `<div class="stats stagger"><div class="stat main" style="--i:2"><small>${t('sum.area')}</small><b data-count="${Math.round(C.total)}" data-ck="tot-${p.id}" data-suf=" m²">${nf(C.total)} m²</b></div>
        <div class="stat" style="--i:3"><small>${t('sum.parcels')}</small><b>${p.parcels.length}</b></div>
        <div class="stat" style="--i:4;${nErr ? 'cursor:pointer' : ''}" ${nErr ? 'data-act="tab-analysis" role="button"' : ''}><small>${nErr ? t('sum.issues') : t('sum.points')}</small><b style="${nErr ? 'color:var(--danger)' : ''}">${nErr || C.nPts}</b></div></div>`;
    }
    h += `<div class="stagger" style="margin-top:14px">`;
    C.res.forEach((r, i) => {
      const pc = r.pc, open = p.ui.open[pc.id] ?? (p.parcels.length <= 2 || i === 0), nE = r.alerts.filter(a => a.t === 'err').length;
      const rows = r.pts.map(q => `<div class="prow ${q.mismatch || !q.valid ? 'bad' : ''}" data-pt="${q.id}" data-pc="${pc.id}">
          <span class="plabel">${esc(q.label)}</span>
          <span class="pcoord">${q.valid ? `<span class="mono">${Geo.fmtDMS(q.rlat, true)}</span><span class="mono u">X ${nf(q.e)}</span><span class="mono">${Geo.fmtDMS(q.rlon, false)}</span><span class="mono u">Y ${nf(q.n)}</span>` : `<span class="muted">—</span>`}</span>
          ${q.mismatch || !q.valid ? ic('alert', 'warn-ic') : ic('chevronRight', 'muted')}</div>`).join('');
      h += `<div class="parcel ${open ? 'open' : ''} ${p.ui.active === pc.id ? 'active' : ''}" style="--pc:${pc.color};--i:${i + 3}" data-pc="${pc.id}">
        <div class="phead" data-toggle="${pc.id}"><span class="pdot"></span><span class="ptitle"><b>${esc(pc.name)}</b><small>${r.an.ok ? `${nf(r.an.area)} m² · ${Geo.haACa(r.an.area)}` : t('parcel.need3')} · ${r.valid.length} ${t('sum.points').toLowerCase()}</small></span>
          ${nE ? `<span class="ptag">${t('parcel.issues', { n: nE })}</span>` : ''}${ic('chevron', 'pchev')}</div>
        <div class="pbody"><div>${rows || `<p class="hint" style="padding:12px 14px;margin:0;border-top:1px solid var(--line)">${t('parcel.noPoints')}</p>`}
          <div class="pfoot"><button class="btn sm soft" data-addpt="${pc.id}">${ic('plus')}${t('act.addPoint')}</button><button class="btn sm" data-zoom="${pc.id}">${ic('map')}${t('tab.map')}</button><button class="btn sm ghost" data-pmenu="${pc.id}" aria-label="${t('act.more')}" style="flex:0">${ic('more')}</button></div></div></div>
      </div>`;
    });
    h += `</div>`;
    if (p.parcels.length) h += `<button class="addparcel" data-act="newparcel">${ic('plus')}${t('act.newParcel')}</button>`;
    else h += `<div class="empty stagger"><div class="empty-art" style="--i:2">${ic('clipboard')}</div><p style="--i:3">${t('paste.hint')}</p></div>`;
    return h;
  }

  /* ================= Vue : analyse ================= */
  function viewAnalysis(C) {
    const p = C.p;
    if (!C.res.some(r => r.valid.length)) return `<div class="empty stagger"><div class="empty-art">${ic('chart')}</div><p>${t('an.empty')}</p></div>`;
    const nErr = C.issues.filter(a => a.t === 'err').length;
    let h = `<div class="card stagger"><div class="kpis">
      <div class="kpi big" style="--i:0"><small>${t('sum.area')}</small><b data-count="${Math.round(C.total)}" data-ck="an-${p.id}" data-suf=" m²">${nf(C.total)} m²</b><span>${Geo.haACa(C.total)}</span></div>
      <div class="kpi" style="--i:1"><small>${t('sum.parcels')}</small><b>${p.parcels.length}</b></div>
      <div class="kpi" style="--i:2"><small>${t('sum.points')}</small><b>${C.nPts}</b></div></div></div>`;
    h += `<div class="sect">${t('an.checks')}${nErr ? `<span class="badge">${nErr}</span>` : ''}</div><div class="stagger">`;
    if (!C.issues.length) h += `<div class="allgood">${ic('checkCircle')}<div><b>${t('an.allGood')}</b><small>${t('an.allGoodText')}</small></div></div>`;
    C.issues.forEach((a, i) => {
      let acts = '';
      if (a.code === 'mismatch') acts = `<div class="acts"><button class="btn sm primary" data-fix="${a.pid}" data-pc="${a.pc}">${ic('check')}${t('act.applyFix')}</button><button class="btn sm" data-editpt="${a.pid}" data-pc="${a.pc}">${ic('edit')}${t('act.edit')}</button></div>`;
      else if (a.code === 'selfX') acts = `<div class="acts"><button class="btn sm primary" data-reorder="${a.pc}">${ic('sort')}${t('act.reorder')}</button><button class="btn sm" data-zoom="${a.pc}">${ic('map')}${t('act.zoom')}</button></div>`;
      else if (a.pc) acts = `<div class="acts"><button class="btn sm" data-zoom="${a.pc}">${ic('map')}${t('act.zoom')}</button></div>`;
      h += `<div class="alert ${a.t}" style="--i:${i}">${ic(a.t === 'err' ? 'alert' : 'info')}<div>${a.m}${acts}</div></div>`;
    });
    h += `</div>`;
    if (C.rel.length) {
      h += `<div class="sect">${t('an.relations')}</div><div class="card" style="padding:6px 16px">`;
      C.rel.forEach((x, i) => {
        const txt = x.over ? t('al.overlap', { a: esc(x.a.pc.name), b: esc(x.b.pc.name), s: nf(x.ov) }) : x.md < 2 ? t('rel.contig', { a: esc(x.a.pc.name), b: esc(x.b.pc.name) }) : t('rel.sep', { a: esc(x.a.pc.name), b: esc(x.b.pc.name), d: nf(x.md, 1), dir: dirTo(x.g) });
        h += `<div style="display:flex;gap:12px;align-items:center;padding:11px 0;${i ? 'border-top:1px solid var(--line)' : ''}"><span style="display:flex;gap:3px"><span class="pdot" style="--pc:${x.a.pc.color}"></span><span class="pdot" style="--pc:${x.b.pc.color}"></span></span><span style="font-size:13.8px">${txt}</span></div>`;
      });
      h += `</div>`;
    }
    h += `<div class="sect">${t('an.details')}</div>`;
    C.res.forEach(r => {
      const a = r.an; if (!a.ok) return;
      const c = Geo.fromUTM(a.centroid.e, a.centroid.n, C.Z.zone, C.Z.north), unc = Geo.areaSigma(r.valid, p.settings.prec);
      h += `<div class="card" style="--pc:${r.pc.color}"><div class="dethead"><span class="pdot"></span><b>${esc(r.pc.name)}</b><button class="btn sm ghost" data-zoom="${r.pc.id}" aria-label="${t('act.zoom')}">${ic('map')}</button></div>
        <div class="kpis"><div class="kpi big"><small>${t('parcel.area')}</small><b data-count="${Math.round(a.area)}" data-ck="pa-${r.pc.id}" data-suf=" m²">${nf(a.area)} m²</b><span>${Geo.haACa(a.area)}</span></div>
          <div class="kpi"><small>${t('parcel.perim')}</small><b>${nf(a.perimeter, 1)} m</b></div>
          <div class="kpi"><small>${t('an.nsides')}</small><b>${a.n}</b></div>
          <div class="kpi"><small>${t('an.extent')}</small><b>${nf(a.width, 0)} × ${nf(a.height, 0)} m</b></div>
          <div class="kpi"><small>${t('an.diag')}</small><b>${nf(a.diagMax, 1)} m</b></div>
          <div class="kpi"><small>${t('an.uncert')} (± ${nf(p.settings.prec, 1)} m)</small><b>± ${nf(unc)} m²</b></div>
          <div class="kpi"><small>${t('an.compact')}</small><b>${nf(a.compact, 2)}</b></div></div>
        <p class="hint" style="margin:10px 2px 0">${a.compact > .75 ? t('an.shape.compact') : a.compact > .55 ? t('an.shape.regular') : t('an.shape.long')} · ${t('an.angleSum', { s: nf(a.angleSum, 1), t: (a.n - 2) * 180 })}${r.dmsMax != null ? ' · ' + t('an.dmsOk', { m: nf(r.dmsMax, 1) }) : ''}</p>
        <hr class="divider"><div class="card-title" style="font-size:14px;margin-bottom:6px">${ic('pin')}${t('an.centroid')}</div>
        <div class="mono" style="font-size:12.5px;color:var(--text-2)">${Geo.fmtDMS(c.lat, true)} &nbsp; ${Geo.fmtDMS(c.lon, false)}<br>UTM ${C.Z.zone}${C.Z.north ? 'N' : 'S'} · X ${nf(a.centroid.e)} · Y ${nf(a.centroid.n)}</div>
        <hr class="divider"><div class="card-title" style="font-size:14px;margin-bottom:4px">${ic('ruler')}${t('an.sides')}</div>
        <div class="tblwrap"><table class="tbl"><thead><tr><th>${t('an.side')}</th><th class="r">${t('an.length')}</th><th class="r">${t('an.bearing')}</th><th>${t('an.direction')}</th><th class="r">${t('an.angle')}</th></tr></thead><tbody>
        ${a.sides.map(s => `<tr><td><b>${esc(r.valid[s.from].label)}–${esc(r.valid[s.to].label)}</b></td><td class="r">${nf(s.d, 2)} m</td><td class="r">${nf(s.g, 1)}°</td><td>${dirName(s.g)}</td><td class="r">${nf(a.angles[s.from], 1)}°</td></tr>`).join('')}
        </tbody></table></div></div>`;
    });
    return h;
  }

  /* ================= Vue : rapport ================= */
  let lastPdf = null, pdfBusy = false;
  function viewReport(C) {
    const p = C.p, R = p.report, prof = DB.prefs.profile, ok = C.res.some(r => r.an.ok), Z = C.Z;
    const hasProf = prof.name || prof.title || prof.org;
    const sizeTxt = b => (b.size / 1048576).toLocaleString(I18N.locale(), { maximumFractionDigits: 1 }) + (I18N.lang === 'en' ? ' MB' : ' Mo');
    let h = `<div class="card stagger" id="genCard">`;
    if (pdfBusy) h += genProgressHTML();
    else if (lastPdf && lastPdf.pid === p.id) h += `<div class="ready"><div class="bigcheck">${ic('check')}</div><h3>${t('rep.ready')}</h3><p class="hint">${t('rep.readyMeta', { n: lastPdf.pages, s: sizeTxt(lastPdf.blob) })}</p>
        <div class="btnrow" style="margin-top:14px">${navigator.canShare ? `<button class="btn primary" data-act="share">${ic('share')}${t('act.share')}</button>` : ''}<button class="btn ${navigator.canShare ? '' : 'primary'}" data-act="dl">${ic('download')}${t('act.download')}</button><button class="btn" data-act="openpdf">${ic('external')}${t('act.preview')}</button></div>
        <button class="btn ghost sm" data-act="gen" style="margin-top:10px">${ic('file')}${t('rep.regenerate')}</button></div>`;
    else h += `<div class="card-title">${ic('file')}${t('tab.report')} PDF</div>${ok ? '' : `<div class="alert info" style="margin-bottom:12px">${ic('info')}<div>${t('rep.need')}</div></div>`}
        <button class="btn primary lg block" data-act="gen" ${ok ? '' : 'disabled'}>${ic('file')}${t('rep.generate')}</button>`;
    h += `</div>`;
    h += `<div class="card"><div class="card-title">${ic('edit')}${t('rep.info')}</div>
      <label class="field"><span>${t('rep.title')}</span><input data-r="title" value="${esc(R.title)}" placeholder="${t('rep.titlePh')}"></label>
      <label class="field"><span>${t('rep.place')}</span><input data-r="place" value="${esc(R.place)}" placeholder="${t('rep.placePh')}"></label>
      <label class="field"><span>${t('rep.client')}</span><input data-r="client" value="${esc(R.client)}" placeholder="${t('rep.clientPh')}"></label>
      <div class="grid2" style="margin-bottom:12px"><label class="field"><span>${t('rep.date')}</span><input type="date" data-r="date" value="${esc(R.date)}"></label><label class="field"><span>${t('rep.ref')}</span><input data-r="ref" value="${esc(R.ref)}" placeholder="GT-${today().replace(/-/g, '')}"></label></div>
      <label class="field"><span>${t('rep.method')}</span><input data-r="method" value="${esc(R.method)}" placeholder="${t('rep.methodPh')}"></label>
      <label class="field" style="margin-bottom:0"><span>${t('rep.notes')}</span><textarea data-r="notes" rows="3" placeholder="${t('rep.notesPh')}">${esc(R.notes)}</textarea></label></div>`;
    h += `<div class="card"><div class="card-title">${ic('user')}${t('rep.operator')}</div>
      <div class="operator"><div class="avatar" style="${prof.logo ? `background-image:url(${prof.logo});background-color:#fff` : ''}">${prof.logo ? '' : esc((prof.name || '?').trim().charAt(0).toUpperCase())}</div>
      <div style="flex:1;min-width:0">${hasProf ? `<b>${esc(prof.name)}</b><div class="hint" style="margin:0">${esc([prof.title, prof.org].filter(Boolean).join(' · '))}</div>` : `<div class="hint" style="margin:0">${t('rep.noProfile')}</div>`}</div>
      <button class="btn sm" data-act="settings" aria-label="${t('rep.editProfile')}">${ic('edit')}</button></div>
      <hr class="divider">
      <label class="switch"><span>${t('rep.useLogo')}</span><input type="checkbox" data-ro="useLogo" ${R.useLogo && prof.logo ? 'checked' : ''} ${prof.logo ? '' : 'disabled'}></label>
      <label class="switch"><span>${t('rep.useStamp')}</span><input type="checkbox" data-ro="useStamp" ${R.useStamp && prof.stamp ? 'checked' : ''} ${prof.stamp ? '' : 'disabled'}></label>
      <label class="switch"><span>${t('rep.useSat')}</span><input type="checkbox" data-ro="useSat" ${R.useSat ? 'checked' : ''}></label></div>`;
    h += `<div class="card"><div class="card-title">${ic('download')}${t('rep.exports')}</div><div class="exports">
      <button class="btn" data-exp="kml">${ic('globe')}${t('rep.kml')}</button><button class="btn" data-exp="csv">${ic('table')}${t('rep.csv')}</button>
      <button class="btn" data-exp="geojson">${ic('map')}${t('rep.geojson')}</button><button class="btn" data-exp="json">${ic('save')}${t('rep.json')}</button></div>
      <details class="adv"><summary>${t('rep.advanced')}${ic('chevron')}</summary><div>
        <div class="grid2" style="margin:8px 0 12px"><label class="field"><span>${t('rep.zone')}</span><select data-st="zone"><option value="">${t('rep.zoneAuto', { z: Z.zone + (Z.north ? 'N' : 'S') })}</option>${Array.from({ length: 60 }, (_, i) => `<option value="${i + 1}" ${p.settings.zone === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label>
          <label class="field"><span>${t('rep.hemi')}</span><select data-st="north"><option value="1" ${p.settings.north ? 'selected' : ''}>${t('rep.north')}</option><option value="0" ${p.settings.north ? '' : 'selected'}>${t('rep.south')}</option></select></label></div>
        <label class="field"><span>${t('rep.refCoord')}</span><select data-st="ref"><option value="utm" ${p.settings.ref === 'utm' ? 'selected' : ''}>${t('rep.refUtm')}</option><option value="geo" ${p.settings.ref === 'geo' ? 'selected' : ''}>${t('rep.refGeo')}</option></select></label>
        <div class="grid2"><label class="field"><span>${t('rep.tol')}</span><input type="number" min="1" max="100" step="1" data-st="tol" value="${p.settings.tol}"></label><label class="field"><span>${t('rep.prec')}</span><input type="number" min="0.01" max="50" step="0.5" data-st="prec" value="${p.settings.prec}"></label></div>
        <p class="hint">${t('rep.advHint')}</p></div></details></div>`;
    return h;
  }
  function genProgressHTML(msg = t('prog.start'), pct = 4) {
    return `<div style="padding:8px 2px"><div class="card-title">${ic('file', 'spin')}<span id="genMsg">${esc(msg)}</span></div><div class="progress"><i id="genBar" style="width:${pct}%"></i></div></div>`;
  }

  /* ================= Vue : paramètres ================= */
  let installEvt = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });
  function imgPick(key, label) {
    const v = DB.prefs.profile[key];
    return `<div class="field"><span>${label}</span><div class="imgpick"><div class="prev ${v ? 'has' : ''}" style="${v ? `background-image:url(${v});background-color:#fff` : ''}">${ic('image')}</div>
      <div class="acts"><button class="btn sm" data-img="${key}">${ic('upload')}${t('set.choose')}</button>${v ? `<button class="btn sm ghost danger" data-imgrm="${key}">${ic('trash')}${t('set.remove')}</button>` : ''}</div></div></div>`;
  }
  function viewSettings() {
    const pr = DB.prefs, pf = pr.profile;
    return `<div class="stagger">
      <div class="card" style="--i:0"><div class="card-title">${ic('globe')}${t('set.language')}</div>${segHTML('lang', [{ v: 'auto', l: t('set.auto') }, { v: 'fr', l: 'Français' }, { v: 'en', l: 'English' }], pr.lang)}
        <div class="card-title" style="margin-top:6px">${ic('sun')}${t('set.theme')}</div>${segHTML('theme', [{ v: 'auto', l: t('set.auto'), i: 'auto' }, { v: 'light', l: t('set.light'), i: 'sun' }, { v: 'dark', l: t('set.dark'), i: 'moon' }], pr.theme)}</div>
      <div class="card" style="--i:1"><div class="card-title">${ic('user')}${t('set.profile')}</div><p class="hint" style="margin:-6px 0 14px">${t('set.profileHint')}</p>
        <label class="field"><span>${t('set.name')}</span><input data-pf="name" value="${esc(pf.name)}" autocomplete="name"></label>
        <div class="grid2" style="margin-bottom:12px"><label class="field"><span>${t('set.jobTitle')}</span><input data-pf="title" value="${esc(pf.title)}" placeholder="${t('set.jobPh')}"></label><label class="field"><span>${t('set.org')}</span><input data-pf="org" value="${esc(pf.org)}"></label></div>
        <div class="grid2" style="margin-bottom:12px"><label class="field"><span>${t('set.phone')}</span><input data-pf="phone" value="${esc(pf.phone)}" inputmode="tel" autocomplete="tel"></label><label class="field"><span>${t('set.email')}</span><input data-pf="email" value="${esc(pf.email)}" inputmode="email" autocomplete="email"></label></div>
        ${imgPick('logo', t('set.logo'))}${imgPick('stamp', t('set.stamp'))}</div>
      ${installEvt ? `<div class="card" style="--i:2"><div class="card-title">${ic('smartphone')}${t('set.install')}</div><p class="hint" style="margin:-6px 0 12px">${t('set.installHint')}</p><button class="btn primary block" data-act="install">${ic('download')}${t('set.install')}</button></div>` : ''}
      <div class="card" style="--i:3"><div class="card-title">${ic('database')}${t('set.data')}</div><p class="hint" style="margin:-6px 0 12px">${t('set.dataHint')}</p>
        <div class="menu-list"><button data-act="backup">${ic('save')}${t('set.backup')}</button><button data-act="restore">${ic('upload')}${t('set.restore')}</button><button data-act="wipe" class="danger">${ic('trash')}${t('set.wipe')}</button></div></div>
      <div class="card" style="--i:4"><div class="card-title">${ic('info')}${t('set.about')}</div><p class="hint" style="margin:0">${t('set.aboutText')}<br>Version ${VERSION}</p></div></div>`;
  }

  /* ================= Liaisons d'événements ================= */
  function bindView(C) {
    const v = $('#views'), p = C && C.p;
    bindSegs(v, {
      lang: val => { DB.prefs.lang = val; save(); applyLang(); render({ quiet: true }); MapCtl.relabel(); },
      theme: val => { DB.prefs.theme = val; save(); applyTheme(); }
    });
    const hs = $('#homeSearch', v);
    if (hs) hs.oninput = debounce(() => { homeQuery = hs.value; const pos = hs.selectionStart; render({ quiet: true }); const n = $('#homeSearch'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }, 200);
    $$('[data-r]', v).forEach(el => el.addEventListener('input', debounce(() => { p.report[el.dataset.r] = el.value; touch(p); save(); }, 250)));
    $$('[data-ro]', v).forEach(el => el.addEventListener('change', () => { p.report[el.dataset.ro] = el.checked; save(); }));
    $$('[data-st]', v).forEach(el => el.addEventListener('change', () => {
      const k = el.dataset.st, s = p.settings;
      if (k === 'zone') s.zone = el.value ? +el.value : null; else if (k === 'north') s.north = el.value === '1'; else if (k === 'ref') s.ref = el.value;
      else if (k === 'tol') s.tol = Math.max(1, +el.value || 5); else if (k === 'prec') s.prec = Math.max(0.01, +el.value || 3);
      touch(p); save(); render({ quiet: true });
    }));
    $$('[data-pf]', v).forEach(el => el.addEventListener('input', debounce(() => { DB.prefs.profile[el.dataset.pf] = el.value.trim(); save(); }, 250)));
  }
  $('#views').addEventListener('click', async e => {
    const el = e.target.closest('[data-act],[data-open],[data-toggle],[data-pt],[data-addpt],[data-zoom],[data-pmenu],[data-fix],[data-editpt],[data-reorder],[data-exp],[data-img],[data-imgrm]');
    if (!el) return;
    const p = route.id && getProject(route.id), d = el.dataset;
    if (d.open) return go(`#/p/${d.open}/points`);
    if (d.toggle) { const pc = d.toggle, card = el.closest('.parcel'); const open = !card.classList.contains('open'); card.classList.toggle('open', open); p.ui.open[pc] = open; p.ui.active = pc; $$('.parcel').forEach(x => x.classList.toggle('active', x === card)); save(); MapCtl.highlight(pc); return; }
    if (d.pt) return openPointSheet(p, d.pc, d.pt);
    if (d.addpt) return openPointSheet(p, d.addpt, null);
    if (d.zoom) return zoomTo(p, d.zoom);
    if (d.pmenu) return parcelMenu(p, d.pmenu);
    if (d.fix) return applyFix(p, d.pc, d.fix);
    if (d.editpt) return openPointSheet(p, d.pc, d.editpt);
    if (d.reorder) return reorderParcel(p, d.reorder);
    if (d.exp) return doExport(p, d.exp);
    if (d.img) return pickImage(d.img);
    if (d.imgrm) { DB.prefs.profile[d.imgrm] = ''; save(); render({ quiet: true }); return; }
    const a = d.act;
    if (a === 'new') return createProject();
    if (a === 'example') return loadExample();
    if (a === 'paste') return openPasteSheet(p);
    if (a === 'addpt') return openPointSheet(p, p.ui.active || (p.parcels[0] && p.parcels[0].id), null);
    if (a === 'newparcel') { const n = await promptSheet(t('parcel.renamePrompt'), t('parcel.default', { n: p.parcels.length + 1 })); if (n) { const pc = addParcel(p, n); p.ui.open[pc.id] = true; touch(p); save(); render({ quiet: true }); } return; }
    if (a === 'tab-analysis') return location.replace(`#/p/${p.id}/analysis`);
    if (a === 'settings') return go('#/settings');
    if (a === 'gen') return generatePDF(p);
    if (a === 'share') return sharePdf();
    if (a === 'dl') return download(lastPdf.name, lastPdf.blob);
    if (a === 'openpdf') return window.open(lastPdf.url, '_blank');
    if (a === 'install' && installEvt) { installEvt.prompt(); installEvt = null; return; }
    if (a === 'backup') return download(`GeoTerrain_${today()}.json`, JSON.stringify({ app: 'geoterrain', v: 2, projects: DB.projects, profile: DB.prefs.profile }, null, 1), 'application/json');
    if (a === 'restore') return openFile();
    if (a === 'wipe') { if (await confirmSheet(t('set.wipeConfirm'), t('set.wipe'), true)) { const lang = DB.prefs.lang, theme = DB.prefs.theme; DB = freshDB(); DB.migratedV1 = true; DB.prefs.lang = lang; DB.prefs.theme = theme; save(true); go('#/'); } }
  });

  /* ================= Actions ================= */
  function addParcel(p, name) {
    const pc = { id: uid(), name: name || t('parcel.default', { n: p.parcels.length + 1 }), color: COLORS[p.parcels.length % COLORS.length], points: [] };
    p.parcels.push(pc); p.ui.active = pc.id; return pc;
  }
  function createProject() {
    const p = newProject(); DB.projects.unshift(p); save();
    go(`#/p/${p.id}/points`); setTimeout(() => openPasteSheet(p), 380);
  }
  function importParsed(p, r, replace) {
    if (replace) { p.parcels = []; p.ui.open = {}; }
    if (r.zone) { p.settings.zone = r.zone.zone; p.settings.north = r.zone.north; }
    let n = 0;
    for (const x of r.parcels) { const pc = addParcel(p, x.name); pc.points = x.points.map(q => ({ id: uid(), label: q.label, lat: q.lat, lon: q.lon, utm: q.utm })); n += pc.points.length; }
    if (!p.named && p.parcels.length) p.name = p.parcels.map(x => x.name).join(' · ').slice(0, 48);
    touch(p); return n;
  }
  function openPasteSheet(p) {
    const has = p.parcels.length > 0;
    let mode = 'add', parsed = null;
    openSheet({ title: t('paste.title'), body: `<p class="hint" style="margin:0 0 12px">${t('paste.hint')}</p>
      <div style="position:relative"><textarea class="input code" id="pasteTxt" placeholder="${esc(t('paste.placeholder'))}" spellcheck="false" autocapitalize="off" autocomplete="off"></textarea>
      <button class="btn sm soft" id="clipBtn" style="position:absolute;right:10px;bottom:12px">${ic('clipboard')}${t('paste.fromClipboard')}</button></div>
      <div class="detected" id="pasteDet">${ic('search')}<span>${t('paste.nothing')}</span></div><div class="chips" id="pasteChips"></div>
      ${has ? `<div style="margin-top:14px">${segHTML('pmode', [{ v: 'add', l: t('paste.mode.add') }, { v: 'replace', l: t('paste.mode.replace') }], 'add')}</div>` : ''}`,
      foot: `<button class="btn" data-no>${t('act.cancel')}</button><button class="btn primary" id="pasteGo" disabled>${ic('check')}${t('act.import')}</button>`,
      onMount: (el, api) => {
        const ta = $('#pasteTxt', el), det = $('#pasteDet', el), chips = $('#pasteChips', el), goBtn = $('#pasteGo', el);
        const update = () => {
          parsed = Parser.parse(ta.value);
          const b = parsed.parcels.reduce((s, x) => s + x.points.length, 0);
          det.classList.toggle('ok', b > 0);
          det.innerHTML = b ? `${ic('checkCircle')}<span>${t('paste.detected', { p: parsed.parcels.length, b })}${parsed.warnings.length ? ` · <span style="color:var(--warn)">${t('paste.unrecognized', { n: parsed.warnings.length })}</span>` : ''}</span>` : `${ic('search')}<span>${t('paste.nothing')}</span>`;
          const off = mode === 'add' ? p.parcels.length : 0;
          chips.innerHTML = parsed.parcels.map((x, i) => `<span class="chip" style="animation-delay:${i * 50}ms"><i style="background:${COLORS[(off + i) % COLORS.length]}"></i>${esc(x.name)} · ${x.points.length}</span>`).join('');
          goBtn.disabled = !b; goBtn.innerHTML = `${ic('check')}${b ? t('paste.importN', { b }) : t('act.import')}`;
        };
        bindSegs(el, { pmode: v => { mode = v; update(); } });
        ta.addEventListener('input', debounce(update, 180));
        $('#clipBtn', el).onclick = async () => {
          try { const txt = await navigator.clipboard.readText(); if (txt) { ta.value = txt; update(); } else throw 0; } catch (err) { toast(t('paste.clipDenied'), { icon: 'info' }); ta.focus(); }
        };
        el.querySelector('[data-no]').onclick = () => api.close();
        goBtn.onclick = () => {
          if (!parsed) return;
          snapshot(p); const b = importParsed(p, parsed, mode === 'replace'); save(); api.close();
          toast(t('paste.done', { p: parsed.parcels.length, b }), { action: undoAction() });
          if (isMobile()) location.replace(`#/p/${p.id}/map`); else render({ quiet: true });
          setTimeout(() => MapCtl.fit(true), 150);
        };
        if (!isMobile()) setTimeout(() => ta.focus(), 200);
      } });
  }
  function readNum(v) { v = String(v ?? '').trim().replace(',', '.'); return v === '' ? null : +v; }
  function openPointSheet(p, pcId, ptId) {
    if (!p.parcels.length) addParcel(p);
    let pc = p.parcels.find(x => x.id === pcId) || p.parcels[0];
    const q = ptId ? pc.points.find(x => x.id === ptId) : null;
    const Z = zoneOf(p);
    let gmode = 'dms';
    const A = q && q.lat != null ? Geo.dmsParts(q.lat) : null, B = q && q.lon != null ? Geo.dmsParts(q.lon) : null;
    const body = `${q ? '' : `<label class="field"><span>${t('point.parcel')}</span><select id="ptPc">${p.parcels.map(x => `<option value="${x.id}" ${x.id === pc.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>`}
      <label class="field"><span>${t('point.label')}</span><input id="ptLabel" value="${esc(q ? q.label : '')}" placeholder="${t('point.auto')} (${Parser.nextLabel(pc.points.length)})" maxlength="12"></label>
      <button class="btn soft block" id="ptGps" style="margin:4px 0 16px">${ic('navigation')}${t('point.gps')}</button>
      <div class="field" style="margin-bottom:6px"><span>${t('point.geo')} <em>· ${t('point.optional')}</em></span></div>
      ${segHTML('gmode', [{ v: 'dms', l: t('point.dms') }, { v: 'dec', l: t('point.dec') }], 'dms')}
      <div data-g="dms"><div class="dmsl">${t('point.lat')}</div><div class="dms"><select class="input" id="dLatH"><option ${A && A.sign < 0 ? '' : 'selected'}>N</option><option ${A && A.sign < 0 ? 'selected' : ''}>S</option></select><input class="input" id="dLatD" inputmode="numeric" placeholder="°" value="${A ? A.d : ''}"><input class="input" id="dLatM" inputmode="numeric" placeholder="'" value="${A ? A.m : ''}"><input class="input" id="dLatS" inputmode="decimal" placeholder='"' value="${A ? A.s : ''}"></div>
        <div class="dmsl">${t('point.lon')}</div><div class="dms"><select class="input" id="dLonH"><option ${B && B.sign < 0 ? '' : 'selected'}>E</option><option ${B && B.sign < 0 ? 'selected' : ''}>W</option></select><input class="input" id="dLonD" inputmode="numeric" placeholder="°" value="${B ? B.d : ''}"><input class="input" id="dLonM" inputmode="numeric" placeholder="'" value="${B ? B.m : ''}"><input class="input" id="dLonS" inputmode="decimal" placeholder='"' value="${B ? B.s : ''}"></div></div>
      <div data-g="dec" hidden><div class="grid2"><label class="field"><span>${t('point.lat')}</span><input id="cLat" inputmode="decimal" placeholder="13.500000" value="${q && q.lat != null ? +q.lat.toFixed(7) : ''}"></label><label class="field"><span>${t('point.lon')}</span><input id="cLon" inputmode="decimal" placeholder="7.119139" value="${q && q.lon != null ? +q.lon.toFixed(7) : ''}"></label></div></div>
      <div class="field" style="margin:16px 0 6px"><span>${t('point.utm')} ${Z.zone}${Z.north ? 'N' : 'S'} <em>· ${t('point.optional')}</em></span></div>
      <div class="grid2"><label class="field"><span>${t('point.x')}</span><input id="uE" inputmode="decimal" placeholder="296420" value="${q && q.utm ? q.utm.e : ''}"></label><label class="field"><span>${t('point.y')}</span><input id="uN" inputmode="decimal" placeholder="1493210" value="${q && q.utm ? q.utm.n : ''}"></label></div>
      <div class="detected" id="ptPrev" style="margin-top:12px">${ic('pin')}<span>—</span></div>`;
    openSheet({ title: q ? t('point.edit', { l: esc(q.label) }) : t('point.new'), body,
      foot: `${q ? `<button class="btn danger" data-del style="flex:0" aria-label="${t('act.delete')}">${ic('trash')}</button>` : ''}<button class="btn" data-no>${t('act.cancel')}</button><button class="btn primary" data-ok>${ic('check')}${t('act.save')}</button>`,
      onMount: (el, api) => {
        const g = id => $('#' + id, el);
        const readGeo = () => {
          if (gmode === 'dec') { const la = readNum(g('cLat').value), lo = readNum(g('cLon').value); if (la == null && lo == null) return null; if (la == null || lo == null || isNaN(la) || isNaN(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) return 'bad'; return { lat: la, lon: lo }; }
          const D = (h, d, m, s) => { const dd = readNum(g(d).value); if (dd == null) return null; const x = Math.abs(dd) + (readNum(g(m).value) || 0) / 60 + (readNum(g(s).value) || 0) / 3600; return (g(h).value === 'S' || g(h).value === 'W') ? -x : x; };
          const la = D('dLatH', 'dLatD', 'dLatM', 'dLatS'), lo = D('dLonH', 'dLonD', 'dLonM', 'dLonS');
          if (la == null && lo == null) return null; if (la == null || lo == null || isNaN(la) || isNaN(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) return 'bad'; return { lat: la, lon: lo };
        };
        const readUtm = () => { const e = readNum(g('uE').value), n = readNum(g('uN').value); if (e == null && n == null) return null; if (e == null || n == null || isNaN(e) || isNaN(n) || e < 100000 || e > 900000 || n < 0 || n > 10000000) return 'bad'; return { e, n }; };
        const prev = () => {
          const G = readGeo(), U = readUtm(), box = g('ptPrev');
          let s = '—';
          if (G && G !== 'bad') { const u = Geo.toUTM(G.lat, G.lon, Z.zone, Z.north); s = `UTM ${nf(u.e)} / ${nf(u.n)}`; if (U && U !== 'bad') { const gap = Math.hypot(U.e - u.e, U.n - u.n); s += ` · ${gap > p.settings.tol ? '⚠' : '✓'} ${nf(gap, 1)} m`; } }
          else if (U && U !== 'bad') { const gg = Geo.fromUTM(U.e, U.n, Z.zone, Z.north); s = `${Geo.fmtDMS(gg.lat, true)}  ${Geo.fmtDMS(gg.lon, false)}`; }
          box.querySelector('span').textContent = s; box.classList.toggle('ok', s !== '—');
        };
        bindSegs(el, { gmode: val => { gmode = val; $$('[data-g]', el).forEach(x => x.hidden = x.dataset.g !== val); prev(); } });
        if (g('ptPc')) g('ptPc').onchange = e => { pc = p.parcels.find(x => x.id === e.target.value); g('ptLabel').placeholder = `${t('point.auto')} (${Parser.nextLabel(pc.points.length)})`; };
        $$('input,select', el).forEach(x => x.addEventListener('input', prev)); prev();
        g('ptGps').onclick = () => {
          if (!navigator.geolocation) return toast(t('point.gpsErr'), { type: 'err' });
          const b = g('ptGps'); b.disabled = true; b.innerHTML = `${ic('locate', 'spin')}${t('point.gpsWait')}`;
          navigator.geolocation.getCurrentPosition(pos => {
            b.disabled = false; b.innerHTML = `${ic('navigation')}${t('point.gps')}`;
            $('[data-seg="gmode"] [data-v="dec"]', el).click();
            g('cLat').value = pos.coords.latitude.toFixed(7); g('cLon').value = pos.coords.longitude.toFixed(7);
            const u = Geo.toUTM(pos.coords.latitude, pos.coords.longitude, Z.zone, Z.north); g('uE').value = Math.round(u.e); g('uN').value = Math.round(u.n);
            prev(); toast(t('point.gpsOk', { a: Math.round(pos.coords.accuracy) }), { icon: 'navigation' });
          }, () => { b.disabled = false; b.innerHTML = `${ic('navigation')}${t('point.gps')}`; toast(t('point.gpsErr'), { type: 'err' }); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
        };
        el.querySelector('[data-no]').onclick = () => api.close();
        if (q) el.querySelector('[data-del]').onclick = () => { snapshot(p); pc.points = pc.points.filter(x => x !== q); touch(p); save(); api.close(); render({ quiet: true }); toast(t('point.deleted', { l: q.label }), { action: undoAction() }); };
        el.querySelector('[data-ok]').onclick = () => {
          const G = readGeo(), U = readUtm();
          if (G === 'bad' || U === 'bad' || (!G && !U)) { toast(t('point.invalid'), { type: 'err' }); return; }
          snapshot(p);
          const label = g('ptLabel').value.trim() || (q ? q.label : Parser.nextLabel(pc.points.length));
          const data = { label, lat: G ? G.lat : null, lon: G ? G.lon : null, utm: U || null };
          if (q) Object.assign(q, data); else pc.points.push({ id: uid(), ...data });
          p.ui.active = pc.id; p.ui.open[pc.id] = true; touch(p); save(); api.close(); render({ quiet: true });
          toast(q ? t('point.saved', { l: label }) : t('point.added', { l: label }));
        };
      } });
  }
  function parcelMenu(p, pcId) {
    const pc = p.parcels.find(x => x.id === pcId);
    openSheet({ title: esc(pc.name), body: `<div class="field"><span>${t('act.color')}</span><div class="colors">${COLORS.map(c => `<button style="--c:${c}" data-c="${c}" class="${c === pc.color ? 'on' : ''}" aria-label="${c}"></button>`).join('')}</div></div>
      <div class="menu-list"><button data-m="rename">${ic('edit')}${t('act.rename')}</button><button data-m="zoom">${ic('map')}${t('act.zoom')}</button>
      <button data-m="reorder">${ic('sort')}${t('act.reorder')}</button><button data-m="reverse">${ic('swap')}${t('act.reverse')}</button>
      <button data-m="del" class="danger">${ic('trash')}${t('act.delete')}</button></div>`,
      onMount: (el, api) => el.addEventListener('click', async e => {
        const c = e.target.closest('[data-c]');
        if (c) { pc.color = c.dataset.c; $$('[data-c]', el).forEach(x => x.classList.toggle('on', x === c)); touch(p); save(); render({ quiet: true }); return; }
        const b = e.target.closest('[data-m]'); if (!b) return; const m = b.dataset.m; api.close();
        if (m === 'rename') { const n = await promptSheet(t('parcel.renamePrompt'), pc.name); if (n) { pc.name = n; touch(p); save(); render({ quiet: true }); } }
        if (m === 'zoom') zoomTo(p, pc.id);
        if (m === 'reorder') reorderParcel(p, pc.id);
        if (m === 'reverse') { snapshot(p); pc.points.reverse(); touch(p); save(); render({ quiet: true }); toast(t('parcel.reversed'), { action: undoAction() }); }
        if (m === 'del') { if (await confirmSheet(t('parcel.confirmDelete', { n: esc(pc.name), b: pc.points.length }), t('act.delete'), true)) { snapshot(p); p.parcels = p.parcels.filter(x => x !== pc); touch(p); save(); render({ quiet: true }); toast(t('parcel.deleted'), { action: undoAction() }); } }
      }) });
  }
  function reorderParcel(p, pcId) {
    const pc = p.parcels.find(x => x.id === pcId), Z = zoneOf(p);
    const R = pc.points.map(q => ({ q, r: resolvePoint(q, Z, p.settings) })).filter(x => x.r.valid);
    if (R.length < 3) return;
    const ce = R.reduce((s, x) => s + x.r.e, 0) / R.length, cn = R.reduce((s, x) => s + x.r.n, 0) / R.length;
    const first = R[0].q;
    R.sort((a, b) => Math.atan2(b.r.n - cn, b.r.e - ce) - Math.atan2(a.r.n - cn, a.r.e - ce));
    const k = R.findIndex(x => x.q === first), ordered = R.slice(k).concat(R.slice(0, k)).map(x => x.q);
    snapshot(p); pc.points = ordered.concat(pc.points.filter(q => !ordered.includes(q))); touch(p); save(); render({ quiet: true });
    toast(t('parcel.reordered'), { action: undoAction() });
  }
  function applyFix(p, pcId, ptId) {
    const pc = p.parcels.find(x => x.id === pcId), q = pc && pc.points.find(x => x.id === ptId); if (!q || !q.utm) return;
    const Z = zoneOf(p), g = Geo.fromUTM(q.utm.e, q.utm.n, Z.zone, Z.north);
    snapshot(p); q.lat = +g.lat.toFixed(7); q.lon = +g.lon.toFixed(7); touch(p); save(); render({ quiet: true });
    toast(t('point.fixed', { l: q.label }), { action: undoAction() });
  }
  function zoomTo(p, pcId) {
    p.ui.active = pcId; save();
    if (isMobile()) { location.replace(`#/p/${p.id}/map`); setTimeout(() => MapCtl.zoomParcel(pcId), 350); }
    else { render({ quiet: true }); MapCtl.zoomParcel(pcId); }
  }
  async function sharePdf() {
    const file = new File([lastPdf.blob], lastPdf.name, { type: 'application/pdf' });
    try { if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: lastPdf.name }); else download(lastPdf.name, lastPdf.blob); }
    catch (e) { if (e.name !== 'AbortError') download(lastPdf.name, lastPdf.blob); }
  }
  async function generatePDF(p) {
    if (pdfBusy) return;
    if (!window.jspdf || !window.PDFReport) { toast(t('prog.start'), { icon: 'info' }); return; }
    pdfBusy = true; render({ quiet: true });
    try {
      const C = computeProject(p);
      const out = await PDFReport.build(C, p, DB.prefs.profile, (msg, pct) => { const m = $('#genMsg'), b = $('#genBar'); if (m) m.textContent = msg; if (b) b.style.width = pct + '%'; });
      if (lastPdf && lastPdf.url) URL.revokeObjectURL(lastPdf.url);
      lastPdf = { pid: p.id, blob: out.blob, pages: out.pages, url: URL.createObjectURL(out.blob), name: `${fileBase(p)}_${I18N.lang === 'en' ? 'Survey_report' : 'Rapport_leve'}.pdf` };
    } catch (e) { console.error(e); toast(t('prog.error'), { type: 'err' }); }
    pdfBusy = false; if (route.name === 'project' && route.tab === 'report') render({ quiet: true });
  }
  function doExport(p, kind) {
    const C = computeProject(p), Z = C.Z, zs = `${Z.zone}${Z.north ? 'N' : 'S'}`;
    if (kind === 'json') return download(`${fileBase(p)}.geoterrain.json`, JSON.stringify({ app: 'geoterrain', v: 2, projects: [p] }, null, 1), 'application/json');
    if (!C.res.some(r => r.valid.length)) return;
    if (kind === 'kml') {
      const k = [`<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(p.name)}</name>`];
      C.res.forEach((r, i) => {
        const c = r.pc.color.slice(1), bgr = c.slice(4, 6) + c.slice(2, 4) + c.slice(0, 2);
        k.push(`<Style id="s${i}"><LineStyle><color>ff${bgr}</color><width>3</width></LineStyle><PolyStyle><color>66${bgr}</color></PolyStyle></Style><Folder><name>${esc(r.pc.name)}</name>`);
        if (r.an.ok) k.push(`<Placemark><name>${esc(r.pc.name)}</name><description>${nf(r.an.area)} m² (${Geo.haACa(r.an.area)}) — ${t('parcel.perim')} ${nf(r.an.perimeter, 1)} m</description><styleUrl>#s${i}</styleUrl><Polygon><outerBoundaryIs><LinearRing><coordinates>${[...r.valid, r.valid[0]].map(q => `${q.rlon.toFixed(8)},${q.rlat.toFixed(8)},0`).join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`);
        r.valid.forEach(q => k.push(`<Placemark><name>${esc(q.label)}</name><description>${Geo.fmtDMS(q.rlat, true)} ${Geo.fmtDMS(q.rlon, false)} — UTM ${zs} ${Math.round(q.e)} / ${Math.round(q.n)}</description><Point><coordinates>${q.rlon.toFixed(8)},${q.rlat.toFixed(8)},0</coordinates></Point></Placemark>`));
        k.push('</Folder>');
      });
      k.push('</Document></kml>'); return download(`${fileBase(p)}.kml`, k.join('\n'), 'application/vnd.google-earth.kml+xml');
    }
    if (kind === 'geojson') {
      const f = [];
      C.res.forEach(r => {
        if (r.an.ok) f.push({ type: 'Feature', properties: { name: r.pc.name, area_m2: +r.an.area.toFixed(2), contenance: Geo.haACa(r.an.area), perimeter_m: +r.an.perimeter.toFixed(2) }, geometry: { type: 'Polygon', coordinates: [[...r.valid, r.valid[0]].map(q => [+q.rlon.toFixed(8), +q.rlat.toFixed(8)])] } });
        r.valid.forEach(q => f.push({ type: 'Feature', properties: { plot: r.pc.name, point: q.label, utm_x: Math.round(q.e), utm_y: Math.round(q.n), utm_zone: zs }, geometry: { type: 'Point', coordinates: [+q.rlon.toFixed(8), +q.rlat.toFixed(8)] } }));
      });
      return download(`${fileBase(p)}.geojson`, JSON.stringify({ type: 'FeatureCollection', features: f }, null, 1), 'application/geo+json');
    }
    if (kind === 'csv') {
      const rows = [[t('pdf.parcel'), t('pdf.points'), t('pdf.lat') + ' DMS', t('pdf.lon') + ' DMS', t('pdf.lat'), t('pdf.lon'), `X UTM ${zs}`, 'Y UTM', 'DMS/UTM (m)']];
      C.res.forEach(r => r.valid.forEach(q => rows.push([r.pc.name, q.label, Geo.fmtDMS(q.rlat, true), Geo.fmtDMS(q.rlon, false), q.rlat.toFixed(7), q.rlon.toFixed(7), Math.round(q.e), Math.round(q.n), q.gap != null ? q.gap.toFixed(1) : ''])));
      rows.push([]); rows.push([t('pdf.parcel'), t('pdf.area'), t('pdf.cont'), t('pdf.perim')]);
      C.res.forEach(r => { if (r.an.ok) rows.push([r.pc.name, r.an.area.toFixed(1), Geo.haACa(r.an.area), r.an.perimeter.toFixed(2)]); });
      return download(`${fileBase(p)}.csv`, '﻿' + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
    }
  }
  function openFile() { const fi = $('#fileInput'); fi.accept = '.json,.kml,.geojson,.txt,.csv'; fi.value = ''; fi.click(); }
  $('#fileInput').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return; const txt = await f.text();
    try {
      let added = 0;
      if (/\.json$/i.test(f.name) && !/geojson/i.test(f.name)) {
        const d = JSON.parse(txt);
        if (Array.isArray(d.projects)) { d.projects.forEach(p => { if (p && p.parcels && !getProject(p.id)) { DB.projects.unshift(p); added++; } }); if (d.profile && !DB.prefs.profile.name) DB.prefs.profile = { ...newProfile(), ...d.profile }; }
        else if (d.parcels) { const p = newProject(d.project?.title || f.name.replace(/\.\w+$/, '')); p.parcels = d.parcels.map(pc => ({ id: uid(), name: pc.name, color: pc.color || COLORS[0], points: pc.points.map(q => ({ id: uid(), label: q.label, lat: q.lat, lon: q.lon, utm: q.utm })) })); DB.projects.unshift(p); added++; }
        else throw 0;
      } else {
        let r;
        if (/\.kml$/i.test(f.name)) {
          const doc = new DOMParser().parseFromString(txt, 'application/xml'), parcels = [];
          doc.querySelectorAll('Placemark').forEach(pm => {
            const co = pm.querySelector('Polygon coordinates, LineString coordinates'); if (!co) return;
            let pts = co.textContent.trim().split(/\s+/).map(s => s.split(',').map(Number)).filter(a => a.length >= 2 && !isNaN(a[0]));
            if (pts.length > 1 && pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1]) pts.pop();
            parcels.push({ name: pm.querySelector('name')?.textContent?.trim() || t('parcel.default', { n: parcels.length + 1 }), points: pts.map((a, i) => ({ label: Parser.nextLabel(i), lat: a[1], lon: a[0], utm: null })) });
          });
          r = { parcels, zone: null };
        } else if (/geojson$/i.test(f.name)) {
          const g = JSON.parse(txt), parcels = [];
          (g.features || []).filter(x => x.geometry?.type === 'Polygon').forEach((x, i) => parcels.push({ name: x.properties?.name || x.properties?.nom || t('parcel.default', { n: i + 1 }), points: x.geometry.coordinates[0].slice(0, -1).map((a, k) => ({ label: Parser.nextLabel(k), lat: a[1], lon: a[0], utm: null })) }));
          r = { parcels, zone: null };
        } else r = Parser.parse(txt);
        if (!r.parcels.length) throw 0;
        const p = newProject(); importParsed(p, r, false); DB.projects.unshift(p); added++;
      }
      save(); toast(t('set.imported', { n: added })); go('#/');
    } catch (err) { toast(t('set.badFile'), { type: 'err' }); }
  });
  function pickImage(key) {
    const fi = document.createElement('input'); fi.type = 'file'; fi.accept = 'image/*';
    fi.onchange = () => {
      const f = fi.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        const im = new Image();
        im.onload = () => {
          const max = 600, k = Math.min(1, max / Math.max(im.width, im.height)), cv = document.createElement('canvas');
          cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k); cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
          DB.prefs.profile[key] = cv.toDataURL('image/png'); save(); render({ quiet: true }); toast(t('set.saved'));
        };
        im.onerror = () => toast(t('set.imgTooBig'), { type: 'err' });
        im.src = rd.result;
      };
      rd.readAsDataURL(f);
    };
    fi.click();
  }
  function loadExample() {
    const mk = (name, pts) => name + '\n' + pts.map(([l, e, n]) => { const g = Geo.fromUTM(e, n, 32, true); return `${l}\n${Geo.fmtDMS(g.lat, true).replace('°', '*')}\n${Geo.fmtDMS(g.lon, false).replace('°', '*')}\nUTM\n0${e}/${n}`; }).join('\n');
    const t1 = mk(t('ex.p1'), [['A', 296420, 1493210], ['B', 296512, 1493198], ['C', 296530, 1493120], ['D', 296455, 1493095], ['E', 296410, 1493140]]);
    let t2 = mk(t('ex.p2'), [['A', 296455, 1493095], ['B', 296530, 1493120], ['C', 296548, 1493040], ['D', 296470, 1493028]]);
    t2 = t2.replace(/(C\nN 13\*\d\d')(\d\d)/, (m, a, b) => a + String((+b + 2) % 60).padStart(2, '0'));
    const p = newProject(t('ex.project')); importParsed(p, Parser.parse(t1 + '\n\n' + t2), false);
    p.report.place = 'Maradi, Niger'; p.report.title = t('rep.titlePh');
    DB.projects.unshift(p); save(); go(`#/p/${p.id}/points`);
  }

  /* ================= Carte ================= */
  const MapCtl = (function () {
    const map = L.map('map', { zoomControl: true, attributionControl: true, zoomSnap: 0.25, wheelPxPerZoomLevel: 90 }).setView([13.5, 7.1], 12);
    const esri = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
    const sat = () => L.tileLayer(esri + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 21, maxNativeZoom: 18, attribution: '© Esri, Maxar, Earthstar' });
    const BASES = {
      sat: { k: 'map.sat', make: sat, sw: 'linear-gradient(135deg,#3b5a3a,#7a6a45)' },
      satl: { k: 'map.satLabels', make: () => L.layerGroup([sat(), L.tileLayer(esri + 'Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', { maxZoom: 21, maxNativeZoom: 18, opacity: .85 }), L.tileLayer(esri + 'Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { maxZoom: 21, maxNativeZoom: 18 })]), sw: 'linear-gradient(135deg,#3b5a3a,#7a6a45 60%,#f0c75e)' },
      plan: { k: 'map.plan', make: () => L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 21, maxNativeZoom: 19, attribution: '© OpenStreetMap' }), sw: 'linear-gradient(135deg,#f2efe9,#aad3df 70%,#f7c98b)' },
      topo: { k: 'map.topo', make: () => L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 21, maxNativeZoom: 17, attribution: '© OpenTopoMap, © OpenStreetMap' }), sw: 'linear-gradient(135deg,#cfe3b0,#e8d9a8 60%,#b9a27a)' },
      light: { k: 'map.light', make: () => L.tileLayer(esri + 'Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', { maxZoom: 21, maxNativeZoom: 16, attribution: '© Esri' }), sw: 'linear-gradient(135deg,#f4f4f2,#d9d9d6)' }
    };
    let baseKey = BASES[DB.prefs.base] ? DB.prefs.base : 'sat', baseLayer = BASES[baseKey].make().addTo(map);
    L.control.scale({ metric: true, imperial: false, position: 'bottomright' }).addTo(map);
    const gMain = L.featureGroup().addTo(map), gSides = L.layerGroup(), gGhost = L.layerGroup().addTo(map), gMeasure = L.layerGroup().addTo(map), gLoc = L.layerGroup().addTo(map);
    let cur = null, drawnKey = '', drawnSig = '', mode = null, mPts = [], polyById = {};

    function tools() {
      const inP = !!cur;
      const T = [['layers', 'layers', t('map.layers')], ['fit', 'fit', t('map.fit')], ['locate', 'locate', t('map.locate')], null,
        inP && ['lengths', 'lengths', t('map.lengths'), DB.prefs.lengths], ['measure', 'ruler', t('map.measure'), mode === 'measure'], inP && ['move', 'move', t('map.move'), mode === 'move']];
      $('#maptools').innerHTML = T.map(x => x === null ? '<div class="mgap"></div>' : x ? `<button class="mtool ${x[3] ? 'on' : ''}" data-tool="${x[0]}" aria-label="${x[2]}">${ic(x[1])}<span class="tip">${x[2]}</span></button>` : '').join('');
    }
    $('#maptools').addEventListener('click', e => {
      const b = e.target.closest('[data-tool]'); if (!b) return; const k = b.dataset.tool;
      if (k === 'layers') return toggleLayers();
      if (k === 'fit') return fit(true);
      if (k === 'locate') return locate();
      if (k === 'lengths') { DB.prefs.lengths = !DB.prefs.lengths; save(); applySides(); tools(); return; }
      if (k === 'measure' || k === 'move') setMode(mode === k ? null : k);
    });
    function setMode(m) {
      mode = m; mPts = []; gMeasure.clearLayers();
      const hud = $('#maphud');
      if (m === 'measure') { hud.hidden = false; hud.innerHTML = `${ic('ruler')}<span>${t('map.measureHint')}</span>`; }
      else if (m === 'move') { hud.hidden = false; hud.innerHTML = `${ic('move')}<span>${t('map.moveOn')}</span>`; }
      else hud.hidden = true;
      tools(); draw(false);
    }
    function toggleLayers() {
      const pop = $('#layerpop');
      if (!pop.hidden) { pop.hidden = true; return; }
      pop.innerHTML = `<h4>${t('map.layers')}</h4>` + Object.entries(BASES).map(([k, b]) => `<button data-base="${k}" class="${k === baseKey ? 'on' : ''}"><span class="sw" style="background:${b.sw}"></span><span style="flex:1">${t(b.k)}</span>${k === baseKey ? ic('check') : ''}</button>`).join('');
      pop.hidden = false;
    }
    $('#layerpop').addEventListener('click', e => {
      const b = e.target.closest('[data-base]'); if (!b) return;
      map.removeLayer(baseLayer); baseKey = b.dataset.base; baseLayer = BASES[baseKey].make().addTo(map);
      if (baseLayer.bringToBack) baseLayer.bringToBack();
      DB.prefs.base = baseKey; save(); $('#layerpop').hidden = true;
    });
    map.on('click', () => { $('#layerpop').hidden = true; });

    function sigOf(C) { return C ? JSON.stringify([C.p.parcels, C.p.settings, C.p.ui.active, I18N.lang]) : 'home' + DB.projects.length + DB.projects.map(p => p.updated).join(); }
    function update(C) {
      cur = C; tools();
      const key = C ? C.p.id : 'home', sig = sigOf(C);
      const changed = key !== drawnKey;
      if (changed && mode) { mode = null; mPts = []; gMeasure.clearLayers(); $('#maphud').hidden = true; tools(); }
      if (changed || sig !== drawnSig) draw(changed);
      drawnKey = key; drawnSig = sig;
      if (changed) setTimeout(() => fit(true), 60);
      setTimeout(() => map.invalidateSize(), 40);
    }
    function draw(animate) {
      gMain.clearLayers(); gSides.clearLayers(); gGhost.clearLayers(); polyById = {};
      if (!cur) { drawHome(animate); return; }
      const p = cur.p;
      cur.res.forEach(r => {
        const col = r.pc.color, ll = r.valid.map(q => [q.rlat, q.rlon]); if (!ll.length) return;
        const act = p.ui.active === r.pc.id;
        if (ll.length >= 3) {
          const poly = L.polygon(ll, { color: col, weight: act ? 4 : 3, fillOpacity: act ? .32 : .22, className: animate ? 'poly-anim' : '' }).addTo(gMain);
          polyById[r.pc.id] = poly;
          const c = Geo.fromUTM(r.an.centroid.e, r.an.centroid.n, cur.Z.zone, cur.Z.north);
          L.tooltip({ permanent: true, direction: 'center', className: 't-parcel', interactive: false }).setLatLng([c.lat, c.lon]).setContent(`${esc(r.pc.name)}<br><small>${nf(r.an.area)} m²</small>`).addTo(gMain);
          poly.on('click', ev => {
            L.DomEvent.stopPropagation(ev); if (mode) { map.fire('click', ev); return; }
            p.ui.active = r.pc.id; save();
            L.popup({ maxWidth: 260 }).setLatLng(ev.latlng).setContent(`<b>${esc(r.pc.name)}</b><br>${nf(r.an.area)} m² · ${Geo.haACa(r.an.area)}<br>${t('parcel.perim')} : ${nf(r.an.perimeter, 1)} m<br>${r.valid.length} ${t('sum.points').toLowerCase()}`).openOn(map);
            highlight(r.pc.id);
          });
          r.an.sides.forEach(s => { const a = r.valid[s.from], b = r.valid[s.to]; L.tooltip({ permanent: true, direction: 'center', className: 't-side' }).setLatLng([(a.rlat + b.rlat) / 2, (a.rlon + b.rlon) / 2]).setContent(nf(s.d, 1) + ' m').addTo(gSides); });
        } else if (ll.length === 2) L.polyline(ll, { color: col, weight: 3, dashArray: '6 6' }).addTo(gMain);
        r.valid.forEach(q => {
          let m;
          if (mode === 'move') {
            m = L.marker([q.rlat, q.rlon], { draggable: true, icon: L.divIcon({ className: '', html: `<div class="drag-pt" style="background:${q.mismatch ? '#ff3b30' : col}"></div>`, iconSize: [22, 22], iconAnchor: [11, 11] }) }).addTo(gMain);
            m.on('dragend', () => {
              const ll2 = m.getLatLng(), u = Geo.toUTM(ll2.lat, ll2.lng, cur.Z.zone, cur.Z.north), orig = r.pc.points.find(x => x.id === q.id);
              snapshot(p); orig.lat = +ll2.lat.toFixed(7); orig.lon = +ll2.lng.toFixed(7); orig.utm = orig.utm ? { e: Math.round(u.e), n: Math.round(u.n) } : null;
              touch(p); save(); render({ quiet: true }); toast(t('map.moved', { l: q.label }), { action: undoAction() });
            });
          } else {
            m = L.circleMarker([q.rlat, q.rlon], { radius: 5.5, color: '#fff', weight: 2, fillColor: q.mismatch ? '#ff3b30' : col, fillOpacity: 1, className: animate ? 'pt-anim' : '' }).addTo(gMain);
            m.on('click', ev => {
              L.DomEvent.stopPropagation(ev); if (mode) { map.fire('click', ev); return; }
              const div = document.createElement('div');
              div.innerHTML = `<b>${esc(r.pc.name)} · ${esc(q.label)}</b><br><span class="mono">${Geo.fmtDMS(q.rlat, true)}<br>${Geo.fmtDMS(q.rlon, false)}<br>UTM ${nf(q.e)} / ${nf(q.n)}</span>${q.mismatch ? `<br><span style="color:var(--danger);font-weight:700">⚠ DMS/UTM ${nf(q.gap)} m</span>` : ''}<div style="margin-top:8px"><button class="btn sm soft">${ic('edit')}${t('act.edit')}</button></div>`;
              div.querySelector('button').onclick = () => { map.closePopup(); openPointSheet(p, r.pc.id, q.id); };
              L.popup({ maxWidth: 260 }).setLatLng([q.rlat, q.rlon]).setContent(div).openOn(map);
            });
          }
          m.bindTooltip(esc(q.label), { permanent: true, direction: 'top', offset: [0, mode === 'move' ? -10 : -6], className: 't-pt' });
          if (q.mismatch) {
            L.circleMarker([q.lat, q.lon], { radius: 4.5, color: '#ff3b30', weight: 2, fillOpacity: 0, dashArray: '2 2' }).addTo(gGhost).bindTooltip(`${esc(q.label)} (DMS)`, { direction: 'bottom' });
            L.polyline([[q.rlat, q.rlon], [q.lat, q.lon]], { color: '#ff3b30', weight: 1.6, dashArray: '4 4' }).addTo(gGhost);
          }
        });
      });
      applySides();
    }
    function drawHome(animate) {
      DB.projects.forEach(p => {
        computeProject(p).res.forEach(r => {
          if (r.valid.length < 3) return;
          const poly = L.polygon(r.valid.map(q => [q.rlat, q.rlon]), { color: r.pc.color, weight: 2.5, fillOpacity: .25, className: animate ? 'poly-anim' : '' }).addTo(gMain);
          poly.on('click', () => go(`#/p/${p.id}/points`));
          poly.bindTooltip(`${esc(p.name)}<br><small>${esc(r.pc.name)}</small>`, { className: 't-parcel', direction: 'top', sticky: true });
        });
      });
      applySides();
    }
    function applySides() { if (cur && DB.prefs.lengths) gSides.addTo(map); else map.removeLayer(gSides); }
    function fit(animate) {
      map.invalidateSize();
      const b = gMain.getBounds();
      if (b.isValid()) { if (animate) map.flyToBounds(b.pad(.22), { maxZoom: 19, duration: 1.1, easeLinearity: .2 }); else map.fitBounds(b.pad(.22), { maxZoom: 19 }); }
    }
    function zoomParcel(id) {
      const poly = polyById[id]; map.invalidateSize();
      if (poly) map.flyToBounds(poly.getBounds().pad(.3), { maxZoom: 20, duration: 1 }); else fit(true);
      highlight(id);
    }
    function highlight(id) { Object.entries(polyById).forEach(([k, pl]) => pl.setStyle({ weight: k === id ? 4.5 : 3, fillOpacity: k === id ? .34 : .2 })); }
    function locate() { toast(t('map.searching'), { icon: 'locate' }); map.locate({ setView: false, enableHighAccuracy: true, timeout: 20000 }); }
    map.on('locationfound', e => {
      gLoc.clearLayers();
      L.circle(e.latlng, { radius: e.accuracy, color: '#2f86ff', weight: 1, fillOpacity: .12 }).addTo(gLoc);
      const m = L.marker(e.latlng, { icon: L.divIcon({ className: '', html: '<div class="gps-dot"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }) }).addTo(gLoc);
      const Z = cur ? cur.Z : { zone: Geo.zoneFromLon(e.latlng.lng), north: e.latlng.lat >= 0 };
      const u = Geo.toUTM(e.latlng.lat, e.latlng.lng, Z.zone, Z.north), div = document.createElement('div');
      div.innerHTML = `<b>${t('map.myPos')}</b> <span class="muted">(${t('map.accuracy', { a: Math.round(e.accuracy) })})</span><br><span class="mono">${Geo.fmtDMS(e.latlng.lat, true)}<br>${Geo.fmtDMS(e.latlng.lng, false)}<br>UTM ${nf(u.e)} / ${nf(u.n)}</span>` + (cur ? `<div style="margin-top:8px"><button class="btn sm primary">${ic('pinPlus')}${t('map.addHere')}</button></div>` : '');
      if (cur) div.querySelector('button').onclick = () => {
        const p = cur.p; if (!p.parcels.length) addParcel(p);
        const pc = p.parcels.find(x => x.id === p.ui.active) || p.parcels[p.parcels.length - 1];
        snapshot(p); const label = Parser.nextLabel(pc.points.length);
        pc.points.push({ id: uid(), label, lat: +e.latlng.lat.toFixed(7), lon: +e.latlng.lng.toFixed(7), utm: { e: Math.round(u.e), n: Math.round(u.n) } });
        touch(p); save(); map.closePopup(); render({ quiet: true }); toast(t('point.added', { l: label }), { action: undoAction() });
      };
      m.bindPopup(div).openPopup();
      map.flyTo(e.latlng, Math.max(map.getZoom(), 17), { duration: 1 });
    });
    map.on('locationerror', () => toast(t('point.gpsErr'), { type: 'err' }));
    map.on('mousemove', e => {
      const Z = cur ? cur.Z : { zone: Geo.zoneFromLon(e.latlng.lng), north: e.latlng.lat >= 0 }, u = Geo.toUTM(e.latlng.lat, e.latlng.lng, Z.zone, Z.north);
      $('#coordchip').textContent = `${Geo.fmtDMS(e.latlng.lat, true)}  ${Geo.fmtDMS(e.latlng.lng, false)}\nUTM ${Z.zone}${Z.north ? 'N' : 'S'}  X ${Math.round(u.e)}  Y ${Math.round(u.n)}`;
    });
    map.on('mouseout', () => { $('#coordchip').textContent = ''; });
    map.on('click', e => {
      if (mode !== 'measure') return;
      mPts.push(e.latlng); gMeasure.clearLayers();
      L.polyline(mPts, { color: '#ffd23f', weight: 3.5 }).addTo(gMeasure);
      if (mPts.length >= 3) L.polygon(mPts, { color: '#ffd23f', weight: 0, fillOpacity: .15 }).addTo(gMeasure);
      mPts.forEach(pp => L.circleMarker(pp, { radius: 5, color: '#fff', weight: 2, fillColor: '#ffd23f', fillOpacity: 1 }).addTo(gMeasure));
      const Z = cur ? cur.Z : { zone: Geo.zoneFromLon(e.latlng.lng), north: true }, U = mPts.map(pp => Geo.toUTM(pp.lat, pp.lng, Z.zone, Z.north));
      let d = 0; for (let i = 1; i < U.length; i++) d += Geo.dist(U[i - 1], U[i]);
      $('#maphud').innerHTML = `${ic('ruler')}<span>${t('map.distance')} <b>${nf(d, 1)} m</b>${U.length >= 3 ? ` · ${t('map.surface')} <b>${nf(Math.abs(Geo.signedArea(U)))} m²</b>` : ''}</span><button class="iconbtn" style="width:30px;height:30px" data-clear>${ic('x')}</button>`;
      $('#maphud [data-clear]').onclick = ev => { ev.stopPropagation(); setMode(null); };
    });
    function zoomCls() { const z = map.getZoom(), el = map.getContainer(); el.classList.toggle('z-noside', z < 18); el.classList.toggle('z-nopt', z < 17.25); el.classList.toggle('z-nopar', z < 13.5); }
    map.on('zoomend', zoomCls); zoomCls();
    new ResizeObserver(() => map.invalidateSize()).observe($('#mapzone'));
    function relabel() { drawnSig = ''; tools(); }
    return { update, fit, zoomParcel, highlight, relabel, map };
  })();

  /* ================= Démarrage ================= */
  applyLang(); applyTheme();
  if (!location.hash) history.replaceState(null, '', '#/');
  render();
  const mq = matchMedia('(prefers-color-scheme: dark)'); if (mq.addEventListener) mq.addEventListener('change', applyTheme);
  window.addEventListener('offline', () => toast(t('net.offline'), { icon: 'info' }));
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').then(reg => {
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        if (nw) nw.addEventListener('statechange', () => { if (nw.state === 'installed' && navigator.serviceWorker.controller) toast(t('upd.ready'), { icon: 'sparkles', duration: 15000, action: { label: t('upd.reload'), fn: () => { navigator.serviceWorker.addEventListener('controllerchange', () => location.reload()); nw.postMessage('skip'); setTimeout(() => location.reload(), 1500); } } }); });
      });
    }).catch(() => { });
  }
  window.GT = { get DB() { return DB; }, computeProject, render, MapCtl };
})();
