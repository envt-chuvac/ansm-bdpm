/* ==========================================================================
 * Widget Grist « Fiche médicament » — base de données publique des médicaments
 * Reproduit la page « 📄Fiche médicament » : informations générales, composition,
 * conditions de prescription et de délivrance, disponibilité, présentations.
 * Interface Bootstrap 5, responsive. Dépend de grist-plugin-api.js.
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

  // Recherche : tous les mots doivent figurer ; les noms qui commencent par la saisie d'abord
  function search(index, q, limit = 30, cipIndex = null) {
    const n = norm(q);
    if (!n) return [];
    const digits = q.replace(/\s/g, '');
    if (/^\d{7,13}$/.test(digits)) {
      const out = index.filter((m) => m.cis.startsWith(digits));
      if (cipIndex) {
        const cis = cipIndex.get(digits);
        if (cis) { const m = index.find((x) => x.cis === cis); if (m && !out.includes(m)) out.unshift(m); }
      }
      return out.slice(0, limit);
    }
    const words = n.split(' ');
    const hits = [];
    for (const m of index) {
      if (words.every((w) => m.n.includes(w))) hits.push(m);
    }
    // Classement : nom qui commence par la saisie, puis par le premier mot, puis mot entier, puis le reste
    const rank = (m) => (m.n.startsWith(n) ? 0 : m.n.startsWith(words[0]) ? 1 : (' ' + m.n).includes(' ' + words[0]) ? 2 : 3);
    hits.sort((a, b) => (rank(a) - rank(b)) || a.n.localeCompare(b.n));
    if (hits.length) return hits.slice(0, limit);
    return fuzzy(index, words, limit);
  }

  // Distance d'édition (insertion, suppression, substitution, inversion de deux lettres), bornée par max
  function distance(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev2 = null; let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i]; let best = i;
      for (let j = 1; j <= b.length; j++) {
        let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
        cur.push(v); if (v < best) best = v;
      }
      if (best > max) return max + 1;
      prev2 = prev; prev = cur;
    }
    return prev[b.length];
  }

  // Recherche approchée (fautes de frappe) : chaque mot de 4 lettres ou plus doit ressembler au début
  // d'un mot du nom (1 faute jusqu'à 7 lettres, 2 au-delà) ; les mots courts doivent figurer tels quels.
  function fuzzy(index, words, limit) {
    const out = [];
    for (const m of index) {
      const tokens = m.t || (m.t = m.n.split(' '));
      let score = 0;
      const ok = words.every((w) => {
        if (w.length < 4) return m.n.includes(w);
        const max = w.length >= 8 ? 2 : 1;
        let best = max + 1;
        for (const t of tokens) {
          if (Math.abs(t.length - w.length) > max && t.length < w.length) continue;
          for (let L = Math.max(1, w.length - max); L <= Math.min(t.length, w.length + max); L++) {
            const d = distance(w, t.slice(0, L), max);
            if (d < best) best = d;
            if (best === 0) break;
          }
          if (best === 0) break;
        }
        score += best;
        return best <= max;
      });
      if (ok) out.push([score, m]);
    }
    out.sort((a, b) => a[0] - b[0] || a[1].n.localeCompare(b[1].n));
    const res = out.slice(0, limit).map(([, m]) => m);
    res.approx = true;
    return res;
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

  return { distance, highlight, norm, txt, fmtDate, fmtEuro, fmtPct, toRows, groupBy, groupCompo, pickDispo, sortCip, search };
})();
if (typeof module !== 'undefined') module.exports = Fiche;

/* ==========================================================================
 * Interface
 * ========================================================================== */
