#!/usr/bin/env bash
# Installe tout ce que l'usine et le jeu utilisent, sans sudo. Idempotent : relancer ne retélécharge rien.
#
#   .bin/godot                 Godot 4.8 (éditeur, sert aussi en --headless)
#   .bin/xvfb/                 Xvfb extrait du paquet Ubuntu (captures d'écran sans toucher au bureau)
#   .bin/gltfpack              meshoptimizer (optimisation des .glb)
#   .bin/material_maker/       Material Maker (matériaux procéduraux → textures)
#   .bin/effekseer/            éditeur Effekseer (Linux), pour ouvrir/éditer les effets à la main
#   vendor/addons/*            GUT, LimboAI, Voxel Tools, Terrain3D, Effekseer (liés depuis game/addons)
#   vendor/effekseer-samples/  effets d'exemple Effekseer (CC-0)
#   .venv/                     gdtoolkit (gdlint)
#   .cache/godot-api/          référence de classes de Godot 4.8 + extensions (XML), pour l'outil godot_api
#   factory/node_modules       l'usine (pi-durable, godot-mcp)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
source tools/versions.env

DL=.cache/dl
mkdir -p "$DL" .bin vendor/addons .cache
say() { printf '\033[1;36m▸ %s\033[0m\n' "$*" >&2; }
die() { printf '\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

# ---------------------------------------------------------------- prérequis
for cmd in curl unzip tar git python3 node npm; do command -v "$cmd" >/dev/null || die "commande manquante : $cmd"; done
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)' || die "Node 24 ou plus requis (nvm install 24)"

# ---------------------------------------------------------------- téléchargements vérifiés
fetch() { # url → chemin local ; vérifie tools/checksums.txt (créé au premier téléchargement)
  local url="$1" f="$DL/$(basename "$1")"
  [ -s "$f" ] || { say "téléchargement $(basename "$url")"; curl -fL --retry 3 -m 900 -o "$f.part" "$url"; mv "$f.part" "$f"; }
  local sum; sum=$(sha256sum "$f" | cut -d' ' -f1)
  local known; known=$(grep -F " $(basename "$f")" tools/checksums.txt 2>/dev/null | cut -d' ' -f1 || true)
  if [ -z "$known" ]; then echo "$sum $(basename "$f")" >> tools/checksums.txt
  elif [ "$known" != "$sum" ]; then die "empreinte SHA-256 inattendue pour $(basename "$f") (attendu $known)"; fi
  echo "$f"
}

# ---------------------------------------------------------------- Godot
if [ ! -x .bin/godot ] || ! .bin/godot --version 2>/dev/null | grep -q "^${GODOT_VERSION%-stable}"; then
  f=$(fetch "$GODOT_URL"); unzip -oq "$f" -d .cache/godot && mv -f .cache/godot/Godot_v*_linux.x86_64 .bin/godot && chmod +x .bin/godot
fi
say "Godot $(.bin/godot --version 2>/dev/null | head -1)"

# ---------------------------------------------------------------- Xvfb sans root
if command -v Xvfb >/dev/null; then ln -sfn "$(command -v Xvfb)" .bin/Xvfb
elif [ ! -x .bin/xvfb/usr/bin/Xvfb ]; then
  say "Xvfb (extrait du paquet Ubuntu, sans installation système)"
  ( cd "$DL" && apt-get download xvfb >/dev/null 2>&1 ) || die "apt-get download xvfb a échoué"
  rm -rf .bin/xvfb && dpkg -x "$(ls -t $DL/xvfb_*.deb | head -1)" .bin/xvfb
fi
[ -e .bin/Xvfb ] || ln -sfn "$ROOT/.bin/xvfb/usr/bin/Xvfb" .bin/Xvfb

# ---------------------------------------------------------------- outils CLI
if [ ! -x .bin/gltfpack ]; then f=$(fetch "$GLTFPACK_URL"); unzip -oq "$f" -d .bin && chmod +x .bin/gltfpack; fi
if [ ! -x .bin/material_maker/material_maker.x86_64 ]; then
  f=$(fetch "$MATERIAL_MAKER_URL"); rm -rf .bin/material_maker && mkdir -p .bin/material_maker
  tar xzf "$f" -C .bin/material_maker --strip-components=1
