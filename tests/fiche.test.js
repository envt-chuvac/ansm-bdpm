// Tests des fonctions communes (sans DOM) des widgets « Fiche médicament » et « Classeur »
const F = require('../site/commun/js/fiche-core.js');
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

ok(F.fmtDate(Date.UTC(1997, 6, 7) / 1000) === '07/07/1997', 'date');
ok(F.fmtDate(null) === '', 'date vide');
ok(F.fmtPct(0.65) === '65 %', 'taux');
ok(F.norm('Doliprane 1 000 mg, comprimé') === 'doliprane 1 000 mg comprime', 'normalisation');
const rows = F.toRows({ id: [1, 2], A: ['x', 'y'] });
ok(rows.length === 2 && rows[1].A === 'y' && rows[1].id === 2, 'toRows');

const compo = F.groupCompo([
  { Designation_element_pharmaceutique: 'comprimé', Denomination_substance: 'B', Nature_composant: 'FT', Numero_lien: 1 },
  { Designation_element_pharmaceutique: 'comprimé', Denomination_substance: 'A', Nature_composant: 'SA', Numero_lien: 1 },
  { Designation_element_pharmaceutique: 'comprimé', Denomination_substance: 'C', Nature_composant: 'SA', Numero_lien: 2 },
  { Designation_element_pharmaceutique: 'solvant', Denomination_substance: 'D', Nature_composant: 'SA', Numero_lien: 1 },
]);
ok(compo.length === 2 && compo[0].rows.map((r) => r.Denomination_substance).join('') === 'ABC', 'composition : SA puis FT liée');

ok(F.pickDispo([]) === null, 'dispo vide');
const d = F.pickDispo([{ Date_mise_a_jour: 10, Actif: false }, { Date_mise_a_jour: 5, Actif: true }, { Date_mise_a_jour: 20, Actif: false }]);
ok(d.Date_mise_a_jour === 5, 'dispo active prioritaire');
ok(F.pickDispo([{ Date_mise_a_jour: 10 }, { Date_mise_a_jour: 20 }]).Date_mise_a_jour === 20, 'dispo la plus récente');

const cip = F.sortCip([{ Libelle_presentation: 'b', Etat_commercialisation: 'Arrêt de commercialisation' }, { Libelle_presentation: 'z', Etat_commercialisation: 'Déclaration de commercialisation' }]);
ok(cip[0].Libelle_presentation === 'z', 'présentations commercialisées d\'abord');

// Recherche (widget fiche)
const idx = ['DOLIPRANE 1000 mg, comprimé', 'PARACETAMOL BIOGARAN 1 g', 'EFFERALGAN 1 g, comprimé effervescent'].map((l, i) => ({ id: i + 1, cis: String(60000000 + i), label: l, n: F.norm(l) }));
ok(F.search(idx, 'compr')[0].label.startsWith('DOLIPRANE'), 'recherche par mot');
ok(F.search(idx, 'efferv comprimé').length === 1, 'recherche multi-mots sans accents');
ok(F.search(idx, 'para')[0].label.startsWith('PARACETAMOL'), 'début de nom en premier');
// Codes : formes des valeurs Grist (texte, nombre, liste), codes complets et débuts de codes
ok(F.codeText('60002283') === '60002283' && F.codeText(3400949497294) === '3400949497294' && F.codeText(['L', ' 61266250 ']) === '61266250', 'codes en chiffres');
ok(F.refId(['R', 'CIS_bdpm', 7]) === 7 && F.refId(7) === 7, 'référence');
const codes = idx.map((m) => ({ code: m.cis, kind: 'CIS', m })).concat([
  { code: '4949729', kind: 'CIP7', m: idx[1] }, { code: '3400949497294', kind: 'CIP13', m: idx[1] },
  { code: '4949730', kind: 'CIP7', m: idx[2] }, { code: '3400949497300', kind: 'CIP13', m: idx[2] }]);
