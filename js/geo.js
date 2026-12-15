/* GéoTerrain — moteur géodésique (WGS84 / UTM) et calculs de parcelles */
(function (global) {
  'use strict';
  const A = 6378137.0, F = 1 / 298.257223563, K0 = 0.9996;
  const E2 = F * (2 - F), EP2 = E2 / (1 - E2);
  const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;

  function zoneFromLon(lon) { return Math.min(60, Math.max(1, Math.floor((lon + 180) / 6) + 1)); }

  function toUTM(lat, lon, zone, north) {
    if (zone == null) zone = zoneFromLon(lon);
    if (north == null) north = lat >= 0;
    const lon0 = rad((zone - 1) * 6 - 180 + 3), phi = rad(lat), lam = rad(lon);
    const s = Math.sin(phi), c = Math.cos(phi), t = Math.tan(phi);
    const N = A / Math.sqrt(1 - E2 * s * s), T = t * t, C = EP2 * c * c, Aa = c * (lam - lon0);
    const M = A * ((1 - E2 / 4 - 3 * E2 * E2 / 64 - 5 * E2 ** 3 / 256) * phi
      - (3 * E2 / 8 + 3 * E2 * E2 / 32 + 45 * E2 ** 3 / 1024) * Math.sin(2 * phi)
      + (15 * E2 * E2 / 256 + 45 * E2 ** 3 / 1024) * Math.sin(4 * phi)
      - (35 * E2 ** 3 / 3072) * Math.sin(6 * phi));
    const x = K0 * N * (Aa + (1 - T + C) * Aa ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * EP2) * Aa ** 5 / 120) + 500000;
    let y = K0 * (M + N * t * (Aa * Aa / 2 + (5 - T + 9 * C + 4 * C * C) * Aa ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * EP2) * Aa ** 6 / 720));
    if (!north) y += 10000000;
    return { e: x, n: y, zone, north };
  }

  function fromUTM(e, n, zone, north) {
    const x = e - 500000, y = north ? n : n - 10000000;
    const lon0 = rad((zone - 1) * 6 - 180 + 3);
    const M = y / K0;
    const mu = M / (A * (1 - E2 / 4 - 3 * E2 * E2 / 64 - 5 * E2 ** 3 / 256));
    const e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));
    const p1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 * e1 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
      + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
    const s = Math.sin(p1), c = Math.cos(p1), t = Math.tan(p1);
    const N1 = A / Math.sqrt(1 - E2 * s * s), T1 = t * t, C1 = EP2 * c * c;
    const R1 = A * (1 - E2) / Math.pow(1 - E2 * s * s, 1.5), D = x / (N1 * K0);
    const lat = p1 - (N1 * t / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * EP2) * D ** 4 / 24
      + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * EP2 - 3 * C1 * C1) * D ** 6 / 720);
    const lon = lon0 + (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * EP2 + 24 * T1 * T1) * D ** 5 / 120) / c;
    return { lat: deg(lat), lon: deg(lon) };
  }

  function dmsParts(v) {
    const sign = v < 0 ? -1 : 1; v = Math.abs(v);
    let d = Math.floor(v), m = Math.floor((v - d) * 60), s = ((v - d) * 60 - m) * 60;
    s = Math.round(s * 10) / 10;
    if (s >= 60) { s = 0; m++; } if (m >= 60) { m = 0; d++; }
    return { sign, d, m, s };
  }
  let DEC = ',';
  function setDecimal(c) { DEC = c; }
  function fmtDMS(v, isLat) {
    const p = dmsParts(v);
    const h = isLat ? (p.sign < 0 ? 'S' : 'N') : (p.sign < 0 ? 'W' : 'E');
    const dd = isLat ? String(p.d).padStart(2, '0') : String(p.d).padStart(3, '0');
    return `${h} ${dd}°${String(p.m).padStart(2, '0')}'${p.s.toFixed(1).padStart(4, '0').replace('.', DEC)}"`;
  }

  const dist = (a, b) => Math.hypot(b.e - a.e, b.n - a.n);
  function bearing(a, b) { let g = deg(Math.atan2(b.e - a.e, b.n - a.n)); if (g < 0) g += 360; return g; }
  function signedArea(P) { let s = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; s += p.e * q.n - q.e * p.n; } return s / 2; }
  function perimeter(P) { let s = 0; for (let i = 0; i < P.length; i++) s += dist(P[i], P[(i + 1) % P.length]); return s; }
  function centroid(P) {
    const a = signedArea(P);
    if (Math.abs(a) < 1e-9) { return { e: P.reduce((s, p) => s + p.e, 0) / P.length, n: P.reduce((s, p) => s + p.n, 0) / P.length }; }
    let cx = 0, cy = 0;
    for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], f = p.e * q.n - q.e * p.n; cx += (p.e + q.e) * f; cy += (p.n + q.n) * f; }
    return { e: cx / (6 * a), n: cy / (6 * a) };
  }
  function segInter(p1, p2, p3, p4) {
    const d = (p2.e - p1.e) * (p4.n - p3.n) - (p2.n - p1.n) * (p4.e - p3.e);
    if (Math.abs(d) < 1e-12) return false;
    const u = ((p3.e - p1.e) * (p4.n - p3.n) - (p3.n - p1.n) * (p4.e - p3.e)) / d;
    const v = ((p3.e - p1.e) * (p2.n - p1.n) - (p3.n - p1.n) * (p2.e - p1.e)) / d;
    return u > 1e-9 && u < 1 - 1e-9 && v > 1e-9 && v < 1 - 1e-9;
  }
  function selfIntersections(P) {
    const n = P.length, out = [];
    if (n < 4) return out;
    for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segInter(P[i], P[(i + 1) % n], P[j], P[(j + 1) % n])) out.push([i, j]);
    }
    return out;
  }
  function interiorAngles(P) {
    const n = P.length, ccw = signedArea(P) > 0, out = [];
    for (let i = 0; i < n; i++) {
      const c = P[i], pr = P[(i - 1 + n) % n], nx = P[(i + 1) % n];
      const aa = Math.atan2(pr.n - c.n, pr.e - c.e), ab = Math.atan2(nx.n - c.n, nx.e - c.e);
      let t = ccw ? aa - ab : ab - aa; t = ((t % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      out.push(deg(t));
    }
    return out;
  }
  function pointInPoly(pt, P) {
    let inside = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const a = P[i], b = P[j];
      if ((a.n > pt.n) !== (b.n > pt.n) && pt.e < (b.e - a.e) * (pt.n - a.n) / (b.n - a.n) + a.e) inside = !inside;
    }
    return inside;
  }
  function distPtSeg(p, a, b) {
    const dx = b.e - a.e, dy = b.n - a.n, L = dx * dx + dy * dy;
    let t = L ? ((p.e - a.e) * dx + (p.n - a.n) * dy) / L : 0; t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.e - (a.e + t * dx), p.n - (a.n + t * dy));
  }
  function polyMinDist(P, Q) {
    let m = Infinity;
    for (const p of P) for (let i = 0; i < Q.length; i++) m = Math.min(m, distPtSeg(p, Q[i], Q[(i + 1) % Q.length]));
    for (const q of Q) for (let i = 0; i < P.length; i++) m = Math.min(m, distPtSeg(q, P[i], P[(i + 1) % P.length]));
    return m;
  }
  function polysOverlap(P, Q) {
    for (let i = 0; i < P.length; i++) for (let j = 0; j < Q.length; j++)
      if (segInter(P[i], P[(i + 1) % P.length], Q[j], Q[(j + 1) % Q.length])) return true;
    return P.some(p => pointInPoly(p, Q)) || Q.some(q => pointInPoly(q, P));
  }
  /* Surface de chevauchement approchée par échantillonnage sur grille */
  function overlapArea(P, Q) {
    const minE = Math.max(Math.min(...P.map(p => p.e)), Math.min(...Q.map(p => p.e)));
    const maxE = Math.min(Math.max(...P.map(p => p.e)), Math.max(...Q.map(p => p.e)));
    const minN = Math.max(Math.min(...P.map(p => p.n)), Math.min(...Q.map(p => p.n)));
    const maxN = Math.min(Math.max(...P.map(p => p.n)), Math.max(...Q.map(p => p.n)));
    if (maxE <= minE || maxN <= minN) return 0;
    const steps = 200, dx = (maxE - minE) / steps, dy = (maxN - minN) / steps; let c = 0;
    for (let i = 0; i < steps; i++) for (let j = 0; j < steps; j++) {
      const pt = { e: minE + (i + .5) * dx, n: minN + (j + .5) * dy };
      if (pointInPoly(pt, P) && pointInPoly(pt, Q)) c++;
    }
    return c * dx * dy;
  }
  /* Écart-type de la surface pour une précision sigma (m) sur chaque coordonnée */
  function areaSigma(P, sigma) {
    const n = P.length; if (n < 3) return 0; let s = 0;
    for (let i = 0; i < n; i++) { const a = P[(i - 1 + n) % n], b = P[(i + 1) % n]; s += (b.e - a.e) ** 2 + (b.n - a.n) ** 2; }
    return sigma / 2 * Math.sqrt(s);
  }
  function haACa(m2) {
    const r = Math.round(m2), ha = Math.floor(r / 10000), a = Math.floor((r % 10000) / 100), ca = r % 100;
    return `${ha} ha ${String(a).padStart(2, '0')} a ${String(ca).padStart(2, '0')} ca`;
  }
  const ORIENT = ['Nord', 'Nord-Est', 'Est', 'Sud-Est', 'Sud', 'Sud-Ouest', 'Ouest', 'Nord-Ouest'];
  function orientName(g) { return ORIENT[Math.round(g / 45) % 8]; }
  function orientIndex(g) { return Math.round(g / 45) % 8; }

  /* Analyse complète d'une parcelle (P = points avec e,n) */
  function analyse(P) {
    const n = P.length, res = { n, ok: n >= 3 };
    res.perimeter = n >= 2 ? perimeter(P) : 0;
    if (n < 3) return res;
    const sa = signedArea(P);
    res.area = Math.abs(sa); res.cw = sa < 0;
    res.centroid = centroid(P);
    res.sides = P.map((p, i) => { const q = P[(i + 1) % n]; return { from: i, to: (i + 1) % n, d: dist(p, q), g: bearing(p, q) }; });
    res.angles = interiorAngles(P);
    res.angleSum = res.angles.reduce((s, a) => s + a, 0);
    res.selfX = selfIntersections(P);
    const es = P.map(p => p.e), ns = P.map(p => p.n);
    res.bbox = { minE: Math.min(...es), maxE: Math.max(...es), minN: Math.min(...ns), maxN: Math.max(...ns) };
    res.width = res.bbox.maxE - res.bbox.minE; res.height = res.bbox.maxN - res.bbox.minN;
    res.compact = 4 * Math.PI * res.area / (res.perimeter ** 2);
    const longest = res.sides.reduce((a, b) => b.d > a.d ? b : a);
    res.longest = longest; res.shortest = res.sides.reduce((a, b) => b.d < a.d ? b : a);
    let maxD = 0; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) maxD = Math.max(maxD, dist(P[i], P[j]));
    res.diagMax = maxD;
    return res;
  }

  global.Geo = { toUTM, fromUTM, zoneFromLon, fmtDMS, dmsParts, dist, bearing, signedArea, perimeter, centroid,
    selfIntersections, interiorAngles, pointInPoly, polyMinDist, polysOverlap, overlapArea, areaSigma, haACa, orientName, orientIndex, setDecimal, analyse };
})(typeof window !== 'undefined' ? window : globalThis);