fi
if [ ! -d .bin/effekseer ]; then
  f=$(fetch "$EFFEKSEER_EDITOR_URL"); unzip -oq "$f" -d .cache/effekseer && mv .cache/effekseer/Effekseer*Linux .bin/effekseer
fi
if [ ! -d vendor/effekseer-samples ]; then cp -r .bin/effekseer/Sample vendor/effekseer-samples; fi

# ---------------------------------------------------------------- addons Godot
install_addon() { # nom url chemin-dans-l-archive
  local name="$1" url="$2" inner="$3"
  [ -d "vendor/addons/$name" ] && return 0
  local f; f=$(fetch "$url"); local tmp=".cache/x-$name"; rm -rf "$tmp"; mkdir -p "$tmp"
  case "$f" in *.zip) unzip -oq "$f" -d "$tmp" ;; *.tar.gz) tar xzf "$f" -C "$tmp" ;; esac
  local src; src=$(cd "$tmp" && find . -type d -path "*$inner" | head -1)
  [ -n "$src" ] || die "$name : dossier $inner introuvable dans l'archive"
  mv "$tmp/$src" "vendor/addons/$name"; rm -rf "$tmp"
  say "addon $name installé"
}
install_addon gut "$GUT_URL" "addons/gut"
install_addon limboai "$LIMBOAI_URL" "addons/limboai"
install_addon zylann.voxel "$VOXEL_URL" "addons/zylann.voxel"
install_addon terrain_3d "$TERRAIN3D_URL" "addons/terrain_3d"
install_addon effekseer "$EFFEKSEER_GODOT_URL" "addons/effekseer"

# Effekseer en ligne de commande (.efkproj → .efkefc) : il lui faut libOpenGL et libGLU, extraites des paquets Ubuntu
# (sans installation système), et un écran : Xvfb privé. Commande : .bin/effekseer-convert entrée.efkproj sortie.efkefc
if [ -d .bin/effekseer/Tool ] && [ ! -e .bin/effekseer-libs/usr/lib/x86_64-linux-gnu/libOpenGL.so.0 ]; then
  say "bibliothèques OpenGL pour l'outil Effekseer (paquets extraits, sans root)"
  ( cd "$DL" && apt-get download libopengl0 libglu1-mesa >/dev/null 2>&1 ) || die "apt-get download libopengl0 libglu1-mesa a échoué"
  for d in "$DL"/libopengl0_*.deb "$DL"/libglu1-mesa_*.deb; do dpkg-deb -x "$d" .bin/effekseer-libs; done
