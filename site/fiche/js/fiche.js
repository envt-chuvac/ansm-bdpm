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

  return { highlight, cellValues, matches, applyFilters, facet, matchValues, norm, txt, fmtDate, fmtEuro, fmtPct, toRows, groupBy, groupCompo, pickDispo, sortCip };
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
  const nf = (n) => n.toLocaleString('fr-FR');

  // Filtres de la page « 📄Fiche médicament » (colonnes de CIS_bdpm)
  const FILTERS = [
    { col: 'Denomination_medicament', label: 'Dénomination médicament', icon: 'bi-capsule' },
    { col: 'Titulaire', label: "Titulaire de l'autorisation", icon: 'bi-building' },
    { col: 'Prescription_restreinte', label: 'Prescription restreinte', icon: 'bi-prescription2' },
    { col: 'Denomination_substance', label: 'Dénomination substance', icon: 'bi-diagram-3' },
    { col: 'Disponibilite', label: 'Disponibilité', icon: 'bi-truck' },
  ];
  const EMPTY_LABEL = { Disponibilite: 'Aucun signalement', Prescription_restreinte: 'Non renseignée' };
  const MAX_SHOWN = 300; // valeurs affichées dans une liste de filtre (affiner avec la recherche)

  const state = {
    rows: [],               // fiches de CIS_bdpm, dans l'ordre de la table
    byCis: new Map(),       // Code_CIS -> fiche
    filters: {},            // colId -> Set des valeurs retenues (absent = toutes)
    list: [],               // fiches retenues par les filtres
    pos: -1,                // position de la fiche affichée dans list (-1 : hors sélection)
    current: null,          // Code_CIS affiché
    rel: null,              // tables liées indexées par Code_CIS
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
  let lastError = null;
  async function fetchRows(tableId) {
    try { return Fiche.toRows(await grist.docApi.fetchTable(tableId)); } catch (e) { lastError = e; return null; }
  }

  async function loadAll() {
    const t0 = Date.now();
    status('Chargement des médicaments…');
    const meds = await fetchRows('CIS_bdpm');
    if (!meds) {
      // Lire plusieurs tables du document exige l'accès « complet » : l'accès « lecture de table »
      // ne donne que la table du widget, et pas par docApi.fetchTable
      const msg = String((lastError && lastError.message) || lastError || '');
      throw new Error(!msg || /access|acc[eè]s|permission|denied|refus/i.test(msg)
        ? 'le widget n\'a pas accès au document. Dans le panneau du widget, accordez l\'accès « complet ».'
        : `table CIS_bdpm inaccessible (${msg})`);
    }
    if (meds.length && typeof meds[0].manualSort === 'number') meds.sort((a, b) => a.manualSort - b.manualSort);
    state.rows = meds;
    state.byCis = new Map(meds.map((m) => [txt(m.Code_CIS), m]));
    refreshList({ keep: true });
    renderFilterButtons();
    status('Chargement des présentations, compositions et disponibilités…');
    const [cip, compo, cpd, dispo] = await Promise.all(
      ['CIS_CIP_bdpm', 'CIS_COMPO_bdpm', 'CIS_CPD_bdpm', 'CIS_CIP_Dispo_Spec'].map(fetchRows));
    state.rel = {
      cip: Fiche.groupBy(cip || [], 'Code_CIS'),
      compo: Fiche.groupBy(compo || [], 'Code_CIS'),
      cpd: Fiche.groupBy(cpd || [], 'Code_CIS'),
      dispo: Fiche.groupBy(dispo || [], 'Code_CIS'),
    };
    const missing = [['CIS_CIP_bdpm', cip], ['CIS_COMPO_bdpm', compo], ['CIS_CPD_bdpm', cpd], ['CIS_CIP_Dispo_Spec', dispo]]
      .filter(([, r]) => !r).map(([t]) => t);
    status(`${nf(meds.length)} médicaments chargés en ${((Date.now() - t0) / 1000).toFixed(1).replace('.', ',')} s`
      + (missing.length ? ` · tables inaccessibles : ${missing.join(', ')}` : ''));
    if (state.current) render(state.current);
  }
  function ensureLoaded() {
    if (!state.loading) state.loading = loadAll().catch((e) => { state.loading = null; status('Erreur : ' + (e.message || e)); });
    return state.loading;
  }

  // ---------- Rendu de la fiche ----------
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
    if (!m) {
      $('fiche').classList.add('d-none'); $('empty').classList.remove('d-none');
      $('emptyText').textContent = state.rows.length && !state.list.length
        ? 'Aucune fiche ne correspond aux filtres.' : 'Chargement des fiches…';
      return;
    }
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

  // ---------- Sélection et navigation ----------
  function updateNav() {
    const n = state.list.length;
    $('navPos').textContent = !n ? 'Aucune fiche' : state.pos >= 0 ? `Fiche ${nf(state.pos + 1)} / ${nf(n)}` : `Hors sélection · ${nf(n)} fiche${n > 1 ? 's' : ''}`;
    $('btnFirst').disabled = $('btnPrev').disabled = !n || state.pos === 0;
    $('btnNext').disabled = $('btnLast').disabled = !n || state.pos === n - 1;
    if (state.pos < 0 && n) { $('btnFirst').disabled = $('btnNext').disabled = false; }
  }

  function show(cis, { moveCursor = false } = {}) {
    state.current = cis;
    state.pos = state.list.findIndex((m) => txt(m.Code_CIS) === cis);
    render(cis);
    updateNav();
    if (moveCursor) {
      const m = state.byCis.get(cis);
      // Synchronise le curseur de la table liée (sans effet si le widget n'est pas lié à CIS_bdpm)
      if (m) grist.setCursorPos({ rowId: m.id }).catch(() => {});
    }
  }

  function go(i) {
    const n = state.list.length;
    if (!n) return;
    const m = state.list[Math.max(0, Math.min(n - 1, i))];
    show(txt(m.Code_CIS), { moveCursor: true });
    window.scrollTo({ top: 0 });
  }

  // Recalcule les fiches retenues ; garde la fiche affichée si elle reste dans la sélection
  function refreshList({ keep = false } = {}) {
    state.list = Fiche.applyFilters(state.rows, state.filters);
    const i = state.current ? state.list.findIndex((m) => txt(m.Code_CIS) === state.current) : -1;
    if (i >= 0 || (keep && state.current && state.byCis.has(state.current))) { show(state.current); return; }
    if (state.list.length) go(0);
    else { state.pos = -1; state.current = null; render(null); updateNav(); }
  }

  $('btnFirst').addEventListener('click', () => go(0));
  $('btnPrev').addEventListener('click', () => go(state.pos - 1));
  $('btnNext').addEventListener('click', () => go(state.pos + 1));
  $('btnLast').addEventListener('click', () => go(state.list.length - 1));
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select, .dropdown-menu') || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowLeft' && !$('btnPrev').disabled) { e.preventDefault(); go(state.pos - 1); }
    if (e.key === 'ArrowRight' && !$('btnNext').disabled) { e.preventDefault(); go(state.pos < 0 ? 0 : state.pos + 1); }
  });

  // ---------- Filtres ----------
  const labelOf = (col, v) => (v === '' ? `(${EMPTY_LABEL[col] || 'vide'})` : v);

  function summary(f) {
    const set = state.filters[f.col];
    if (!set) return '';
    if (set.size === 0) return 'aucune valeur';
    if (set.size === 1) return labelOf(f.col, [...set][0]);
    return `${nf(set.size)} valeurs`;
  }

  function renderFilterButtons() {
    $('filters').innerHTML = FILTERS.map((f, i) => {
      const s = summary(f);
      return `<div class="dropdown">
        <button class="btn btn-sm ${s ? 'btn-primary' : 'btn-outline-secondary'} dropdown-toggle text-truncate" style="max-width: 22rem"
          type="button" data-bs-toggle="dropdown" data-bs-auto-close="outside" aria-expanded="false" data-f="${i}">
          <i class="bi ${f.icon} me-1"></i>${esc(f.label)}${s ? ` : <span class="fw-normal">${esc(s)}</span>` : ''}
        </button>
        <div class="dropdown-menu p-0 shadow filter-menu" data-menu="${i}"></div>
      </div>`;
    }).join('') + (Object.values(state.filters).some(Boolean)
      ? '<button id="btnReset" class="btn btn-sm btn-link text-decoration-none" type="button"><i class="bi bi-x-circle me-1"></i>Réinitialiser</button>' : '');
    $('filters').querySelectorAll('[data-bs-toggle=dropdown]').forEach((btn) => {
      btn.addEventListener('show.bs.dropdown', () => openMenu(+btn.dataset.f));
      btn.addEventListener('shown.bs.dropdown', () => btn.nextElementSibling.querySelector('input[type=search]')?.focus());
      btn.addEventListener('hidden.bs.dropdown', () => renderFilterButtons());
    });
    const r = $('btnReset');
    if (r) r.addEventListener('click', () => { state.filters = {}; renderFilterButtons(); refreshList(); });
  }

  // Menu d'un filtre : recherche, Tout / Aucun, valeurs à cocher avec le nombre de fiches
  function openMenu(i) {
    const f = FILTERS[i];
    const menu = $('filters').querySelector(`[data-menu="${i}"]`);
    const values = Fiche.facet(state.rows, f.col, state.filters);
    menu.innerHTML = `
      <div class="p-2 border-bottom">
        <input type="search" class="form-control form-control-sm" placeholder="Rechercher une valeur…" aria-label="Rechercher une valeur de ${esc(f.label)}">
        <div class="d-flex gap-1 mt-2"><button type="button" class="btn btn-sm btn-outline-primary flex-fill" data-act="all"></button>
          <button type="button" class="btn btn-sm btn-outline-secondary flex-fill" data-act="none"></button></div>
      </div>
      <div class="filter-values py-1"></div>
      <div class="px-3 py-2 border-top small text-secondary" data-foot></div>`;
    const input = menu.querySelector('input'); const list = menu.querySelector('.filter-values');
    let note = '';
    const isOn = (v) => !state.filters[f.col] || state.filters[f.col].has(v);

    function draw() {
      const q = input.value;
      const shown = Fiche.matchValues(values, q);
      menu.querySelector('[data-act=all]').textContent = !q ? 'Tout' : shown.length === 1 ? 'Cocher la valeur affichée' : `Cocher les ${nf(shown.length)} valeurs affichées`;
      menu.querySelector('[data-act=none]').textContent = q ? 'Décocher les valeurs affichées' : 'Aucun';
      list.innerHTML = shown.slice(0, MAX_SHOWN).map((x, j) => `
        <label class="dropdown-item d-flex gap-2 align-items-center py-1 ${x.count ? '' : 'text-secondary'}">
          <input class="form-check-input mt-0 flex-shrink-0" type="checkbox" data-j="${j}" ${isOn(x.value) ? 'checked' : ''}>
          <span class="flex-grow-1 text-wrap">${x.value === '' ? `<i>${esc(labelOf(f.col, ''))}</i>` : Fiche.highlight(x.value, q, esc)}</span>
          <span class="badge rounded-pill text-bg-light border mono">${nf(x.count)}</span>
        </label>`).join('') || '<div class="px-3 py-2 text-secondary">Aucune valeur</div>';
      list.querySelectorAll('input[type=checkbox]').forEach((cb) => cb.addEventListener('change', () => {
        const v = shown[+cb.dataset.j].value;
        let set = state.filters[f.col];
        if (!set) set = new Set(values.map((x) => x.value));
        if (cb.checked) set.add(v); else set.delete(v);
        state.filters[f.col] = set.size === values.length ? null : set;
        apply();
      }));
      note = shown.length > MAX_SHOWN ? `${nf(MAX_SHOWN)} valeurs affichées sur ${nf(shown.length)} : affinez la recherche. ` : '';
      updateFoot();
    }
    function bulk(on) {
      const q = input.value;
      if (!q) { state.filters[f.col] = on ? null : new Set(); }
      else {
        const shown = Fiche.matchValues(values, q);
        const set = state.filters[f.col] || new Set(values.map((x) => x.value));
        // « Cocher les affichées » sans autre sélection : ne garder que les valeurs trouvées
        if (on && !state.filters[f.col]) set.clear();
        shown.forEach((x) => (on ? set.add(x.value) : set.delete(x.value)));
        state.filters[f.col] = set.size === values.length ? null : set;
      }
      apply(); draw();
    }
    function apply() { refreshList(); updateFoot(); }
    function updateFoot() {
      const sel = state.filters[f.col];
      menu.querySelector('[data-foot]').textContent = note + (sel ? `${nf(sel.size)} valeur${sel.size > 1 ? 's' : ''} cochée${sel.size > 1 ? 's' : ''} sur ${nf(values.length)}` : `Toutes les valeurs (${nf(values.length)})`)
        + ` · ${nf(state.list.length)} fiche${state.list.length > 1 ? 's' : ''}`;
    }
    let t = null;
    input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(draw, 120); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); bulk(true); } });
    menu.querySelector('[data-act=all]').addEventListener('click', () => bulk(true));
    menu.querySelector('[data-act=none]').addEventListener('click', () => bulk(false));
    draw();
  }

  // ---------- Liaison avec Grist ----------
  grist.ready({ requiredAccess: 'full', allowSelectBy: true });
  grist.onRecord((rec) => {
    const cis = txt(rec && rec.Code_CIS);
    if (!cis || cis === state.current) return;
    if (state.rows.length) show(cis); else state.current = cis;
    ensureLoaded();
  });
  ensureLoaded();

  $('btnReload').addEventListener('click', () => {
    state.loading = null; state.rel = null;
    if (state.current) render(state.current);
    ensureLoaded();
  });
})();
