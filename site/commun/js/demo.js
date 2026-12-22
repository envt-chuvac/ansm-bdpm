/* ==========================================================================
 * Mode démonstration : page ouverte hors de Grist (pas dans un iframe).
 * Remplace l'API Grist par une version en lecture seule qui lit la copie des
 * fichiers de la BDPM publiée par ce dépôt (data/*.txt). Commun aux widgets fiche/ et classeur/.
 * ========================================================================== */
(() => {
  'use strict';
  if (window.top !== window.self) return; // dans Grist : rien à faire

  // Racine du site (ce fichier est dans commun/js/)
  const BASE = new URL('../../', document.currentScript.src).href;
  const T = 'Text'; const N = 'Numeric'; const D = 'Date';
  const SCHEMA = {
    CIS_bdpm: [['Code_CIS', T], ['Denomination_medicament', T], ['Forme_pharmaceutique', T], ['Voies_d_administration', T],
      ['Statut_administratif', T], ['Type_procedure_AMM', T], ['Etat_commercialisation', T], ['Date_AMM', D], ['StatutBdm', T],
      ['Numero_autorisation_europeenne', T], ['Titulaire', T], ['Surveillance_renforcee', T]],
    CIS_CIP_bdpm: [['Code_CIS', T], ['Code_CIP7', N], ['Libelle_presentation', T], ['Statut_administratif', T], ['Etat_commercialisation', T],
      ['Date_declaration_commercialisation', D], ['Code_CIP13', N], ['Agrement_collectivites', T], ['Taux_remboursement', N],
      ['Prix_medicament', N], ['Prix_public_France', N], ['Honoraires_dispensation', N], ['Indication_remboursement', T]],
    CIS_COMPO_bdpm: [['Code_CIS', T], ['Designation_element_pharmaceutique', T], ['Code_substance', N], ['Denomination_substance', T],
      ['Dosage_substance', T], ['Reference_dosage', T], ['Nature_composant', T], ['Numero_lien', N]],
    CIS_CPD_bdpm: [['Code_CIS', T], ['Condition_prescription_delivrance', T]],
    CIS_CIP_Dispo_Spec: [['Code_CIS', T], ['Code_CIP13', N], ['Code_statut', N], ['Libelle_statut', T], ['Date_debut', D],
      ['Date_mise_a_jour', D], ['Date_remise_a_disposition', D], ['Lien_ANSM', T]],
  };

  let engine = null;
  const loadEngine = () => engine || (engine = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = BASE + 'js/bdpm.js'; s.onerror = reject;
    // bdpm.js déclare « const Bdpm » : globale lexicale, pas une propriété de window
    s.onload = () => resolve(window.Bdpm || (typeof Bdpm !== 'undefined' ? Bdpm : undefined)); // eslint-disable-line no-undef
    document.head.appendChild(s);
  }));

  let onRecord = null;
  window.grist = {
    ready() {},
    onThemeChange() {},
    onRecord(cb) { onRecord = cb; },
    async setCursorPos() {},
    docApi: {
      async fetchTable(tableId) {
        const out = await readFile(tableId);
        if (tableId !== 'CIS_bdpm') return out;
        // Colonnes formules de CIS_bdpm utilisées par les filtres, recalculées depuis les fichiers.
        // « Prescription restreinte » dépend de la table Ref_CPD du document : non disponible ici.
        const [compo, dispo] = await Promise.all([readFile('CIS_COMPO_bdpm'), readFile('CIS_CIP_Dispo_Spec')]);
        const subst = new Map(); const dispoByCis = new Map();
        compo.Code_CIS.forEach((c, i) => { if (!subst.has(c)) subst.set(c, []); subst.get(c).push(compo.Denomination_substance[i]); });
        dispo.Code_CIS.forEach((c, i) => { if (!dispoByCis.has(c)) dispoByCis.set(c, dispo.Libelle_statut[i]); });
        out.Denomination_substance = out.Code_CIS.map((c) => ['L', ...(subst.get(c) || [])]);
        out.Disponibilite = out.Code_CIS.map((c) => dispoByCis.get(c) ?? null);
        out.Prescription_restreinte = out.Code_CIS.map(() => null);
        return out;
      },
    },
  };

  const cache = new Map();
  function readFile(tableId) {
    if (!cache.has(tableId)) cache.set(tableId, (async () => {
        const cols = SCHEMA[tableId];
        if (!cols) throw new Error(`table ${tableId} absente du mode démonstration`);
        const B = await loadEngine();
        const resp = await fetch(`${BASE}data/${tableId}.txt`);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const rows = B.parseTsv(B.decodeBytes(new Uint8Array(await resp.arrayBuffer())).text).rows;
        const stats = { badNums: 0, badDates: 0 };
        const out = { id: rows.map((_, i) => i + 1) };
        cols.forEach(([colId, type], j) => { out[colId] = rows.map((r) => B.convert(r[j] ?? '', { colId, type }, stats)); });
        return out;
    })());
    return cache.get(tableId);
  }

  // ?cis=… : ouvre directement une fiche
  const cis = new URLSearchParams(location.search).get('cis');
  window.addEventListener('DOMContentLoaded', () => {
    const banner = document.createElement('div');
    banner.className = 'alert alert-info rounded-0 border-0 border-bottom small mb-0 py-1 text-center';
    banner.textContent = 'Mode démonstration hors de Grist : données lues dans la copie publiée de la BDPM (prescription restreinte non renseignée).';
    document.body.prepend(banner);
    if (cis && onRecord) onRecord({ id: 0, Code_CIS: cis });
  });
})();
