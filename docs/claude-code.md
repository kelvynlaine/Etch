# Etch dans Claude Code

Objectif : `/keynote_mac` fonctionnel du premier coup.

## 1. Construire

```bash
cd /Users/kelvyn/Etch && npm install && npm run build && node packages/cli/dist/etch.js doctor
```

## 2. Activer le skill

Il n'y a rien à activer : `.claude/skills/keynote_mac/SKILL.md` est déjà dans le dépôt.
Claude Code découvre les skills projet dans `.claude/skills/` **du répertoire courant et
de ses parents**. Lance donc Claude Code depuis `/Users/kelvyn/Etch` (ou un
sous-répertoire) :

```bash
cd /Users/kelvyn/Etch && claude
```

Le nom du **répertoire** fait la commande : `.claude/skills/keynote_mac/` → `/keynote_mac`.

La première fois, Claude Code demande d'accorder la confiance au dossier de travail.
C'est nécessaire : le skill déclare `allowed-tools`, qui ne prend effet qu'ensuite.

## 3. Vérifier

```
/keynote_mac quels thèmes Keynote sont installés ?
```

Attendu : des noms localisés (`Blanc basique`, `Couleur dynamique`, …), obtenus sans
prompt de permission — `allowed-tools` pré-autorise le binaire `etch` pour ce tour.

## 4. Premier vrai test

```
/keynote_mac crée une présentation avec le thème Blanc basique, ajoute une diapo
« Résultats Q4 » avec trois puces, et exporte en PDF sur mon bureau
```

Et une modification ciblée sur un deck déjà ouvert :

```
/keynote_mac trouve la diapo qui parle de marge et renomme son titre en « Marge brute 2025 »
```

Claude va localiser (`keynote_find_slides`) puis modifier seulement cette diapo
(`keynote_set_slide_text`) — il ne relit pas le deck entier.

## Comment c'est câblé

Un `SKILL.md` ne peut pas importer de TypeScript, donc il appelle le binaire `etch`,
qui utilise exactement le même `packages/core` que le serveur MCP et l'API HTTP.
Pas de duplication de logique.

```yaml
allowed-tools: Bash(node ${CLAUDE_PROJECT_DIR}/packages/cli/dist/etch.js:*)
```

`${CLAUDE_PROJECT_DIR}` est substitué **aussi bien dans le corps du skill que dans la
règle `allowed-tools`** — c'est ce qui permet au skill de tourner sans prompt.

Le `SKILL.md` reste court volontairement (~90 lignes) : il contient le cycle
localiser → vérifier → modifier et les pièges, et rien d'autre. Le détail complet des
opérations vit dans `reference.md` à côté, que Claude ne lit que s'il en a besoin.
C'est pour ça que travailler sur Keynote ne coûte pas les tokens de la doc Numbers.

`reference.md` est **généré** depuis le registre d'opérations :

```bash
npm run gen:docs     # régénère
npm run check:docs   # échoue si le fichier committé a divergé
```

## Utiliser le CLI directement

Le skill n'est qu'une couche de confort ; le CLI se pilote à la main :

```bash
E="node /Users/kelvyn/Etch/packages/cli/dist/etch.js"

$E ops --app keynote                                  # les opérations disponibles
$E run etch_list_documents --json '{"app":"keynote"}'
$E run keynote_outline --json '{"docRef":"keynote://<id>","limit":20}'
```

stdout est toujours `{ ok, op, durationMs, result }`. En cas d'échec, code de sortie
non nul et stderr en JSON : `{ ok: false, error, message, hint }`.

**Le code de sortie 3 signifie « transitoire »** (app occupée, ou bloquée par une boîte
de dialogue) : réessayer peut marcher. Tout autre code non nul veut dire qu'un nouvel
essai identique échouera pareil.

## Les trois skills

Un skill par app, et c'est délibéré : `/numbers_mac` ne charge jamais la documentation
de Keynote.

| Commande | Pour | Exemple |
|---|---|---|
| `/keynote_mac` | présentations `.key` | `/keynote_mac renomme le titre de la diapo qui parle de marge` |
| `/pages_mac` | documents `.pages` | `/pages_mac remplis les paramètres fictifs du rapport avec le titre « Bilan Q4 »` |
| `/numbers_mac` | classeurs `.numbers` | `/numbers_mac ajoute une colonne Total en D avec la somme de B et C` |

Chaque `SKILL.md` fait moins de 110 lignes : quand l'utiliser, le cycle localiser →
modifier, et les pièges propres à l'app. Le détail complet des opérations vit dans un
`reference.md` séparé, que le modèle ne lit que s'il en a besoin. C'est la contrainte de
coût en tokens, appliquée à la structure et pas seulement à la mise en page.

Les `reference.md` sont **générés** depuis le registre par `npm run gen:docs`, et
`npm run check:docs` échoue si un fichier committé a divergé. Chacun ne contient que les
opérations de son app, plus les opérations documents partagées.

## Dépannage

**`/keynote_mac` n'existe pas.** Tu n'es pas dans `/Users/kelvyn/Etch` ni dans un de ses
sous-répertoires. Un skill projet n'est visible que depuis son arborescence.

**Claude demande une permission Bash à chaque appel.** La confiance du dossier n'a pas
été accordée, ou `${CLAUDE_PROJECT_DIR}` ne résout pas vers `/Users/kelvyn/Etch`.

**« Automation script not found ».** `npm run build` n'a pas tourné, ou pas depuis le
dernier changement de script : les fichiers `.jxa.js` et `.applescript` sont copiés à
côté du bundle au moment du build.
