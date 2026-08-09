# API HTTP locale

Pour appeler Etch depuis n8n, un script, une autre app — sans passer par Claude.

Objectif : une requête qui marche en 5 minutes.

## 1. La clé API

Elle est générée à la première exécution de `doctor`, dans `~/.etch/config.json`
(mode `0600`, hors du dépôt donc non committable) :

```bash
cd ~/Etch && npm run build && node packages/cli/dist/etch.js doctor --show-key
```

C'est **ta** clé, propre à Etch — rien à voir avec une clé Anthropic. Rien n'est envoyé
nulle part.

Pour la récupérer dans un script :

```bash
export ETCH_API_KEY=$(node -e "console.log(require(require('os').homedir()+'/.etch/config.json').apiKey)")
```

**La faire tourner :**

```bash
node packages/cli/dist/etch.js doctor --rotate-key --show-key
```

L'ancienne cesse immédiatement d'être valide ; redémarre le serveur et mets à jour tes
clients. `ETCH_API_KEY` dans l'environnement l'emporte toujours sur le fichier, ce qui
permet d'utiliser une clé différente par client sans toucher à la config.

## 2. Démarrer le serveur

```bash
node ~/Etch/packages/cli/dist/etch.js serve --port 7777
```

Il n'écoute que sur `127.0.0.1`. Se lier à une autre interface est refusé, sauf
`ETCH_ALLOW_NON_LOOPBACK=1` — à ne pas faire : Etch a un accès en écriture complet à tes
documents et s'authentifie avec une clé statique unique.

## 3. Vérifier

```bash
curl -s http://127.0.0.1:7777/healthz
# {"ok":true,"version":"0.1.0"}

curl -s http://127.0.0.1:7777/v1/ops -H "Authorization: Bearer $ETCH_API_KEY" | jq length
# 16
```

## Endpoints

| Méthode | Chemin | Rôle |
|---|---|---|
| `GET` | `/healthz` | Vivacité. Pas d'auth, aucune donnée. |
| `GET` | `/v1/ops` | Toutes les opérations, avec leurs JSON Schemas. `?app=keynote` pour filtrer. |
| `GET` | `/v1/ops/:id` | Le descripteur d'une opération. |
| `POST` | `/v1/ops/:id` | Exécute l'opération. Le corps est l'objet d'entrée. |
| `GET` | `/v1/apps` | Les apps activées (`ETCH_APPS`). |
| `GET` | `/v1/openapi.json` | Document OpenAPI 3.1 généré depuis les mêmes schémas Zod. |

Réponse en cas de succès :

```json
{ "ok": true, "op": "keynote_outline", "durationMs": 242, "result": { … } }
```

En cas d'échec :

```json
{ "ok": false, "op": "keynote_outline", "error": "STALE_DOC",
  "message": "No open document with id …", "hint": "…", "aeCode": -1728 }
```

| Statut | Signification |
|---|---|
| `400` | Entrée invalide, référence malformée, opération inconnue |
| `401` | Clé absente ou fausse |
| `403` | Requête refusée (voir « Sécurité ») |
| `404` | Document plus ouvert, ou app non installée |
| `409` | `STALE_REF` — l'élément a bougé et **rien n'a été écrit** ; relocalise |
| `423` | Une autre opération Etch pilote cette app ; réessaie |
| `503` | App absente, gelée, ou permission d'automatisation refusée |
| `504` | Deadline dépassé, processus tué |

## Recette complète

```bash
K="Authorization: Bearer $ETCH_API_KEY"
J="Content-Type: application/json"
B=http://127.0.0.1:7777/v1/ops

# Les thèmes disponibles (noms localisés — ne jamais deviner)
curl -s -X POST $B/etch_list_themes -H "$K" -H "$J" -d '{"app":"keynote"}'

# Créer une présentation
curl -s -X POST $B/etch_new_document -H "$K" -H "$J" \
  -d '{"app":"keynote","theme":"Blanc basique","width":1920,"height":1080}'
# → { "result": { "ref": "keynote://F59A…", … } }

# Ce qui est ouvert
curl -s -X POST $B/etch_list_documents -H "$K" -H "$J" -d '{"app":"keynote"}'

# Ajouter une diapo
curl -s -X POST $B/keynote_add_slide -H "$K" -H "$J" -d '{
  "docRef":"keynote://F59A…","placement":"end","layout":"Titre et puces",
  "title":"Résultats Q4","body":"Chiffre d'\''affaires\nMarge\nClients",
  "notes":"Insister sur la marge"}'

# LOCALISER : la carte du deck, sans son contenu
curl -s -X POST $B/keynote_outline -H "$K" -H "$J" -d '{"docRef":"keynote://F59A…","limit":20}'

# LOCALISER : par recherche
curl -s -X POST $B/keynote_find_slides -H "$K" -H "$J" -d '{"docRef":"keynote://F59A…","query":"marge"}'

# MODIFIER : uniquement la diapo localisée
curl -s -X POST $B/keynote_set_slide_text -H "$K" -H "$J" \
  -d '{"slideRef":"keynote://F59A…/slide/3?v=28433363","title":"Marge brute 2025"}'

# Les objets d'une diapo, puis un objet précis
curl -s -X POST $B/keynote_slide_items -H "$K" -H "$J" -d '{"slideRef":"keynote://F59A…/slide/3?v=28433363"}'
curl -s -X POST $B/keynote_set_item_text -H "$K" -H "$J" \
  -d '{"itemRef":"keynote://F59A…/slide/3/textItem/1?v=1f0c9b44&sv=28433363",
       "text":"Nouveau texte","style":{"fontSize":40,"color":"#c81e1e"}}'

# Enregistrer, puis exporter
curl -s -X POST $B/etch_save_document -H "$K" -H "$J" \
  -d '{"docRef":"keynote://F59A…","path":"~/Documents/q4.key"}'
curl -s -X POST $B/etch_export_document -H "$K" -H "$J" -d '{
  "docRef":"keynote://F59A…","to":"~/Documents/q4.pdf","format":"PDF",
  "options":{"exportStyle":"IndividualSlides","imageQuality":"Better"}}'
```

