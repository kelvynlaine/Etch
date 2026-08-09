# Installation

Objectif : une commande, et les trois surfaces répondent.

## Prérequis

| Il te faut | Vérifier | Sinon |
|---|---|---|
| **macOS** | `sw_vers -productVersion` | Etch pilote iWork par Apple Events : macOS uniquement, pas de version Windows ni Linux possible |
| **Pages, Numbers ou Keynote** | `ls /Applications \| grep -E 'Pages\|Numbers\|Keynote'` | gratuites sur le Mac App Store ; Etch fonctionne avec une seule des trois |
| **Node 20 ou plus** | `node --version` | [nodejs.org](https://nodejs.org) (LTS), ou `brew install node` |
| **git** | `git --version` | `xcode-select --install` |
| **Un agent à brancher** | `claude --version` | `npm install -g @anthropic-ai/claude-code` — voir plus bas pour Claude Desktop et Codex |

Aucune clé Anthropic, aucun compte payant, aucun service tiers : Etch parle à des
applications locales par Apple Events, rien ne sort de la machine.

## Les deux commandes

```bash
git clone <url-du-dépôt> ~/Etch
cd ~/Etch && ./install.sh
```

> **Ce dépôt n'a pas encore de remote public.** Si tu lis ceci sur une machine où le
> dossier est déjà là (copié, cloné depuis un fork, transféré), saute le `git clone` et
> lance `./install.sh` depuis l'intérieur. Le script détecte qu'il tourne dans un clone
> et travaille sur place.

Le dossier peut être n'importe où : `~/Etch`, `~/Code/etch`, un disque externe. Tous les
chemins écrits dans les configurations sont dérivés à l'exécution du binaire lui-même,
jamais devinés. `etch status` te rappelle où il est.

`install.sh` fait le strict minimum — `npm install`, `npm run build` — puis passe la main
à `etch setup`, qui fait le reste. Si tu as déjà compilé, va directement à `etch setup`.

Dans cette documentation, `~/Etch` désigne **ton** clone. Remplace-le si tu l'as mis
ailleurs.

---

## Ce que fait `etch setup`, étape par étape

Onze étapes, exécutées dans cet ordre. Chacune est indépendante et idempotente : une
étape qui ne s'applique pas à ta machine est **ignorée**, pas en échec. Tu peux en jouer
une seule avec `--only`, ou toutes sauf une avec `--skip`.

| Étape | Ce qu'elle fait | Ce qu'elle écrit |
|---|---|---|
| `preflight` | macOS, Node ≥ 20, apps iWork présentes | rien |
| `build` | compile si les bundles manquent | `packages/*/dist/` |
| `key` | génère la clé de l'API HTTP locale | `~/.etch/config.json` (0600) |
| `permissions` | déclenche les dialogues d'automatisation macOS | rien (réglages système) |
| `login` | connexion au compte de l'agent | rien (trousseau de l'agent) |
| `plugin` | génère le paquet Claude Code / Codex | `plugin/`, `.claude-plugin/`, `.agents/plugins/` |
| `claude-code` | installe le plugin au niveau utilisateur | config utilisateur de Claude Code |
| `claude-desktop` | construit le `.mcpb` et l'ouvre | `dist/etch-<version>.mcpb` |
| `codex` | skills + serveur MCP | `~/.codex/skills/`, `~/.codex/config.toml` |
| `shell` | la commande `etch` | `~/.zshrc` (bloc délimité) |
| `verify` | relit tout et rend compte | rien |

```bash
etch setup --only claude-code          # rejoue une seule étape
etch setup --skip claude-desktop       # tout sauf celle-là
etch setup --yes --no-login --no-permissions   # non interactif, pour un script
etch setup --json                      # sortie machine, une entrée par étape
```

---

## La connexion au compte

Etch lui-même n'a **pas de compte**. Il parle à Pages, Numbers et Keynote — pas à un
modèle. Ce qui a besoin d'un compte, c'est l'agent qui pilote Etch.

`etch setup` ne manipule donc jamais d'identifiant. Il constate l'état :

```bash
claude auth status     # → {"loggedIn": true, "authMethod": "claude.ai", …}
```

et, si tu n'es pas connecté, il te passe le terminal pour `claude auth login`, qui ouvre
la redirection navigateur et range la session dans le trousseau lui-même. Aucun mot de
passe ne transite par Etch, et aucune clé Anthropic n'est stockée nulle part.

La seule clé qu'Etch possède est celle de **sa propre API HTTP locale**, générée sur ta
machine dans `~/.etch/config.json` en mode `0600`. Voir [api-http.md](api-http.md).

```bash
etch login             # rejoue juste cette étape
```

---

## Les autorisations macOS

Il n'existe aucune API pour accorder une permission d'automatisation, et aucun moyen de
la demander en silence. La seule chose qui fait apparaître le dialogue, c'est un vrai
Apple Event envoyé à l'app cible **par le processus qui a besoin du droit**. C'est
exactement ce que fait l'étape `permissions` : l'événement le plus trivial possible
(`get version`), avec une échéance longue puisque le dialogue bloque jusqu'à ton clic.

```bash
etch permissions
```

**Le piège à connaître** : la permission est accordée par *application appelante*, pas
une fois pour toutes.

| Ce qui pilote Etch | Autorisation demandée à |
|---|---|
| ton terminal (`etch run …`) | Terminal / iTerm |
| Claude Desktop (extension) | Claude |
| Claude Code (skills) | ton terminal, à nouveau, sous son nom |

