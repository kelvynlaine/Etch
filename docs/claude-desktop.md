# Etch dans Claude Desktop

Objectif : être connecté et avoir une première commande qui marche en 5 minutes.

Prérequis et installation générale : [installation.md](installation.md).

Deux chemins. **L'extension `.mcpb` est le chemin normal** : double-clic, aucun chemin à
écrire à la main. La configuration manuelle reste documentée plus bas, parce qu'elle est
plus pratique quand on développe Etch (elle pointe sur le build en place, donc un
`npm run build` suffit à recharger).

## A. L'extension (recommandé)

```bash
etch setup --only claude-desktop
```

L'étape construit `dist/etch-<version>.mcpb` et l'ouvre : Claude Desktop affiche sa
fenêtre d'installation directement. À la main, c'est la même chose en deux commandes :

```bash
cd ~/Etch && npm install && npm run pack:mcpb
open dist/
```

Double-clique `etch-0.1.0.mcpb`. Claude Desktop ouvre sa fenêtre d'installation avec le
nom, la description, la liste des 34 outils et un réglage :

**Apps to expose** — la liste des apps exposées, `keynote,pages,numbers` par défaut.
N'en mettre qu'une réduit le nombre d'outils (Keynote seul : 16, Pages seul : 18,
Numbers seul : 14) et rend le choix d'outil du modèle plus net si tu n'en utilises
qu'une. Ça se change après coup dans **Réglages → Extensions**, sans réinstaller.

Clique **Installer**. C'est tout : le serveur est un bundle d'un seul fichier, il n'y a
ni `node_modules` à installer ni chemin à corriger.

**Ce que le `.mcpb` contient exactement** — `manifest.json`, l'icône, le serveur MCP
bundlé (`server/server.mjs`) et les scripts d'automatisation qu'il envoie à `osascript`.
Rien d'autre : ~276 ko. Pour l'inspecter avant d'installer, c'est un zip :

```bash
unzip -l dist/etch-0.1.0.mcpb
```

**Après une modification du code**, relance `npm run pack:mcpb` et réinstalle
l'extension. C'est le seul inconvénient face à la configuration manuelle : le `.mcpb`
est une copie, pas un lien vers ton dépôt.

## B. Configuration manuelle (développement)

Menu **Claude** → **Réglages…** → onglet **Développeur** → **Modifier la config**.
Le fichier est `~/Library/Application Support/Claude/claude_desktop_config.json`.

```json
{
  "mcpServers": {
    "etch": {
      "command": "node",
      "args": ["/Users/<toi>/Etch/packages/mcp/dist/server.js"]
    }
  }
}
```

**Les chemins doivent être absolus, et `~` ne s'y étend pas.** C'est la cause n°1 d'un
serveur qui ne démarre pas — Claude Desktop ne lance pas le processus depuis ton
répertoire de travail, et ne passe pas par un shell. Cette commande imprime la ligne
exacte pour ta machine :

```bash
etch status --json | grep '"root"'
```

Pour restreindre les apps, comme le fait le réglage de l'extension :

```json
{
  "mcpServers": {
    "etch": {
      "command": "node",
      "args": ["/Users/<toi>/Etch/packages/mcp/dist/server.js"],
      "env": { "ETCH_APPS": "keynote" }
    }
  }
}
```

**Quitte complètement Claude Desktop** (⌘Q, pas juste fermer la fenêtre) et relance-le.

Pas de clé API dans les deux cas : le serveur MCP parle en stdio à Claude Desktop, il n'y
a rien à authentifier. La clé ne sert qu'à l'API HTTP.

## Vérifier

Dans une nouvelle conversation :

> Quels thèmes Keynote sont installés sur ma machine ?

Claude doit appeler `etch_list_themes` et répondre avec des noms **localisés** — sur une
machine en français : `Blanc basique`, `Noir basique`, `Couleur dynamique`…

Vérification visuelle : les outils Etch apparaissent dans le menu « Rechercher et
outils » sous **etch**. Il doit y en avoir 34 (ou moins si tu as restreint les apps).

## Premier vrai test

> Crée une présentation Keynote avec le thème Blanc basique, ajoute une diapo
> « Résultats Q4 » avec trois puces, puis exporte-la en PDF sur mon bureau.

Claude enchaînera `etch_new_document` → `keynote_add_slide` → `etch_export_document`.
macOS demandera au premier appel l'autorisation de contrôler Keynote. La demande est
faite au nom de l'app qui lance le serveur — Claude Desktop ici, Terminal si tu passes
par le CLI — donc accorder l'accès dans un contexte ne le donne pas dans l'autre.
Accepte. Si tu refuses par erreur, voir [permissions-macos.md](permissions-macos.md).

Puis un test qui montre le vrai principe, la modification ciblée :

> Dans ce deck, trouve la diapo qui parle de marge et renomme son titre en
> « Marge brute 2025 ». Ne touche à rien d'autre.

## Dépannage

**Le serveur n'apparaît pas.** Regarde les logs — c'est là que va tout ce que le serveur
écrit, puisque stdout est réservé au protocole :

```bash
tail -f ~/Library/Logs/Claude/mcp-server-etch.log
```

Au démarrage tu dois voir `[etch] registered 34 tools for: keynote, pages, numbers`.

**Test hors de Claude.** Le serveur se pilote en JSON-RPC sur stdin :

```bash
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"t","version":"0"}}}' | node ~/Etch/packages/mcp/dist/server.js
```

Tu dois recevoir une ligne JSON contenant `"name":"etch"`. Si tu as une erreur Node, le
build est cassé ou le chemin est faux.

**L'extension s'installe mais aucun outil n'apparaît.** Regarde le réglage *Apps to
expose*. La casse et les espaces sont tolérés (`Keynote`, ` numbers ` fonctionnent),
mais un nom inconnu fait échouer le démarrage, volontairement — plutôt que de se lancer
en exposant autre chose que ce que tu as demandé. Le log le dit en une ligne :

```
[etch] failed to start: ETCH_APPS contains unknown app(s): keynot
[etch] Valid values are: keynote, pages, numbers
```

**Un outil reste bloqué puis échoue.** Une boîte de dialogue modale est ouverte dans
l'app (panneau d'ouverture/enregistrement, demande de mot de passe, alerte) : elle gèle
tous les Apple Events. Etch le détecte et le dit au lieu d'attendre indéfiniment.
Passe à l'app, ferme la boîte, réessaie. Pour confirmer :

```bash
node ~/Etch/packages/cli/dist/etch.js doctor
```

**Après un `npm run build`,** quitte et relance Claude Desktop : il garde le processus
serveur en vie entre les conversations. Avec l'extension, il faut aussi refaire
`npm run pack:mcpb` et réinstaller.
