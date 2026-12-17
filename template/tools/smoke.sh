#!/usr/bin/env bash
# Smoke test gameplay générique : charge la scène principale, simule 60 pas physiques, vérifie les erreurs runtime,
# les nœuds orphelins et le budget frame. Option : --out <fichier.json> pour exporter les métriques.
set -uo pipefail
. "$(dirname "$0")/lib.sh"
cd "$ROOT"

OUT_JSON=""
while [ $# -gt 0 ]; do
  case "$1" in
    --out) OUT_JSON="${2:-}"; shift 2 ;;
    *) echo "Usage : tools/smoke.sh [--out metrics.json]" >&2; exit 2 ;;
  esac
done

LOG="$ROOT/.cache/check"; mkdir -p "$LOG"
SM_LOG="$LOG/smoke.log"
rm -f "$SM_LOG"

timeout 120 "$GODOT" --headless --path game -s "$ROOT/tools/godot/smoke.gd" >"$SM_LOG" 2>&1
code=$?
errs=$(errors_of "$SM_LOG" 30)
json=$(grep '^SMOKE-JSON ' "$SM_LOG" | tail -n 1 | sed 's/^SMOKE-JSON //')
ok=$(grep -c '^SMOKE-OK$' "$SM_LOG" || true)

if [ $code -ne 0 ] || [ -n "$errs" ] || [ "$ok" -eq 0 ] || [ -z "$json" ]; then
  echo "✘ smoke échec (code $code)"
  [ -n "$errs" ] && echo "$errs"
  [ -z "$errs" ] && tail -n 25 "$SM_LOG"
  exit 1
fi

if [ -n "$OUT_JSON" ]; then
  mkdir -p "$(dirname "$OUT_JSON")"
  printf '%s\n' "$json" >"$OUT_JSON"
fi

# Vérifie les seuils éventuels (MAX_PHYSICS_MS, MAX_ORPHANS) sans dépendance externe.
node -e '
const m = JSON.parse(process.argv[1]);
const maxPhys = Number(process.env.MAX_PHYSICS_MS || 0);
const maxOrph = process.env.MAX_ORPHANS !== undefined && process.env.MAX_ORPHANS !== "" ? Number(process.env.MAX_ORPHANS) : -1;
const fail = [];
if (maxPhys > 0 && m.physics_ms_avg > maxPhys) fail.push(`physics_ms_avg ${m.physics_ms_avg} > ${maxPhys}`);
if (maxOrph >= 0 && m.orphans > maxOrph) fail.push(`orphans ${m.orphans} > ${maxOrph}`);
console.log(`✔ smoke (${m.frames} frames · phys ${m.physics_ms_avg} ms avg / ${m.physics_ms_max} ms max · orphelins ${m.orphans} · RAM ${m.memory_mb} Mo)`);
if (fail.length) { console.error("✘ Budget smoke dépassé : " + fail.join(", ")); process.exit(1); }
' "$json"
