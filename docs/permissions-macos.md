# Permissions macOS

Etch pilote Pages, Numbers et Keynote par Apple Events. macOS protège ça derrière TCC,
et les messages d'erreur ne disent pas toujours clairement ce qui manque.

## Ce qu'il faut réellement

**Une seule chose : l'automatisation.** Réglages Système → **Confidentialité et sécurité**
→ **Automatisation**. Le programme qui lance Etch (Terminal, iTerm, Claude Desktop,
Claude Code…) doit avoir Keynote / Pages / Numbers cochés dessous.

**Pas besoin d'Accessibilité.** Etch n'envoie aucun clic ni frappe clavier — uniquement
des Apple Events. Si un guide te demande d'activer l'Accessibilité pour ce genre d'outil,
ce n'est pas nécessaire ici.

Tu peux aussi avoir besoin de **Accès complet au disque** pour l'app qui lance Etch, mais
seulement si tes documents vivent dans un dossier protégé (Bureau, Documents,
Téléchargements, ou un volume externe) et que Node n'arrive pas à les lire. Le symptôme
est un `FS_ERROR` sur un fichier qui existe pourtant.

## La demande d'autorisation

Au tout premier appel, macOS affiche :

> **« Terminal » souhaite contrôler « Keynote ».** Autoriser le contrôle de cette
> application peut donner accès à des documents et des données.

Réponds **OK**. La réponse est mémorisée par couple (programme appelant, app cible) : tu
la verras donc une fois par app, et de nouveau si tu lances Etch depuis un autre terminal
ou depuis Claude Desktop.

Pour provoquer les trois dialogues d'un coup plutôt que de les découvrir au fil de l'eau :

```bash
etch permissions
```

Il envoie à chaque app l'événement le plus trivial possible (`get version`) — c'est la
seule façon de faire apparaître le dialogue, il n'existe aucune API pour demander un
droit TCC. L'app est lancée si elle était fermée : c'est le prix de l'événement.

**La boîte de dialogue ne s'affiche que si une session graphique est ouverte.** Depuis
`ssh` ou un LaunchDaemon sans interface, l'appel échoue en `-1743` sans rien demander.
Fais le premier appel devant l'écran.

## Diagnostic

```bash
node /Users/kelvyn/Etch/packages/cli/dist/etch.js doctor
```

Rend l'état des trois apps en moins de deux secondes, même si l'une est gelée.

## Messages d'erreur typiques

### `TCC_DENIED` — code `-1743`

> `Not authorized to send Apple events to Keynote.`
> (en français : `L'accès pour envoyer des Apple events n'est pas autorisé.`)

L'autorisation d'automatisation n'a pas été accordée, ou a été refusée une fois.
Réglages Système → Confidentialité et sécurité → Automatisation → coche l'app cible
sous le programme appelant.

Si l'entrée n'apparaît nulle part, c'est que la demande n'a jamais été faite. Réinitialise
et relance pour la reprovoquer :

```bash
tccutil reset AppleEvents
```

Ça remet à zéro **toutes** les autorisations d'automatisation de la machine, pas
seulement celles d'Etch. Chaque app qui en dépend redemandera.

### `TCC_DENIED` — code `-10004`

> `A privilege violation occurred.`

Deux causes bien distinctes :

1. Même problème d'autorisation que `-1743`, signalé différemment.
2. **Keynote est en mode présentation.** La plupart des modifications sont refusées
   pendant un diaporama. Sors du diaporama (Échap) et réessaie.

### `APP_UNRESPONSIVE` — l'appel est tué après le deadline

> `Keynote is running but not answering Apple Events. An open/save panel is showing.`

Ce n'est pas une histoire de permission. Une **boîte de dialogue modale** est ouverte
dans l'app — panneau d'ouverture/enregistrement, demande de mot de passe, alerte de
récupération de document — et elle gèle **tous** les Apple Events indéfiniment. Aucun
timeout Apple Event n'en sort ; Etch tue le processus `osascript` et te le dit.

Passe à l'app, ferme la boîte, réessaie. `doctor` interroge `lsappinfo` pour nommer la
cause quand il y arrive.

### `APP_NOT_RUNNING` — code `-600`

L'app n'est pas lancée. `etch_open_document` et `etch_new_document` la lancent
d'eux-mêmes ; les autres opérations attendent qu'elle tourne déjà.

### `FS_ERROR` — codes `-54` ou `-43`

Les trois apps iWork sont **sandboxées**. Elles peuvent se voir refuser l'écriture vers
un chemin que l'utilisateur ne leur a jamais désigné. Ce que fait Etch pour l'éviter :
il crée le dossier parent côté Node (qui n'est pas sandboxé) et exige un chemin absolu.
Ce qui marche le mieux malgré tout : `~/Documents`, `~/Downloads`, ou le dossier du
document source.

`-43` sur un fichier que tu vois dans le Finder signifie souvent qu'il est dans iCloud
Drive **sans être téléchargé** — il n'existe localement que comme repère
`.nom.icloud`. Etch détecte ce cas et le dit explicitement. Ouvre le fichier une fois
dans le Finder pour le rapatrier.

## Ce qu'Etch n'a jamais besoin de faire

- Pas de clic ni de frappe simulés (donc pas d'Accessibilité).
- Pas d'accès réseau : l'API HTTP n'écoute que sur `127.0.0.1`, et rien ne sort de la
  machine.
- Pas d'accès à ta clé Anthropic, ni à aucun service tiers.
- Pas d'accès à des documents que tu ne lui as pas désignés : toute opération part d'une
  référence rendue par une opération de localisation, ou d'un chemin absolu que tu as
  fourni.

## Où vivent les données d'Etch

| Chemin | Contenu | Permissions |
|---|---|---|
| `~/.etch/config.json` | Clé API, port par défaut | `0600` |
| `~/.etch/locks/` | Verrous inter-processus, un par app | `0600` |
| `~/.etch/logs/etch-AAAA-MM-JJ.ndjson` | Journal d'audit, avec la valeur écrasée à chaque mutation | `0600` |
| `~/.etch/touched.json` | Documents déjà édités, pour ne pas répéter l'avertissement « modifications non enregistrées » | `0600` |

Tout est hors du dépôt. Aucune clé n'apparaît jamais dans le code.
