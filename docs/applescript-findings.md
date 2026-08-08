# Ce que fait réellement iWork 14.4 en automatisation

Résultats de sondes exécutées sur cette machine (macOS 26.5.2, iWork 14.4, locale `fr_FR`),
pas des suppositions tirées du dictionnaire. Ce fichier explique pourquoi le code a la forme
qu'il a. Les sondes sont rejouables avec `etch eval` (voir en bas).

## Le partage JXA / AppleScript

Ce n'est pas une préférence esthétique : chaque runner sait faire des choses que l'autre ne sait pas.

| Opération | Runner | Pourquoi |
|---|---|---|
| Lectures, propriétés, texte, styles, transitions | JXA | `JSON.stringify` en sortie ; les accesseurs pluriels sont rapides |
| Création de document, `save`, `close`, `open` | JXA | Fonctionne, sortie structurée utile |
| **Insertion de diapo à une position** | **AppleScript** | Toutes les formes JXA échouent (voir ci-dessous) |
| **Réordonnancement de diapos** | **AppleScript** | Le `move` JXA **détruit une diapo** |
| **`add chart`** | **AppleScript** | Échoue silencieusement en JXA |
| **`export`** | **AppleScript** | Seul moyen de dépasser le plafond de 120 s |

## Ce qui casse en JXA

**`move` détruit des données.** `K.move(doc.slides[3], {to: doc.slides.at(0)})` sur un deck
S1,S2,S3,S4 donne S4,S2,S3 — **S1 a disparu**. Le spécificateur est interprété comme un
remplacement, pas comme une insertion. Ne jamais utiliser `move` en JXA.
En AppleScript, `move slide N of theDoc to before slide 1 of theDoc` conserve le compte (6→6).

**Aucune forme positionnelle ne fonctionne.** `doc.slides.beginning`, `doc.slides.end`,
`doc.slides.at(n)` en cible de `make` renvoient toutes `Forme de clé invalide.` (-10002) ou
`Il est impossible de convertir les types.` `K.make({new:'slide', at: ...})` échoue pareil.
En AppleScript, `make new slide at after slide 1 of theDoc`, `at beginning of slides of theDoc`
et `at end of slides of theDoc` fonctionnent tous les trois.

**`iWorkItems` n'existe pas en JXA.** `slide.iWorkItems.length` renvoie `undefined` et
`.class()` lève `Il est impossible de convertir les types.` Les collections concrètes
(`shapes`, `textItems`, `images`, `tables`, `charts`, `lines`, `groups`, `movies`,
`audioClips`) fonctionnent toutes. On les énumère une par une — on connaît donc le type par
construction, sans avoir besoin de le demander. En AppleScript, `count of iWork items` marche.

**`position` doit être un objet, pas un tableau.** `item.position = [400, 500]` est accepté
sans erreur et laisse la position à `{x:0, y:0}`. `item.position = {x: 400, y: 500}` fonctionne.

**`Path()` est obligatoire pour tout paramètre de type fichier.** Une chaîne nue fait échouer
l'export avec un message trompeur (« Il se peut que vos dernières modifications soient perdues »).

## Ce qui fonctionne mieux que prévu en JXA

**Les accesseurs pluriels chaînés et imbriqués fonctionnent, en un seul Apple Event :**

```js
doc.slides.baseLayout.name()               // ["Titre", "Titre et photo", ...]
doc.slides.defaultTitleItem.objectText()   // ["Titre de test", "", ""]
doc.slides.textItems.objectText()          // [["", "", ""], ["AAA", "BBB"]]  <- imbriqué
```

Mesuré sur 15 diapos : **1 ms en accès pluriel contre 25 ms en boucle**, soit un facteur 25.
C'est la raison pour laquelle les scripts d'Etch n'ont pas de boucle `for` qui traverse la
frontière Apple Event : tout est ramassé en bloc puis filtré en JavaScript dans le même script.

