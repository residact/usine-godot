#!/usr/bin/env bash
# Lance l'usine (le hub des jeux) : vérifie l'installation, puis démarre le serveur et la web UI.
# Usage : tools/usine.sh [--port=4800] [--paused] [--projet=<slug>] [--ajouter=<dossier d'un jeu existant>]
# Les jeux sont des dépôts séparés (par défaut ~/DEV/jeux/<slug>), créés depuis l'interface (« Nouveau jeu »).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
[ -x .bin/godot ] && [ -d factory/node_modules ] && [ -f .cache/godot-api/.done ] || { echo "Installation incomplète : lance d'abord tools/setup.sh"; exit 1; }
endpoint=$(grep -E '^\s*endpoint:' template/usine.yaml | head -1 | awk '{print $2}')
if ! curl -fsS -m 5 "$endpoint/models" >/dev/null 2>&1; then
  echo "⚠ Modèle injoignable sur $endpoint — l'usine démarre quand même et attendra qu'il réponde."
fi
cd factory && exec node --import tsx src/main.ts "$@"
