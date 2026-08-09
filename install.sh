#!/usr/bin/env bash
#
# Etch — amorçage.
#
#   curl -fsSL https://raw.githubusercontent.com/<toi>/etch/main/install.sh | bash
#   ./install.sh          (depuis un clone existant)
#
# Ce script fait le strict minimum pour que `etch setup` puisse prendre la
# suite : cloner si nécessaire, installer les dépendances, compiler. Tout le
# reste — permissions macOS, connexion au compte, Claude Code, Claude Desktop,
# Codex, la commande `etch` — est le travail de `etch setup`, qui est
# idempotent et réversible.

set -euo pipefail

REPO_URL="${ETCH_REPO_URL:-}"
TARGET="${ETCH_ROOT:-$HOME/Etch}"

red()   { printf '\033[31m%s\033[0m\n' "$*" >&2; }
dim()   { printf '\033[2m%s\033[0m\n' "$*" >&2; }
step()  { printf '\033[1m› %s\033[0m\n' "$*" >&2; }

[ "$(uname -s)" = "Darwin" ] || { red "Etch pilote iWork par Apple Events : macOS uniquement."; exit 1; }

command -v node >/dev/null 2>&1 || {
  red "Node introuvable."
  dim "Installe Node 20 ou plus récent : https://nodejs.org (LTS), ou \`brew install node\`."
  exit 1
}
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge 20 ] || {
  red "Node $NODE_MAJOR est trop ancien — il faut au moins Node 20."
  dim "https://nodejs.org (LTS), ou \`brew install node\`."
  exit 1
}

# Etch pilote très bien une seule app ; c'est l'absence des trois qui est bloquante.
# Vérifié ici, avant `npm install`, pour ne pas faire télécharger 40 Mo à quelqu'un pour
# qui rien ne pourra fonctionner. `etch setup` le revérifie de son côté.
IWORK=0
for APP in Pages Numbers Keynote; do
  [ -d "/Applications/$APP.app" ] && IWORK=$((IWORK + 1))
done
[ "$IWORK" -gt 0 ] || {
  red "Ni Pages, ni Numbers, ni Keynote dans /Applications."
  dim "Elles sont gratuites sur le Mac App Store. Etch fonctionne avec une seule des trois."
  exit 1
}

# Exécuté depuis un clone ? Alors on travaille sur place.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -f "$SCRIPT_DIR/package.json" ] && grep -q '"name": "etch"' "$SCRIPT_DIR/package.json"; then
  TARGET="$SCRIPT_DIR"
elif [ ! -d "$TARGET/.git" ]; then
  [ -n "$REPO_URL" ] || {
    red "Aucun clone d'Etch trouvé dans $TARGET."
    dim ""
    dim "Deux façons de continuer :"
    dim "  1. Clone d'abord, puis lance le script de l'intérieur :"
    dim "       git clone <url-du-dépôt> ~/Etch && cd ~/Etch && ./install.sh"
    dim "  2. Ou donne l'URL au script :"
    dim "       ETCH_REPO_URL=<url-du-dépôt> bash install.sh"
    dim ""
    dim "ETCH_ROOT change la destination (défaut : ~/Etch)."
    exit 1
  }
  step "Clonage dans $TARGET"
  git clone --depth 1 "$REPO_URL" "$TARGET"
fi

cd "$TARGET"

step "Dépendances"
npm install --silent

step "Compilation"
npm run --silent build

step "Configuration"
# `etch setup` hérite du terminal : la redirection de connexion au compte et les
# dialogues d'autorisation macOS ont besoin d'un vrai TTY.
exec node "$TARGET/packages/cli/dist/etch.js" setup "$@"