if (typeof window !== 'undefined' && typeof grist !== 'undefined') (() => {
  'use strict';
  const { txt, fmtDate, fmtEuro, fmtPct } = Fiche;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dash = '<span class="text-secondary">—</span>';
  const val = (v) => (txt(v) ? esc(txt(v)) : dash);

  const state = {
    meds: new Map(),        // rowId -> médicament
    byCis: new Map(),       // Code_CIS -> médicament
    index: [],              // { id, cis, n, label }
    rel: null,              // tables liées indexées par Code_CIS
    cipIndex: null,         // CIP7 / CIP13 -> Code_CIS
    current: null,          // Code_CIS affiché
    loading: null,
  };

  function status(msg) { $('status').textContent = msg || ''; }

  // ---------- Thème clair / sombre de Grist ----------
  try {
    grist.onThemeChange && grist.onThemeChange((theme) => {
      document.documentElement.setAttribute('data-bs-theme', theme && theme.appearance === 'dark' ? 'dark' : 'light');
    });
  } catch (e) { /* ancienne version de l'API */ }

  // ---------- Chargement des données ----------
  async function fetchRows(tableId) {
    try { return Fiche.toRows(await grist.docApi.fetchTable(tableId)); } catch (e) { return null; }
  }

  async function loadAll() {
    const t0 = Date.now();
    status('Chargement des médicaments…');
    const meds = await fetchRows('CIS_bdpm');
    if (!meds) throw new Error('table CIS_bdpm inaccessible');
    state.meds = new Map(meds.map((m) => [m.id, m]));
    state.byCis = new Map(meds.map((m) => [txt(m.Code_CIS), m]));
    state.index = meds.map((m) => ({ id: m.id, cis: txt(m.Code_CIS), label: txt(m.Denomination_medicament), n: Fiche.norm(m.Denomination_medicament) }));
    if (state.current) render(state.current);
    status('Chargement des présentations, compositions et disponibilités…');
    const [cip, compo, cpd, dispo] = await Promise.all(
      ['CIS_CIP_bdpm', 'CIS_COMPO_bdpm', 'CIS_CPD_bdpm', 'CIS_CIP_Dispo_Spec'].map(fetchRows));
    state.rel = {
      cip: Fiche.groupBy(cip || [], 'Code_CIS'),
      compo: Fiche.groupBy(compo || [], 'Code_CIS'),
      cpd: Fiche.groupBy(cpd || [], 'Code_CIS'),
      dispo: Fiche.groupBy(dispo || [], 'Code_CIS'),
    };
    state.cipIndex = new Map();
    (cip || []).forEach((r) => {
      if (r.Code_CIP7) state.cipIndex.set(String(r.Code_CIP7), txt(r.Code_CIS));
      if (r.Code_CIP13) state.cipIndex.set(String(r.Code_CIP13), txt(r.Code_CIS));
    });
    const missing = [['CIS_CIP_bdpm', cip], ['CIS_COMPO_bdpm', compo], ['CIS_CPD_bdpm', cpd], ['CIS_CIP_Dispo_Spec', dispo]]
      .filter(([, r]) => !r).map(([t]) => t);
    status(`${meds.length.toLocaleString('fr-FR')} médicaments chargés en ${((Date.now() - t0) / 1000).toFixed(1).replace('.', ',')} s`
      + (missing.length ? ` · tables inaccessibles : ${missing.join(', ')}` : ''));
    if (state.current) render(state.current);
  }
  function ensureLoaded() {
    if (!state.loading) state.loading = loadAll().catch((e) => { state.loading = null; status('Erreur : ' + (e.message || e)); });
    return state.loading;
  }

  // ---------- Rendu ----------
  const etatBadge = (s) => {
    const t = txt(s);
    if (!t) return '';
    const cls = /arr[eê]t|non commercialis/i.test(t) ? 'text-bg-secondary' : /suspens/i.test(t) ? 'text-bg-warning'
      : /commercialis/i.test(t) ? 'text-bg-success' : 'text-bg-info';
    return `<span class="badge ${cls}">${esc(t)}</span>`;
  };
  const statutBadge = (s) => {
    const t = txt(s);
    if (!t) return '';
    const cls = /active|valide/i.test(t) ? 'text-bg-primary' : /abrog|retir|suspen|archiv/i.test(t) ? 'text-bg-danger' : 'text-bg-light border';
    return `<span class="badge ${cls}">${esc(t)}</span>`;
  };
  const DISPO = { 1: ['danger', 'bi-x-octagon'], 2: ['warning', 'bi-exclamation-triangle'], 3: ['secondary', 'bi-slash-circle'], 4: ['success', 'bi-check-circle'] };

  function render(cis) {
    const m = state.byCis.get(cis);
    if (!m) { $('fiche').classList.add('d-none'); $('empty').classList.remove('d-none'); return; }
    $('empty').classList.add('d-none'); $('fiche').classList.remove('d-none');

    // En-tête
    $('denom').textContent = txt(m.Denomination_medicament);
    $('cis').textContent = cis;
    const lien = txt(m.Lien_fiche_ANSM) || `https://agence-prd.ansm.sante.fr/php/ecodex/extrait.php?specid=${encodeURIComponent(cis)}`;
    $('lienAnsm').href = lien;
    const badges = [etatBadge(m.Etat_commercialisation), statutBadge(m.Statut_administratif)];
    if (/^oui$/i.test(txt(m.Surveillance_renforcee))) badges.push('<span class="badge text-bg-dark"><i class="bi bi-triangle-fill me-1"></i>Surveillance renforcée</span>');
    if (/^oui$/i.test(txt(m.Prescription_restreinte)) || m.Prescription_restreinte === true) badges.push('<span class="badge text-bg-warning">Prescription restreinte</span>');
    $('badges').innerHTML = badges.join('');

    // Informations générales (mêmes champs que la page Grist)
    const infos = [
      ['Titulaire', val(m.Titulaire)],
      ['Type procédure AMM', val(m.Type_procedure_AMM)],
      ['Date AMM', m.Date_AMM ? `<span class="mono">${esc(fmtDate(m.Date_AMM))}</span>` : dash],
      ['Forme pharmaceutique', val(m.Forme_pharmaceutique)],
      ["Voies d'administration", val(txt(m.Voies_d_administration).split(';').map((s) => s.trim()).filter(Boolean).join(', '))],
      ['Statut administratif', val(m.Statut_administratif)],
      ['État commercialisation', val(m.Etat_commercialisation)],
    ];
    if (txt(m.Numero_autorisation_europeenne)) infos.push(['N° autorisation européenne', val(m.Numero_autorisation_europeenne)]);
    $('infos').innerHTML = infos.map(([k, v]) => `<dt class="col-sm-5 col-xl-4">${esc(k)}</dt><dd class="col-sm-7 col-xl-8">${v}</dd>`).join('');

    const rel = state.rel;
    const wait = '<div class="placeholder-glow p-3"><span class="placeholder col-7"></span> <span class="placeholder col-4"></span></div>';

    // Disponibilité
    if (!rel) $('dispo').innerHTML = wait;
    else {
      const d = Fiche.pickDispo(rel.dispo.get(cis));
      if (!d) $('dispo').innerHTML = '<p class="mb-0 text-secondary"><i class="bi bi-check2-circle me-1 text-success"></i>Aucun signalement de rupture ou de tension.</p>';
      else {
        const [cls, icon] = DISPO[d.Code_statut] || ['info', 'bi-info-circle'];
        $('dispo').innerHTML = `
          <div class="alert alert-${cls} d-flex gap-2 align-items-start mb-2 py-2"><i class="bi ${icon} fs-5"></i>
            <div><div class="fw-semibold">${esc(txt(d.Libelle_statut))}</div>
            <div class="small">Mis à jour le <span class="mono">${esc(fmtDate(d.Date_mise_a_jour))}</span>
            ${d.Date_debut ? ` · depuis le <span class="mono">${esc(fmtDate(d.Date_debut))}</span>` : ''}
            ${d.Date_remise_a_disposition ? ` · remise à disposition le <span class="mono">${esc(fmtDate(d.Date_remise_a_disposition))}</span>` : ''}</div></div></div>
          ${txt(d.Lien_ANSM) ? `<a href="${esc(txt(d.Lien_ANSM))}" target="_blank" rel="noopener" class="small"><i class="bi bi-box-arrow-up-right me-1"></i>Lien disponibilité ANSM</a>` : ''}`;
      }
    }

    // Conditions de prescription et de délivrance
    if (!rel) $('cpd').innerHTML = `<li class="list-group-item">${wait}</li>`;
    else {
      const list = rel.cpd.get(cis) || [];
      $('cpd').innerHTML = list.length
        ? list.map((r) => `<li class="list-group-item">${esc(txt(r.Condition_prescription_delivrance))}</li>`).join('')
        : '<li class="list-group-item text-secondary">Aucune condition particulière.</li>';
    }

    // Composition
    if (!rel) { $('compo').innerHTML = wait; $('nCompo').textContent = ''; }
    else {
      const rows = rel.compo.get(cis) || [];
      $('nCompo').textContent = `${rows.length} composant${rows.length > 1 ? 's' : ''}`;
      if (!rows.length) $('compo').innerHTML = '<p class="p-3 mb-0 text-secondary">Aucune composition déclarée.</p>';
      else {
        const nature = (r) => (txt(r.Nature_composant) === 'FT'
          ? '<span class="badge text-bg-light border" title="Fraction thérapeutique">FT</span>'
          : '<span class="badge text-bg-primary" title="Substance active">SA</span>');
        $('compo').innerHTML = Fiche.groupCompo(rows).map((g) => `
          <div class="px-3 pt-2 small fw-semibold text-uppercase text-secondary">${esc(g.element)}</div>
          <div class="table-responsive d-none d-md-block"><table class="table table-sm align-middle mb-1">
            <thead><tr><th>Dénomination substance</th><th>Dosage</th><th>Référence dosage</th><th>Nature</th></tr></thead>
            <tbody>${g.rows.map((r) => `<tr class="${txt(r.Nature_composant) === 'FT' ? 'ft-row' : ''}">
              <td>${txt(r.Nature_composant) === 'FT' ? '<i class="bi bi-arrow-return-right me-1 text-secondary"></i>' : ''}${val(r.Denomination_substance)}</td>
              <td class="text-nowrap">${val(r.Dosage_substance)}</td><td>${val(r.Reference_dosage)}</td><td>${nature(r)}</td></tr>`).join('')}</tbody>
          </table></div>
          <ul class="list-group list-group-flush d-md-none mb-1">${g.rows.map((r) => `
            <li class="list-group-item ${txt(r.Nature_composant) === 'FT' ? 'ps-4' : ''}">
              <div class="d-flex justify-content-between gap-2"><span class="fw-medium">${val(r.Denomination_substance)}</span>${nature(r)}</div>
              <div class="small text-secondary">${val(r.Dosage_substance)} · ${val(r.Reference_dosage)}</div></li>`).join('')}</ul>`).join('');
      }
    }

    // Présentations
    if (!rel) { $('cip').innerHTML = wait; $('nCip').textContent = ''; }
    else {
      const rows = Fiche.sortCip(rel.cip.get(cis) || []);
      $('nCip').textContent = `${rows.length} présentation${rows.length > 1 ? 's' : ''}`;
      if (!rows.length) $('cip').innerHTML = '<p class="p-3 mb-0 text-secondary">Aucune présentation.</p>';
      else {
        const rbt = (r) => (typeof r.Taux_remboursement === 'number' ? `<span class="badge text-bg-success">${esc(fmtPct(r.Taux_remboursement))}</span>` : '<span class="badge text-bg-light border">Non remb.</span>');
        $('cip').innerHTML = `
          <div class="table-responsive d-none d-md-block"><table class="table table-sm table-hover align-middle mb-0">
            <thead><tr><th>Libellé présentation</th><th>CIP13</th><th>Statut administratif</th><th>État commercialisation</th><th>Date déclaration</th><th>Remb.</th><th class="text-end">Prix</th></tr></thead>
            <tbody>${rows.map((r) => `<tr>
              <td>${val(r.Libelle_presentation)}</td><td class="mono text-nowrap">${val(r.Code_CIP13)}</td>
              <td>${val(r.Statut_administratif)}</td><td>${val(r.Etat_commercialisation)}</td>
              <td class="mono">${r.Date_declaration_commercialisation ? esc(fmtDate(r.Date_declaration_commercialisation)) : dash}</td>
              <td>${rbt(r)}</td><td class="mono text-end text-nowrap">${typeof r.Prix_public_France === 'number' ? esc(fmtEuro(r.Prix_public_France)) : dash}</td></tr>`).join('')}</tbody>
          </table></div>
          <ul class="list-group list-group-flush d-md-none">${rows.map((r) => `
            <li class="list-group-item">
              <div class="fw-medium">${val(r.Libelle_presentation)}</div>
              <div class="small text-secondary mono">CIP13 ${val(r.Code_CIP13)} · déclarée le ${r.Date_declaration_commercialisation ? esc(fmtDate(r.Date_declaration_commercialisation)) : '—'}</div>
              <div class="d-flex flex-wrap gap-1 mt-1">${statutBadge(r.Statut_administratif)} ${etatBadge(r.Etat_commercialisation)} ${rbt(r)}
                ${typeof r.Prix_public_France === 'number' ? `<span class="badge text-bg-light border mono">${esc(fmtEuro(r.Prix_public_France))}</span>` : ''}</div></li>`).join('')}</ul>`;
      }
    }
  }

  // ---------- Sélection ----------
  async function select(cis, { moveCursor = false } = {}) {
    state.current = cis;
    render(cis);
    window.scrollTo({ top: 0 });
    if (moveCursor) {
      const m = state.byCis.get(cis);
      // Synchronise le curseur de la table liée (sans effet si le widget n'est pas lié à CIS_bdpm)
      if (m) try { await grist.setCursorPos({ rowId: m.id }); } catch (e) { /* ignoré */ }
    }
  }

  grist.ready({ requiredAccess: 'read table', allowSelectBy: true });
  grist.onRecord((rec) => {
    const cis = txt(rec && rec.Code_CIS);
    if (cis && cis !== state.current) { state.current = cis; if (state.byCis.size) render(cis); ensureLoaded(); }
  });
  ensureLoaded();

  // ---------- Recherche ----------
  let hits = []; let active = -1; let timer = null;
  const results = $('results'); const input = $('q');
  function showResults() {
    if (!hits.length) {
      results.innerHTML = input.value.trim() ? '<div class="list-group-item text-secondary">Aucun résultat</div>' : '';
      results.classList.toggle('d-none', !input.value.trim()); input.setAttribute('aria-expanded', String(!!input.value.trim()));
      return;
    }
    results.innerHTML = (hits.approx ? '<div class="list-group-item small text-secondary bg-body-tertiary">Aucun résultat exact — noms approchants :</div>' : '')
      + hits.map((m, i) => `<div class="list-group-item list-group-item-action ${i === active ? 'active-item' : ''}" role="option" data-i="${i}">
      <div>${Fiche.highlight(m.label, input.value, esc)}</div><div class="small text-secondary mono">${esc(m.cis)}</div></div>`).join('');
    results.classList.remove('d-none'); input.setAttribute('aria-expanded', 'true');
  }
  function closeResults() { results.classList.add('d-none'); input.setAttribute('aria-expanded', 'false'); active = -1; }
  function choose(i) { const m = hits[i]; if (!m) return; closeResults(); input.value = ''; input.blur(); select(m.cis, { moveCursor: true }); }

  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { hits = Fiche.search(state.index, input.value, 30, state.cipIndex); active = hits.length ? 0 : -1; showResults(); }, 120);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(active + 1, hits.length - 1); showResults(); results.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(active - 1, 0); showResults(); results.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(active); }
    else if (e.key === 'Escape') closeResults();
  });
  results.addEventListener('mousedown', (e) => { const it = e.target.closest('[data-i]'); if (it) { e.preventDefault(); choose(+it.dataset.i); } });
  input.addEventListener('blur', () => setTimeout(closeResults, 150));
  input.addEventListener('focus', () => { if (input.value.trim()) showResults(); });

  $('btnReload').addEventListener('click', () => { state.loading = null; state.rel = null; if (state.current) render(state.current); ensureLoaded(); });
})();
