/* ==========================================================================
 * Widget Grist « Classeur » — base de données publique des médicaments
 * Reproduit le fonctionnement de la page « 📄Fiche médicament » : navigation de fiche
 * en fiche parmi les médicaments retenus par cinq filtres (colonnes de CIS_bdpm).
 * Dépend de bootstrap.bundle.js, de commun/js/fiche-core.js et commun/js/fiche-ui.js.
 * ========================================================================== */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const { txt } = Fiche;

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

  const filt = {
    filters: {},            // colId -> Set des valeurs retenues (absent = toutes)
    list: [],               // fiches retenues par les filtres
    pos: -1,                // position de la fiche affichée dans list (-1 : hors sélection)
  };

  const ui = FicheUI.init({
    onMedsLoaded: () => { refreshList({ keep: true }); renderFilterButtons(); },
    onRecord: (cis) => { if (ui.state.rows.length) show(cis); else ui.state.current = cis; },
    emptyText: () => (ui.state.rows.length ? (filt.list.length ? '' : 'Aucune fiche ne correspond aux filtres.') : 'Chargement des fiches…'),
  });
  const { state, esc, nf } = ui;
  const render = (cis) => ui.render(cis);

  // ---------- Sélection et navigation ----------
  function updateNav() {
    const n = filt.list.length;
    // Libellés courts sur téléphone (les mots entre <span class="d-none d-sm-inline"> sont masqués)
    const wide = (t) => `<span class="d-none d-sm-inline">${t}</span>`;
    $('navPos').innerHTML = !n ? 'Aucune fiche'
      : filt.pos >= 0 ? `${wide('Fiche ')}${nf(filt.pos + 1)} / ${nf(n)}`
      : `${wide('Hors sélection · ')}— / ${nf(n)}`;
    $('navPos').title = !n ? 'Aucune fiche ne correspond aux filtres' : filt.pos >= 0 ? '' : 'La fiche affichée ne fait pas partie des fiches retenues par les filtres';
    $('btnFirst').disabled = $('btnPrev').disabled = !n || filt.pos === 0;
    $('btnNext').disabled = $('btnLast').disabled = !n || filt.pos === n - 1;
    if (filt.pos < 0 && n) { $('btnFirst').disabled = $('btnNext').disabled = false; }
  }

  function show(cis, { moveCursor = false } = {}) {
    state.current = cis;
    filt.pos = filt.list.findIndex((m) => txt(m.Code_CIS) === cis);
    render(cis);
    updateNav();
    if (moveCursor) ui.moveCursor(cis);
  }

  function go(i) {
    const n = filt.list.length;
    if (!n) return;
    const m = filt.list[Math.max(0, Math.min(n - 1, i))];
    show(txt(m.Code_CIS), { moveCursor: true });
    window.scrollTo({ top: 0 });
  }

  // Recalcule les fiches retenues ; garde la fiche affichée si elle reste dans la sélection
  function refreshList({ keep = false } = {}) {
    filt.list = Fiche.applyFilters(state.rows, filt.filters);
    const i = state.current ? filt.list.findIndex((m) => txt(m.Code_CIS) === state.current) : -1;
    if (i >= 0 || (keep && state.current && state.byCis.has(state.current))) { show(state.current); return; }
    if (filt.list.length) go(0);
    else { filt.pos = -1; state.current = null; render(null); updateNav(); }
  }

  $('btnFirst').addEventListener('click', () => go(0));
  $('btnPrev').addEventListener('click', () => go(filt.pos - 1));
  $('btnNext').addEventListener('click', () => go(filt.pos + 1));
  $('btnLast').addEventListener('click', () => go(filt.list.length - 1));
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select, .dropdown-menu') || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowLeft' && !$('btnPrev').disabled) { e.preventDefault(); go(filt.pos - 1); }
    if (e.key === 'ArrowRight' && !$('btnNext').disabled) { e.preventDefault(); go(filt.pos < 0 ? 0 : filt.pos + 1); }
  });

  // ---------- Volet des filtres : rabattable, état mémorisé sur l'appareil ----------
  const PANEL_KEY = 'bdpm-classeur-volet';
  try {
    if (localStorage.getItem(PANEL_KEY) === 'replie') {
      $('panel').classList.remove('show');
      $('btnPanel').classList.add('collapsed');
      $('btnPanel').setAttribute('aria-expanded', 'false');
    }
  } catch (e) { /* stockage indisponible */ }
  $('panel').addEventListener('shown.bs.collapse', () => { try { localStorage.setItem(PANEL_KEY, 'ouvert'); } catch (e) { /* */ } });
  $('panel').addEventListener('hidden.bs.collapse', () => { try { localStorage.setItem(PANEL_KEY, 'replie'); } catch (e) { /* */ } });

  // ---------- Filtres ----------
  const labelOf = (col, v) => (v === '' ? `(${EMPTY_LABEL[col] || 'vide'})` : v);

  function summary(f) {
    const set = filt.filters[f.col];
    if (!set) return '';
    if (set.size === 0) return 'aucune valeur';
    if (set.size === 1) return labelOf(f.col, [...set][0]);
    return `${nf(set.size)} valeurs`;
  }

  function renderFilterButtons() {
    // Nombre de filtres actifs, visible aussi quand le volet est rabattu
    const nActive = FILTERS.filter((f) => filt.filters[f.col]).length;
    $('nFilters').textContent = nActive;
    $('nFilters').classList.toggle('d-none', !nActive);
    $('btnPanel').title = (nActive ? `${nActive} filtre${nActive > 1 ? 's' : ''} actif${nActive > 1 ? 's' : ''} · ` : '') + 'afficher ou masquer les filtres';
    $('filters').innerHTML = FILTERS.map((f, i) => {
      const s = summary(f);
      return `<div class="dropdown">
        <button class="btn btn-sm ${s ? 'btn-primary' : 'btn-outline-secondary'} dropdown-toggle text-truncate" style="max-width: 22rem"
          type="button" data-bs-toggle="dropdown" data-bs-auto-close="outside" aria-expanded="false" data-f="${i}">
          <i class="bi ${f.icon} me-1"></i>${esc(f.label)}${s ? ` : <span class="fw-normal">${esc(s)}</span>` : ''}
        </button>
        <div class="dropdown-menu p-0 shadow filter-menu" data-menu="${i}"></div>
      </div>`;
    }).join('') + (Object.values(filt.filters).some(Boolean)
      ? '<button id="btnReset" class="btn btn-sm btn-link text-decoration-none" type="button"><i class="bi bi-x-circle me-1"></i>Réinitialiser</button>' : '');
    $('filters').querySelectorAll('[data-bs-toggle=dropdown]').forEach((btn) => {
      btn.addEventListener('show.bs.dropdown', () => openMenu(+btn.dataset.f));
      btn.addEventListener('shown.bs.dropdown', () => btn.nextElementSibling.querySelector('input[type=search]')?.focus());
      btn.addEventListener('hidden.bs.dropdown', () => renderFilterButtons());
    });
    const r = $('btnReset');
    if (r) r.addEventListener('click', () => { filt.filters = {}; renderFilterButtons(); refreshList(); });
  }

  // Menu d'un filtre : recherche, Tout / Aucun, valeurs à cocher avec le nombre de fiches
  function openMenu(i) {
    const f = FILTERS[i];
    const menu = $('filters').querySelector(`[data-menu="${i}"]`);
    const values = Fiche.facet(state.rows, f.col, filt.filters);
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
    const isOn = (v) => !filt.filters[f.col] || filt.filters[f.col].has(v);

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
        let set = filt.filters[f.col];
        if (!set) set = new Set(values.map((x) => x.value));
        if (cb.checked) set.add(v); else set.delete(v);
        filt.filters[f.col] = set.size === values.length ? null : set;
        apply();
      }));
      note = shown.length > MAX_SHOWN ? `${nf(MAX_SHOWN)} valeurs affichées sur ${nf(shown.length)} : affinez la recherche. ` : '';
      updateFoot();
    }
    function bulk(on) {
      const q = input.value;
      if (!q) { filt.filters[f.col] = on ? null : new Set(); }
      else {
        const shown = Fiche.matchValues(values, q);
        const set = filt.filters[f.col] || new Set(values.map((x) => x.value));
        // « Cocher les affichées » sans autre sélection : ne garder que les valeurs trouvées
        if (on && !filt.filters[f.col]) set.clear();
        shown.forEach((x) => (on ? set.add(x.value) : set.delete(x.value)));
        filt.filters[f.col] = set.size === values.length ? null : set;
      }
      apply(); draw();
    }
    function apply() { refreshList(); updateFoot(); }
    function updateFoot() {
      const sel = filt.filters[f.col];
      menu.querySelector('[data-foot]').textContent = note + (sel ? `${nf(sel.size)} valeur${sel.size > 1 ? 's' : ''} cochée${sel.size > 1 ? 's' : ''} sur ${nf(values.length)}` : `Toutes les valeurs (${nf(values.length)})`)
        + ` · ${nf(filt.list.length)} fiche${filt.list.length > 1 ? 's' : ''}`;
    }
    let t = null;
    input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(draw, 120); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); bulk(true); } });
    menu.querySelector('[data-act=all]').addEventListener('click', () => bulk(true));
    menu.querySelector('[data-act=none]').addEventListener('click', () => bulk(false));
    draw();
  }

})();
