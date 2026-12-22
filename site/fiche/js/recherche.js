/* ==========================================================================
 * Widget Grist « Fiche médicament » — base de données publique des médicaments
 * Affiche la fiche du médicament sélectionné dans le document, ou choisi avec la
 * recherche (nom, code CIS, CIP7 ou CIP13).
 * Dépend de commun/js/fiche-core.js et commun/js/fiche-ui.js.
 * ========================================================================== */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);

  let index = [];        // { id, cis, n, label } pour la recherche
  let cipIndex = null;   // CIP7 / CIP13 -> Code_CIS

  const ui = FicheUI.init({
    onMedsLoaded: () => {
      index = ui.state.rows.map((m) => ({ id: m.id, cis: Fiche.txt(m.Code_CIS), label: Fiche.txt(m.Denomination_medicament), n: Fiche.norm(m.Denomination_medicament) }));
      if (ui.state.current) ui.render(ui.state.current);
    },
    onRelLoaded: ({ cip }) => {
      cipIndex = new Map();
      cip.forEach((r) => {
        if (r.Code_CIP7) cipIndex.set(String(r.Code_CIP7), Fiche.txt(r.Code_CIS));
        if (r.Code_CIP13) cipIndex.set(String(r.Code_CIP13), Fiche.txt(r.Code_CIS));
      });
    },
    emptyText: () => (ui.state.rows.length ? 'Sélectionnez un médicament dans le document ou recherchez-le ci-dessus.' : 'Chargement des fiches…'),
  });
  const { esc } = ui;

  function select(cis) {
    ui.state.current = cis;
    ui.render(cis);
    window.scrollTo({ top: 0 });
    ui.moveCursor(cis);
  }

  // ---------- Recherche ----------
  let hits = []; let active = -1; let timer = null;
  const results = $('results'); const input = $('q');
  function showResults() {
    if (!hits.length) {
      results.innerHTML = input.value.trim() ? '<div class="list-group-item text-secondary">Aucun résultat</div>' : '';
      results.classList.toggle('d-none', !input.value.trim()); input.setAttribute('aria-expanded', String(!!input.value.trim()));
      return;
    }
    results.innerHTML = hits.map((m, i) => `<div class="list-group-item list-group-item-action ${i === active ? 'active-item' : ''}" role="option" data-i="${i}">
      <div>${Fiche.highlight(m.label, input.value, esc)}</div><div class="small text-secondary mono">${esc(m.cis)}</div></div>`).join('');
    results.classList.remove('d-none'); input.setAttribute('aria-expanded', 'true');
  }
  function closeResults() { results.classList.add('d-none'); input.setAttribute('aria-expanded', 'false'); active = -1; }
  function choose(i) { const m = hits[i]; if (!m) return; closeResults(); input.value = ''; input.blur(); select(m.cis); }

  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { hits = Fiche.search(index, input.value, 30, cipIndex); active = hits.length ? 0 : -1; showResults(); }, 120);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(active + 1, hits.length - 1); showResults(); results.children[active]?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(active - 1, 0); showResults(); results.children[active]?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(active); }
    else if (e.key === 'Escape') closeResults();
  });
  results.addEventListener('mousedown', (e) => { const it = e.target.closest('[data-i]'); if (it) { e.preventDefault(); choose(+it.dataset.i); } });
  // Fermeture différée (laisse passer le clic sur un résultat), annulée si le champ a repris le focus
  input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) closeResults(); }, 150));
  input.addEventListener('focus', () => { if (input.value.trim()) showResults(); });

})();