**Les placeholders de diapo sont accessibles en écriture.** `default title item` et
`default body item` sont en lecture seule *en tant que références*, mais le `shape` qu'ils
renvoient a un `objectText` en lecture/écriture :
`slide.defaultTitleItem.objectText = "Titre"` fonctionne.

**`K.Slide({baseLayout: doc.slideLayouts[1]})` conserve le layout** à la construction.

**Les énumérations passent en chaînes de caractères** : `as: 'PDF'`,
`transitionEffect: 'magic move'`, `exportStyle: 'IndividualSlides'`, `pdfImageQuality: 'Better'`.
Y compris `pdfImageQuality`, dont le nom JXA n'était pas évident.

**`save({in: Path(...)})` nomme un document sans titre.** C'est le seul moyen — `save as`
est inutilisable, chaque app n'ayant qu'un seul format enregistrable.

## Deux commandes qui échouent en silence

**`add chart` ignore la diapo qu'on lui adresse et dessine sur la diapo courante
du document.** Vérifié : `tell slide 5 of theDoc to add chart …` alors que la diapo 4
était courante a mis le graphique **sur la diapo 4**, sans erreur, et
`count of charts of slide 5` renvoyait 0. C'est une commande héritée, pilotée par l'UI.
Remède appliqué dans `add-chart.applescript` : on force
`set current slide of theDoc to theSlide` avant d'appeler la commande, puis on vérifie
que le compte a bien augmenté **sur la diapo visée**. Le graphique se construit en
asynchrone, d'où une petite boucle d'attente plutôt qu'un `delay` deviné.

**`save … in <fichier>` ne déplace un document que s'il n'a jamais été enregistré.**
Sur un document qui a déjà un fichier, la commande écrit une **copie** au nouveau
chemin pendant que le document ouvert continue de pointer sur l'ancien :

```
save in a1.key  ->  document.file = …/a1.key
save in a2.key  ->  document.file = …/a1.key   (a2.key existe pourtant sur disque)
```

Piège aggravant : Keynote enregistre automatiquement un document sans titre dans
iCloud au bout de quelques dizaines de secondes. Le même appel se comporte donc
différemment selon le moment. `etch_save_document` renvoie pour cette raison un champ
`outcome` (`named` / `saved` / `moved` / `copied`) et une note explicite, plutôt que
de laisser croire que le document a été déplacé.

## Pièges d'identité et de valeurs

**`document.id` n'est PAS stable.** Sauvegarde, fermeture, réouverture du même fichier :

```
avant : B07C860F-E207-4636-B5E2-23B889C40C1C
après : F64C9922-8925-4FED-A449-9F1CEB7E1435
```

Les références Etch sont donc **valables pour la session** : elles meurent quand le document
est fermé. C'est écrit dans la description de chaque outil, et `STALE_DOC` renvoie le chemin
du fichier pour permettre une réouverture.

**Les couleurs s'écrivent en entiers 16 bits et se relisent en flottants 0–1.**
On écrit `[65535, 32768, 0]`, on relit `[0.990, 0.500, 0.033]`. Écrire des flottants donne du
noir. `schema/common.ts` convertit dans les deux sens ; les opérations n'ont jamais à y penser.

**`push()` insère en tête.** Après `slide.textItems.push(...)`, le nouvel élément est à
**l'index 0**, pas en fin de collection. Trois `push` successifs donnent `[AAA, BBB, CCC, …]`.

**`position` n'est pas appliqué à la construction** — il faut l'affecter après le `push`.

**Une diapo « Vierge » contient quand même 2 `textItems` vides** : les placeholders titre et
corps du layout, même avec `titleShowing` et `bodyShowing` à `false`. Les outils de
localisation les signalent au lieu de faire semblant qu'ils n'existent pas.

## Pages : ce qui marche et ce qui est impossible

**Le modèle texte fonctionne bien.** `doc.bodyText.paragraphs()` renvoie tous les
paragraphes en un seul Apple Event, `doc.bodyText.paragraphs[N] = "…"` en réécrit un
seul, et police / corps / couleur sont réglables au paragraphe.

