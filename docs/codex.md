# Codex

Prérequis et installation générale : [installation.md](installation.md).

Etch expose à Codex exactement les mêmes choses qu'à Claude Code : les trois skills et le
serveur MCP. Ce sont les mêmes fichiers, rendus au même moment, depuis la même source —
il n'y a pas de « version Codex » de la logique métier.

```bash
etch setup --only codex
```

## Ce que ça pose

**Les skills**, dans `~/.codex/skills/` :

```
~/.codex/skills/etch_pages/{SKILL.md,reference.md}
~/.codex/skills/etch_numbers/{SKILL.md,reference.md}
~/.codex/skills/etch_keynote/{SKILL.md,reference.md}
```

**Le serveur MCP**, dans `~/.codex/config.toml`, entre marqueurs :

```toml
# >>> etch >>>
# Serveur MCP Etch — Pages, Numbers, Keynote (généré par `etch setup`)
[mcp_servers.etch]
command = "/chemin/absolu/vers/node"
args = ["/Users/…/Etch/packages/mcp/dist/server.js"]
startup_timeout_sec = 30

[mcp_servers.etch.env]
ETCH_ROOT = "/Users/…/Etch"
# <<< etch <<<
```

Les chemins sont **absolus**, `node` compris. Le processus que Codex lance n'hérite pas du
`PATH` d'un shell interactif : un `command = "node"` marcherait depuis ton terminal et
échouerait au démarrage réel.

Le fichier est sauvegardé en `~/.codex/config.toml.bak-etch` avant la première
modification, et le bloc est retiré proprement par `etch uninstall`.

## Si `codex` n'est pas installé

L'étape s'exécute quand même dès que `~/.codex/` existe, et le signale :

```
! Codex                Configuré, binaire absent.
  ✓ 3 skills → /Users/…/.codex/skills
  ✓ [mcp_servers.etch] → /Users/…/.codex/config.toml
  Le binaire `codex` est absent du PATH : la configuration est prête,
  elle s'appliquera à l'installation.
```

C'est délibéré : la configuration est inerte tant que rien ne la lit, et la poser
maintenant évite d'avoir à repasser plus tard.

Si `~/.codex/` n'existe pas du tout, l'étape est simplement ignorée.

## Connexion au compte

Comme pour Claude Code, Etch ne manipule aucun identifiant. Il constate la présence de
`~/.codex/auth.json`, et sinon te passe le terminal pour :

```bash
codex login
```

qui ouvre la redirection navigateur et range la session lui-même.

## Le plugin

`etch setup --only plugin` génère aussi un manifeste `.codex-plugin/plugin.json` et un
`.agents/plugins/marketplace.json` au format marketplace inter-agents, à côté de leurs
équivalents Claude. Ils décrivent le même paquet `plugin/`.

C'est la voie « propre » quand Codex sait consommer une marketplace locale. La voie
directe ci-dessus — skills + `config.toml` — ne dépend d'aucune de ces mécaniques et est
celle que `etch setup` applique par défaut.

## Vérification

```bash
etch status
```

```
● Codex              3 skills · MCP configuré
```

Puis, dans Codex, demande par exemple *« quels documents Numbers sont ouverts ? »* — la
première opération réelle déclenchera le dialogue d'autorisation macOS **au nom de
Codex**, distinct de celui de ton terminal. Voir
[permissions-macos.md](permissions-macos.md).
