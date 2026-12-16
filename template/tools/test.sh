#!/usr/bin/env bash
# Lance les tests GUT : tous, ou un seul fichier (tools/test.sh res://tests/unit/test_x.gd ou game/tests/unit/test_x.gd).
# Importe d'abord le projet (une nouvelle class_name n'est connue qu'après l'import). Code 0 seulement si des tests ont
# tourné, tous verts, sans erreur de script.
set -uo pipefail
. "$(dirname "$0")/lib.sh"
cd "$ROOT"
timeout 300 "$GODOT" --headless --path game --import >"$ROOT/.cache/test-import.log" 2>&1
# Les erreurs d'analyse apparaissent souvent à l'import (la cause réelle) : on les montre en premier.
imp=$(grep -E 'SCRIPT ERROR|Parse Error|Compile Error' -A1 "$ROOT/.cache/test-import.log" | grep -Ev "$NOISE|backtrace|^--$" | head -20)
[ -n "$imp" ] && { echo "Erreurs à l'import :"; echo "$imp"; echo; }
args=(-gconfig=res://.gutconfig.json -gdisable_colors)
if [ $# -ge 1 ] && [ -n "$1" ]; then
  f="$1"; f="${f#game/}"; [[ "$f" == res://* ]] || f="res://$f"
  [ -f "game/${f#res://}" ] || { echo "Fichier de test introuvable : $f"; exit 2; }
  # -gconfig= vide : sinon GUT charge .gutconfig.json et lance aussi tous les dossiers de tests.
  args=(-gconfig= -gtest="$f" -gdisable_colors -gexit)
fi
out=$(timeout 300 "$GODOT" --headless --path game -s res://addons/gut/gut_cmdln.gd "${args[@]}" 2>&1)
code=$?
echo "$out" | grep -Ev "$NOISE|^\[INFO\]|^Godot version|^GUT version|using \[.*\] for temporary output"
[ "$code" -eq 124 ] && { echo "DÉLAI DÉPASSÉ (300 s) : boucle infinie ou await sans fin ?"; exit 124; }
if echo "$out" | grep -qE 'SCRIPT ERROR|Parse Error|\[GUT ERROR\]|Failing Tests'; then
  echo; echo "ÉCHEC : erreurs ci-dessus (un script de test qui ne se charge pas ne compte aucun test)."; exit 1
fi
if ! echo "$out" | grep -qE 'Passing Tests +[1-9]'; then
  echo; echo "ÉCHEC : aucun test n'a tourné (fichier vide, mauvais préfixe test_, ou script non chargé)."; exit 1
fi
exit "$code"
