# Etch

Agent local qui pilote **Pages, Numbers et Keynote** sur macOS, depuis trois surfaces
qui partagent la même logique métier :

| Surface | Pour quoi faire | Démarrage |
|---|---|---|
| **Claude Desktop** | Parler à tes documents depuis l'app Claude | [docs/claude-desktop.md](docs/claude-desktop.md) |
| **Claude Code** | `/etch_keynote`, `/etch_pages`, `/etch_numbers` dans le terminal | [docs/claude-code.md](docs/claude-code.md) |
| **Codex** | Les mêmes skills et le même serveur MCP | [docs/codex.md](docs/codex.md) |
| **API HTTP locale** | n8n, scripts, autres projets | [docs/api-http.md](docs/api-http.md) |

Site : **[kelvynlaine.github.io/Etch](https://kelvynlaine.github.io/Etch/)** — également sur
[Vercel](https://etch-iota.vercel.app). Les deux construisent la page depuis le registre
d'opérations ; aucun HTML n'est committé.

Aucun service tiers, aucune clé Anthropic : tout tourne en local, via les Apple Events.

**34 opérations** : 7 transverses (documents, export), 9 Keynote, 11 Pages, 7 Numbers.
Chaque app a son propre skill et sa propre référence — travailler sur Numbers ne charge
jamais la documentation de Keynote.

## Installation

Prérequis : **macOS**, **Node 20+**, et au moins une des trois apps iWork. Rien d'autre —
pas de compte, pas de clé Anthropic, pas de service tiers.

```bash
git clone <url-du-dépôt> ~/Etch
cd ~/Etch && ./install.sh
```

Si le dossier est déjà sur la machine, saute le clone : `./install.sh` détecte qu'il
tourne dans un clone et travaille sur place. Le dépôt peut vivre où tu veux — tous les
chemins écrits dans les configurations sont dérivés à l'exécution, jamais devinés.

Dépendances, compilation, puis `etch setup`, qui fait tout le reste en une passe :
clé API locale, dialogues d'autorisation macOS, connexion au compte de l'agent
(redirection navigateur), plugin Claude Code, extension Claude Desktop, configuration
Codex, et la commande `etch` dans ton shell.

```
✓ Environnement        macOS, Node et iWork conformes.
✓ Clé API locale       Clé générée.
✓ Permissions macOS    Automatisation accordée pour 3 app(s).
✓ Connexion au compte  Comptes vérifiés.
✓ Claude Code          Plugin installé au niveau utilisateur.
✓ Claude Desktop       Installation proposée.
✓ Commande `etch`      Fonction shell installée.
```

`etch setup` est **idempotent** — le relancer répare une installation partielle — et
**réversible** : chaque fichier qu'il ne possède pas (`~/.zshrc`, `~/.codex/config.toml`)
reçoit un bloc délimité et une sauvegarde `.bak-etch`, et `etch uninstall` les retire
sans toucher un octet autour.

| Commande | Effet |
|---|---|
| `etch setup` | Installe ou répare tout |
| `etch setup --only claude-code` | Une seule étape (`--skip` fait l'inverse) |
| `etch setup --yes --no-login --no-permissions` | Non interactif, pour un script |
| `etch status` | Ce qui est installé, où, et ce qui manque |
| `etch login` | Connexion au compte de l'agent |
| `etch permissions` | Redéclenche les dialogues d'automatisation macOS |
| `etch uninstall [--purge]` | Retire tout ; `--purge` supprime aussi `~/.etch` |

Détails, cas particuliers et installation manuelle : [docs/installation.md](docs/installation.md).

macOS demande l'autorisation de contrôler chaque app **au nom de l'application appelante** :
Terminal pour le CLI, Claude Desktop pour l'extension, Claude Code pour les skills. Les
autorisations sont distinctes et chacune est demandée une fois.
Voir [docs/permissions-macos.md](docs/permissions-macos.md) si ça se passe mal.

## Le principe : localiser, puis modifier

Etch ne relit jamais et ne réécrit jamais un document entier pour un changement local.
Chaque édition se fait en deux temps, et les outils sont séparés en conséquence :

```bash
E="node packages/cli/dist/etch.js"

# 1. LOCALISER — renvoie des références exactes, pas le contenu du deck
$E run keynote_find_slides --json '{"docRef":"keynote://<id>","query":"marge"}'
# → { "ref": "keynote://<id>/slide/3?v=28433363", "index": 3, "snippet": "Marge brute" }

# 2. MODIFIER — n'agit que sur cette référence
$E run keynote_set_slide_text --json '{"slideRef":"keynote://<id>/slide/3?v=28433363","title":"Résultats Q4 2025"}'
```

Le `?v=` est une empreinte du contenu de la diapo, prise au moment de la localisation.
Avant d'écrire, Etch la revérifie :

- **inchangée** → il écrit là ;
- **la diapo a bougé** (quelqu'un en a inséré une au-dessus) → il la retrouve à ±3
  positions, écrit au bon endroit, et renvoie `refHealed: true` avec le nouvel index ;
- **disparue, ou plusieurs voisines identiques** → `STALE_REF`, et **rien n'est écrit**.

Sans ce mécanisme, « localiser puis modifier » serait *plus* dangereux qu'une réécriture
complète : ça écraserait silencieusement le mauvais contenu tout en ayant l'air précis.

## Architecture

```
packages/core     ← toute la logique : registre d'opérations, runners, refs, verrous
packages/mcp      ← serveur MCP stdio          (~90 lignes)
packages/http     ← API HTTP Hono              (~150 lignes)
packages/cli      ← binaire `etch`             (adaptateur, pas un 4ᵉ produit)
packages/cli/src/install/  ← `etch setup` : détection, blocs délimités, cibles
.claude/skills/   ← skills Claude Code, qui appellent le CLI
plugin/           ← paquet Claude Code / Codex, généré depuis .claude/skills
site/src/         ← source de la landing page ; site/index.html est généré
scripts/          ← build, génération des références de skills, packaging .mcpb
```

Le `.mcpb` est **généré** lui aussi : sa liste d'outils sort du même registre que le
serveur, donc le manifeste ne peut pas mentir sur ce que l'extension expose.

Une opération = un objet dans le registre (`id`, schémas Zod d'entrée/sortie, famille
`locate`/`mutate`, effet, script, deadline). Les trois surfaces sont des boucles sur
`registry.list()`. Ajouter une opération la fait apparaître partout, sans toucher aux
adaptateurs. Le `reference.md` des skills est **généré** depuis ce même registre, et
`npm run check:docs` échoue si le fichier committé a divergé.

### Deux runners, et pourquoi

**JXA par défaut** — non pas pour la sécurité en entrée (AppleScript `on run argv` est
tout aussi sûr) mais pour la **sortie** : `JSON.stringify` élimine une classe entière de
bugs d'échappement qu'un sérialiseur JSON écrit à la main en AppleScript produirait dès
qu'un texte contient un guillemet ou un saut de ligne.

**AppleScript** pour l'export, l'insertion positionnelle de diapos, le réordonnancement
et les graphiques — parce que JXA ne sait pas les faire correctement. Le `move` de JXA
**détruit une diapo**, et aucune forme positionnelle (`at beginning of slides`…) ne
fonctionne. C'est mesuré, pas supposé : [docs/applescript-findings.md](docs/applescript-findings.md).

Toutes les données passent en `argv` — jamais interpolées dans le source d'un script.

### Robustesse

- **Deadline par kill de processus**, pas timeout Apple Event. Une boîte de dialogue
  modale gèle les Apple Events indéfiniment ; seul `SIGTERM`/`SIGKILL` en sort.
- **Verrou par app**, in-process *et* fichier (`~/.etch/locks/`), parce que les trois
  surfaces sont trois processus distincts qui peuvent s'entrelacer.
- **Journal ndjson** dans `~/.etch/logs/`, avec la valeur écrasée à chaque mutation.
  iWork enregistre en continu : il n'y a pas de dry-run, et ⌘Z dans l'app reste le
  vrai filet de sécurité.
- **Classification d'erreur par code `(-NNNN)`** uniquement — les messages Apple Events
  sont localisés (`Il est impossible d'obtenir l'objet.` sur cette machine).

## Commandes

```bash
npm run build:site     # landing page → site/index.html (autonome, sans CDN)
npm run build          # bundles esbuild mono-fichier
npm run typecheck
npm test               # tests unitaires (pas d'app requise)
npm run gen:docs       # régénère les reference.md des skills
npm run check:docs     # échoue si un reference.md a divergé du registre
npm run pack:mcpb      # extension Claude Desktop → dist/etch-<version>.mcpb
npm run gen:icon       # redessine assets/icon.png (4 rectangles, pas un binaire opaque)
```

```bash
etch setup [--yes] [--mode plugin|manual] [--only <étapes>] [--skip <étapes>]
etch status [--json]
etch uninstall [--purge]
etch doctor [--json] [--show-key] [--rotate-key] [--unlock]
etch ops [--json] [--markdown] [--app keynote]
etch run <operation> --json '<input>'
etch serve [--port 7777]
```

`etch` est une fonction shell posée par `etch setup` ; avant ça, remplace-la par
`node packages/cli/dist/etch.js`.

### Variables d'environnement

| Variable | Effet |
|---|---|
| `ETCH_API_KEY` | Écrase la clé de `~/.etch/config.json` |
| `ETCH_APPS` | Liste blanche, p. ex. `keynote` — par défaut les trois |
| `ETCH_DEV=1` | Vérifie les schémas de sortie, recharge les scripts à chaud, active `etch eval` |
| `ETCH_DEBUG=1` | Diagnostics verbeux sur stderr |
| `ETCH_NO_LOG=1` | Désactive le journal ndjson |

Aucune clé n'est jamais en dur dans le code. `~/.etch/` est hors du dépôt.

## Ce qu'iWork ne sait pas faire

Utile à savoir avant de promettre quoi que ce soit à un utilisateur — ce sont des limites
du dictionnaire AppleScript d'Apple, pas d'Etch :

- **Pas de gras, d'italique, d'alignement, de styles ni de listes à puces.** Le texte
  n'expose que police, corps et couleur.
- **Les graphiques sont en écriture seule** : impossible de relire ou modifier leurs
  données. `add chart` (Keynote) est le seul chemin de création dans tout iWork.
- **Pas de « enregistrer sous ».** Conversion = `etch_export_document` uniquement.
- **Pas de remplissage ni de contour de forme**, pas d'ordre de plan, pas de groupage.
- **Les mises en page (masters) sont en lecture seule** — impossible d'en créer.
- **Les identifiants de document changent à chaque ouverture** : une référence vaut pour
  la durée de vie du document ouvert, pas au-delà.

Et par app, les limites qui changent ce qu'on peut promettre :

- **Pages ne sait rien créer** — ni zone de texte, ni tableau, ni forme, dans aucun des
  deux langages. Les outils Pages modifient ce qui existe déjà. Seule exception : on peut
  ajouter des paragraphes, en exploitant le fait qu'un saut de ligne scinde le paragraphe
  auquel on l'affecte.
- **Les tableaux de Pages ne sont pas ceux de Numbers** : `cells['A1']` et l'objet `range`
  n'y fonctionnent pas. Etch adresse les cellules par index linéaire et vérifie l'adresse
  obtenue avant d'écrire, plutôt que de faire confiance au calcul.
- **Numbers ne trie que sur une seule colonne** — le paramètre `by` de la commande `sort`
  est typé `column`, pas une liste. Et une fusion ne peut pas traverser une bande d'en-tête.
- **Les formules Numbers s'écrivent en anglais et se relisent traduites** : on envoie
  `=SUM(...)`, on relit `=SOMME(...)`. La propriété `formula` est en lecture seule ; on
  écrit la formule comme texte dans `value`.

## Licence

MIT.
