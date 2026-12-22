// Tests des fonctions sans DOM du widget « Fiche médicament »
const F = require('../site/fiche/js/fiche.js');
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

const idx = ['DOLIPRANE 1000 mg, comprimé', 'PARACETAMOL BIOGARAN 1 g', 'EFFERALGAN 1 g, comprimé effervescent'].map((l, i) => ({ id: i + 1, cis: String(60000000 + i), label: l, n: F.norm(l) }));
ok(F.search(idx, 'compr')[0].label.startsWith('DOLIPRANE'), 'recherche par mot');
ok(F.search(idx, 'efferv comprimé').length === 1, 'recherche multi-mots sans accents');
ok(F.search(idx, 'para')[0].label.startsWith('PARACETAMOL'), 'début de nom en premier');
ok(F.search(idx, '60000001')[0].cis === '60000001', 'recherche par CIS');
ok(F.search(idx, '3400930000001', 30, new Map([['3400930000001', '60000002']]))[0].cis === '60000002', 'recherche par CIP13');
ok(F.search(idx, '').length === 0, 'saisie vide');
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
{
  ok(F.distance('dopliprane', 'doliprane', 2) === 1, 'distance : lettre en trop');
  ok(F.distance('dolirpane', 'doliprane', 2) === 1, 'distance : inversion');
  ok(F.distance('abc', 'xyz', 1) === 2, 'distance bornée');
  const labels = ['DOLIPRANE 1000 mg, comprimé', 'CODOLIPRANE 500 mg/30 mg, comprimé', 'AMOXICILLINE BIOGARAN 1 g', 'DAFALGAN 1 g, gélule'];
  const idx3 = labels.map((l, i) => ({ id: i, cis: String(i), label: l, n: F.norm(l) }));
  let r = F.search(idx3, 'DOPLIPRANE');
  ok(r.approx && r[0].label.startsWith('DOLIPRANE'), 'faute de frappe : DOPLIPRANE -> DOLIPRANE');
  r = F.search(idx3, 'amoxiciline 1');
  ok(r.approx && r[0].label.startsWith('AMOXICILLINE'), 'lettre manquante');
  ok(F.search(idx3, 'xyzxyz').length === 0, 'pas de faux positif');
  ok(!F.search(idx3, 'doliprane').approx, 'recherche exacte non marquée approchée');
  // Performance : 16 000 noms
  const big = []; for (let i = 0; i < 16000; i++) { const l = `MEDICAMENT${i} ${i % 7 ? 'COMPRIME' : 'GELULE'} SECABLE ${i} mg`; big.push({ id: i, cis: String(i), label: l, n: F.norm(l) }); }
  const t0 = Date.now(); F.search(big, 'medicamnt gelulle'); const ms = Date.now() - t0;
  ok(ms < 1500, `recherche approchée en ${ms} ms`);
  console.log(`fiche : recherche approchée OK (${ms} ms sur 16 000 noms)`);
}