fi
cat >.bin/effekseer-convert <<'SH'
#!/usr/bin/env bash
# .bin/effekseer-convert entrée.efkproj sortie.efkefc : convertit un projet Effekseer en effet chargeable par Godot.
set -euo pipefail
[ $# -eq 2 ] || { echo "usage : effekseer-convert entrée.efkproj sortie.efkefc"; exit 2; }
BIN="$(cd "$(dirname "$0")" && pwd)"
in="$(realpath "$1")"; out="$(realpath -m "$2")"; mkdir -p "$(dirname "$out")"
for n in $(seq 270 380); do [ -e "/tmp/.X$n-lock" ] || [ -e "/tmp/.X11-unix/X$n" ] || { D=$n; break; }; done
"$BIN/Xvfb" ":$D" -screen 0 640x480x24 -nolisten tcp >/dev/null 2>&1 & X=$!
trap 'kill $X 2>/dev/null; wait $X 2>/dev/null' EXIT
for _ in $(seq 50); do [ -e "/tmp/.X11-unix/X$D" ] && break; sleep 0.1; done
cd "$BIN/effekseer/Tool"
DISPLAY=":$D" LD_LIBRARY_PATH="$BIN/effekseer-libs/usr/lib/x86_64-linux-gnu" timeout 120 ./Effekseer -cui -in "$in" -o "$out" >/dev/null 2>&1 || true
[ -s "$out" ] && echo "OK : $out" || { echo "ÉCHEC de la conversion"; exit 1; }
SH
chmod +x .bin/effekseer-convert

# godot-mcp lance Godot sans --headless : cette enveloppe l'impose (aucune fenêtre ne s'ouvre sur le bureau).
printf '#!/usr/bin/env bash\nexec "$(dirname "$0")/godot" --headless "$@"\n' >.bin/godot-headless && chmod +x .bin/godot-headless

# ---------------------------------------------------------------- gdtoolkit
if [ ! -x .bin/uv ]; then f=$(fetch "$UV_URL"); tar xzf "$f" -C .bin --strip-components=1; fi
if [ ! -x .venv/bin/gdlint ]; then
  say "gdtoolkit $GDTOOLKIT_VERSION (venv uv)"
  rm -rf .venv && .bin/uv venv -q .venv && .bin/uv pip install -q --python .venv/bin/python "gdtoolkit==$GDTOOLKIT_VERSION"
fi
[ -x .venv/bin/gdlint ] || die "gdlint absent après installation"

# ---------------------------------------------------------------- usine
say "dépendances de l'usine"
( cd factory && npm ci --no-audit --no-fund --loglevel=error 2>/dev/null || npm install --no-audit --no-fund --loglevel=error )

# godot-mcp : son script d'opérations n'est pas typé et casse dans un projet où les avertissements sont des erreurs.
# On l'exempte (lui seul) de ces avertissements ; idempotent, refait après chaque npm install.
OPS=factory/node_modules/@coding-solo/godot-mcp/build/scripts/godot_operations.gd
if [ -f "$OPS" ] && ! grep -q '^@warning_ignore_start' "$OPS"; then
  sed -i '2a @warning_ignore_start("untyped_declaration", "unused_variable", "unused_local_constant", "unused_private_class_variable", "shadowed_variable", "shadowed_variable_base_class", "shadowed_global_identifier", "unreachable_code", "unreachable_pattern", "standalone_expression", "standalone_ternary", "incompatible_ternary", "unassigned_variable", "unassigned_variable_op_assign", "unsafe_void_return", "int_as_enum_without_cast", "int_as_enum_without_match", "static_called_on_instance", "inferred_declaration")' "$OPS"
fi

# ---------------------------------------------------------------- référence d'API (moteur + extensions)
# Un petit projet temporaire avec tous les addons sert à charger les GDExtensions pour en extraire la documentation.
API_PROJ="$ROOT/.cache/api-projet"
if [ ! -f .cache/godot-api/.done ]; then
  rm -rf "$API_PROJ" && mkdir -p "$API_PROJ/addons"
  printf 'config_version=5\n\n[application]\nconfig/name="api"\n\n[rendering]\nrenderer/rendering_method="forward_plus"\n' >"$API_PROJ/project.godot"
  for a in vendor/addons/*; do ln -sfn "$ROOT/$a" "$API_PROJ/addons/$(basename "$a")"; done
  say "import du projet d'extraction (première fois : quelques minutes)"
  timeout 900 .bin/godot --headless --path "$API_PROJ" --import >.cache/import.log 2>&1 || { tail -30 .cache/import.log; die "import Godot en échec (.cache/import.log)"; }
  say "référence de classes Godot 4.8 (pour l'outil godot_api)"
  rm -rf .cache/godot-api && mkdir -p .cache/godot-api/engine .cache/godot-api/extensions
  ( cd .cache/godot-api/engine && timeout 300 "$ROOT/.bin/godot" --headless --doctool . >/dev/null 2>&1 || true )
  timeout 300 .bin/godot --headless --path "$API_PROJ" --doctool "$ROOT/.cache/godot-api/extensions" --gdextension-docs >/dev/null 2>&1 || true
  # Le binaire ne contient pas les descriptions : on les prend dans les sources de la même version (mêmes chemins).
  src=$(fetch "$GODOT_SRC_URL")
  tar -xzf "$src" -C .cache/godot-api/engine --strip-components=1 --wildcards '*/doc/classes/*.xml' '*/modules/*/doc_classes/*.xml' \
    || say "attention : descriptions des classes indisponibles (sources Godot)"
  touch .cache/godot-api/.done
fi
say "classes documentées : $(find .cache/godot-api -name '*.xml' | wc -l)"

say "installation terminée. Lance l'usine : tools/usine.sh (web UI http://127.0.0.1:4800), puis « Nouveau jeu »."
