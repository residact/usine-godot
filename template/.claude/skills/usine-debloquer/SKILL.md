---
name: usine-debloquer
description: >
  Débloquer un ticket bloqué (statut bloque) d'un jeu géré par usine-godot : analyser les runs,
  le diff et les verrous, classer la cause (périmètre/contrat, bug complexe, mauvais découpage),
  puis corriger dans un worktree isolé ou déléguer proprement aux ouvriers / au pilote.
---

# Débloquer un ticket de l'usine (`usine-debloquer`)

Protocole universel (`pi.dev`, Antigravity, Gemini CLI, Claude Code, Codex, Cursor) pour traiter un ticket bloqué confié depuis l'interface (« Agent externe ») ou trouvé via `/api/assist/context`.

## 1. Inspecter le contexte et le ticket bloqué

Depuis la racine du dépôt du jeu (ou via HTTP sur `$USINE_URL`, défaut `http://127.0.0.1:4800`) :

```bash
./tools/assist.sh ticket <ID>
./tools/assist.sh status
```

Lis impérativement :
- `runs[0].error` et `runs[0].feedback` (cause exacte du blocage ou du refus relecteur) ;
- `lastDiff` (ce que l'ouvrier avait déjà essayé sur `t/<ID>`) ;
- `inProgress` et `external` dans `status` (fichiers actuellement verrouillés par d'autres ouvriers/IA — ne crée pas de conflit).

## 2. Classer la cause du blocage et agir

| Cause détectée | Action recommandée | Commande |
|---|---|---|
| **Périmètre trop étroit ou contrat contradictoire** (ex. un test existant échoue hors `files`) | Mettre à jour/découper ou corriger ensemble dans le worktree, puis clôturer ou libérer | `claim` → fix + `complete`, ou `release --to worker` après élargissement |
| **Bug complexe / multi-fichiers / ≥ 2 échecs ouvriers / physique / shader / `core/`** | **Prendre en charge soi-même** | `./tools/assist.sh claim <ID> --agent <ton-ia>` |
| **Sous-problème isolé (1–4 fichiers) oublié** | **Créer un ticket prérequis pour un ouvrier** (et ajouter la dépendance si besoin) | `./tools/assist.sh create --assign worker ...` |
| **Décision de design manquante ou demande d'arbitrage projet** | **Remonter au pilote** avec diagnostic factuel | `./tools/assist.sh escalate <ID> --note "..."` |

## 3. Si tu prends le ticket en main (`claim` → `complete`)

1. Prends le verrou externe et prépare le worktree :
   ```bash
   ./tools/assist.sh claim <ID> --agent <ton-ia>
   ```
   *(Ajoute `--fresh` si le travail précédent sur `t/<ID>` est cassé et qu'il vaut mieux repartir proprement depuis `main`.)*
2. Travaille **uniquement** dans le chemin `worktree` renvoyé (respecte `AGENTS.md` : GDScript typé, constantes dans `Cfg`, pas de nom global Godot).
3. Vérifie **obligatoirement** avant de clôturer :
   ```bash
   cd "<worktree>"
   ./tools/check.sh
   [ ! -x ./tools/smoke.sh ] || ./tools/smoke.sh
   ```
4. Clôture atomiquement (l'usine re-vérifie, fusionne dans `main`, supprime le worktree, réimporte Godot et prévient le pilote) :
   ```bash
   ./tools/assist.sh complete <ID> --agent <ton-ia> --summary "Cause racine corrigée + test ajouté"
   ```

## 4. Règles strictes

- **Ne modifie jamais `.usine/usine.sqlite`** directement et ne lance jamais `git merge` manuellement sur `main` pendant que l'usine tourne.
- Si tu passes la main à un ouvrier après avoir clarifié le ticket : `./tools/assist.sh release <ID> --to worker --reason "..."`.
- Pour remonter un arbitrage au pilote : `./tools/assist.sh escalate <ID> --note "..."` (ou `POST /api/tickets/<ID>/action` avec `{"action":"pilote","note":"..."}`).