## Les références, si tu intègres depuis un autre projet

C'est le seul concept à comprendre avant d'écrire du code.

Une référence est une chaîne rendue par une opération *locate* et consommée par une
opération *mutate* : `keynote://<docId>/slide/3?v=28433363`. Le `?v=` est une empreinte
du contenu prise à la localisation. Avant chaque écriture, Etch la revérifie :

- inchangée → il écrit ;
- la diapo a bougé de ±3 positions → il écrit au bon endroit et renvoie
  `refHealed: true` avec le nouvel index. **Fie-toi à l'index renvoyé, pas à celui envoyé.**
- introuvable, ou plusieurs voisines identiques → `409 STALE_REF`, **rien n'est écrit**.
  Relance l'opération *locate*.

Deux conséquences pour un client :

1. **Ne fabrique jamais une référence à la main.** Prends celle que *locate* a rendue.
2. **Les références meurent à la fermeture du document.** Keynote attribue un nouvel
   identifiant à chaque ouverture. Ne les persiste pas entre deux exécutions : relance
   `etch_list_documents` et retrouve le document par son chemin.

## n8n et autres frameworks

`GET /v1/openapi.json` rend un document OpenAPI 3.1 complet, généré depuis les mêmes
schémas Zod que ceux qui valident les requêtes — il ne peut pas diverger.

Dans n8n : nœud **HTTP Request**, méthode POST, URL
`http://127.0.0.1:7777/v1/ops/<operation>`, authentification *Header Auth* avec le nom
`Authorization` et la valeur `Bearer <ta clé>`, corps JSON.

À savoir avant d'automatiser :

- **n8n doit tourner sur cette machine** (ou avoir un tunnel vers son loopback). Etch
  pilote les apps du bureau local ; il n'y a rien à joindre à distance.
- **Une seule opération à la fois par app.** Etch sérialise les Apple Events par app,
  entre processus. Un fan-out parallèle sur Keynote rendra des `423` : enchaîne-les.
- **Enveloppe les mutations dans une relocalisation** si autre chose peut avoir touché
  le document entre-temps.
- **Prévois le cas « app gelée ».** Une boîte de dialogue modale rend `503`, un dépassement
  de deadline `504`. Aucun des deux ne se résout tout seul — ils ont besoin d'un humain.

## Sécurité

Le binding loopback ne protège pas du navigateur : n'importe quelle page web visitée peut
faire un `fetch` vers `127.0.0.1`. Comme Etch écrit dans tes documents, quatre couches :

1. **Clé au porteur.** Exiger un en-tête `Authorization` force le préflight d'une requête
   cross-origin.
2. **Aucun en-tête CORS n'est jamais émis, et `OPTIONS` rend 403.** Ce préflight ne peut
   donc pas réussir. C'est la défense principale.
3. **Toute requête portant un `Origin`, ou `Sec-Fetch-Site: cross-site`, est rejetée.**
   Un client CLI ou agent légitime n'envoie ni l'un ni l'autre.
4. **L'en-tête `Host` doit désigner le loopback** — ça neutralise le DNS rebinding.

La comparaison de clé hache les deux côtés en SHA-256 avant `timingSafeEqual`, qui lève
une exception sur des longueurs différentes : sans ça, une clé de mauvaise longueur
donnerait un `500` doublé d'un oracle de longueur.

Chaque appel est journalisé en ndjson dans `~/.etch/logs/`, avec la valeur écrasée pour
chaque mutation. Les mots de passe et les clés sont expurgés. `ETCH_NO_LOG=1` désactive.

## Lancer au démarrage de session

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>local.etch.serve</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/local/bin/node</string>
    <string>/Users/&lt;toi&gt;/Etch/packages/cli/dist/etch.js</string>
    <string>serve</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardErrorPath</key><string>/Users/&lt;toi&gt;/.etch/logs/serve.log</string>
</dict>
</plist>
```

À déposer dans `~/Library/LaunchAgents/local.etch.serve.plist`, puis
`launchctl load ~/Library/LaunchAgents/local.etch.serve.plist`.

**Les trois chemins doivent être absolus** — `launchd` ne passe pas par un shell, donc
ni `~` ni `$PATH` n'existent. `which node` te donne le premier, `etch status --json |
grep '"root"'` le deuxième. La première requête déclenchera la demande d'autorisation
d'automatisation macOS ; accorde-la depuis une session graphique.
