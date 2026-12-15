/* GéoTerrain — application principale */
(function () {
  'use strict';
  const $ = s => document.querySelector(s), $$ = s => Array.from(document.querySelectorAll(s));
  const KEY = 'geoterrain.v1';
  const COLORS = ['#e63946', '#f4a261', '#2a9d8f', '#4ea8de', '#b5179e', '#e9c46a', '#06d6a0', '#ff7b00', '#9b5de5', '#43aa8b'];
  const uid = () => Math.random().toString(36).slice(2, 10);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (v, d = 0) => v == null || isNaN(v) ? '—' : Number(v).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });

  /* ---------------- État ---------------- */
  const defaults = () => ({
    project: { title: '', place: '', client: '', operator: '', date: (d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)(new Date()), ref: '', method: '', notes: '' },
    settings: { zone: 32, north: true, ref: 'utm', tol: 5, prec: 3, lengths: true },
    parcels: [], active: null
  });
  let S = load();
  function load() {
    try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.parcels) { const d = defaults(); return { ...d, ...s, project: { ...d.project, ...s.project }, settings: { ...d.settings, ...s.settings } }; } } catch (e) { }
    return defaults();
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { } }

  /* ---------------- Calculs dérivés ---------------- */
  function resolvePoint(p) {
    const st = S.settings, Z = st.zone, H = st.north;
    const hasGeo = p.lat != null && p.lon != null && !isNaN(p.lat) && !isNaN(p.lon);
    const hasUtm = p.utm && isFinite(p.utm.e) && isFinite(p.utm.n);
    const r = { ...p, hasGeo, hasUtm, valid: hasGeo || hasUtm };
    if (!r.valid) return r;
    if (hasUtm && (st.ref === 'utm' || !hasGeo)) {
      r.e = p.utm.e; r.n = p.utm.n; const g = Geo.fromUTM(r.e, r.n, Z, H); r.rlat = g.lat; r.rlon = g.lon;
    } else {
      const u = Geo.toUTM(p.lat, p.lon, Z, H); r.e = u.e; r.n = u.n; r.rlat = p.lat; r.rlon = p.lon;
    }
    if (hasGeo && hasUtm) {
      const u = Geo.toUTM(p.lat, p.lon, Z, H);
      r.dE = p.utm.e - u.e; r.dN = p.utm.n - u.n; r.gap = Math.hypot(r.dE, r.dN);
      r.mismatch = r.gap > st.tol;
      if (r.mismatch) { const g = Geo.fromUTM(p.utm.e, p.utm.n, Z, H); r.utmAsGeo = g; r.geoAsUtm = u; }
    }
    return r;
  }
  function computeParcel(pc) {
    const pts = pc.points.map(resolvePoint);
    const valid = pts.filter(p => p.valid);
    const an = Geo.analyse(valid);
    const alerts = [];
    const incomplete = pts.filter(p => !p.valid);
    if (incomplete.length) alerts.push({ t: 'err', m: `Borne(s) incomplète(s) ignorée(s) : ${incomplete.map(p => p.label).join(', ')} (il manque la latitude, la longitude ou l'UTM).` });
    const mis = pts.filter(p => p.mismatch);
    if (mis.length) {
      const gaps = pts.filter(p => p.gap != null);
      const sys = gaps.length >= 3 && mis.length === gaps.length;
      if (sys) {
        const mE = gaps.reduce((s, p) => s + p.dE, 0) / gaps.length, mN = gaps.reduce((s, p) => s + p.dN, 0) / gaps.length;
        alerts.push({ t: 'warn', m: `Décalage systématique entre DMS et UTM sur toutes les bornes (≈ ${fmt(mE)} m en X, ${fmt(mN)} m en Y). Probable zone UTM ou datum différent : vérifiez la zone (${S.settings.zone}${S.settings.north ? 'N' : 'S'}) dans l'onglet Projet.` });
      } else for (const p of mis) {
        let what;
        if (Math.abs(p.dN) > S.settings.tol && Math.abs(p.dE) <= S.settings.tol) what = `la <b>latitude</b> (${Geo.fmtDMS(p.lat, true)}) ou le <b>Y</b> (${fmt(p.utm.n)}) — l'UTM correspond à <b>${Geo.fmtDMS(p.utmAsGeo.lat, true)}</b>`;
        else if (Math.abs(p.dE) > S.settings.tol && Math.abs(p.dN) <= S.settings.tol) what = `la <b>longitude</b> (${Geo.fmtDMS(p.lon, false)}) ou le <b>X</b> (${fmt(p.utm.e)}) — l'UTM correspond à <b>${Geo.fmtDMS(p.utmAsGeo.lon, false)}</b>`;
        else what = `les deux composantes — l'UTM correspond à ${Geo.fmtDMS(p.utmAsGeo.lat, true)} ${Geo.fmtDMS(p.utmAsGeo.lon, false)}`;
        alerts.push({ t: 'err', m: `Borne <b>${esc(p.label)}</b> : les coordonnées DMS et UTM ne concordent pas (écart ${fmt(p.gap)} m). Erreur probable sur ${what}. Référence utilisée : ${S.settings.ref === 'utm' ? 'UTM' : 'DMS'}.` });
      }
    } else if (pts.some(p => p.gap != null)) {
      const mx = Math.max(...pts.filter(p => p.gap != null).map(p => p.gap));
      alerts.push({ t: 'ok', m: `Contrôle DMS ↔ UTM : toutes les bornes concordent (écart max ${fmt(mx, 1)} m).` });
    }
    if (an.ok) {
      if (an.selfX.length) alerts.push({ t: 'err', m: `Le contour se croise lui-même (côtés ${an.selfX.map(([i, j]) => `${valid[i].label}-${valid[(i + 1) % valid.length].label} × ${valid[j].label}-${valid[(j + 1) % valid.length].label}`).join(', ')}). L'ordre des bornes est probablement incorrect : la superficie calculée est fausse.` });
      const dup = []; for (let i = 0; i < valid.length; i++) for (let j = i + 1; j < valid.length; j++) if (Geo.dist(valid[i], valid[j]) < 0.5) dup.push(`${valid[i].label}/${valid[j].label}`);
      if (dup.length) alerts.push({ t: 'warn', m: `Bornes confondues (moins de 0,5 m) : ${dup.join(', ')}.` });
      const sharp = an.angles.map((a, i) => ({ a, l: valid[i].label })).filter(x => x.a < 15 || x.a > 345);
      if (sharp.length && !an.selfX.length) alerts.push({ t: 'warn', m: `Angle très aigu ou rentrant extrême en ${sharp.map(x => `${esc(x.l)} (${fmt(x.a, 1)}°)`).join(', ')} : à vérifier sur le terrain.` });
      if (an.shortest.d < 1) alerts.push({ t: 'warn', m: `Côté très court (${fmt(an.shortest.d, 2)} m) entre ${valid[an.shortest.from].label} et ${valid[an.shortest.to].label}.` });
    } else if (valid.length) alerts.push({ t: 'info', m: `Au moins 3 bornes sont nécessaires pour calculer une superficie (${valid.length} actuellement).` });
    return { pc, pts, valid, an, alerts };
  }
  function computeAll() {
    const res = S.parcels.map(computeParcel);
    const rel = [];
    for (let i = 0; i < res.length; i++) for (let j = i + 1; j < res.length; j++) {
      const a = res[i], b = res[j]; if (!a.an.ok || !b.an.ok) continue;
      const over = Geo.polysOverlap(a.valid, b.valid);
      const ov = over ? Geo.overlapArea(a.valid, b.valid) : 0;
      const md = over ? 0 : Geo.polyMinDist(a.valid, b.valid);
      const dc = Geo.dist(a.an.centroid, b.an.centroid), g = Geo.bearing(a.an.centroid, b.an.centroid);
      rel.push({ a, b, over: over && ov > 0.5, ov, md, dc, g });
    }
    const total = res.reduce((s, r) => s + (r.an.ok ? r.an.area : 0), 0);
    return { res, rel, total };
  }
  window.App = { get state() { return S; }, computeAll, resolvePoint, esc, fmt };

  /* ---------------- Carte ---------------- */
  const map = L.map('map', { zoomControl: true, attributionControl: true }).setView([13.5, 7.1], 12);
  const esri = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
  const baseLayers = {
    'Satellite': L.tileLayer(esri + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 21, maxNativeZoom: 18, attribution: 'Imagerie © Esri, Maxar, Earthstar' }),
    'Satellite + noms': L.layerGroup([
      L.tileLayer(esri + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 21, maxNativeZoom: 18, attribution: 'Imagerie © Esri' }),
      L.tileLayer(esri + 'Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { maxZoom: 21, maxNativeZoom: 18 }),
      L.tileLayer(esri + 'Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', { maxZoom: 21, maxNativeZoom: 18, opacity: .8 })
    ]),
    'Plan (OpenStreetMap)': L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 20, maxNativeZoom: 19, attribution: '© OpenStreetMap' }),
    'Topographique': L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 20, maxNativeZoom: 17, attribution: '© OpenTopoMap, © OpenStreetMap' }),
    'Clair (gris)': L.tileLayer(esri + 'Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', { maxZoom: 20, maxNativeZoom: 16, attribution: '© Esri' })
  };
  let currentBase = localStorage.getItem(KEY + '.base') || 'Satellite';
  if (!baseLayers[currentBase]) currentBase = 'Satellite';
  baseLayers[currentBase].addTo(map);
  L.control.layers(baseLayers, null, { position: 'topright' }).addTo(map);
  L.control.scale({ metric: true, imperial: false, position: 'bottomright' }).addTo(map);
  map.on('baselayerchange', e => localStorage.setItem(KEY + '.base', e.name));
  const gParcels = L.featureGroup().addTo(map);
  const gSides = L.layerGroup();
  const gMeasure = L.layerGroup().addTo(map);

  function drawMap(C) {
    gParcels.clearLayers(); gSides.clearLayers();
    for (const r of C.res) {
      const col = r.pc.color, ll = r.valid.map(p => [p.rlat, p.rlon]);
      if (!ll.length) continue;
      const active = r.pc.id === S.active;
      if (ll.length >= 3) {
        const poly = L.polygon(ll, { color: col, weight: active ? 4 : 3, fillOpacity: .28 }).addTo(gParcels);
        const c = Geo.fromUTM(r.an.centroid.e, r.an.centroid.n, S.settings.zone, S.settings.north);
        L.tooltip({ permanent: true, direction: 'center', className: 'plabel', interactive: false })
          .setLatLng([c.lat, c.lon]).setContent(`${esc(r.pc.name)}<br>${fmt(r.an.area)} m²`).addTo(gParcels);
        poly.on('click', () => { setActive(r.pc.id); poly.bindPopup(popupHtml(r)).openPopup(); });
        r.an.sides.forEach(sd => {
          const a = r.valid[sd.from], b = r.valid[sd.to];
          L.tooltip({ permanent: true, direction: 'center', className: 'slabel' })
            .setLatLng([(a.rlat + b.rlat) / 2, (a.rlon + b.rlon) / 2]).setContent(fmt(sd.d, 1) + ' m').addTo(gSides);
        });
      } else if (ll.length === 2) L.polyline(ll, { color: col, weight: 3, dashArray: '6 6' }).addTo(gParcels);
      r.valid.forEach(p => {
        const m = L.circleMarker([p.rlat, p.rlon], { radius: 5, color: '#fff', weight: 2, fillColor: p.mismatch ? '#ff1744' : col, fillOpacity: 1 }).addTo(gParcels);
        m.bindTooltip(esc(p.label), { permanent: true, direction: 'top', offset: [0, -6], className: 'blabel' });
        m.bindPopup(`<b>${esc(r.pc.name)} — borne ${esc(p.label)}</b><br>${Geo.fmtDMS(p.rlat, true)}<br>${Geo.fmtDMS(p.rlon, false)}<br>UTM ${S.settings.zone}${S.settings.north ? 'N' : 'S'} : ${fmt(p.e)} / ${fmt(p.n)}${p.mismatch ? `<br><span style="color:#b3261e">⚠ écart DMS/UTM ${fmt(p.gap)} m</span>` : ''}`);
        if (p.mismatch && p.geoAsUtm) {
          const g = [p.lat, p.lon];
          L.circleMarker(g, { radius: 4, color: '#ff1744', weight: 2, fillOpacity: 0, dashArray: '2 2' }).addTo(gParcels).bindTooltip(`${esc(p.label)} selon DMS`, { direction: 'bottom' });
          L.polyline([[p.rlat, p.rlon], g], { color: '#ff1744', weight: 1.5, dashArray: '4 4' }).addTo(gParcels);
        }
      });
    }
    if (S.settings.lengths) gSides.addTo(map); else map.removeLayer(gSides);
    $('#btnLengths').classList.toggle('on', !!S.settings.lengths);
  }
  function popupHtml(r) {
    return `<b>${esc(r.pc.name)}</b><br>Superficie : <b>${fmt(r.an.area)} m²</b><br>${Geo.haACa(r.an.area)}<br>Périmètre : ${fmt(r.an.perimeter, 1)} m<br>${r.valid.length} bornes`;
  }
  function fitAll() {
    map.invalidateSize();
    const b = gParcels.getBounds();
    if (b.isValid()) map.fitBounds(b.pad(0.25), { maxZoom: 19 });
  }

  /* coordonnées sous le curseur */
  function showCoords(ll) {
    const u = Geo.toUTM(ll.lat, ll.lng, S.settings.zone, S.settings.north);
    $('#coordbox').textContent = `${Geo.fmtDMS(ll.lat, true)}  ${Geo.fmtDMS(ll.lng, false)}\nUTM ${S.settings.zone}${S.settings.north ? 'N' : 'S'}  X ${Math.round(u.e)}  Y ${Math.round(u.n)}`;
  }
  map.on('mousemove', e => showCoords(e.latlng));
  map.on('mouseout', () => { $('#coordbox').textContent = ''; });

  /* mesure */
  let measuring = false, mPts = [];
  $('#btnMeasure').onclick = () => {
    measuring = !measuring; mPts = []; gMeasure.clearLayers();
    $('#btnMeasure').classList.toggle('on', measuring);
    $('#measurebox').hidden = !measuring;
    $('#measurebox').textContent = 'Touchez la carte pour mesurer…';
    if (measuring) { $('#clickAdd').checked = false; }
  };
  map.on('click', e => {
    showCoords(e.latlng);
    if (measuring) {
      mPts.push(e.latlng); gMeasure.clearLayers();
      L.polyline(mPts, { color: '#ffd400', weight: 3 }).addTo(gMeasure);
      mPts.forEach(p => L.circleMarker(p, { radius: 4, color: '#ffd400' }).addTo(gMeasure));
      let d = 0; const U = mPts.map(p => Geo.toUTM(p.lat, p.lng, S.settings.zone, S.settings.north));
      for (let i = 1; i < U.length; i++) d += Geo.dist(U[i - 1], U[i]);
      let txt = `Distance : ${fmt(d, 1)} m`;
      if (U.length >= 2) txt += ` · Gisement dernier segment : ${fmt(Geo.bearing(U[U.length - 2], U[U.length - 1]), 1)}°`;
      if (U.length >= 3) { const a = Math.abs(Geo.signedArea(U)); txt += ` · Surface fermée : ${fmt(a)} m²`; }
      $('#measurebox').textContent = txt;
      return;
    }
    if ($('#clickAdd').checked) {
      const pc = activeParcel(true);
      pc.points.push({ id: uid(), label: Parser.nextLabel(pc.points.length), lat: +e.latlng.lat.toFixed(7), lon: +e.latlng.lng.toFixed(7), utm: null, src: 'carte' });
      refresh(); toast(`Borne ajoutée à « ${pc.name} »`);
    }
  });

  /* localisation */
  let locLayer = L.layerGroup().addTo(map);
  $('#btnLocate').onclick = () => { toast('Recherche de votre position…'); map.locate({ setView: true, maxZoom: 18, enableHighAccuracy: true }); };
  map.on('locationfound', e => {
    locLayer.clearLayers();
    L.circle(e.latlng, { radius: e.accuracy, color: '#4ea8de', weight: 1, fillOpacity: .15 }).addTo(locLayer);
    const u = Geo.toUTM(e.latlng.lat, e.latlng.lng, S.settings.zone, S.settings.north);
    const m = L.circleMarker(e.latlng, { radius: 7, color: '#fff', weight: 2, fillColor: '#1e88e5', fillOpacity: 1 }).addTo(locLayer);
    const div = document.createElement('div');
    div.innerHTML = `<b>Ma position</b> (± ${fmt(e.accuracy)} m)<br>${Geo.fmtDMS(e.latlng.lat, true)}<br>${Geo.fmtDMS(e.latlng.lng, false)}<br>UTM : ${fmt(u.e)} / ${fmt(u.n)}<br><button class="btn sm" style="margin-top:6px">+ Ajouter comme borne</button>`;
    div.querySelector('button').onclick = () => {
      const pc = activeParcel(true);
      pc.points.push({ id: uid(), label: Parser.nextLabel(pc.points.length), lat: +e.latlng.lat.toFixed(7), lon: +e.latlng.lng.toFixed(7), utm: { e: Math.round(u.e), n: Math.round(u.n) }, src: 'gps' });
      refresh(); map.closePopup(); toast(`Borne ajoutée à « ${pc.name} »`);
    };
    m.bindPopup(div).openPopup();
  });
  map.on('locationerror', () => toast('Position indisponible (autorisez la localisation).'));
  $('#btnFit').onclick = fitAll;
  $('#btnLengths').onclick = () => { S.settings.lengths = !S.settings.lengths; save(); drawMap(computeAll()); };

  /* ---------------- Parcelles UI ---------------- */
  function activeParcel(create) {
    let pc = S.parcels.find(p => p.id === S.active);
    if (!pc && S.parcels.length) { pc = S.parcels[S.parcels.length - 1]; S.active = pc.id; }
    if (!pc && create) pc = addParcel();
    return pc;
  }
  function addParcel(name) {
    const pc = { id: uid(), name: name || `Parcelle ${S.parcels.length + 1}`, color: COLORS[S.parcels.length % COLORS.length], points: [] };
    S.parcels.push(pc); S.active = pc.id; return pc;
  }
  function setActive(id) { S.active = id; save(); renderList(computeAll()); fillParcelSelect(); }

  function ptCells(p) {
    const geo = p.hasGeo ? `${Geo.fmtDMS(p.lat, true)}<br>${Geo.fmtDMS(p.lon, false)}` : `<span class="hint">${Geo.fmtDMS(p.rlat ?? 0, true)}<br>${Geo.fmtDMS(p.rlon ?? 0, false)}</span>`;
    const utm = p.hasUtm ? `${fmt(p.utm.e)}<br>${fmt(p.utm.n)}` : (p.valid ? `<span class="hint">${fmt(p.e)}<br>${fmt(p.n)}</span>` : '—');
    return { geo: p.valid ? geo : '—', utm };
  }
  function renderList(C) {
    const host = $('#parcelList');
    $('#emptyState').hidden = S.parcels.length > 0;
    host.innerHTML = C.res.map(r => {
      const pc = r.pc;
      const rows = r.pts.map((p, i) => {
        const c = ptCells(p);
        return `<tr class="${p.mismatch ? 'bad' : ''}"><td class="lbl">${esc(p.label)}${p.mismatch ? ' ⚠' : ''}</td><td class="num">${c.geo}</td><td class="num">${c.utm}</td>
          <td class="act"><button data-a="up" data-i="${i}" title="Monter">↑</button><button data-a="down" data-i="${i}" title="Descendre">↓</button><button data-a="edit" data-i="${i}" title="Modifier">✎</button><button data-a="del" data-i="${i}" title="Supprimer">✕</button></td></tr>`;
      }).join('');
      const stats = r.an.ok ? `<span>Superficie <b>${fmt(r.an.area)} m²</b></span><span><b>${Geo.haACa(r.an.area)}</b></span><span>Périmètre <b>${fmt(r.an.perimeter, 1)} m</b></span>` : `<span>${r.valid.length} borne(s)</span>`;
      const nErr = r.alerts.filter(a => a.t === 'err').length;
      return `<div class="pcard ${pc.id === S.active ? 'active' : ''}" style="--c:${pc.color}" data-id="${pc.id}">
        <div class="phead"><input type="color" value="${pc.color}" data-f="color" title="Couleur"><input class="pname" value="${esc(pc.name)}" data-f="name" aria-label="Nom de la parcelle">${nErr ? `<span title="Anomalies" style="color:var(--danger);font-weight:700">⚠ ${nErr}</span>` : ''}</div>
        <div class="pstats">${stats}</div>
        <div class="tablewrap"><table class="pts"><thead><tr><th>Borne</th><th>Géographique</th><th>UTM X / Y</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="4" class="hint">Aucune borne</td></tr>'}</tbody></table></div>
        <div class="pfoot"><button class="btn sm" data-a="zoom">🔍 Voir</button><button class="btn sm" data-a="addpt">+ Point</button><button class="btn sm" data-a="analyse">📐 Analyse</button><button class="btn sm" data-a="reverse" title="Inverser l'ordre des bornes">⇄</button><button class="btn sm danger" data-a="delp">Supprimer</button></div>
      </div>`;
    }).join('');
  }
  $('#parcelList').addEventListener('click', e => {
    const card = e.target.closest('.pcard'); if (!card) return;
    const pc = S.parcels.find(p => p.id === card.dataset.id);
    const b = e.target.closest('button');
    if (!b) { if (S.active !== pc.id && !e.target.closest('input')) setActive(pc.id); return; }
    const a = b.dataset.a, i = +b.dataset.i;
    S.active = pc.id;
    if (a === 'up' && i > 0) [pc.points[i - 1], pc.points[i]] = [pc.points[i], pc.points[i - 1]];
    else if (a === 'down' && i < pc.points.length - 1) [pc.points[i + 1], pc.points[i]] = [pc.points[i], pc.points[i + 1]];
    else if (a === 'del') { if (!confirm(`Supprimer la borne ${pc.points[i].label} ?`)) return; pc.points.splice(i, 1); }
    else if (a === 'edit') { startEdit(pc, i); return; }
    else if (a === 'zoom') { zoomParcel(pc); return; }
    else if (a === 'addpt') { editing = null; $('#manualCard').open = true; fillParcelSelect(); $('#btnAddPt').textContent = 'Ajouter le point'; $('#manualCard').scrollIntoView({ behavior: 'smooth' }); return; }
    else if (a === 'analyse') { showTab('analyse'); setTimeout(() => { const el = document.getElementById('an-' + pc.id); el && el.scrollIntoView({ behavior: 'smooth' }); }, 50); return; }
    else if (a === 'reverse') pc.points.reverse();
    else if (a === 'delp') { if (!confirm(`Supprimer la parcelle « ${pc.name} » et ses ${pc.points.length} bornes ?`)) return; S.parcels = S.parcels.filter(p => p !== pc); S.active = S.parcels[0]?.id || null; }
    refresh();
  });
  $('#parcelList').addEventListener('change', e => {
    const card = e.target.closest('.pcard'); if (!card) return;
    const pc = S.parcels.find(p => p.id === card.dataset.id);
    const f = e.target.dataset.f; if (!f) return;
    pc[f] = e.target.value.trim() || pc[f]; refresh();
  });
  function zoomParcel(pc) {
    const r = computeParcel(pc); if (!r.valid.length) return;
    const b = L.latLngBounds(r.valid.map(p => [p.rlat, p.rlon]));
    showView('map'); setTimeout(() => { map.invalidateSize(); map.fitBounds(b.pad(.3), { maxZoom: 19 }); }, 60);
  }

  /* ---------------- Saisie manuelle ---------------- */
  let mode = 'dms', editing = null;
  $('#mMode').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; mode = b.dataset.m;
    $$('#mMode button').forEach(x => x.classList.toggle('on', x === b));
    $$('.mfields').forEach(f => f.hidden = f.dataset.m !== mode);
  });
  function setMode(m) { $(`#mMode button[data-m="${m}"]`).click(); }
  function fillParcelSelect() {
    const sel = $('#mParcel');
    sel.innerHTML = S.parcels.map(p => `<option value="${p.id}" ${p.id === S.active ? 'selected' : ''}>${esc(p.name)}</option>`).join('') + '<option value="__new">+ Nouvelle parcelle…</option>';
  }
  const v = id => $(id).value.trim().replace(',', '.');
  function readManual() {
    if (mode === 'dms') {
      const D = (h, d, m, s) => { if (v(d) === '') return null; let x = Math.abs(+v(d)) + (+v(m) || 0) / 60 + (+v(s) || 0) / 3600; return (h === 'S' || h === 'W') ? -x : x; };
      const lat = D($('#dLatH').value, '#dLatD', '#dLatM', '#dLatS'), lon = D($('#dLonH').value, '#dLonD', '#dLonM', '#dLonS');
      if (lat == null || lon == null || isNaN(lat) || isNaN(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
      return { lat, lon, utm: null };
    }
    if (mode === 'dec') {
      const lat = parseFloat(v('#cLat')), lon = parseFloat(v('#cLon'));
      if (isNaN(lat) || isNaN(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
      return { lat, lon, utm: null };
    }
    const e = parseFloat(v('#uE')), n = parseFloat(v('#uN'));
    if (isNaN(e) || isNaN(n) || e < 100000 || e > 900000) return null;
    return { lat: null, lon: null, utm: { e, n } };
  }
  function clearManual() { ['#mLabel', '#dLatD', '#dLatM', '#dLatS', '#dLonD', '#dLonM', '#dLonS', '#cLat', '#cLon', '#uE', '#uN'].forEach(id => $(id).value = ''); }
  $('#mParcel').addEventListener('change', e => {
    if (e.target.value === '__new') { const n = prompt('Nom de la nouvelle parcelle :', `Parcelle ${S.parcels.length + 1}`); if (n) addParcel(n.trim()); refresh(); }
    else { S.active = e.target.value; refresh(); }
  });
  $('#btnNewParcel').onclick = () => { const n = prompt('Nom de la nouvelle parcelle :', `Parcelle ${S.parcels.length + 1}`); if (!n) return; addParcel(n.trim()); refresh(); toast(`Parcelle « ${n} » créée`); };
  $('#btnAddPt').onclick = () => {
    const c = readManual();
    if (!c) { toast('Coordonnées incomplètes ou invalides.'); return; }
    if (editing) {
      const { pc, i } = editing; const p = pc.points[i];
      Object.assign(p, c, { label: $('#mLabel').value.trim() || p.label });
      editing = null; $('#btnAddPt').textContent = 'Ajouter le point';
      toast(`Borne ${p.label} modifiée`);
    } else {
      const pc = activeParcel(true);
      const label = $('#mLabel').value.trim() || Parser.nextLabel(pc.points.length);
      pc.points.push({ id: uid(), label, ...c, src: 'manuel' });
      toast(`Borne ${label} ajoutée à « ${pc.name} »`);
    }
    clearManual(); refresh();
  };
  function startEdit(pc, i) {
    const p = pc.points[i]; editing = { pc, i }; S.active = pc.id;
    $('#manualCard').open = true; fillParcelSelect(); clearManual();
    $('#mLabel').value = p.label;
    if (p.utm && (!p.lat || S.settings.ref === 'utm')) { setMode('utm'); $('#uE').value = p.utm.e; $('#uN').value = p.utm.n; }
    else if (p.lat != null) {
      setMode('dms');
      const a = Geo.dmsParts(p.lat), b = Geo.dmsParts(p.lon);
      $('#dLatH').value = a.sign < 0 ? 'S' : 'N'; $('#dLatD').value = a.d; $('#dLatM').value = a.m; $('#dLatS').value = a.s;
      $('#dLonH').value = b.sign < 0 ? 'W' : 'E'; $('#dLonD').value = b.d; $('#dLonM').value = b.m; $('#dLonS').value = b.s;
    }
    $('#btnAddPt').textContent = `Mettre à jour ${p.label}`;
    if (p.utm && p.lat != null) toast('Cette borne a DMS + UTM : seule la forme affichée sera conservée.');
    $('#manualCard').scrollIntoView({ behavior: 'smooth' });
  }

  /* ---------------- Coller une liste ---------------- */
  function importParsed(r, replace) {
    if (replace) { S.parcels = []; }
    if (r.zone) { S.settings.zone = r.zone.zone; S.settings.north = r.zone.north; }
    else {
      const f = r.parcels.flatMap(p => p.points).find(p => p.lon != null && p.lat != null);
      if (f) { S.settings.zone = Geo.zoneFromLon(f.lon); S.settings.north = f.lat >= 0; }
    }
    let n = 0;
    for (const p of r.parcels) {
      const pc = addParcel(p.name);
      pc.points = p.points.map(q => ({ id: uid(), label: q.label, lat: q.lat, lon: q.lon, utm: q.utm, src: 'liste' })); n += pc.points.length;
    }
    return n;
  }
  $('#btnParse').onclick = () => {
    const txt = $('#pasteText').value;
    if (!txt.trim()) { toast('Collez d\'abord une liste.'); return; }
    const r = Parser.parse(txt);
    const box = $('#parseMsg'); box.hidden = false;
    if (!r.parcels.length) { box.className = 'msg warn'; box.innerHTML = 'Aucune coordonnée reconnue. Vérifiez le format.'; return; }
    const n = importParsed(r, $('#pasteReplace').checked);
    box.className = 'msg' + (r.warnings.length ? ' warn' : '');
    box.innerHTML = `✓ ${r.parcels.length} parcelle(s), ${n} borne(s) importée(s) — zone UTM ${S.settings.zone}${S.settings.north ? 'N' : 'S'}.` + (r.warnings.length ? '<br>' + r.warnings.map(esc).join('<br>') : '');
    $('#pasteText').value = '';
    refresh(); setTimeout(fitAll, 50);
    if (matchMedia('(max-width:820px)').matches) setTimeout(() => showView('map'), 600);
  };

  /* ---------------- Analyse ---------------- */
  function renderAnalyse(C) {
    const out = $('#analyseOut');
    if (!C.res.length) { out.innerHTML = '<div class="empty">Ajoutez des parcelles pour voir l\'analyse.</div>'; return; }
    let h = `<div class="card an"><h3>Synthèse du projet</h3><div class="kpis">
      <div class="kpi"><small>Parcelles</small><b>${C.res.length}</b></div>
      <div class="kpi"><small>Bornes</small><b>${C.res.reduce((s, r) => s + r.valid.length, 0)}</b></div>
      <div class="kpi"><small>Superficie totale</small><b>${fmt(C.total)} m²</b></div>
      <div class="kpi"><small>Soit</small><b>${Geo.haACa(C.total)}</b></div></div>`;
    if (C.rel.length) {
      h += `<h4>Relations entre parcelles</h4>`;
      for (const x of C.rel) {
        const pair = `<b>${esc(x.a.pc.name)}</b> et <b>${esc(x.b.pc.name)}</b>`;
        if (x.over) h += `<div class="alert err">${pair} se chevauchent sur environ <b>${fmt(x.ov)} m²</b>. Conflit de limites à vérifier.</div>`;
        else if (x.md < 2) h += `<div class="alert info">${pair} sont contiguës (limite commune, écart ${fmt(x.md, 1)} m). Centres distants de ${fmt(x.dc)} m vers le ${Geo.orientName(x.g)}.</div>`;
        else h += `<div class="alert info">${pair} : séparées de <b>${fmt(x.md, 1)} m</b> au plus près ; centres à ${fmt(x.dc)} m (${esc(x.b.pc.name)} au ${Geo.orientName(x.g)} de ${esc(x.a.pc.name)}).</div>`;
      }
    }
    h += '</div>';
    for (const r of C.res) {
      const a = r.an;
      h += `<div class="card an" id="an-${r.pc.id}" style="border-left:5px solid ${r.pc.color}"><h3>${esc(r.pc.name)}</h3>`;
      h += r.alerts.map(x => `<div class="alert ${x.t}">${x.m}</div>`).join('');
      if (a.ok) {
        const c = Geo.fromUTM(a.centroid.e, a.centroid.n, S.settings.zone, S.settings.north);
        h += `<div class="kpis">
          <div class="kpi"><small>Superficie</small><b>${fmt(a.area)} m²</b></div>
          <div class="kpi"><small>Contenance</small><b>${Geo.haACa(a.area)}</b></div>
          <div class="kpi"><small>Périmètre</small><b>${fmt(a.perimeter, 1)} m</b></div>
          <div class="kpi"><small>Nombre de côtés</small><b>${a.n}</b></div>
          <div class="kpi"><small>Emprise (E-O × N-S)</small><b>${fmt(a.width, 1)} × ${fmt(a.height, 1)} m</b></div>
          <div class="kpi"><small>Plus grande diagonale</small><b>${fmt(a.diagMax, 1)} m</b></div>
          <div class="kpi"><small>Indice de compacité</small><b>${fmt(a.compact, 2)}</b></div>
          <div class="kpi"><small>Incertitude (GPS ± ${S.settings.prec} m)</small><b>± ${fmt(Geo.areaSigma(r.valid, S.settings.prec))} m²</b></div>
          <div class="kpi"><small>Équivalent carré</small><b>${fmt(Math.sqrt(a.area), 1)} m de côté</b></div>
        </div>
        <h4>Centre (centroïde)</h4><div class="hint" style="color:var(--ink)">${Geo.fmtDMS(c.lat, true)} &nbsp; ${Geo.fmtDMS(c.lon, false)}<br>UTM ${S.settings.zone}${S.settings.north ? 'N' : 'S'} : X ${fmt(a.centroid.e)} / Y ${fmt(a.centroid.n)} &nbsp;·&nbsp; ${fmt(c.lat, 6)}, ${fmt(c.lon, 6)}</div>
        <h4>Côtés, gisements et angles</h4><div class="tablewrap"><table class="pts"><thead><tr><th>Côté</th><th>Longueur</th><th>Gisement</th><th>Direction</th><th>Angle int.</th></tr></thead><tbody>
        ${a.sides.map((s, i) => `<tr><td class="lbl">${esc(r.valid[s.from].label)} → ${esc(r.valid[s.to].label)}</td><td class="num">${fmt(s.d, 2)} m</td><td class="num">${fmt(s.g, 2)}°</td><td>${Geo.orientName(s.g)}</td><td class="num">${esc(r.valid[s.from].label)} : ${fmt(a.angles[s.from], 1)}°</td></tr>`).join('')}
        </tbody></table></div>
        <p class="hint">Somme des angles : ${fmt(a.angleSum, 1)}° (théorique ${(a.n - 2) * 180}°). Plus long côté : ${esc(r.valid[a.longest.from].label)}-${esc(r.valid[a.longest.to].label)} (${fmt(a.longest.d, 1)} m, orienté ${Geo.orientName(a.longest.g)}). Forme ${a.compact > .75 ? 'compacte (proche du carré)' : a.compact > .55 ? 'régulière' : 'allongée ou irrégulière'}. Bornes décrites dans le sens ${a.cw ? 'horaire' : 'anti-horaire'}.</p>`;
      }
      h += '</div>';
    }
    out.innerHTML = h;
  }

  /* ---------------- Projet / réglages ---------------- */
  const pf = { pTitle: 'title', pPlace: 'place', pClient: 'client', pOperator: 'operator', pDate: 'date', pRef: 'ref', pMethod: 'method', pNotes: 'notes' };
  $('#sZone').innerHTML = Array.from({ length: 60 }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('');
  function fillProject() {
    for (const [id, k] of Object.entries(pf)) $('#' + id).value = S.project[k] || '';
    $('#sZone').value = S.settings.zone; $('#sHemi').value = S.settings.north ? 'N' : 'S';
    $('#sRef').value = S.settings.ref; $('#sTol').value = S.settings.tol; $('#sPrec').value = S.settings.prec;
  }
  $('#sPrec').onchange = e => { S.settings.prec = Math.max(0.01, +e.target.value || 3); refresh(); };
  for (const [id, k] of Object.entries(pf)) $('#' + id).addEventListener('input', e => { S.project[k] = e.target.value; save(); });
  $('#sZone').onchange = e => { S.settings.zone = +e.target.value; refresh(); };
  $('#sHemi').onchange = e => { S.settings.north = e.target.value === 'N'; refresh(); };
  $('#sRef').onchange = e => { S.settings.ref = e.target.value; refresh(); };
  $('#sTol').onchange = e => { S.settings.tol = Math.max(1, +e.target.value || 5); refresh(); };

  /* ---------------- Navigation ---------------- */
  function showTab(t) {
    $$('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
    $$('.tabpane').forEach(p => p.classList.toggle('active', p.id === 'tab-' + t));
    if (matchMedia('(max-width:820px)').matches) showView(t);
  }
  function showView(vw) {
    document.body.dataset.view = vw;
    $$('.bottomnav button').forEach(b => b.classList.toggle('on', b.dataset.view === vw));
    if (vw !== 'map') {
      $$('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === vw));
      $$('.tabpane').forEach(p => p.classList.toggle('active', p.id === 'tab-' + vw));
      $('#panel').scrollTop = 0;
    } else setTimeout(() => map.invalidateSize(), 30);
  }
  $$('.tab').forEach(b => b.onclick = () => showTab(b.dataset.tab));
  $$('.bottomnav button').forEach(b => b.onclick = () => showView(b.dataset.view));
  document.body.dataset.view = 'saisie';
  window.addEventListener('resize', () => map.invalidateSize());

  /* ---------------- Menu & exports ---------------- */
  $('#btnMenu').onclick = e => { e.stopPropagation(); $('#menu').hidden = !$('#menu').hidden; };
  document.addEventListener('click', e => { if (!e.target.closest('#menu')) $('#menu').hidden = true; });
  function download(name, data, type) {
    const blob = data instanceof Blob ? data : new Blob([data], { type });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  const fileBase = () => (S.project.title || 'GeoTerrain').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '_').slice(0, 40);
  function toKML(C) {
    const k = [`<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(S.project.title || 'GéoTerrain')}</name>`];
    C.res.forEach((r, i) => {
      const c = r.pc.color.slice(1), bgr = c.slice(4, 6) + c.slice(2, 4) + c.slice(0, 2);
      k.push(`<Style id="s${i}"><LineStyle><color>ff${bgr}</color><width>3</width></LineStyle><PolyStyle><color>66${bgr}</color></PolyStyle></Style><Folder><name>${esc(r.pc.name)}</name>`);
      if (r.an.ok) {
        const co = [...r.valid, r.valid[0]].map(p => `${p.rlon.toFixed(8)},${p.rlat.toFixed(8)},0`).join(' ');
        k.push(`<Placemark><name>${esc(r.pc.name)}</name><description>Superficie : ${fmt(r.an.area)} m² (${Geo.haACa(r.an.area)}) — Périmètre : ${fmt(r.an.perimeter, 1)} m</description><styleUrl>#s${i}</styleUrl><Polygon><outerBoundaryIs><LinearRing><coordinates>${co}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`);
      }
      r.valid.forEach(p => k.push(`<Placemark><name>${esc(p.label)}</name><description>${Geo.fmtDMS(p.rlat, true)} ${Geo.fmtDMS(p.rlon, false)} — UTM ${S.settings.zone}${S.settings.north ? 'N' : 'S'} ${Math.round(p.e)} / ${Math.round(p.n)}</description><Point><coordinates>${p.rlon.toFixed(8)},${p.rlat.toFixed(8)},0</coordinates></Point></Placemark>`));
      k.push('</Folder>');
    });
    k.push('</Document></kml>'); return k.join('\n');
  }
  function toGeoJSON(C) {
    const feats = [];
    for (const r of C.res) {
      if (r.an.ok) feats.push({ type: 'Feature', properties: { nom: r.pc.name, superficie_m2: +r.an.area.toFixed(2), contenance: Geo.haACa(r.an.area), perimetre_m: +r.an.perimeter.toFixed(2) }, geometry: { type: 'Polygon', coordinates: [[...r.valid, r.valid[0]].map(p => [+p.rlon.toFixed(8), +p.rlat.toFixed(8)])] } });
      r.valid.forEach(p => feats.push({ type: 'Feature', properties: { parcelle: r.pc.name, borne: p.label, utm_x: Math.round(p.e), utm_y: Math.round(p.n) }, geometry: { type: 'Point', coordinates: [+p.rlon.toFixed(8), +p.rlat.toFixed(8)] } }));
    }
    return JSON.stringify({ type: 'FeatureCollection', features: feats }, null, 1);
  }
  function toCSV(C) {
    const rows = [['Parcelle', 'Borne', 'Latitude DMS', 'Longitude DMS', 'Latitude', 'Longitude', `X UTM ${S.settings.zone}${S.settings.north ? 'N' : 'S'}`, 'Y UTM', 'Ecart DMS/UTM (m)']];
    for (const r of C.res) r.valid.forEach(p => rows.push([r.pc.name, p.label, Geo.fmtDMS(p.rlat, true), Geo.fmtDMS(p.rlon, false), p.rlat.toFixed(7), p.rlon.toFixed(7), Math.round(p.e), Math.round(p.n), p.gap != null ? p.gap.toFixed(1) : '']));
    rows.push([]); rows.push(['Parcelle', 'Superficie (m2)', 'Contenance', 'Perimetre (m)']);
    for (const r of C.res) if (r.an.ok) rows.push([r.pc.name, r.an.area.toFixed(1), Geo.haACa(r.an.area), r.an.perimeter.toFixed(2)]);
    return '﻿' + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
  }
  function parseKML(txt) {
    const doc = new DOMParser().parseFromString(txt, 'application/xml'); const parcels = [];
    doc.querySelectorAll('Placemark').forEach(pm => {
      const poly = pm.querySelector('Polygon coordinates, LineString coordinates'); if (!poly) return;
      const name = pm.querySelector('name')?.textContent?.trim() || `Parcelle ${parcels.length + 1}`;
      let pts = poly.textContent.trim().split(/\s+/).map(s => s.split(',').map(Number)).filter(a => a.length >= 2 && !isNaN(a[0]));
      if (pts.length > 1 && pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1]) pts.pop();
      parcels.push({ name, points: pts.map((a, i) => ({ label: Parser.nextLabel(i), lat: a[1], lon: a[0], utm: null })) });
    });
    return { parcels, zone: null, warnings: [] };
  }
  $('#menu').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; $('#menu').hidden = true;
    const C = computeAll(), act = b.dataset.act;
    if (['kml', 'geojson', 'csv'].includes(act) && !C.res.length) { toast('Aucune parcelle à exporter.'); return; }
    if (act === 'kml') download(fileBase() + '.kml', toKML(C), 'application/vnd.google-earth.kml+xml');
    if (act === 'geojson') download(fileBase() + '.geojson', toGeoJSON(C), 'application/geo+json');
    if (act === 'csv') download(fileBase() + '.csv', toCSV(C), 'text/csv;charset=utf-8');
    if (act === 'save') download(fileBase() + '.geoterrain.json', JSON.stringify(S, null, 1), 'application/json');
    if (act === 'open') $('#fileOpen').click();
    if (act === 'example') loadExample();
    if (act === 'new') { if (confirm('Effacer toutes les parcelles et les informations du projet ?')) { S = defaults(); save(); fillProject(); refresh(); toast('Nouveau projet'); } }
  });
  $('#fileOpen').onchange = async e => {
    const f = e.target.files[0]; if (!f) return; const txt = await f.text(); e.target.value = '';
    try {
      if (/\.json$/i.test(f.name) && !/geojson/i.test(f.name)) {
        const s = JSON.parse(txt); if (!s.parcels) throw 0; const d = defaults();
        S = { ...d, ...s, project: { ...d.project, ...s.project }, settings: { ...d.settings, ...s.settings } }; fillProject();
      } else if (/\.kml$/i.test(f.name)) { const r = parseKML(txt); if (!r.parcels.length) throw 0; importParsed(r, false); }
      else if (/geojson$/i.test(f.name)) {
        const g = JSON.parse(txt); const parcels = [];
        (g.features || []).filter(x => x.geometry?.type === 'Polygon').forEach((x, i) => {
          const ring = x.geometry.coordinates[0].slice(0, -1);
          parcels.push({ name: x.properties?.nom || x.properties?.name || `Parcelle ${i + 1}`, points: ring.map((a, k) => ({ label: Parser.nextLabel(k), lat: a[1], lon: a[0], utm: null })) });
        });
        importParsed({ parcels, zone: null }, false);
      } else { const r = Parser.parse(txt); if (!r.parcels.length) throw 0; importParsed(r, false); }
      refresh(); setTimeout(fitAll, 50); toast('Fichier importé');
    } catch (err) { toast('Fichier non reconnu.'); }
  };

  /* Exemple fictif (près de Maradi) */
  function loadExample() {
    const mk = (name, pts) => name + '\n' + pts.map(([l, e, n]) => {
      const g = Geo.fromUTM(e, n, 32, true);
      return `${l}\n${Geo.fmtDMS(g.lat, true).replace('°', '*')}\n${Geo.fmtDMS(g.lon, false).replace('°', '*')}\nUTM\n0${e}/${n}`;
    }).join('\n');
    let txt = mk('CHAMP EXEMPLE NORD', [['A', 296420, 1493210], ['B', 296512, 1493198], ['C', 296530, 1493120], ['D', 296455, 1493095], ['E', 296410, 1493140]]);
    txt += '\n\n' + mk('LOT EXEMPLE SUD', [['A', 296455, 1493095], ['B', 296530, 1493120], ['C', 296548, 1493040], ['D', 296470, 1493028]]);
    // erreur volontaire sur une latitude, pour illustrer le contrôle
    txt = txt.replace(/(LOT EXEMPLE SUD[\s\S]*?C\nN 13\*\d\d')(\d\d)/, (m, a, b) => a + String((+b + 2) % 60).padStart(2, '0'));
    $('#pasteText').value = txt; $('#pasteCard').open = true; showTab('saisie');
    toast('Exemple chargé dans la zone de texte : touchez « Analyser ».');
  }
  $('#lnkExample').onclick = e => { e.preventDefault(); loadExample(); };

  /* PDF */
  $('#btnPdf').onclick = async () => {
    const C = computeAll();
    if (!C.res.some(r => r.an.ok)) { toast('Il faut au moins une parcelle de 3 bornes.'); return; }
    if (!window.jspdf || !window.PDFReport) { toast('Module PDF en cours de chargement, réessayez.'); return; }
    $('#overlay').hidden = false;
    try { const blob = await PDFReport.build(C, S, msg => $('#overlayMsg').textContent = msg); download(fileBase() + '_Rapport_leve.pdf', blob); toast('Rapport PDF généré ✓'); }
    catch (err) { console.error(err); toast('Erreur lors de la génération du PDF.'); }
    finally { $('#overlay').hidden = true; $('#overlayMsg').textContent = 'Génération du rapport…'; }
  };

  /* Toast */
  let tt; function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => t.hidden = true, 3200); }

  /* ---------------- Rendu global ---------------- */
  function refresh() {
    save(); const C = computeAll();
    renderList(C); renderAnalyse(C); drawMap(C); fillParcelSelect();
  }
  /* étiquettes selon le niveau de zoom (évite l'encombrement) */
  function zoomClasses() {
    const z = map.getZoom(), el = map.getContainer();
    el.classList.toggle('z-noside', z < 18); el.classList.toggle('z-nobl', z < 17); el.classList.toggle('z-nopl', z < 14);
  }
  map.on('zoomend', zoomClasses);
  new ResizeObserver(() => map.invalidateSize()).observe($('#mapwrap'));

  fillProject(); refresh(); zoomClasses();
  if (S.parcels.length) { setTimeout(fitAll, 150); setTimeout(fitAll, 900); }
})();
