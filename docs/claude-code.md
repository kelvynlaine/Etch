# Etch dans Claude Code

Objectif : `/etch_keynote` fonctionnel du premier coup, **depuis n'importe quel dossier**.

## 1. Installer

```bash
./install.sh          # ou, si le dépôt est déjà compilé : etch setup
```

L'étape `claude-code` installe un plugin au niveau **utilisateur** : les trois commandes
et le serveur MCP sont disponibles partout, pas seulement dans le dépôt Etch. Détail des
étapes : [installation.md](installation.md).

Redémarre la session Claude Code après l'installation — les skills sont découverts au
démarrage.

## 2. Vérifier

```
/etch_keynote quels thèmes Keynote sont installés ?
```

Attendu : des noms localisés (`Blanc basique`, `Couleur dynamique`, …), obtenus sans
prompt de permission — `allowed-tools` pré-autorise le binaire `etch` pour ce tour.

## 3. Premier vrai test

```
/etch_keynote crée une présentation avec le thème Blanc basique, ajoute une diapo
« Résultats Q4 » avec trois puces, et exporte en PDF sur mon bureau
```

Et une modification ciblée sur un deck déjà ouvert :

```
/etch_keynote trouve la diapo qui parle de marge et renomme son titre en « Marge brute 2025 »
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
règle `allowed-tools`** — c'est ce qui permet au skill de tourner sans prompt tant qu'il
vit dans `<dépôt>/.claude/skills/`.

Installé ailleurs, cette variable devient un piège : lancée depuis *ton* projet, elle
désigne ton projet et plus Etch. L'installeur ne copie donc pas les skills, il les **rend**
avec le chemin figé sur le dépôt d'origine — corps et `allowed-tools` compris. C'est la
seule transformation qu'il applique, et elle est testée
(`packages/cli/test/install.test.ts`).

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

Un skill par app, et c'est délibéré : `/etch_numbers` ne charge jamais la documentation
de Keynote.

| Commande | Pour | Exemple |
|---|---|---|
| `/etch_keynote` | présentations `.key` | `/etch_keynote renomme le titre de la diapo qui parle de marge` |
| `/etch_pages` | documents `.pages` | `/etch_pages remplis les paramètres fictifs du rapport avec le titre « Bilan Q4 »` |
| `/etch_numbers` | classeurs `.numbers` | `/etch_numbers ajoute une colonne Total en D avec la somme de B et C` |

Chaque `SKILL.md` fait moins de 110 lignes : quand l'utiliser, le cycle localiser →
modifier, et les pièges propres à l'app. Le détail complet des opérations vit dans un
`reference.md` séparé, que le modèle ne lit que s'il en a besoin. C'est la contrainte de
coût en tokens, appliquée à la structure et pas seulement à la mise en page.

Les `reference.md` sont **générés** depuis le registre par `npm run gen:docs`, et
`npm run check:docs` échoue si un fichier committé a divergé. Chacun ne contient que les
opérations de son app, plus les opérations documents partagées.

## Dépannage

**`/etch_keynote` n'existe pas.** La session Claude Code a démarré avant l'installation —
les skills sont découverts au lancement. Redémarre-la. Si ça persiste, `etch status` dit
ce qui est réellement posé, et `claude plugin list` doit montrer `etch`.

**Claude demande une permission Bash à chaque appel.** La règle `allowed-tools` ne
correspond pas à la commande lancée. Vérifie que le skill installé ne contient plus
`${CLAUDE_PROJECT_DIR}` :

```bash
grep -r 'CLAUDE_PROJECT_DIR' ~/.claude/skills/etch_* 2>/dev/null   # ne doit rien renvoyer
```

Le cas échéant : `etch setup --only claude-code`.

**Chaque outil apparaît en double.** Le plugin *et* un `claude mcp add` manuel sont
enregistrés. Garde-en un : `claude mcp remove etch --scope user`.

**« Automation script not found ».** `npm run build` n'a pas tourné, ou pas depuis le
dernier changement de script : les fichiers `.jxa.js` et `.applescript` sont copiés à
côté du bundle au moment du build.
