/* GéoTerrain — génération du rapport de levé topographique (PDF) */
(function () {
  'use strict';
  const BRAND = [31, 58, 46], ACCENT = [200, 137, 43], GREY = [110, 120, 114], INK = [27, 38, 32];
  const PW = 210, PH = 297, ML = 15, MR = 15, CW = PW - ML - MR, TOP = 24;
  const nf = (v, d = 0) => v == null || isNaN(v) ? '-' : Number(v).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/[  ]/g, ' ');
  const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const pale = (c, f = .78) => c.map(x => Math.round(x + (255 - x) * f));
  const clean = s => String(s ?? '').replace(/[→←]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/…/g, '...').replace(/[  ]/g, ' ').replace(/<[^>]+>/g, '');

  /* ---------- Image satellite composée à partir des tuiles ---------- */
  const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
  function merc(lat, lon, z) {
    const s = 256 * Math.pow(2, z), sin = Math.sin(lat * Math.PI / 180);
    return { x: (lon + 180) / 360 * s, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s };
  }
  function loadImg(url) {
    return new Promise(res => {
      const im = new Image(); im.crossOrigin = 'anonymous';
      const t = setTimeout(() => res(null), 12000);
      im.onload = () => { clearTimeout(t); res(im); }; im.onerror = () => { clearTimeout(t); res(null); };
      im.src = url;
    });
  }
  async function satImage(polys, W, H, o = {}) {
    const pad = o.pad ?? 0.3, maxZ = o.maxZoom ?? 18, minZ = o.minZoom ?? 3;
    const all = polys.flatMap(p => p.pts);
    if (!all.length) return null;
    const lats = all.map(p => p.lat), lons = all.map(p => p.lon);
    const bb = { n: Math.max(...lats), s: Math.min(...lats), e: Math.max(...lons), w: Math.min(...lons) };
    let z = o.zoom ?? maxZ;
    if (o.zoom == null) for (; z > minZ; z--) {
      const a = merc(bb.n, bb.w, z), b = merc(bb.s, bb.e, z);
      if ((b.x - a.x) * (1 + 2 * pad) <= W && (b.y - a.y) * (1 + 2 * pad) <= H) break;
    }
    const c = merc((bb.n + bb.s) / 2, (bb.e + bb.w) / 2, z);
    const ox = c.x - W / 2, oy = c.y - H / 2;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d'); g.fillStyle = '#d9d4c7'; g.fillRect(0, 0, W, H);
    const layers = [ESRI + 'World_Imagery/MapServer/tile/{z}/{y}/{x}'];
    if (o.labels) layers.push(ESRI + 'Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', ESRI + 'Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}');
    let okTiles = 0;
    for (const L of layers) {
      const jobs = [];
      for (let tx = Math.floor(ox / 256); tx <= Math.floor((ox + W) / 256); tx++)
        for (let ty = Math.floor(oy / 256); ty <= Math.floor((oy + H) / 256); ty++)
          jobs.push(loadImg(L.replace('{z}', z).replace('{x}', tx).replace('{y}', ty)).then(im => { if (im) { g.drawImage(im, tx * 256 - ox, ty * 256 - oy); okTiles++; } }));
      await Promise.all(jobs);
    }
    const P = (lat, lon) => { const m = merc(lat, lon, z); return [m.x - ox, m.y - oy]; };
    const lw = o.lineWidth ?? 3;
    if (o.marker) { // marqueur de zone pour le plan de situation
      const [x, y] = P((bb.n + bb.s) / 2, (bb.e + bb.w) / 2);
      g.strokeStyle = '#ff1744'; g.lineWidth = 4; g.beginPath(); g.arc(x, y, 26, 0, 2 * Math.PI); g.stroke();
      g.lineWidth = 2; g.beginPath(); g.moveTo(x - 40, y); g.lineTo(x - 30, y); g.moveTo(x + 30, y); g.lineTo(x + 40, y); g.moveTo(x, y - 40); g.lineTo(x, y - 30); g.moveTo(x, y + 30); g.lineTo(x, y + 40); g.stroke();
    }
    for (const p of polys) {
      if (o.marker) continue;
      const pts = p.pts.map(q => P(q.lat, q.lon));
      if (pts.length >= 3) {
        g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath();
        g.fillStyle = p.color + '44'; g.fill(); g.strokeStyle = p.color; g.lineWidth = lw; g.stroke();
      }
      if (o.points !== false) pts.forEach(([x, y], i) => {
        g.beginPath(); g.arc(x, y, 5, 0, 2 * Math.PI); g.fillStyle = '#fff'; g.fill(); g.strokeStyle = '#000'; g.lineWidth = 1.5; g.stroke();
        if (o.pointLabels) { g.font = 'bold 18px sans-serif'; g.lineWidth = 4; g.strokeStyle = '#000'; g.fillStyle = '#fff'; g.strokeText(p.pts[i].label, x + 7, y - 7); g.fillText(p.pts[i].label, x + 7, y - 7); }
      });
      if (o.names && pts.length) {
        const cx = pts.reduce((s, q) => s + q[0], 0) / pts.length, cy = pts.reduce((s, q) => s + q[1], 0) / pts.length;
        g.font = 'bold 20px sans-serif'; g.textAlign = 'center'; g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,.85)'; g.fillStyle = '#fff';
        g.strokeText(p.name, cx, cy); g.fillText(p.name, cx, cy); g.textAlign = 'left';
      }
    }
    // échelle graphique
    const mpp = 156543.03392 * Math.cos(((bb.n + bb.s) / 2) * Math.PI / 180) / Math.pow(2, z);
    const nice = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 50000];
    const target = W * 0.2 * mpp; const len = nice.reduce((b, n) => n <= target ? n : b, nice[0]); const px = len / mpp;
    g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(12, H - 44, px + 40, 34);
    g.fillStyle = '#000'; g.fillRect(22, H - 22, px, 6); g.fillStyle = '#fff'; g.fillRect(22 + px / 2, H - 21, px / 2 - 1, 4);
    g.fillStyle = '#000'; g.font = 'bold 15px sans-serif'; g.fillText(len >= 1000 ? (len / 1000) + ' km' : len + ' m', 22, H - 28);
    // nord
    g.fillStyle = 'rgba(255,255,255,.85)'; g.beginPath(); g.arc(W - 34, 38, 24, 0, 2 * Math.PI); g.fill();
    g.fillStyle = '#000'; g.beginPath(); g.moveTo(W - 34, 18); g.lineTo(W - 44, 48); g.lineTo(W - 34, 42); g.lineTo(W - 24, 48); g.closePath(); g.fill();
    g.font = 'bold 13px sans-serif'; g.textAlign = 'center'; g.fillText('N', W - 34, 60 + 0); g.textAlign = 'left';
    if (!okTiles) return { url: null, z };
    try { return { url: cv.toDataURL('image/jpeg', 0.86), z }; } catch (e) { return { url: null, z }; }
  }

  /* ---------- Plan parcellaire vectoriel ---------- */
  const SCALES = [100, 200, 250, 500, 750, 1000, 1250, 1500, 2000, 2500, 3000, 4000, 5000, 7500, 10000, 15000, 20000, 25000, 50000, 100000];
  function drawPlan(doc, r, others, x, y, w, h) {
    const P = r.valid, a = r.an, col = hex(r.pc.color);
    const inner = 12;
    const s = SCALES.find(s => a.width * 1000 / s <= w - 2 * inner && a.height * 1000 / s <= h - 2 * inner - 6) || SCALES.at(-1);
    const k = 1000 / s; // mm par mètre
    const cE = (a.bbox.minE + a.bbox.maxE) / 2, cN = (a.bbox.minN + a.bbox.maxN) / 2;
    const cx = x + w / 2, cy = y + h / 2;
    const X = e => cx + (e - cE) * k, Y = n => cy - (n - cN) * k;
    const E0 = cE - (w / 2) / k, E1 = cE + (w / 2) / k, N0 = cN - (h / 2) / k, N1 = cN + (h / 2) / k;
    doc.setDrawColor(...INK); doc.setLineWidth(0.4); doc.rect(x, y, w, h);
    // quadrillage
    const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];
    const step = steps.find(st => (E1 - E0) / st <= 6) || 5000;
    doc.setFontSize(5.8); doc.setTextColor(...GREY); doc.setDrawColor(205, 212, 207); doc.setLineWidth(0.15);
    for (let e = Math.ceil(E0 / step) * step; e <= E1; e += step) {
      const px = X(e); doc.line(px, y, px, y + h); doc.text(nf(e), px, y + h + 3, { align: 'center' });
    }
    for (let n = Math.ceil(N0 / step) * step; n <= N1; n += step) {
      const py = Y(n); doc.line(x, py, x + w, py); doc.text(nf(n), x - 1.2, py + 1, { align: 'right', angle: 0 });
    }
    // parcelles voisines entièrement visibles
    for (const o of others) {
      if (!o.an.ok || o === r) continue;
      const inside = o.valid.every(p => p.e > E0 && p.e < E1 && p.n > N0 && p.n < N1);
      if (!inside) continue;
      const oc = hex(o.pc.color);
      doc.setFillColor(...pale(oc, .88)); doc.setDrawColor(...pale(oc, .4)); doc.setLineWidth(0.3);
      polyPath(doc, o.valid.map(p => [X(p.e), Y(p.n)]), 'FD');
      doc.setFontSize(6.5); doc.setTextColor(...pale(oc, .2));
      const c = o.an.centroid; doc.text(clean(o.pc.name), X(c.e), Y(c.n), { align: 'center' });
    }
    // parcelle
    const pts = P.map(p => [X(p.e), Y(p.n)]);
    doc.setFillColor(...pale(col, .78)); doc.setDrawColor(...col); doc.setLineWidth(0.7);
    polyPath(doc, pts, 'FD');
    const C = [X(a.centroid.e), Y(a.centroid.n)];
    // longueurs des côtés
    doc.setFontSize(6.6); doc.setTextColor(...INK);
    a.sides.forEach(sd => {
      const [x1, y1] = pts[sd.from], [x2, y2] = pts[sd.to];
      const L = Math.hypot(x2 - x1, y2 - y1); if (L < 10) return;
      let ang = Math.atan2(-(y2 - y1), x2 - x1) * 180 / Math.PI; let dx = x2 - x1, dy = y2 - y1;
      if (ang > 90 || ang < -90) { ang += 180; dx = -dx; dy = -dy; }
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
      let nx = -(y2 - y1) / L, ny = (x2 - x1) / L; if ((mx + nx - C[0]) ** 2 + (my + ny - C[1]) ** 2 < (mx - C[0]) ** 2 + (my - C[1]) ** 2) { nx = -nx; ny = -ny; }
      const txt = nf(sd.d, 2) + ' m', tw = doc.getTextWidth(txt), ux = dx / L, uy = dy / L;
      const ox = mx + nx * 1.6 - ux * tw / 2 + (nx * 0.9), oy = my + ny * 1.6 - uy * tw / 2 + ny * 0.9;
      doc.text(txt, ox, oy, { angle: ang, baseline: 'middle' });
    });
    // bornes
    pts.forEach(([px, py], i) => {
      doc.setFillColor(255, 255, 255); doc.setDrawColor(...INK); doc.setLineWidth(0.35); doc.circle(px, py, 0.9, 'FD');
      let dx = px - C[0], dy = py - C[1]; const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
      doc.setFontSize(8.5); doc.setFont('helvetica', 'bold'); doc.setTextColor(...INK);
      doc.text(clean(P[i].label), px + dx * 3.4, py + dy * 3.4 + 1.2, { align: 'center' });
      doc.setFont('helvetica', 'normal');
    });
    // nom + surface au centre
    doc.setFontSize(9); doc.setFont('helvetica', 'bold'); doc.setTextColor(...col.map(c => c * .6));
    doc.text(clean(r.pc.name), C[0], C[1] - 1, { align: 'center' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.text(nf(a.area) + ' m²', C[0], C[1] + 3, { align: 'center' });
    // nord
    const nx0 = x + w - 10, ny0 = y + 6;
    doc.setFillColor(...INK); doc.triangle(nx0, ny0, nx0 - 2.8, ny0 + 8, nx0, ny0 + 6.2, 'F');
    doc.setFillColor(255, 255, 255); doc.setDrawColor(...INK); doc.setLineWidth(.25); doc.triangle(nx0, ny0, nx0 + 2.8, ny0 + 8, nx0, ny0 + 6.2, 'FD');
    doc.setFontSize(8); doc.setFont('helvetica', 'bold'); doc.text('N', nx0, ny0 + 12, { align: 'center' }); doc.setFont('helvetica', 'normal');
    // échelle graphique
    const nice = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000];
    const len = nice.reduce((b, n) => n * k <= w * 0.28 ? n : b, nice[0]), bl = len * k, bx = x + 5, by = y + h - 6;
    doc.setFillColor(255, 255, 255); doc.rect(bx - 2, by - 6, bl + 26, 9, 'F');
    for (let i = 0; i < 4; i++) { doc.setFillColor(...(i % 2 ? [255, 255, 255] : INK)); doc.setDrawColor(...INK); doc.rect(bx + i * bl / 4, by - 1.2, bl / 4, 1.6, 'FD'); }
    doc.setFontSize(6.5); doc.setTextColor(...INK);
    doc.text('0', bx, by - 2.2, { align: 'center' }); doc.text(`${len} m`, bx + bl, by - 2.2, { align: 'center' });
    doc.setFont('helvetica', 'bold'); doc.text(`Échelle 1/${nf(s)}`, bx + bl + 4, by + .4); doc.setFont('helvetica', 'normal');
    return s;
  }
  function polyPath(doc, pts, style) {
    const d = []; for (let i = 1; i < pts.length; i++) d.push([pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]);
    doc.lines(d, pts[0][0], pts[0][1], [1, 1], style, true);
  }

  /* ---------- Mise en page ---------- */
  function sectionTitle(doc, txt, y) {
    doc.setFillColor(...ACCENT); doc.rect(ML, y - 4, 1.6, 6, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...BRAND);
    doc.text(clean(txt), ML + 4, y + .6); doc.setFont('helvetica', 'normal'); doc.setTextColor(...INK);
    return y + 7;
  }
  function ensure(doc, y, need) { if (y + need > PH - 18) { doc.addPage(); return TOP + 4; } return y; }
  function para(doc, txt, y, size = 9, color = INK) {
    doc.setFontSize(size); doc.setTextColor(...color);
    const lines = doc.splitTextToSize(clean(txt), CW);
    y = ensure(doc, y, lines.length * size * 0.42);
    doc.text(lines, ML, y); return y + lines.length * size * 0.42 + 2;
  }
  const tableBase = { theme: 'grid', margin: { left: ML, right: MR, top: TOP + 2 }, styles: { fontSize: 8.2, cellPadding: 1.6, textColor: INK, lineColor: [205, 212, 207], lineWidth: .15 }, headStyles: { fillColor: BRAND, textColor: 255, fontStyle: 'bold' }, alternateRowStyles: { fillColor: [246, 248, 246] } };
  function table(doc, opts) { doc.autoTable({ ...tableBase, showFoot: 'lastPage', ...opts, styles: { ...tableBase.styles, ...(opts.styles || {}) } }); return doc.lastAutoTable.finalY + 6; }
  async function image(doc, y, img, h, caption) {
    y = ensure(doc, y, h + 8);
    if (img && img.url) { doc.addImage(img.url, 'JPEG', ML, y, CW, h); doc.setDrawColor(...INK); doc.setLineWidth(.3); doc.rect(ML, y, CW, h); }
    else { doc.setFillColor(238, 240, 236); doc.rect(ML, y, CW, h, 'F'); doc.setFontSize(9); doc.setTextColor(...GREY); doc.text('Image satellite indisponible (connexion internet requise lors de la génération).', PW / 2, y + h / 2, { align: 'center' }); }
    if (caption) { doc.setFontSize(7.5); doc.setTextColor(...GREY); doc.text(clean(caption), ML, y + h + 3.6); }
    return y + h + 8;
  }

  async function build(C, S, progress = () => { }) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    const pr = S.project, st = S.settings, Z = `${st.zone}${st.north ? 'N' : 'S'}`;
    const epsg = (st.north ? 32600 : 32700) + st.zone;
    const sigma = +st.prec || 3;
    const dateTxt = pr.date ? new Date(pr.date + 'T12:00:00').toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' }) : '-';
    const ref = pr.ref || ('GT-' + new Date().toISOString().slice(0, 10).replace(/-/g, ''));
    const R = C.res.filter(r => r.an.ok);
    const polys = R.map(r => ({ name: r.pc.name, color: r.pc.color, pts: r.valid.map(p => ({ lat: p.rlat, lon: p.rlon, label: p.label })) }));

    /* ----- Page 1 : couverture & synthèse ----- */
    doc.setFillColor(...BRAND); doc.rect(0, 0, PW, 40, 'F');
    doc.setFillColor(...ACCENT); doc.rect(0, 40, PW, 1.4, 'F');
    doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(19);
    doc.text('RAPPORT DE LEVÉ TOPOGRAPHIQUE', ML, 17);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(11);
    doc.text(clean(pr.title || 'Délimitation et calcul de superficies de parcelles'), ML, 25);
    doc.setFontSize(9); doc.text(clean(pr.place || ''), ML, 31.5);
    doc.setFontSize(8.5); doc.text(`Réf. : ${clean(ref)}`, PW - MR, 17, { align: 'right' }); doc.text(`Date : ${dateTxt}`, PW - MR, 22.5, { align: 'right' });
    doc.text(`${R.length} parcelle(s)`, PW - MR, 28, { align: 'right' });

    let y = 50;
    y = sectionTitle(doc, '1. Identification', y);
    const total = R.reduce((s, r) => s + r.an.area, 0);
    y = table(doc, {
      startY: y, theme: 'plain', styles: { fontSize: 8.8, cellPadding: 1.4 },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 52, textColor: BRAND } },
      body: [
        ['Projet', clean(pr.title || '-')], ['Localité / site', clean(pr.place || '-')], ['Demandeur', clean(pr.client || '-')],
        ['Opérateur', clean(pr.operator || '-')], ['Date du levé', dateTxt], ['Instrument / méthode', clean(pr.method || 'Relevé GNSS (GPS)')],
        ['Système de référence', `WGS 84 - Projection UTM fuseau ${Z} (EPSG:${epsg})`],
        ['Base de calcul', st.ref === 'utm' ? 'Coordonnées planes UTM (X, Y)' : 'Coordonnées géographiques converties en UTM'],
        ['Superficie totale levée', `${nf(total)} m²  (${Geo.haACa(total)})`]
      ]
    });

    progress('Plan de situation…');
    y = sectionTitle(doc, '2. Plan de situation', y);
    const sit = await satImage(polys, 1500, 820, { zoom: Math.min(15, Math.max(11, (await zoomFor(polys, 1500, 820)) - 3)), labels: true, marker: true });
    y = await image(doc, y, sit, CW * 820 / 1500, `Localisation de la zone levée (cercle rouge). Fond : imagerie Esri World Imagery et toponymie Esri. Zoom ${sit ? sit.z : '-'}.`);

    y = ensure(doc, y, 30);
    y = sectionTitle(doc, '3. Tableau récapitulatif des superficies', y);
    y = table(doc, {
      startY: y,
      head: [['N°', 'Parcelle', 'Bornes', 'Superficie (m²)', 'Contenance', 'Périmètre (m)', 'Contrôle']],
      body: R.map((r, i) => { const ne = r.alerts.filter(a => a.t === 'err').length; return [i + 1, clean(r.pc.name), r.valid.length, nf(r.an.area), Geo.haACa(r.an.area), nf(r.an.perimeter, 2), ne ? `${ne} anomalie(s)` : 'Conforme']; }),
      foot: [['', 'TOTAL', R.reduce((s, r) => s + r.valid.length, 0), nf(total), Geo.haACa(total), '', '']],
      footStyles: { fillColor: [232, 238, 233], textColor: INK, fontStyle: 'bold' },
      columnStyles: { 0: { halign: 'center', cellWidth: 9 }, 2: { halign: 'center' }, 3: { halign: 'right' }, 5: { halign: 'right' } },
      didParseCell: d => { if (d.section === 'body' && d.column.index === 6) d.cell.styles.textColor = /anomalie/.test(d.cell.raw) ? [179, 38, 30] : [46, 125, 50]; }
    });

    /* ----- Vue d'ensemble ----- */
    progress('Vue d\'ensemble satellite…');
    doc.addPage(); y = TOP + 4;
    y = sectionTitle(doc, '4. Vue d\'ensemble des parcelles', y);
    const ov = await satImage(polys, 1500, 1000, { maxZoom: 18, names: true, pointLabels: R.reduce((s, r) => s + r.valid.length, 0) <= 40 });
    y = await image(doc, y, ov, CW * 1000 / 1500, 'Contours des parcelles et bornes sur imagerie satellite (Esri World Imagery).');
    if (C.rel.length) {
      y = ensure(doc, y, 25);
      y = sectionTitle(doc, '5. Relations entre parcelles', y);
      y = table(doc, {
        startY: y, head: [['Parcelle 1', 'Parcelle 2', 'Situation', 'Distance mini (m)', 'Entre centres (m)', 'Direction']],
        body: C.rel.map(x => [clean(x.a.pc.name), clean(x.b.pc.name), x.over ? `Chevauchement ~${nf(x.ov)} m²` : x.md < 2 ? 'Contiguës' : 'Séparées', x.over ? '0' : nf(x.md, 1), nf(x.dc, 1), `${Geo.orientName(x.g)} (${nf(x.g, 1)}°)`]),
        columnStyles: { 3: { halign: 'right' }, 4: { halign: 'right' } },
        didParseCell: d => { if (d.section === 'body' && d.column.index === 2 && /Chevauch/.test(d.cell.raw)) d.cell.styles.textColor = [179, 38, 30]; }
      });
    }

    /* ----- Fiches parcelles ----- */
    let sec = C.rel.length ? 6 : 5;
    for (let i = 0; i < R.length; i++) {
      const r = R[i], a = r.an, col = hex(r.pc.color);
      progress(`Fiche parcelle ${i + 1}/${R.length}…`);
      doc.addPage(); y = TOP + 4;
      y = sectionTitle(doc, `${sec}.${i + 1}  Fiche parcellaire : ${r.pc.name}`, y);
      // bandeau de chiffres clés
      const kp = [['Superficie', nf(a.area) + ' m²'], ['Contenance', Geo.haACa(a.area)], ['Périmètre', nf(a.perimeter, 2) + ' m'], ['Bornes', String(a.n)]];
      const bw = CW / 4;
      kp.forEach(([k, v], j) => {
        doc.setFillColor(...(j === 0 ? pale(col, .82) : [244, 246, 243])); doc.rect(ML + j * bw, y, bw - 2, 13, 'F');
        doc.setFontSize(7.2); doc.setTextColor(...GREY); doc.text(k.toUpperCase(), ML + j * bw + 3, y + 4.6);
        doc.setFontSize(11); doc.setFont('helvetica', 'bold'); doc.setTextColor(...INK); doc.text(v, ML + j * bw + 3, y + 10.5); doc.setFont('helvetica', 'normal');
      });
      y += 18;
      const ph = 112;
      const scale = drawPlan(doc, r, C.res, ML + 8, y, CW - 8, ph);
      doc.setFontSize(7); doc.setTextColor(...GREY);
      doc.text(`Plan parcellaire - quadrillage UTM ${Z} (m) - échelle 1/${nf(scale)} pour une impression A4 à 100 %.`, ML, y + ph + 7);
      y += ph + 12;

      y = table(doc, {
        startY: y, head: [['Borne', 'Latitude', 'Longitude', `X (Est) UTM ${Z}`, 'Y (Nord) UTM', 'Contrôle']],
        body: r.valid.map(p => [clean(p.label), Geo.fmtDMS(p.rlat, true), Geo.fmtDMS(p.rlon, false), nf(p.e, p.hasUtm && st.ref === 'utm' ? 0 : 2), nf(p.n, p.hasUtm && st.ref === 'utm' ? 0 : 2),
          p.gap == null ? (p.hasUtm ? 'UTM seul' : 'DMS seul') : p.mismatch ? `Écart ${nf(p.gap)} m - DMS saisi : ${Geo.fmtDMS(p.lat, true)} ${Geo.fmtDMS(p.lon, false)}` : `OK (${nf(p.gap, 1)} m)`]),
        columnStyles: { 0: { fontStyle: 'bold', halign: 'center', cellWidth: 14 }, 3: { halign: 'right' }, 4: { halign: 'right' } },
        didParseCell: d => { if (d.section === 'body' && d.column.index === 5 && /Écart/.test(d.cell.raw)) { d.cell.styles.textColor = [179, 38, 30]; d.cell.styles.fontStyle = 'bold'; } }
      });
      y = table(doc, {
        startY: ensure(doc, y, 30), head: [['Côté', 'Longueur (m)', 'Gisement (°)', 'Gisement (gr)', 'Direction', 'Angle intérieur']],
        body: a.sides.map(sd => [`${clean(r.valid[sd.from].label)} - ${clean(r.valid[sd.to].label)}`, nf(sd.d, 2), nf(sd.g, 2), nf(sd.g * 400 / 360, 2), Geo.orientName(sd.g), `${clean(r.valid[sd.from].label)} : ${nf(a.angles[sd.from], 2)}°`]),
        foot: [['Total', nf(a.perimeter, 2), '', '', '', `Somme : ${nf(a.angleSum, 2)}° (théor. ${(a.n - 2) * 180}°)`]],
        footStyles: { fillColor: [232, 238, 233], textColor: INK, fontStyle: 'bold' },
        columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' } }
      });
      const c = Geo.fromUTM(a.centroid.e, a.centroid.n, st.zone, st.north);
      const sA = Geo.areaSigma(r.valid, sigma);
      y = table(doc, {
        startY: ensure(doc, y, 40), head: [['Caractéristique', 'Valeur']], columnStyles: { 0: { cellWidth: 62, fontStyle: 'bold' } },
        body: [
          ['Superficie', `${nf(a.area, 1)} m²  =  ${nf(a.area / 10000, 4)} ha  =  ${Geo.haACa(a.area)}`],
          ['Incertitude sur la surface', `± ${nf(sA)} m² (± ${nf(sA / a.area * 100, 1)} %) pour une précision GPS de ± ${sigma} m par borne`],
          ['Centroïde', `${Geo.fmtDMS(c.lat, true)}  ${Geo.fmtDMS(c.lon, false)}  -  X ${nf(a.centroid.e)} / Y ${nf(a.centroid.n)}`],
          ['Emprise (Est-Ouest x Nord-Sud)', `${nf(a.width, 1)} m x ${nf(a.height, 1)} m`],
          ['Plus grande diagonale', `${nf(a.diagMax, 1)} m`],
          ['Plus long / plus court côté', `${clean(r.valid[a.longest.from].label)}-${clean(r.valid[a.longest.to].label)} : ${nf(a.longest.d, 2)} m  /  ${clean(r.valid[a.shortest.from].label)}-${clean(r.valid[a.shortest.to].label)} : ${nf(a.shortest.d, 2)} m`],
          ['Indice de compacité (Gravelius inv.)', `${nf(a.compact, 3)} - forme ${a.compact > .75 ? 'compacte' : a.compact > .55 ? 'régulière' : 'allongée / irrégulière'}`],
          ['Sens de description', a.cw ? 'Horaire' : 'Anti-horaire']
        ]
      });
      const al = r.alerts.filter(x => x.t !== 'info');
      if (al.length) {
        y = ensure(doc, y, 14);
        doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(...BRAND); doc.text('Contrôles et observations', ML, y); doc.setFont('helvetica', 'normal'); y += 5;
        for (const x of al) {
          const colr = x.t === 'err' ? [179, 38, 30] : x.t === 'warn' ? [150, 90, 0] : [46, 125, 50];
          const lines = doc.splitTextToSize(clean((x.t === 'err' ? '[!] ' : x.t === 'warn' ? '[?] ' : '[OK] ') + x.m), CW);
          y = ensure(doc, y, lines.length * 3.8 + 2);
          doc.setFontSize(8.4); doc.setTextColor(...colr); doc.text(lines, ML, y); y += lines.length * 3.8 + 1.5;
        }
        y += 3;
      }
      progress(`Image satellite ${i + 1}/${R.length}…`);
      const im = await satImage([polys[i]], 1500, 900, { maxZoom: 18, pointLabels: true, lineWidth: 3.5 });
      y = await image(doc, ensure(doc, y, CW * 0.6 + 8), im, CW * 900 / 1500, `${clean(r.pc.name)} sur imagerie satellite (Esri World Imagery).`);
    }

    /* ----- Méthodologie & certification ----- */
    doc.addPage(); y = TOP + 4;
    y = sectionTitle(doc, `${sec + 1}. Méthodologie`, y);
    y = para(doc, `Les coordonnées des bornes ont été relevées par ${pr.method ? clean(pr.method) : 'GNSS (GPS)'} dans le système géodésique WGS 84. Les coordonnées géographiques (latitude, longitude en degrés-minutes-secondes) sont converties en coordonnées planes dans la projection Universal Transverse Mercator, fuseau ${Z} (méridien central ${(st.zone - 1) * 6 - 180 + 3}° E, facteur d'échelle 0,9996, EPSG:${epsg}).`, y);
    y = para(doc, `Les superficies sont calculées sur les coordonnées planes par la formule de Gauss (méthode des trapèzes / « shoelace ») : S = 1/2 |Somme (Xi.Yi+1 - Xi+1.Yi)|. Les longueurs sont les distances planes entre bornes consécutives, les gisements sont comptés depuis le Nord dans le sens horaire (en degrés et en grades). Le contour est fermé en reliant la dernière borne à la première, dans l'ordre de description.`, y);
    y = para(doc, `Lorsque les deux formes de coordonnées (géographiques et UTM) sont fournies pour une borne, leur concordance est contrôlée avec une tolérance de ${st.tol} m. En cas d'écart, la référence retenue pour les calculs est ${st.ref === 'utm' ? 'la coordonnée UTM' : 'la coordonnée géographique'} et l'anomalie est signalée dans la fiche de la parcelle concernée. L'incertitude sur la surface est estimée par propagation des erreurs (sigma S = sigma/2 . racine(Somme Di²), Di étant la distance entre les deux voisines de chaque borne) pour une précision de positionnement de ± ${sigma} m.`, y);
    if (pr.notes) { y = sectionTitle(doc, `${sec + 2}. Observations de l'opérateur`, y + 2); y = para(doc, pr.notes, y); }
    y = ensure(doc, y + 4, 70);
    y = sectionTitle(doc, 'Certification', y);
    y = para(doc, `Le présent rapport, comprenant ${R.length} fiche(s) parcellaire(s) pour une superficie totale de ${nf(total)} m² (${Geo.haACa(total)}), a été établi sur la base des coordonnées relevées sur le terrain. Il ne se substitue pas à un plan cadastral ou à un titre foncier officiel, qui relèvent des services compétents.`, y);
    y += 4;
    const bx = [ML, ML + CW / 2 + 5], bw2 = CW / 2 - 5;
    ['L\'opérateur', 'Visa / Cachet'].forEach((t, j) => {
      doc.setDrawColor(...GREY); doc.setLineWidth(.3); doc.rect(bx[j], y, bw2, 40);
      doc.setFontSize(9); doc.setFont('helvetica', 'bold'); doc.setTextColor(...BRAND); doc.text(t, bx[j] + 3, y + 5.5); doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5); doc.setTextColor(...INK);
      if (j === 0) { doc.text(clean(pr.operator || 'Nom : ............................................'), bx[j] + 3, y + 12); doc.text(`Fait à ${clean((pr.place || '...........................').split(',')[0])}, le ${dateTxt}`, bx[j] + 3, y + 18); doc.text('Signature :', bx[j] + 3, y + 25); }
    });

    /* ----- En-têtes et pieds de page ----- */
    const n = doc.getNumberOfPages();
    for (let p = 1; p <= n; p++) {
      doc.setPage(p);
      if (p > 1) {
        doc.setFillColor(...BRAND); doc.rect(0, 0, PW, 14, 'F'); doc.setFillColor(...ACCENT); doc.rect(0, 14, PW, .8, 'F');
        doc.setTextColor(255, 255, 255); doc.setFontSize(9); doc.setFont('helvetica', 'bold'); doc.text('RAPPORT DE LEVÉ TOPOGRAPHIQUE', ML, 9);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.text(clean(`${pr.title || ''}${pr.place ? ' - ' + pr.place : ''}`).slice(0, 70), PW - MR, 9, { align: 'right' });
      }
      doc.setDrawColor(205, 212, 207); doc.setLineWidth(.3); doc.line(ML, PH - 12, PW - MR, PH - 12);
      doc.setFontSize(7.2); doc.setTextColor(...GREY);
      doc.text(`Réf. ${clean(ref)}  -  WGS 84 / UTM ${Z}  -  Établi avec GéoTerrain`, ML, PH - 8);
      doc.text(`Page ${p} / ${n}`, PW - MR, PH - 8, { align: 'right' });
    }
    progress('Finalisation…');
    return doc.output('blob');
  }
  async function zoomFor(polys, W, H) {
    const all = polys.flatMap(p => p.pts); const lats = all.map(p => p.lat), lons = all.map(p => p.lon);
    for (let z = 19; z > 3; z--) { const a = merc(Math.max(...lats), Math.min(...lons), z), b = merc(Math.min(...lats), Math.max(...lons), z); if ((b.x - a.x) * 1.6 <= W && (b.y - a.y) * 1.6 <= H) return z; }
    return 4;
  }

  window.PDFReport = { build, satImage };
})();
