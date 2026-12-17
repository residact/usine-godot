---
name: usine-debloquer
description: >
  Débloquer un ticket bloqué (statut bloque) d'un jeu géré par usine-godot : analyser les runs,
  le diff et les verrous, classer la cause (périmètre/contrat, bug complexe, mauvais découpage),
  puis corriger dans un worktree isolé ou déléguer proprement aux ouvriers / au pilote.
---

# Débloquer un ticket bloqué (`usine-debloquer`)

Quand l'utilisateur te confie un ticket bloqué (depuis le dépôt `usine-godot` ou depuis un dépôt de jeu) :
1. Récupère son détail via `GET http://127.0.0.1:4800/api/assist/tickets/<ID>` et l'état global via `GET http://127.0.0.1:4800/api/assist/context` (ou `./tools/assist.sh ticket <ID>` et `./tools/assist.sh status` dans le dépôt du jeu).
2. Identifie la cause racine (`runs[0].error`, `runs[0].feedback`, `lastDiff`, fichiers verrouillés par `inProgress`/`external`) :
   - **Tâche simple / localisée (1–4 fichiers)** ou prérequis manquant → crée ou mets à jour un ticket pour les ouvriers (`assignTo: "worker"` / `release --to worker`).
   - **Bug complexe, contradiction de contrat/périmètre ou ≥ 2 échecs ouvriers** → prends le ticket (`claim <ID> --agent <ton-ia>`), corrige dans le `worktree` renvoyé, vérifie `./tools/check.sh` (et `./tools/smoke.sh` s'il existe), puis clôt avec `complete <ID>`.
   - **Choix de design manquant ou arbitrage** → remonte au pilote (`POST /api/tickets/<ID>/action` avec `{"action":"pilote","note":"..."}` ou `./tools/assist.sh escalate <ID> --note "..."`).
3. Ne touche jamais `.usine/usine.sqlite` ni `main` directement tant que l'usine tourne. Voir `template/.agents/skills/usine-debloquer/SKILL.md` et `docs/ASSISTANCE-IA.md`.
