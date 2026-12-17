---
name: usine-assist
description: >
  Intervenir ponctuellement sur un jeu géré par usine-godot quand un ticket échoue, bloque, régresse
  ou nécessite une expertise supérieure : diagnostiquer l'état via /api/assist/context ou tools/assist.sh,
  évaluer la difficulté, puis créer ou reprendre un ticket assigné à soi-même (externe) ou délégué aux ouvriers.
---

# Assistance IA externe à l'usine Godot

Quand tu interviens depuis le dépôt `usine-godot` ou directement dans le dépôt d'un jeu :
1. Vérifie l'état via `GET http://127.0.0.1:4800/api/assist/context` (ou `./tools/assist.sh status` dans le dépôt du jeu).
2. Inspecte les tickets bloqués (`blocked`) et les échecs récents (`GET /api/assist/tickets/<ID>` ou `./tools/assist.sh ticket <ID>`).
3. Applique la règle de difficulté :
   - **Tâche simple / localisée (1–4 fichiers, contrat clair)** → crée un ticket pour les ouvriers (`assignTo: "worker"` ou `./tools/assist.sh create --assign worker ...`).
   - **Tâche difficile / transversale / ≥ 2 échecs ouvriers** → prends en main (`assignTo: "self"` ou `./tools/assist.sh claim <ID> --agent <nom>`), corrige dans le `worktree` renvoyé, vérifie `./tools/check.sh`, puis clôt avec `./tools/assist.sh complete <ID>`.
4. Voir `docs/ASSISTANCE-IA.md` et `factory/API.md` pour la référence complète.
