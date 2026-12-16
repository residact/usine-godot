#!/usr/bin/env bash
# Modèle 3D : script sculta → .glb optimisé (gltfpack) dans game/assets/models/, + aperçu PNG à regarder.
# Usage : tools/asset.sh game/assets/src/vaisseau.sculta [nom]
# Produit : game/assets/models/<nom>.glb et .cache/assets/<nom>.png (vue 4 angles). Langage : factory/node_modules/.bin/sculta spec
# Repère : sculta est Z-haut ; l'export glTF donne (x, z, -y) : le nez +Y sculta devient -Z Godot (l'avant).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
src="${1:?usage : tools/asset.sh fichier.sculta [nom]}"
name="${2:-$(basename "$src" .sculta)}"
SCULTA="$ROOT/factory/node_modules/.bin/sculta"
[ -x "$SCULTA" ] || SCULTA="$(cd "$ROOT" && git rev-parse --path-format=absolute --git-common-dir 2>/dev/null | xargs dirname)/factory/node_modules/.bin/sculta"
mkdir -p "$ROOT/.cache/assets" "$ROOT/game/assets/models"
raw="$ROOT/.cache/assets/$name.raw.glb"
"$SCULTA" eval --scene --critique --out "$raw" --render "$ROOT/.cache/assets/$name.png" --view quad --size 768 "$src"
"$ROOT/.bin/gltfpack" -i "$raw" -o "$ROOT/game/assets/models/$name.glb" -noq -kn >/dev/null
echo "✔ game/assets/models/$name.glb ($(du -k "$ROOT/game/assets/models/$name.glb" | cut -f1) Ko) — aperçu : .cache/assets/$name.png"