**⚠️ Un saut de ligne dans une affectation scinde le paragraphe.** Vérifié : écrire
`"Ligne A\nLigne B"` dans le paragraphe 2 d'un document de 3 paragraphes en produit 4.
Toutes les références de paragraphes situées après deviennent caduques. C'est exploité
volontairement par `pages_insert_paragraphs` (c'est le seul moyen d'insérer du texte
sans réécrire le corps entier), et rejeté par `pages_set_paragraph`, qui renvoie une
erreur explicite plutôt que de scinder par surprise.

**❌ Pages ne sait créer ni zone de texte, ni tableau, ni forme — dans aucun des deux
langages.** JXA : `Le système ignore comment créer TMAScriptTextInfoProxy`.
AppleScript : `make new text item` échoue en `-10000`. `paragraphs.push()` échoue aussi.
Contrairement à Keynote, où tout cela fonctionne. Les outils Pages modifient donc ce qui
existe et ne prétendent pas pouvoir en créer.

**Les modèles reposent massivement sur les paramètres fictifs** (`placeholder text`) :
« Rapport » en a 6, « Curriculum Vitae » 90. Leur `tag` est le plus souvent le texte du
paramètre lui-même, pas un identifiant propre — d'où la recherche par `tag` **ou** par
contenu dans `pages_fill_placeholders`.

**Les documents de mise en page** (`document body = false`, p. ex. « Disposition vide »)
n'ont ni corps de texte ni paragraphes. Il faut le tester avant de proposer une
opération sur le texte, ce que fait `pages_document_map`.

**Le même `tag` peut désigner deux paramètres fictifs différents.** Le modèle « Rapport »
en a deux étiquetés `Titre du rapport` : celui du corps et celui de l'en-tête. Une
résolution par tag choisirait le premier et écrirait au mauvais endroit sans rien
signaler. `pages_fill_placeholders` refuse donc les correspondances ambiguës, liste les
index candidats, et applique quand même les autres remplissages de la même requête.
Comme remplir un paramètre fictif le retire de la collection, les index se décalent au
fur et à mesure : le script compte le décalage et **vérifie après chaque écriture** que
le total a bien baissé de un, plutôt que de re-résoudre par tag.

**❌ Les tableaux de Pages ne sont pas ceux de Numbers**, malgré un dictionnaire
identique. Mesuré sur le modèle « Facture » :

| Expression | Numbers | Pages |
|---|---|---|
| `table.cells['A1']` | ✓ | ❌ `Il est impossible d'obtenir l'objet.` |
| `table.ranges['A1:C3'].cells` | ✓ | ❌ `Impossible de récupérer les valeurs de la plage.` |
| `range.fontSize = 11` | ✓ | ❌ même erreur |
| `table.cells.value()` (tout le tableau, un seul Apple Event) | ✓ | ✓ |
| `table.cells[n].value = x` | ✓ | ✓ |

Donc, dans Pages : adressage par **index linéaire** — `(ligne-1) × colonnes + (colonne-1)` —
et mise en forme cellule par cellule. Le calcul d'index est vérifié contre le `name()` de
la cellule obtenue avant toute écriture : une cellule fusionnée décale la liste plate, et
écrire dans la mauvaise cellule est exactement le risque que cette architecture existe
pour éviter.

## Numbers : le plus complet des trois

Tout ce qu'on espérait fonctionne, en JXA :

- `table.cells['B2']` et `table.ranges['A1:C3']` s'adressent directement ;
  `range.cells.value()` lit tout en un Apple Event (154 cellules en 2 ms).
- `doc.sheets.push(N.Sheet({name}))` et `sheet.tables.push(N.Table({name}))` créent
  feuilles et tableaux — le nouveau tableau arrive **en fin** de collection (l'inverse
  des éléments Keynote, qui arrivent en tête).
- `N.addRowBelow(row)`, `N.addColumnAfter(col)`, `N.remove(row)`, `N.sort(table, …)`,
  `N.transpose(table)`, `N.clear/merge/unmerge(range)` : tous opérationnels.
