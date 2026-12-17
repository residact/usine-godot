---
name: usine-assist
description: >
  Intervenir ponctuellement sur un jeu géré par usine-godot quand un ticket échoue, bloque, régresse
  ou nécessite une expertise supérieure : diagnostiquer l'état via /api/assist/context ou tools/assist.sh,
  évaluer la difficulté, puis créer ou reprendre un ticket assigné à soi-même (externe) ou délégué aux ouvriers.
---

# Assistance IA externe à l'usine Godot

Ce skill permet à n'importe quel agent IA externe (**pi.dev**, **Gemini CLI**, **Claude Code**, **Codex**, **Cursor**, **Antigravity**)
d'aider ponctuellement l'usine sur un projet sans casser sa base SQLite, ses worktrees ni sa branche `main`.

---

## 1. Diagnostiquer l'état de l'usine

Depuis la racine du dépôt du jeu :

```bash
./tools/assist.sh status
./tools/assist.sh ticket T-0042
```

(Ou par HTTP sur `$USINE_URL`, défaut `http://127.0.0.1:4800` : `GET /api/assist/context`, `GET /api/assist/tickets/T-0042`.)

Inspecte en priorité :
- `blocked` : tickets en statut `bloque` et leur `lastRun.error` / `lastRun.feedback` ;
- `recentFailures` et `perf` : régressions récentes ou dérive FPS ;
- `inProgress` et `external` : fichiers déjà verrouillés par un ouvrier ou une autre IA externe (ne les touche pas en parallèle).

---

## 2. Décider qui doit faire la tâche (matrice de difficulté)

Évalue la complexité réelle avant d'agir :

| Critère | Déléguer à un ouvrier (`--assign worker`) | Prendre pour soi (`--assign self` ou `claim`) |
|---|---|---|
| Périmètre | Localisé (1 à 4 fichiers) | Transversal (plusieurs modules, contrats, scène) |
| Cause racine | Claire, reproductible, contrat existant | Subtile (physique Jolt, Voxel, race condition, shader, architecture) |
| Historique | Nouveau besoin ou premier correctif simple | Déjà bloqué après ≥ 2 échecs d'ouvriers |
| Fichiers réservés | Hors `workspace.reserved` | Touche `core/`, `project.godot`, `tools/`, `usine.yaml` |
| Risque de régression | Faible avec 1 test GUT | Élevé, nécessite investigation approfondie |

> Si le besoin est encore flou et doit être découpé par le pilote de l'usine, crée un brouillon avec `--assign draft`.

---

## 3. Cas A — Déléguer à un ouvrier de l'usine

Un ticket destiné à un ouvrier doit être **autonome et vérifiable** (1 à 4 fichiers cités, contrat précis, critères chiffrés, tests GUT).

```bash
./tools/assist.sh create \
  --title "Correctif : ..." \
  --type correctif \
  --assign worker \
  --agent mon-ia \
  --milestone M2 \
  --priority 1 \
  --files "game/src/sim/mon_module.gd,game/tests/unit/test_mon_module.gd" \
  --body-file /tmp/ticket_body.md
```

L'usine valide automatiquement le ticket (`readinessProblems`), le place en statut `pret`, et son répartiteur lance un ouvrier dessus.

---

## 4. Cas B — Prendre en charge soi-même (tâche difficile)

### Option 1 : reprendre un ticket bloqué ou existant

```bash
./tools/assist.sh claim T-0042 --agent mon-ia
```

*(Passe `--fresh` pour repartir d'un worktree neuf au lieu de reprendre la branche `t/T-0042` de l'ouvrier ; passe `--stop-worker` si un ouvrier tourne encore dessus.)*

### Option 2 : ouvrir un nouveau ticket assigné à soi

```bash
./tools/assist.sh create \
  --title "Correctif architecture : ..." \
  --type correctif \
  --assign self \
  --agent mon-ia \
  --files "game/src/core/cfg.gd,game/src/entities/player.gd"
```

L'API marque le ticket `en_cours` avec `assignee: externe:<nom>`, verrouille ses fichiers face aux ouvriers de l'usine, et prépare un **worktree isolé** dont le chemin est renvoyé dans `worktree`.

### Travailler et vérifier dans le worktree

```bash
cd "<worktree>"
# 1. Applique les corrections (GDScript typé, règles de AGENTS.md)
# 2. Vérifie impérativement avant de clôturer :
./tools/check.sh
./tools/smoke.sh   # si présent dans tools/
```

### Clôturer atomiquement (vérification + fusion sur `main` + notification pilote)

```bash
./tools/assist.sh complete T-0042 --agent mon-ia --summary "Cause racine corrigée + test de régression ajouté"
```

L'usine prend son verrou sur `main`, rejoue `tools/check.sh` et `tools/smoke.sh`, passe le ticket `termine`, fusionne `t/T-0042`, supprime le worktree, réimporte Godot et informe le pilote.

### Passer la main si besoin

Si la tâche s'avère finalement simple ou si tu dois t'arrêter :

```bash
./tools/assist.sh release T-0042 --to worker --reason "Cause isolée, spécification ajoutée pour l'ouvrier"
```

---

## 5. Règles d'or

1. **Jamais d'écriture directe dans `.usine/usine.sqlite`** : passe toujours par `tools/assist.sh` ou l'API `/api/assist/*`.
2. **Jamais de fichiers non commités sur `main`** pendant que l'usine tourne : travaille dans le `worktree` renvoyé par `claim` / `create --assign self`.
3. **Respecte `AGENTS.md`** : GDScript strictement typé, aucune valeur magique hors `Cfg`, ≤ 300 lignes par fichier, `tools/check.sh` vert.
4. **Ne contourne jamais `tools/check.sh` ni les tests** : la qualité du dépôt passe avant la vitesse.
