/* GéoTerrain — lecture de listes de coordonnées collées (formats libres) */
(function (global) {
  'use strict';

  function normalize(line) {
    return line
      .replace(/[‘’′´`]/g, "'")
      .replace(/[“”″«»]/g, '"')
      .replace(/''/g, '"')
      .replace(/[*º˚°]/g, '°')
      .replace(/ /g, ' ')
      .replace(/[﻿​-‏‪-‮]/g, '')
      .trim();
  }

  const num = s => parseFloat(String(s).replace(',', '.'));

  /* DMS / DM : hémisphère avant ou après. Ex: N 13°28'05,8"  |  13°28'05.8"N  |  E. 007°04'43,3" */
  const DMS_RE = /(?:([NSEWO])\s*[.:]?\s*\.?\s*)?(-?\d{1,3})\s*°\s*(\d{1,2}(?:[.,]\d+)?)\s*(?:'\s*(?:(\d{1,2}(?:[.,]\d+)?)\s*"?)?)?\s*([NSEWO](?![a-z]))?/gi;
  /* Degrés décimaux en paire : 13.468278, 7.078694 */
  const DEC_PAIR_RE = /(?:^|[^\d.])([NS]?\s*-?\d{1,2}[.,]\d{3,})\s*[°]?\s*[NS]?\s*[,;\s\/]\s*([EWO]?\s*-?\d{1,3}[.,]\d{3,})/i;
  /* Degré décimal seul avec hémisphère : N 13.468278 */
  const DEC_ONE_RE = /^([NSEWO])\s*[.:]?\s*(-?\d{1,3}[.,]\d{3,})\s*°?$/i;
  /* UTM : 0292014/1489734  |  E=292014 N=1489734  |  X 292014 Y 1489734 */
  const UTM_RE = /(\d{5,7}(?:[.,]\d+)?)\s*(?:m\b)?\s*[\/;,\s|]\s*(?:[NYny]\s*[=:]?\s*)?(\d{6,8}(?:[.,]\d+)?)/;
  const UTM_ZONE_RE = /\b(\d{1,2})\s*([C-HJ-NP-X])\b/i;
  const LABEL_RE = /^(?:borne|point|pt|sommet|b|p|s)?\s*([A-Z]{1,2}\d{0,3}|\d{1,3})\s*[:.\-)]?\s*$/i;
  const LEAD_LABEL_RE = /^((?:borne|point|pt)\s*[A-Z0-9]{1,4}|[A-Z]{1,2}\d{0,3}|\d{1,3})\s*[:\-)]\s*(.+)$/i;

  function dmsToDec(d, m, s) { const sign = String(d).trim().startsWith('-') ? -1 : 1; return sign * (Math.abs(num(d)) + num(m) / 60 + (s != null && s !== '' ? num(s) : 0) / 3600); }

  function parseCoords(line) {
    const out = { lat: null, lon: null, utm: null, zone: null };
    const L = line;
    // DMS
    const toks = []; let m; DMS_RE.lastIndex = 0;
    while ((m = DMS_RE.exec(L)) !== null) {
      if (m[0].trim() === '') { DMS_RE.lastIndex++; continue; }
      const hemi = (m[1] || m[5] || '').toUpperCase();
      let v = dmsToDec(m[2], m[3], m[4]);
      if (hemi === 'S' || hemi === 'W' || hemi === 'O') v = -Math.abs(v);
      toks.push({ hemi, v, idx: m.index });
    }
    if (toks.length) {
      for (const t of toks) {
        if (t.hemi === 'N' || t.hemi === 'S') out.lat = t.v;
        else if (t.hemi === 'E' || t.hemi === 'W' || t.hemi === 'O') out.lon = t.v;
        else if (/lon|lng|long|\bx\b/i.test(L.slice(Math.max(0, t.idx - 12), t.idx))) out.lon = t.v;
        else if (/lat|\by\b/i.test(L.slice(Math.max(0, t.idx - 12), t.idx))) out.lat = t.v;
        else if (out.lat == null) out.lat = t.v; else out.lon = t.v;
      }
      if (toks.length === 1 && !toks[0].hemi && !/lat|lon|lng/i.test(L)) out._ambiguous = true;
      return out;
    }
    // Décimal paire
    m = L.match(DEC_PAIR_RE);
    if (m) {
      let a = num(m[1].replace(/[NS\s]/gi, '')), b = num(m[2].replace(/[EWO\s]/gi, ''));
      if (/S/i.test(m[1])) a = -Math.abs(a); if (/[WO]/i.test(m[2])) b = -Math.abs(b);
      if (Math.abs(a) > 90 && Math.abs(b) <= 90) [a, b] = [b, a];
      out.lat = a; out.lon = b; return out;
    }
    m = L.match(DEC_ONE_RE);
    if (m) {
      const h = m[1].toUpperCase(); let v = num(m[2]);
      if (h === 'S' || h === 'W' || h === 'O') v = -Math.abs(v);
      if (h === 'N' || h === 'S') out.lat = v; else out.lon = v; return out;
    }
    // UTM
    const L2 = L.replace(/UTM/ig, ' ').replace(/\b[EX]\s*[=:]\s*/ig, ' ');
    m = L2.match(UTM_RE);
    if (m) {
      let e = num(m[1]), n = num(m[2]);
      if (e >= 1000000 && n < 1000000) [e, n] = [n, e];
      out.utm = { e, n };
      const z = L.replace(m[0], ' ').match(UTM_ZONE_RE);
      if (z) out.zone = { zone: +z[1], north: z[2].toUpperCase() >= 'N' };
      return out;
    }
    const z = /UTM/i.test(L) && L.match(UTM_ZONE_RE);
    if (z) out.zone = { zone: +z[1], north: z[2].toUpperCase() >= 'N' };
    return out;
  }

  function nextLabel(i) { let s = ''; i++; while (i > 0) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; }

  /* Retourne { parcels:[{name, points:[{label, lat, lon, utm}]}], zone, warnings } */
  function parse(text) {
    const lines = String(text || '').split(/\r?\n/);
    const parcels = []; const warnings = []; let zone = null;
    let parcel = null, pt = null;

    const ensureParcel = () => { if (!parcel) { parcel = { name: 'Parcelle ' + (parcels.length + 1), points: [] }; parcels.push(parcel); } };
    const flush = () => {
      if (pt && (pt.lat != null || pt.lon != null || pt.utm)) {
        ensureParcel();
        if (!pt.label) pt.label = nextLabel(parcel.points.length);
        parcel.points.push(pt);
      }
      pt = null;
    };
    const newPt = label => { flush(); pt = { label: label || null, lat: null, lon: null, utm: null }; };

    lines.forEach((raw, idx) => {
      let line = normalize(raw).replace(/^[.\-–•·\s]+/, '').replace(/["\s]+$/, m => m.includes('"') ? '"' : '');
      if (!line) return;
      if (/^utm\.?:?$/i.test(line)) return;

      let label = null;
      const lead = line.match(LEAD_LABEL_RE);
      if (lead && /\d{2,}|°/.test(lead[2]) && !/^[NSEWO]$/i.test(lead[1])) { label = lead[1].replace(/^(borne|point|pt)\s*/i, ''); line = lead[2]; }

      const c = parseCoords(line);
      const has = c.lat != null || c.lon != null || c.utm;
      if (c.zone) zone = c.zone;
      if (has) {
        if (label) newPt(label);
        if (!pt) newPt(null);
        if ((c.lat != null && pt.lat != null) || (c.lon != null && pt.lon != null) || (c.utm && pt.utm)) newPt(null);
        if (c.lat != null) pt.lat = c.lat;
        if (c.lon != null) pt.lon = c.lon;
        if (c.utm) pt.utm = c.utm;
        return;
      }
      if (c.zone) return;
      if (LABEL_RE.test(line) && line.length <= 12) {
        const lm = line.match(LABEL_RE); newPt(lm[1].toUpperCase()); return;
      }
      if (/[a-zà-ÿ]/i.test(line)) {
        flush();
        const name = line.replace(/[:\-–]+$/, '').trim();
        if (parcel && parcel.points.length === 0 && !parcel._named) { parcel.name = name; parcel._named = true; }
        else { parcel = { name, points: [], _named: true }; parcels.push(parcel); }
        return;
      }
      warnings.push(`Ligne ${idx + 1} non reconnue : « ${raw.trim()} »`);
    });
    flush();
    const result = parcels.filter(p => p.points.length).map(p => ({ name: p.name, points: p.points }));
    return { parcels: result, zone, warnings };
  }

  global.Parser = { parse, parseCoords, nextLabel };
})(typeof window !== 'undefined' ? window : globalThis);