- Mise en forme réglable sur une cellule **comme** sur une plage : `backgroundColor`,
  `textColor`, `fontSize`, `fontName`, `alignment`, `verticalAlignment`, `textWrap`,
  `format`.

Cinq précisions qui comptent :

**Les formules s'écrivent en anglais et se relisent en français.** `cell.formula` est en
lecture seule ; on écrit la formule comme texte dans `value`. On envoie `=SUM(C1:C2)`,
on relit `=SOMME(C1:C2)`. Une cellule sans formule renvoie `null`.

**`fontName` exige un nom PostScript.** `HelveticaNeue-Bold` ✓, `Helvetica-Bold` ✓,
`Times New Roman` ✓ (résolu en `TimesNewRomanPSMT`), mais `Helvetica Neue Bold` échoue
avec `Impossible de modifier les cellules sélectionnées` — alors que Keynote, lui,
l'accepte. Etch renvoie une erreur qui nomme la cause.

**❌ Le tri ne porte que sur une seule colonne.** `N.sort(table, {by: [col1, col2]})`
échoue en `-1700` ; le dictionnaire confirme : le paramètre `by` est typé `column`, pas
une liste. Il n'existe donc pas de tri multi-critères à exposer, et `numbers_range_ops`
prend une clé unique plutôt que de faire semblant. Le paramètre `in rows` existe, lui, et
permet de restreindre le tri à une plage de lignes.

**❌ Une fusion ne peut pas traverser une bande d'en-tête.** Avec une colonne d'en-tête,
`merge` sur `B6:C6` fonctionne, sur `A8:C8` échoue avec `Impossible de fusionner les
cellules sélectionnées` (`-10000`) — indiscernable de n'importe quel autre échec de
fusion. Etch teste donc les bornes `headerRowCount` / `headerColumnCount` lui-même et
renvoie une erreur qui nomme la cause avant d'envoyer quoi que ce soit.

**Une adresse hors des bornes du tableau lève `Il est impossible d'obtenir l'objet.`**
et non une erreur d'index parlante. Les opérations valident donc l'adresse contre
`rowCount`/`columnCount` avant d'envoyer quoi que ce soit.

## Localisation

La machine est en `fr_FR` et **tout** ce qui est nommé l'est aussi :

- 53 thèmes Keynote : `Blanc basique`, `Noir basique`, `Couleur dynamique`…
- 17 layouts : `Titre`, `Titre et puces`, `Section`, `Titre seulement`, `Vierge`…
- Messages d'erreur Apple Events : `Il est impossible d'obtenir l'objet.`,
  `Forme de clé invalide.`, `Il est impossible de convertir les types.`

Deux conséquences appliquées partout dans le code : aucun nom anglais en dur (d'où l'outil
`etch_list_themes`, et l'acceptation des layouts par index autant que par nom), et la
classification d'erreur se fait **uniquement** sur le code `(-NNNN)` final, jamais sur le texte.

## Blocage par boîte de dialogue modale

Une app iWork avec un panneau modal ouvert (⌘O, feuille d'enregistrement, demande de mot de
passe) **ne répond plus à aucun Apple Event, indéfiniment**. Reproduit : un simple
`documents.length` sur Numbers n'est jamais revenu.

Aucun timeout Apple Event n'en sort. Le seul mécanisme fiable est de tuer le processus
`osascript` (`SIGTERM` puis `SIGKILL` à +500 ms), ce que fait `osa/process.ts`. La sonde de
vivacité pose la question la moins chère possible avec un budget de 1,5 s, puis interroge
`lsappinfo` pour nommer le coupable (`Open and Save Panel Service (Pages)`).

`etch doctor` rend l'état complet en moins de 2 secondes même quand une app est gelée.

## Rejouer les sondes

```bash
ETCH_DEV=1 node packages/cli/dist/etch.js eval --lang jxa --code '
function main(){ var K=Application("com.apple.iWork.Keynote"); return K.themes.name(); }'
```

`etch eval` refuse de tourner sans `ETCH_DEV=1` et n'est atteignable ni depuis MCP ni depuis
l'API HTTP.