Chacune est demandée une fois, à son premier appel réel. Si tu as refusé par erreur :

```
Réglages Système › Confidentialité et sécurité › Automatisation
```

Détail des messages d'erreur typiques : [permissions-macos.md](permissions-macos.md).

L'étape lance les apps si elles sont fermées — c'est le prix de l'événement. Passe
`--no-permissions` si tu préfères que les dialogues arrivent à la première opération
réelle.

---

## Les trois surfaces

### Claude Code

Par défaut, `etch setup` installe un **plugin** — skills et serveur MCP dans le même
paquet, au niveau utilisateur, donc disponible depuis n'importe quel dossier :

```bash
claude plugin marketplace add <dépôt>
claude plugin install etch@etch --scope user
```

Tape ensuite `/etch` dans Claude Code : les trois commandes apparaissent.

| Commande | Pour |
|---|---|
| `/etch_pages` | documents `.pages` |
| `/etch_numbers` | classeurs `.numbers` |
| `/etch_keynote` | présentations `.key` |

Si l'installation du plugin échoue, `etch setup` **bascule automatiquement en mode
manuel** : les skills sont copiés dans `~/.claude/skills/` et le serveur MCP est
enregistré séparément par `claude mcp add`. Tu peux forcer ce mode :

```bash
etch setup --only claude-code --mode manual
```

Les deux modes ne sont jamais combinés : deux enregistrements du même serveur, ce sont
tous les outils en double.

> **Le détail qui compte.** Les skills sont écrits avec `${CLAUDE_PROJECT_DIR}`, ce qui
> est correct tant qu'ils vivent dans `<dépôt>/.claude/skills/`. Copiés dans
> `~/.claude/skills/`, cette variable désigne *ton* projet et plus Etch : chaque
> `etch run` viserait un fichier absent, et la règle `allowed-tools` ne correspondrait
> plus à la commande réellement lancée — donc une demande de permission à chaque appel.
> L'installeur ne copie pas les skills, il les **rend** avec le chemin figé.

### Claude Desktop

`etch setup` construit `dist/etch-<version>.mcpb` et l'ouvre : Claude Desktop affiche sa
propre fenêtre d'installation. Valide, puis redémarre l'app.

Etch n'écrit **pas** directement dans `Claude Extensions/` : l'app tient sa propre
comptabilité, et court-circuiter la fenêtre y laisse une entrée fantôme.

Vérification, une fois redémarré :

```bash
tail -f ~/Library/Logs/Claude/mcp-server-Etch*.log
```

Détails et configuration manuelle : [claude-desktop.md](claude-desktop.md).

### Codex

Skills dans `~/.codex/skills/`, serveur MCP dans `~/.codex/config.toml`, entre les
marqueurs `# >>> etch >>>` / `# <<< etch <<<`. Voir [codex.md](codex.md).

---

## La commande `etch`

L'étape `shell` ajoute une **fonction**, pas un alias :

```sh
# >>> etch >>>
# Etch — pilote Pages, Numbers et Keynote depuis /Users/…/Etch
etch() { "/usr/local/bin/node" "/Users/…/Etch/packages/cli/dist/etch.js" "$@"; }
# <<< etch <<<
```

Un alias ne s'étend qu'en **début** de commande. Il marcherait pour `etch doctor` et
casserait dans `T=$(etch run …)` — c'est-à-dire dans la moitié des exemples de cette
documentation, et dans n'importe quel script. La fonction n'a pas cette limite.

Les chemins sont absolus, `node` compris : le processus lancé par Claude Desktop ou par
Codex n'hérite pas du `PATH` d'un shell interactif.

Recharge une fois dans l'onglet courant :

```bash
source ~/.zshrc
```

---

## Réversibilité

Tout fichier qu'Etch ne possède pas reçoit un bloc délimité par
`# >>> etch >>>` / `# <<< etch <<<`, et une sauvegarde `.bak-etch` avant la première
modification. C'est ce qui rend la désinstallation exacte : le bloc est retiré, le reste
du fichier est intact octet pour octet.

```bash
etch uninstall           # skills, plugin, MCP, blocs shell et Codex, plugin/
etch uninstall --purge   # + ~/.etch (clé API, verrous, journaux)
```

Deux choses ne sont **pas** retirées automatiquement, délibérément :

- **l'extension Claude Desktop** — à retirer depuis Réglages › Extensions dans l'app,
  pour la même raison qu'on ne l'installe pas à la main ;
- **le dépôt lui-même**.

---

## Diagnostic

```bash
etch status     # ce qui est installé, où, et ce qui manque
etch doctor     # est-ce que les trois apps répondent, là, maintenant
```

Les deux sont séparés exprès : `status` répond « Etch est-il branché à mes agents »,
`doctor` répond « puis-je piloter les apps en ce moment ». Ils échouent pour des raisons
sans rapport, et les mélanger rendrait les deux illisibles.

| Symptôme | Cause | Remède |
|---|---|---|
| `/etch_pages` n'existe pas | session Claude Code démarrée avant l'installation | redémarre la session |
| `etch: command not found` | l'onglet est plus vieux que l'installation | `source ~/.zshrc` |
| `etch setup` : « Dépendances absentes » | pas de `node_modules` | `npm install` puis relance |
| Tout est en `TCC_DENIED` | autorisation refusée pour l'app appelante | `etch permissions` |
| Une app ne répond pas | boîte de dialogue modale ouverte | ferme-la ; `etch doctor` la nomme |
| Outils en double dans Claude Code | plugin **et** `claude mcp add` | `claude mcp remove etch --scope user` |
