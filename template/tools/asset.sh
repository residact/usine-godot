#!/usr/bin/env bash
# Modèle 3D : script sculta → .glb optimisé (gltfpack) dans game/assets/models/, + aperçu PNG à regarder.
# Usage : tools/asset.sh game/assets/src/vaisseau.sculta [nom]
# Produit : game/assets/models/<nom>.glb et .cache/assets/<nom>.png (vue 4 angles). Langage : sculta spec
# Repère : sculta est Z-haut ; l'export glTF donne (x, z, -y) : le nez +Y sculta devient -Z Godot (l'avant).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
src="${1:?usage : tools/asset.sh fichier.sculta [nom]}"
name="${2:-$(basename "$src" .sculta)}"
# sculta : celui de l'usine (USINE_SCULTA, posé par l'usine pour ses agents), sinon celui du PATH.
SCULTA="${USINE_SCULTA:-}"
[ -x "$SCULTA" ] || SCULTA="$ROOT/factory/node_modules/.bin/sculta"
[ -x "$SCULTA" ] || SCULTA="$(command -v sculta || true)"
[ -x "$SCULTA" ] || { echo "✘ sculta introuvable (USINE_SCULTA ou PATH)" >&2; exit 2; }
GLTFPACK="$ROOT/.bin/gltfpack"
[ -x "$GLTFPACK" ] || GLTFPACK="$(command -v gltfpack || true)"
[ -x "$GLTFPACK" ] || { echo "✘ gltfpack introuvable (.bin ou PATH)" >&2; exit 2; }
mkdir -p "$ROOT/.cache/assets" "$ROOT/game/assets/models"
raw="$ROOT/.cache/assets/$name.raw.glb"
"$SCULTA" eval --scene --critique --out "$raw" --render "$ROOT/.cache/assets/$name.png" --view quad --size 768 "$src"
"$GLTFPACK" -i "$raw" -o "$ROOT/game/assets/models/$name.glb" -noq -kn >/dev/null
echo "✔ game/assets/models/$name.glb ($(du -k "$ROOT/game/assets/models/$name.glb" | cut -f1) Ko) — aperçu : .cache/assets/$name.png"
