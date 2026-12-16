#!/usr/bin/env bash
# Lance le jeu (fenêtre, vrai GPU) : réimporte d'abord, pour que les classes ajoutées par les derniers tickets soient connues.
# Usage : tools/jouer.sh [scène res://…]   — pour l'humain ; les agents utilisent godot_screenshot / scénarios.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
echo "Import du projet…"
timeout 600 .bin/godot --headless --path game --import >/dev/null 2>&1 || echo "⚠ import en échec : le jeu risque de ne pas démarrer (tools/check.sh pour le détail)"
exec .bin/godot --path game "$@"
