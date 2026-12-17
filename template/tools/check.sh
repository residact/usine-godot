#!/usr/bin/env bash
# Vérification complète du projet : la même pour l'ouvrier (outil run_check) et pour l'usine (contrôle « check »).
# Étapes : import → chargement de tous les scripts (avertissements = erreurs) → tests GUT → gdlint → noms Godot 3.
# Sortie courte : une ligne par étape, et seulement les erreurs utiles. Code 0 si tout passe.
set -uo pipefail
. "$(dirname "$0")/lib.sh"
cd "$ROOT"
FULL=0
[ "${1:-}" = "--full" ] && FULL=1
LOG="$ROOT/.cache/check"; mkdir -p "$LOG"
STAMP="$LOG/import.stamp"
rm -f "$LOG"/*.log
FAIL=0
step() { printf '%s %-28s %s\n' "$1" "$2" "$3"; }
now() { date +%s; }

# 1. Import (ressources, .uid, cache des class_name) — sauté si game/.godot et les ressources/class_name n'ont pas changé.
need_import=$FULL
[ -d "$ROOT/game/.godot" ] || need_import=1
[ -f "$STAMP" ] || need_import=1
if [ "$need_import" -eq 0 ]; then
  if [ "$ROOT/game/project.godot" -nt "$STAMP" ]; then
    need_import=1
  elif [ -n "$(find "$ROOT/game" -path "$ROOT/game/.godot" -prune -o -path "$ROOT/game/addons" -prune -o -newer "$STAMP" \( -name '*.tscn' -o -name '*.tres' -o -name '*.glb' -o -name '*.gltf' -o -name '*.png' -o -name '*.jpg' -o -name '*.ogg' -o -name '*.wav' -o -name '*.import' -o -name '*.gdshader' -o -name '*.efkefc' \) -print -quit 2>/dev/null)" ]; then
    need_import=1
  elif [ -n "$(find "$ROOT/game/src" -name '*.gd' -newer "$STAMP" -exec grep -l '^class_name ' {} + 2>/dev/null | head -n 1)" ]; then
    need_import=1
  fi
fi

if [ "$need_import" -eq 1 ]; then
  t=$(now)
  timeout 300 "$GODOT" --headless --path game --import >"$LOG/import.log" 2>&1
  code=$?
  errs=$(errors_of "$LOG/import.log" 30)
  if [ $code -eq 124 ]; then step "✘" "import" "délai dépassé (300 s)"; FAIL=1
  elif [ -n "$errs" ]; then step "✘" "import" "($(( $(now) - t )) s)"; echo "$errs"; FAIL=1
  else touch "$STAMP"; step "✔" "import" "($(( $(now) - t )) s)"; fi
else
  step "✔" "import" "(en cache)"
fi

# 2. Chargement de chaque script et scène (erreurs d'analyse, avertissements réglés en erreur)
t=$(now)
timeout 180 "$GODOT" --headless --path game -s "$ROOT/tools/godot/check_scripts.gd" >"$LOG/scripts.log" 2>&1
code=$?
summary=$(grep -o 'CHECK-FIN [0-9]* [0-9]*' "$LOG/scripts.log" | tail -1)
# load() peut rendre un script même après une erreur d'analyse : on se fie aussi aux erreurs imprimées.
# Chemins de scène faux (parent disparu, uid inconnu) : Godot ne fait qu'avertir, l'usine refuse.
bad=$(grep -E 'SCRIPT ERROR|^ERROR:|^WARNING:.*(has vanished|[Ii]nvalid UID|invalid uid)' "$LOG/scripts.log" | grep -Ev "$NOISE" | grep -c . || true)
if [ $code -ne 0 ] || [ -z "$summary" ] || [ "$bad" -gt 0 ]; then
  step "✘" "scripts" "$bad erreur(s)"
  grep -E 'SCRIPT ERROR|^ERROR:|^WARNING:.*(has vanished|[Ii]nvalid UID|invalid uid)|^\s+at: (GDScript::reload|.*res://)' "$LOG/scripts.log" | grep -Ev "$NOISE|backtrace|^\s+\[[0-9]+\]" | head -40
  FAIL=1; SCRIPTS_KO=1
else step "✔" "scripts" "$(echo "$summary" | awk '{print $2" fichiers"}') ($(( $(now) - t )) s)"; fi

# 3. Tests GUT (sautés si des scripts ne compilent pas : les erreurs seraient les mêmes)
if [ -z "${SCRIPTS_KO:-}" ]; then
  t=$(now)
  timeout 300 "$GODOT" --headless --path game -s res://addons/gut/gut_cmdln.gd -gconfig=res://.gutconfig.json -gdisable_colors \
    >"$LOG/gut.log" 2>&1
  code=$?
  totals=$(grep -E '^(Tests|Passing Tests|Failing Tests|Risky|Pending)' "$LOG/gut.log" | tr -s ' ' | paste -sd',' -)
  if [ $code -eq 124 ]; then step "✘" "tests GUT" "délai dépassé (300 s) : boucle infinie ou await sans fin ?"; FAIL=1
  elif [ $code -ne 0 ] || grep -q 'Failing Tests' "$LOG/gut.log"; then
    step "✘" "tests GUT" "$totals"
    grep -E '^\[Failed\]|^res://|^\* test_|SCRIPT ERROR|  at line|^\s+\[Failed\]|expected|Got' "$LOG/gut.log" \
      | grep -B1 -A3 -E 'Failed|ERROR' | grep -Ev "$NOISE" | head -60
    FAIL=1
  else step "✔" "tests GUT" "$totals ($(( $(now) - t )) s)"; fi
else step "-" "tests GUT" "sautés (scripts en erreur)"; fi

# 4. gdlint (style et taille : 120 colonnes, 300 lignes par fichier, noms)
if out=$(.venv/bin/gdlint game/src game/tests 2>&1); then step "✔" "gdlint" ""
else step "✘" "gdlint" "$(echo "$out" | tail -1)"; echo "$out" | grep -v '^Failure' | head -30; FAIL=1; fi

# 5. Noms Godot 3 (la mémoire des modèles) dans le code du jeu
G3='\b(Spatial|KinematicBody|RigidBody|StaticBody|MeshInstance|CollisionShape|DirectionalLight|OmniLight|Position3D|SpatialMaterial|PoolVector3Array|PoolIntArray|PoolRealArray|PoolStringArray|PoolByteArray|OpenSimplexNoise)\b|\b(deg2rad|rad2deg|rand_range|stepify|linear_interpolate)\(|\.instance\(\)|\byield\(|(^|[[:space:]])(export|onready) var\b|\.translation\b|get_world\(\)'
if hits=$(grep -rnE "$G3" game/src game/tests --include='*.gd' 2>/dev/null); then
  step "✘" "noms Godot 3" "(utilise godot_api pour l'équivalent Godot 4)"; echo "$hits" | head -20; FAIL=1
else step "✔" "noms Godot 3" ""; fi

echo
if [ $FAIL -eq 0 ]; then echo "CHECK OK"; else echo "CHECK ÉCHEC — journaux complets : .cache/check/*.log"; fi
exit $FAIL
