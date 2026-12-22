/* ==========================================================================
 * Fonctions communes (sans DOM) des widgets « Fiche médicament » et « Classeur »
 * de la base de données publique des médicaments : formats, regroupements,
 * recherche de médicaments, filtres. Testables hors navigateur (tests/fiche.test.js).
 * ========================================================================== */
const Fiche = (() => {
  'use strict';

  // ---------- Utilitaires (sans DOM) ----------
  const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const txt = (v) => (v === null || v === undefined ? '' : String(v).trim());
  const key = (v) => txt(v);

  // Dates Grist (secondes depuis 1970, UTC) -> jj/mm/aaaa
  function fmtDate(v) {
    if (typeof v !== 'number' || !isFinite(v)) return txt(v);
    const d = new Date(v * 1000);
    return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
  }
  const fmtEuro = (v) => (typeof v === 'number' ? v.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' }) : txt(v));
  const fmtPct = (v) => (typeof v === 'number' ? `${Math.round(v * 100)} %` : txt(v));

  // Colonnes d'une table Grist (format colonne) -> tableau d'objets
  function toRows(t) {
    const cols = Object.keys(t).filter((c) => c !== 'id');
    return (t.id || []).map((id, i) => { const o = { id }; cols.forEach((c) => { o[c] = t[c][i]; }); return o; });
  }
  function groupBy(rows, col) {
    const m = new Map();
    rows.forEach((r) => { const k = key(r[col]); if (!m.has(k)) m.set(k, []); m.get(k).push(r); });
    return m;
  }

  // Composition : regroupée par élément pharmaceutique ; une fraction thérapeutique (FT)
  // suit la substance active (SA) qui porte le même numéro de lien.
  function groupCompo(rows) {
    const byElem = new Map();
    rows.forEach((r) => {
      const e = txt(r.Designation_element_pharmaceutique) || '—';
      if (!byElem.has(e)) byElem.set(e, []);
      byElem.get(e).push(r);
    });
    return [...byElem.entries()].map(([element, list]) => ({
      element,
      rows: list.slice().sort((a, b) => ((a.Numero_lien ?? 0) - (b.Numero_lien ?? 0))
        || (txt(a.Nature_composant) === 'SA' ? -1 : 1) - (txt(b.Nature_composant) === 'SA' ? -1 : 1)
        || txt(a.Denomination_substance).localeCompare(txt(b.Denomination_substance), 'fr')),
    }));
  }

  // Disponibilité : signalement actif (colonne Actif), sinon le plus récent
  function pickDispo(rows) {
    if (!rows || !rows.length) return null;
    const sorted = rows.slice().sort((a, b) => (b.Date_mise_a_jour || 0) - (a.Date_mise_a_jour || 0));
    return sorted.find((r) => r.Actif === true) || sorted[0];
  }

  // Présentations : commercialisées d'abord, puis par libellé
  function sortCip(rows) {
    const rank = (r) => (/^D[ée]claration de commercialisation/i.test(txt(r.Etat_commercialisation)) ? 0 : 1);
    return rows.slice().sort((a, b) => rank(a) - rank(b) || txt(a.Libelle_presentation).localeCompare(txt(b.Libelle_presentation), 'fr'));
  }

  // Code (CIS, CIP7, CIP13) sous forme de chiffres, quelle que soit la forme de la valeur Grist :
  // texte, nombre (CIP en colonne numérique) ou liste
  function codeText(v) {
    if (Array.isArray(v)) {
      for (const x of (v[0] === 'L' ? v.slice(1) : v)) { const c = codeText(x); if (c) return c; }
      return '';
    }
    if (typeof v === 'number') return isFinite(v) ? String(Math.round(v)) : '';
    return String(v ?? '').replace(/\D/g, '');
  }
  // Référence Grist (numéro de ligne, éventuellement ['R', table, id]) -> numéro de ligne
  const refId = (v) => (Array.isArray(v) ? v[v.length - 1] : v);

  // Recherche de médicaments.
  // index : [{ n (nom normalisé), ... }] ; codes : [{ code, kind, m }] (m : élément de index).
  // Saisie de 3 chiffres ou plus (espaces, points et tirets ignorés) : codes égaux, puis codes
  // qui commencent par la saisie ; chaque résultat porte le code trouvé (champ match).
  // Sinon tous les mots doivent figurer dans le nom ; les noms qui commencent par la saisie,
  // puis par le premier mot, d'abord.
  function search(index, q, limit = 30, codes = null) {
    const n = norm(q);
    if (!n) return [];
    const digits = q.replace(/[\s.\-]/g, '');
    if (/^\d{3,13}$/.test(digits) && codes) {
      const exact = []; const prefix = []; const seen = new Set();
      for (const c of codes) {
        if (!c.code.startsWith(digits)) continue;
        (c.code === digits ? exact : prefix).push(c);
      }
      prefix.sort((a, b) => a.code.length - b.code.length || a.code.localeCompare(b.code));
      const out = [];
      for (const c of exact.concat(prefix)) {
        if (seen.has(c.m)) continue;
        seen.add(c.m);
        out.push(Object.assign({}, c.m, { match: `${c.kind} ${c.code}` }));
        if (out.length >= limit) break;
      }
      return out;
    }
    const words = n.split(' ');
    const hits = [];
    for (const m of index) {
      if (words.every((w) => m.n.includes(w))) hits.push(m);
    }
    // Classement : nom qui commence par la saisie, puis par le premier mot, puis mot entier, puis le reste
    const rank = (m) => (m.n.startsWith(n) ? 0 : m.n.startsWith(words[0]) ? 1 : (' ' + m.n).includes(' ' + words[0]) ? 2 : 3);
    hits.sort((a, b) => (rank(a) - rank(b)) || a.n.localeCompare(b.n));
    return hits.slice(0, limit);
  }

  // Surligne les mots recherchés (comparaison sans accents ni casse)
  function highlight(label, q, esc) {
    const words = norm(q).split(' ').filter(Boolean);
    const chars = [...label];
    let flat = ''; const map = [];
    chars.forEach((c, i) => { const f = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); for (const x of f) { flat += x; map.push(i); } });
    const marks = new Array(chars.length).fill(false);
    words.forEach((w) => { let i = flat.indexOf(w); while (i >= 0) { for (let j = i; j < i + w.length; j++) marks[map[j]] = true; i = flat.indexOf(w, i + w.length); } });
    let out = ''; let open = false;
    chars.forEach((c, i) => {
      if (marks[i] !== open) { out += open ? '</mark>' : '<mark>'; open = marks[i]; }
      out += esc(c);
    });
    return open ? out + '</mark>' : out;
  }

  // ---------- Filtres (même principe que les filtres épinglés de Grist) ----------
  // Valeurs d'une cellule sous forme de liste de textes : une cellule vide donne [''] ;
  // une colonne liste (ex. Dénomination substance) donne une valeur par élément.
  function cellValues(v) {
    if (Array.isArray(v)) {
      const items = (v[0] === 'L' ? v.slice(1) : v).map((x) => txt(x)).filter((x) => x !== '');
      return items.length ? [...new Set(items)] : [''];
    }
    if (v === true) return ['Oui'];
    if (v === false) return ['Non'];
    return [txt(v)];
  }

  // filters : { colId: Set des valeurs retenues } ; absent ou null = toutes les valeurs.
  // Une fiche est retenue si, pour chaque filtre, l'une de ses valeurs est cochée.
  function matches(row, filters, except = null) {
    for (const [col, set] of Object.entries(filters)) {
      if (!set || col === except) continue;
      if (!cellValues(row[col]).some((v) => set.has(v))) return false;
    }
    return true;
  }
  const applyFilters = (rows, filters, except = null) => rows.filter((r) => matches(r, filters, except));

  // Valeurs distinctes d'une colonne et nombre de fiches pour chacune (avec les autres filtres)
  function facet(rows, col, filters) {
    const all = new Map();
    rows.forEach((r) => cellValues(r[col]).forEach((v) => { if (!all.has(v)) all.set(v, 0); }));
    applyFilters(rows, filters, col).forEach((r) => cellValues(r[col]).forEach((v) => all.set(v, all.get(v) + 1)));
    return [...all.entries()].map(([value, count]) => ({ value, count }))
      .sort((a, b) => (a.value === '' ? -1 : b.value === '' ? 1 : a.value.localeCompare(b.value, 'fr', { sensitivity: 'base' })));
  }

  // Valeurs dont le libellé contient tous les mots saisis (sans accents ni casse)
  function matchValues(values, q) {
    const words = norm(q).split(' ').filter(Boolean);
    if (!words.length) return values;
    return values.filter((x) => { const n = norm(x.value); return words.every((w) => n.includes(w)); });
  }

  return { codeText, refId, search, highlight, cellValues, matches, applyFilters, facet, matchValues, norm, txt, fmtDate, fmtEuro, fmtPct, toRows, groupBy, groupCompo, pickDispo, sortCip };
})();
if (typeof module !== 'undefined') module.exports = Fiche;
