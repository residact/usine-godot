# Fonctions communes aux scripts de tools/ (sourcé). Fonctionne dans le dépôt principal comme dans un worktree.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GODOT="$ROOT/.bin/godot"
[ -x "$GODOT" ] || { echo "Godot absent : lance tools/setup.sh dans le dépôt principal" >&2; exit 3; }
# Données utilisateur Godot propres à ce dossier : les worktrees parallèles ne se marchent pas dessus.
export XDG_DATA_HOME="$ROOT/.cache/xdg/data" XDG_CONFIG_HOME="$ROOT/.cache/xdg/config" XDG_CACHE_HOME="$ROOT/.cache/xdg/cache"
mkdir -p "$XDG_DATA_HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME"

# Bruit connu et sans conséquence, retiré des journaux montrés aux agents.
NOISE='EffekseerSystem::_update_pre_draw|^   at: _disconnect \(core/object/object.cpp|^Godot Engine v|is now available!|^\s*$'

godot() { "$GODOT" --headless --path "$ROOT/game" "$@"; }

# Lignes d'erreur utiles d'un journal Godot (sans le bruit), au plus $2 lignes.
errors_of() {
  grep -E 'SCRIPT ERROR|Parse Error|Compile Error|ERROR:|CHECK-KO|^\s+at: .*res://' "$1" | grep -Ev "$NOISE" | head -n "${2:-40}" || true
}