let r1 = F.search(idx, '60000001', 30, codes);
ok(r1.length === 1 && r1[0].id === 2 && r1[0].match === 'CIS 60000001', 'CIS complet');
r1 = F.search(idx, '6000000', 30, codes);
ok(r1.length === 3, 'début de CIS');
ok(F.search(idx, '4949729', 30, codes)[0].match === 'CIP7 4949729', 'CIP7 complet');
r1 = F.search(idx, '49497', 30, codes);
ok(r1.length === 2 && r1[0].id === 2 && r1[1].id === 3, 'début de CIP7');
ok(F.search(idx, '494972', 30, codes).length === 1, 'début de CIP7 plus précis');
ok(F.search(idx, '3 400 949 497 294', 30, codes)[0].match === 'CIP13 3400949497294', 'CIP13 avec espaces');
ok(F.search(idx, '3400949', 30, codes).map((m) => m.id).join() === '2,3', 'début de CIP13');
ok(F.search(idx, '99999', 30, codes).length === 0, 'code inconnu');
ok(F.search(idx, '12', 30, codes).length === 0 && F.search(idx, '60000001').length === 0, 'moins de 3 chiffres, ou sans liste de codes');
ok(F.search(idx, '').length === 0, 'saisie vide');
// Filtres (widget classeur)
ok(JSON.stringify(F.cellValues(['L', 'PARACETAMOL', 'CAFEINE', 'PARACETAMOL'])) === '["PARACETAMOL","CAFEINE"]', 'liste Grist dédoublonnée');
ok(JSON.stringify(F.cellValues(['L'])) === '[""]' && JSON.stringify(F.cellValues(null)) === '[""]', 'vide');
const meds = [
  { id: 1, Denomination_medicament: 'DOLIPRANE 1000 mg', Titulaire: 'OPELLA', Prescription_restreinte: 'Non', Denomination_substance: ['L', 'PARACÉTAMOL'], Disponibilite: null },
  { id: 2, Denomination_medicament: 'EFFERALGAN 1 g', Titulaire: 'UPSA', Prescription_restreinte: 'Non', Denomination_substance: ['L', 'PARACÉTAMOL'], Disponibilite: 'Tension d\'approvisionnement' },
  { id: 3, Denomination_medicament: 'ZOPHREN 2 mg/ml', Titulaire: 'SANDOZ', Prescription_restreinte: 'Oui', Denomination_substance: ['L', 'ONDANSÉTRON', 'CHLORHYDRATE D\'ONDANSÉTRON'], Disponibilite: 'Tension d\'approvisionnement' },
  { id: 4, Denomination_medicament: 'X', Titulaire: 'SANDOZ', Prescription_restreinte: null, Denomination_substance: ['L'], Disponibilite: null },
];
const ids = (rows) => rows.map((r) => r.id).join(',');
ok(ids(F.applyFilters(meds, {})) === '1,2,3,4', 'aucun filtre');
ok(ids(F.applyFilters(meds, { Denomination_substance: new Set(['PARACÉTAMOL']) })) === '1,2', 'filtre sur une colonne liste');
ok(ids(F.applyFilters(meds, { Denomination_substance: new Set(['PARACÉTAMOL']), Disponibilite: new Set(['']) })) === '1', 'filtres combinés, valeur vide');
ok(ids(F.applyFilters(meds, { Titulaire: new Set() })) === '', 'aucune valeur cochée');
ok(ids(F.applyFilters(meds, { Titulaire: null })) === '1,2,3,4', 'filtre nul = toutes les valeurs');
const fac = F.facet(meds, 'Titulaire', { Disponibilite: new Set(['Tension d\'approvisionnement']) });
ok(JSON.stringify(fac) === JSON.stringify([{ value: 'OPELLA', count: 0 }, { value: 'SANDOZ', count: 1 }, { value: 'UPSA', count: 1 }]), 'valeurs et comptes selon les autres filtres');
const facS = F.facet(meds, 'Denomination_substance', {});
ok(facS[0].value === '' && facS.find((x) => x.value === 'PARACÉTAMOL').count === 2, 'facette d\'une colonne liste, vide en premier');
ok(F.matchValues(facS, 'ondansetron chlorhydrate').length === 1 && F.matchValues(facS, '').length === facS.length, 'recherche dans les valeurs sans accents');
console.log(`fiche : ${n} vérifications OK`);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
assert.strictEqual(F.highlight('Comprimé effervescent', 'comprime', esc), '<mark>Comprimé</mark> effervescent');
assert.strictEqual(F.highlight('A<B', 'b', esc), 'A&lt;<mark>B</mark>');
console.log('fiche : surlignage OK');
{
  const idx2 = ['CODOLIPRANE 500 mg, comprimé effervescent', 'DOLIPRANE 1000 mg, comprimé effervescent', 'PARACETAMOL DOLIPRANE effervescent'].map((l, i) => ({ id: i, cis: String(i), label: l, n: F.norm(l) }));
  const r = F.search(idx2, 'doliprane efferv').map((m) => m.label);
  assert.deepStrictEqual(r, ['DOLIPRANE 1000 mg, comprimé effervescent', 'PARACETAMOL DOLIPRANE effervescent', 'CODOLIPRANE 500 mg, comprimé effervescent']);
  console.log('fiche : classement OK');
}
