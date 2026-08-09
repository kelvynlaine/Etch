# Déploiement Vercel

Le projet Vercel `etch` ne contient que ces deux fichiers. Il **clone le dépôt
public et rejoue le build** plutôt que d'héberger une copie du HTML — même
raison que partout ailleurs ici : la page liste les opérations du registre, et
un instantané collé aurait divergé du code.

Réglages du projet :

| | |
|---|---|
| Framework | aucun |
| Install Command | par défaut |
| Build Command | `node build.mjs` |
| Output Directory | `public` |

**Ce déploiement ne se met pas à jour tout seul.** Il n'y a pas d'intégration
Git : il construit depuis `main` au moment où on le déclenche. Pour le
rafraîchir, relance un déploiement.

Le connecter à GitHub pour un redéploiement automatique à chaque push suppose
d'autoriser Vercel à accéder au compte GitHub — une autorisation à donner
soi-même depuis le tableau de bord Vercel.

GitHub Pages, lui, se reconstruit à chaque push : voir
[../../.github/workflows/pages.yml](../../.github/workflows/pages.yml).
