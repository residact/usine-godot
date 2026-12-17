# Instructions Claude Code — {{NOM}}

Lis d'abord [AGENTS.md](AGENTS.md) pour les conventions Godot 4.8 du jeu.

## Assistance ponctuelle à l'usine (`usine-godot`)
Pour aider l'usine quand un ticket bloque ou échoue :
- Charge et suis `.claude/skills/usine-debloquer/SKILL.md` (pour un ticket bloqué) ou `.claude/skills/usine-assist/SKILL.md` (assistance générale).
- Utilise `./tools/assist.sh` (ou `$USINE_URL/api/assist/*`) :
  - `./tools/assist.sh status` pour inspecter les tickets bloqués, échecs et verrous de fichiers.
  - `./tools/assist.sh create --assign worker` pour déléguer une tâche simple et bien bornée aux ouvriers de l'usine.
  - `./tools/assist.sh create --assign self` ou `./tools/assist.sh claim <ID>` pour traiter toi-même une tâche complexe dans un worktree isolé, puis `./tools/assist.sh complete <ID>`.
- Ne modifie jamais `.usine/usine.sqlite` directement et ne laisse jamais de fichiers non commités sur `main`.
