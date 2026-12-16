#!/usr/bin/env bash
# Captures d'écran de scénarios DebugHook, rendu Vulkan logiciel (lavapipe) dans un Xvfb privé : ne touche pas au bureau.
# Usage : tools/screens.sh [--out DOSSIER] game/scenarios/a.json [b.json…]
# Les PNG vont dans DOSSIER (défaut .cache/shots). Code 0 si chaque scénario se termine sans échec.
set -uo pipefail
. "$(dirname "$0")/lib.sh"
cd "$ROOT"
OUT="$ROOT/.cache/shots"
if [ "${1:-}" = "--out" ]; then OUT="$2"; shift 2; fi
[ $# -ge 1 ] || { echo "usage : tools/screens.sh [--out DOSSIER] scenario.json…"; exit 2; }
[ -n "$OUT" ] || OUT="$ROOT/.cache/shots"
mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"

XVFB="$ROOT/.bin/Xvfb"
[ -x "$XVFB" ] || { echo "Xvfb absent : tools/setup.sh"; exit 3; }
LVP=$(ls /usr/share/vulkan/icd.d/lvp_icd*.json 2>/dev/null | head -1)
[ -n "$LVP" ] || { echo "lavapipe (mesa-vulkan-drivers) absent : impossible de rendre sans GPU dédié"; exit 3; }

# Un écran libre, à nous seuls, nettoyé en sortie.
for n in $(seq 140 260); do [ -e "/tmp/.X$n-lock" ] || [ -e "/tmp/.X11-unix/X$n" ] || { DISP=$n; break; }; done
"$XVFB" ":$DISP" -screen 0 1280x720x24 -nolisten tcp >/dev/null 2>&1 &
XPID=$!
trap 'kill $XPID 2>/dev/null; wait $XPID 2>/dev/null' EXIT
for _ in $(seq 50); do [ -e "/tmp/.X11-unix/X$DISP" ] && break; sleep 0.1; done

FAIL=0
for sc in "$@"; do
  rel="${sc#game/}"; rel="${rel#res://}"
  [ -f "game/$rel" ] || { echo "✘ $sc : scénario introuvable"; FAIL=1; continue; }
  name=$(basename "$rel" .json)
  log="$OUT/$name.log"
  t=$(date +%s)
  DISPLAY=":$DISP" VK_ICD_FILENAMES="$LVP" timeout 240 "$GODOT" --path game --rendering-driver vulkan --resolution 1280x720 \
    -- --scenario="res://$rel" --shots="$OUT" >"$log" 2>&1
  code=$?
  # Plantage du rendu Vulkan logiciel (constaté avec Terrain3D sous lavapipe) : on refait en OpenGL (gl_compatibility).
  if { [ $code -ge 128 ] && [ $code -ne 124 ]; } || grep -q 'Program crashed' "$log"; then
    echo "  (rendu Vulkan planté, nouvel essai en OpenGL gl_compatibility)"
    DISPLAY=":$DISP" timeout 240 "$GODOT" --path game --rendering-method gl_compatibility --rendering-driver opengl3 \
      --resolution 1280x720 -- --scenario="res://$rel" --shots="$OUT" >"$log" 2>&1
    code=$?
  fi
  shots=$(grep -o "$OUT/[^ ]*\.png" "$log" | sort -u | tr '\n' ' ')
  case $code in
    0) echo "✔ $sc ($(( $(date +%s) - t )) s) ${shots:-$(ls "$OUT"/*.png 2>/dev/null | tr '\n' ' ')}";;
    2|124) echo "✘ $sc : délai dépassé"; FAIL=1;;
    *) echo "✘ $sc : échec (code $code)"; grep -E 'DEBUGHOOK|ÉCHEC|FAIL' "$log" | head -10; errors_of "$log" 20; FAIL=1;;
  esac
done
exit $FAIL
