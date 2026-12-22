/* ==========================================================================
 * Partie commune de l'interface des widgets « Fiche médicament » et « Classeur » :
 * sections de la fiche, chargement des tables, thème, liaison avec Grist.
 * Dépend de grist-plugin-api.js (ou du mode démonstration) et de fiche-core.js.
 *
 * FicheUI.init({ onRecord(cis), onMedsLoaded(), onRelLoaded(raw), emptyText() }) renvoie
 * { state, render, status, esc, nf, txt, etatBadge, statutBadge, moveCursor }.
 * ========================================================================== */
const FicheUI = (() => {
  'use strict';
  const { txt, fmtDate, fmtEuro, fmtPct } = Fiche;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dash = '<span class="text-secondary">—</span>';
  const val = (v) => (txt(v) ? esc(txt(v)) : dash);
  const nf = (n) => n.toLocaleString('fr-FR');

  // Sections de la fiche (identiques dans les deux widgets), insérées dans <div id="fiche">
  const SECTIONS = `    <!-- En-tête -->
    <div class="card shadow-sm mb-3">
      <div class="card-body">
        <div class="d-flex flex-column flex-md-row gap-2 justify-content-between align-items-md-start">
          <div>
            <h1 class="h4 mb-1" id="denom"></h1>
            <div class="small text-secondary">Code CIS <span class="mono" id="cis"></span></div>
          </div>
          <a id="lienAnsm" class="btn btn-sm btn-primary text-nowrap align-self-start" target="_blank" rel="noopener">
            <i class="bi bi-box-arrow-up-right me-1"></i>Fiche ANSM
          </a>
        </div>
        <div id="badges" class="d-flex flex-wrap gap-1 mt-2"></div>
      </div>
    </div>

    <div class="row g-3">
      <!-- Informations générales -->
      <div class="col-12 col-lg-7">
        <div class="card shadow-sm h-100">
          <div class="card-header"><i class="bi bi-info-circle me-2"></i>Informations générales</div>
          <div class="card-body"><dl class="row fiche mb-0" id="infos"></dl></div>
        </div>
      </div>

      <div class="col-12 col-lg-5 d-flex flex-column gap-3">
        <!-- Disponibilité -->
        <div class="card shadow-sm">
          <div class="card-header"><i class="bi bi-truck me-2"></i>Disponibilité</div>
          <div class="card-body" id="dispo"></div>
        </div>
        <!-- Conditions de prescription et de délivrance -->
        <div class="card shadow-sm flex-grow-1">
          <div class="card-header"><i class="bi bi-prescription2 me-2"></i>Conditions de prescription et de délivrance</div>
          <ul class="list-group list-group-flush" id="cpd"></ul>
        </div>
      </div>

      <!-- Composition -->
      <div class="col-12">
        <div class="card shadow-sm">
          <div class="card-header d-flex justify-content-between">
            <span><i class="bi bi-diagram-3 me-2"></i>Composition</span>
            <span class="badge text-bg-light border" id="nCompo"></span>
          </div>
          <div id="compo"></div>
        </div>
      </div>

      <!-- Présentations -->
      <div class="col-12">
        <div class="card shadow-sm">
          <div class="card-header d-flex justify-content-between">
            <span><i class="bi bi-box-seam me-2"></i>Liste des présentations</span>
            <span class="badge text-bg-light border" id="nCip"></span>
          </div>
          <div id="cip"></div>
        </div>
      </div>
    </div>
`;

  let opts = {};
  const state = {
    rows: [],               // fiches de CIS_bdpm, dans l'ordre de la table
    byCis: new Map(),       // Code_CIS -> fiche
    rel: null,              // tables liées indexées par Code_CIS
    current: null,          // Code_CIS affiché
    loading: null,
  };

  function status(msg) { $('status').textContent = msg || ''; }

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
    if (opts.onMedsLoaded) opts.onMedsLoaded(); else if (state.current) render(state.current);
    status('Chargement des présentations, compositions et disponibilités…');
    const [cip, compo, cpd, dispo] = await Promise.all(
      ['CIS_CIP_bdpm', 'CIS_COMPO_bdpm', 'CIS_CPD_bdpm', 'CIS_CIP_Dispo_Spec'].map(fetchRows));
    state.rel = {
      cip: Fiche.groupBy(cip || [], 'Code_CIS'),
      compo: Fiche.groupBy(compo || [], 'Code_CIS'),
      cpd: Fiche.groupBy(cpd || [], 'Code_CIS'),
      dispo: Fiche.groupBy(dispo || [], 'Code_CIS'),
    };
    if (opts.onRelLoaded) opts.onRelLoaded({ cip: cip || [], compo: compo || [], cpd: cpd || [], dispo: dispo || [] });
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
      $('emptyText').textContent = opts.emptyText ? opts.emptyText() : (state.rows.length ? '' : 'Chargement des fiches…');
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


  // Déplace le curseur de la table liée (sans effet si le widget n'est pas lié à CIS_bdpm)
  function moveCursor(cis) {
    const m = state.byCis.get(cis);
    if (m) Promise.resolve(grist.setCursorPos({ rowId: m.id })).catch(() => {});
  }

  function init(options = {}) {
    opts = options;
    $('fiche').innerHTML = SECTIONS;
    try {
      grist.onThemeChange && grist.onThemeChange((theme) => {
        document.documentElement.setAttribute('data-bs-theme', theme && theme.appearance === 'dark' ? 'dark' : 'light');
      });
    } catch (e) { /* ancienne version de l'API */ }
    grist.ready({ requiredAccess: 'full', allowSelectBy: true });
    grist.onRecord((rec) => {
      const cis = txt(rec && rec.Code_CIS);
      if (!cis || cis === state.current) return;
      if (opts.onRecord) opts.onRecord(cis); else { state.current = cis; if (state.rows.length) render(cis); }
      ensureLoaded();
    });
    $('btnReload').addEventListener('click', () => {
      state.loading = null; state.rel = null;
      if (state.current) render(state.current);
      ensureLoaded();
    });
    ensureLoaded();
    return { state, render, status, esc, nf, txt, etatBadge, statutBadge, moveCursor };
  }

  return { init };
})();
