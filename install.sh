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
  red "Node introuvable. Installe Node 20 ou plus récent (https://nodejs.org), puis relance."
  exit 1
}
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge 20 ] || { red "Node $NODE_MAJOR est trop ancien — il faut au moins Node 20."; exit 1; }

# Exécuté depuis un clone ? Alors on travaille sur place.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -f "$SCRIPT_DIR/package.json" ] && grep -q '"name": "etch"' "$SCRIPT_DIR/package.json"; then
  TARGET="$SCRIPT_DIR"
elif [ ! -d "$TARGET/.git" ]; then
  [ -n "$REPO_URL" ] || {
    red "Aucun clone trouvé dans $TARGET et ETCH_REPO_URL n'est pas défini."
    dim "Clone le dépôt puis relance ./install.sh depuis l'intérieur."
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
