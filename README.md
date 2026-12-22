# Actualisation de la base des médicaments humains (BDPM – ANSM) dans Grist

Le site de la base de données publique des médicaments (`base-donnees-publique.medicaments.gouv.fr`)
n'autorise pas les requêtes CORS : un widget Grist ne peut pas télécharger les fichiers directement.
Ce dépôt contourne le problème :

1. **GitHub Actions** copie chaque nuit les fichiers texte de la page
   <https://base-donnees-publique.medicaments.gouv.fr/telechargement> et les publie sur **GitHub Pages**,
   qui autorise les requêtes CORS.
2. Le **widget**, publié sur le même site, lit cette copie et met à jour les tables du document Grist.

## Organisation du code

| Fichier | Rôle |
|---|---|
| `site/index.html`, `site/js/widget.js` | Interface du widget |
| `site/js/bdpm.js` | Moteur (sans DOM) : décodage, découpage, conversions, comparaison, écriture par lots |
| `scripts/miroir_bdpm.py` | Copie des fichiers et relevé des dates |
| `tests/bdpm.test.js` | Tests du moteur avec une fausse API Grist (`npm test`) |
| `.github/workflows/miroir-bdpm.yml` | Copie nocturne, tests et publication sur GitHub Pages |

| Ressource | URL |
|---|---|
| Widget | `https://envt-chuvac.github.io/ansm-bdpm/` |
| Copie des fichiers | `https://envt-chuvac.github.io/ansm-bdpm/data/<Fichier>` |
| Métadonnées | `https://envt-chuvac.github.io/ansm-bdpm/data/meta.json` |

`meta.json` contient la date de mise à jour de la base lue dans le bandeau `div.fr-header__tools`
(« Dernière mise à jour le jj/mm/aaaa »), la date et la taille annoncées de chaque fichier, leur
empreinte SHA-256 et les éventuelles erreurs. Si un fichier ne peut pas être téléchargé, la copie
de la veille est conservée.

## Mise en place

1. Dépôt `ansm-bdpm` (public) contenant ces fichiers.
2. *Settings → Pages → Build and deployment → Source* : **GitHub Actions**.
3. *Actions → Miroir des fichiers BDPM (ANSM) → Run workflow* pour la première publication.
4. Dans Grist : widget **Personnalisé** → URL `https://envt-chuvac.github.io/ansm-bdpm/`, accès **complet**.

## Utilisation

**1. Télécharger et analyser** (aucune écriture) → contrôler le récapitulatif → **2. Appliquer les modifications**.
Repli : **Importer des fichiers .txt…** (sélection multiple) après téléchargement manuel ; la date de
mise à jour de la base est alors demandée.

## Fonctionnement

- **Admin** (colonnes `Table`, `Fichier`, `URL`) : fichier qui alimente chaque table. Le nom est pris
  dans `Fichier`, à défaut dans la fin de l'`URL`.
- Les fichiers n'ont pas d'en-tête : les **colonnes de données** (non formules) de chaque table sont
  associées aux champs **par position**, dans l'ordre des colonnes de la table brute. Les colonnes
  formules (références, recherches) sont ignorées.
- Encodage détecté fichier par fichier (UTF-8, sinon Windows-1252) ; lignes vides ignorées.
- Conversions : dates `jj/mm/aaaa` ; nombres `24,34`, `1,466,29` (milliers séparés par des
  virgules), `65 %` → 0,65 ; le texte est conservé tel quel.
- Comparaison : mise à jour par clé quand l'une des 3 premières colonnes est unique (ex. `Code_CIS`,
  `Code_CIP7`), sinon comparaison ligne à ligne ; les lignes identiques ne sont jamais réécrites.
- **Garde-fous** : une table n'est pas modifiée si le nombre de champs du fichier ne correspond pas au
  nombre de colonnes de données, si plus de 1 % des lignes sont irrégulières, ou si le fichier contient
  moins de la moitié des lignes de la table (fichier tronqué).
- `Date_Export_BDD.Date_Export` reçoit la date de mise à jour de la base (non modifiée si une table a
  été bloquée).
- Les conditions de prescription nouvelles de `CIS_CPD_bdpm` sont ajoutées à `Ref_CPD`
  (`Prescription_restreinte` à renseigner à la main) et listées dans le journal.

---

# Widget « Fiche médicament »

Reproduit la page « 📄Fiche médicament » du document Grist dans une interface Bootstrap 5 responsive
(tableaux sur grand écran, listes de cartes sur téléphone, thème clair ou sombre selon Grist).

| Fichier | Rôle |
|---|---|
| `site/fiche/index.html` | Mise en page Bootstrap |
| `site/fiche/js/fiche.js` | Chargement des tables, recherche, rendu des sections |
| `site/fiche/js/demo.js` | Mode démonstration hors de Grist (lit la copie `data/*.txt`) |
| `tests/fiche.test.js` | Tests des fonctions sans DOM |

URL du widget : `https://envt-chuvac.github.io/ansm-bdpm/fiche/` — accès **complet** : le widget lit plusieurs
tables (`CIS_bdpm`, `CIS_CIP_bdpm`, `CIS_COMPO_bdpm`, `CIS_CPD_bdpm`, `CIS_CIP_Dispo_Spec`), il n'écrit rien.

## Contenu

- En-tête : dénomination, code CIS, état de commercialisation, statut, surveillance renforcée,
  lien « Fiche ANSM » (colonne `Lien_fiche_ANSM`, sinon calculé depuis le code CIS).
- **Informations générales** : titulaire, procédure AMM, date AMM, forme, voies, statut, état.
- **Disponibilité** (`CIS_CIP_Dispo_Spec`) : signalement actif (colonne `Actif`), sinon le plus récent.
- **Conditions de prescription et de délivrance** (`CIS_CPD_bdpm`).
- **Composition** (`CIS_COMPO_bdpm`) : par élément pharmaceutique, fraction thérapeutique sous sa substance active.
- **Présentations** (`CIS_CIP_bdpm`) : commercialisées d'abord, avec CIP13, taux de remboursement et prix.

## Filtres et navigation

Comme la page Grist, le widget parcourt les fiches de fiche en fiche (boutons ⏮ ◀ ▶ ⏭ ou flèches du
clavier) parmi celles retenues par cinq filtres, tous lus dans `CIS_bdpm` :
`Denomination_medicament`, `Titulaire`, `Prescription_restreinte`, `Denomination_substance` (une valeur
par substance) et `Disponibilite`. Chaque filtre propose ses valeurs à cocher, avec le nombre de fiches
compte tenu des autres filtres, une recherche dans les valeurs et les boutons Tout / Aucun (ou
« Cocher les affichées » pendant une recherche). Lié à `CIS_bdpm`, le widget suit la ligne
sélectionnée et déplace le curseur quand on navigue.

Mode démonstration : ouvrir `https://envt-chuvac.github.io/ansm-bdpm/fiche/` dans un navigateur
(hors de Grist), éventuellement avec `?cis=<code>`.
