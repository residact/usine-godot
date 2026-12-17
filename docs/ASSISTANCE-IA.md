# Assistance IA externe à l'usine (`pi.dev`, Gemini CLI, Claude Code, Codex, Cursor, Antigravity…)

L'usine fournit en natif une **API dédiée (`/api/assist/*`)**, un **outil CLI sans dépendance (`tools/assist.sh`)** et des **skills standards** générés dès la création de chaque nouveau jeu (`template/`).  
Objectif : permettre à n'importe quelle IA externe plus capable d'intervenir ponctuellement lorsque l'usine bloque, régresse ou échoue sur une tâche complexe — soit en **reprenant la tâche dans un worktree isolé**, soit en **créant des tickets ciblés délégués aux ouvriers de l'usine**.

---

## 1. Principe et garanties de sécurité

- **Assignation explicite (`externe` / `externe:<agent>`)** :
  - Le répartiteur de l'usine (`tick()`) **ignore** les tickets assignés à `externe*` : aucun ouvrier de l'usine ne vient écraser ou relancer le travail de l'IA externe.
  - Les fichiers listés dans `files` d'un ticket `en_cours` externe sont **verrouillés** vis-à-vis des ouvriers en parallèle.
  - Au redémarrage de l'usine, les tickets `en_cours` pris par une IA externe conservent leur statut.
- **Clôture atomique sous verrou `mainLock`** :
  - `POST /api/assist/tickets/:id/complete` exécute `tools/check.sh` et `tools/smoke.sh` (si présent), fusionne la branche `t/<ID>` dans `main`, supprime le worktree, réimporte Godot, passe le ticket à `termine` et notifie le pilote de l'usine.
- **Délégation contrôlée aux ouvriers** :
  - `POST /api/assist/tickets` avec `assignTo: "worker"` vérifie les prérequis (`readinessProblems`) avant d'écrire le ticket ; s'il est accepté, il passe en `pret` et est planifié aussitôt.

---

## 2. Matrice de décision : qui doit traiter la tâche ?

| Situation | Action recommandée | Commande |
|---|---|---|
| Bug localisé (1–4 fichiers), contrat clair, critère chiffré, test GUT évident | **Déléguer à l'ouvrier** | `tools/assist.sh create --assign worker` |
| Besoin flou à découper en sous-tickets par le pilote | **Envoyer en brouillon au pilote** | `tools/assist.sh create --assign draft` |
| Échecs répétés (≥ 2 tentatives), bug physique/Voxel/shader subtil, refonte multi-fichiers, fichier réservé | **Prendre en charge soi-même** | `tools/assist.sh claim <ID>` ou `create --assign self` |

---

## 3. CLI universelle (`tools/assist.sh`)

Présente dans `tools/assist.sh` de tout jeu créé par l'usine (utilise `USINE_URL`, par défaut `http://127.0.0.1:4800`) :

```bash
# 1. Inspecter l'état courant (bloqués, échecs, fichiers verrouillés, perfs)
./tools/assist.sh status
./tools/assist.sh ticket T-0042

# 2a. Créer un ticket et le déléguer aux ouvriers
./tools/assist.sh create \
  --title "Correctif : bordure de shader" \
  --type shader \
  --assign worker \
  --agent gemini \
  --milestone M2 \
  --files "game/src/fx/mon_shader.gdshader,game/tests/integration/test_shader.gd" \
  --body-file /tmp/ticket.md

# 2b. Prendre un ticket bloqué ou difficile en main (worktree isolé prêt)
./tools/assist.sh claim T-0042 --agent claude-code

# Travailler dans le worktree renvoyé puis vérifier :
cd ../mon-jeu-wt/T-0042
./tools/check.sh

# 3. Clôturer, vérifier, fusionner et notifier le pilote
./tools/assist.sh complete T-0042 --agent claude-code --summary "Fix physique + test GUT"

# Ou rendre le ticket à un ouvrier si la suite est simple :
./tools/assist.sh release T-0042 --to worker --reason "Contrat stabilisé, reste implémentation simple"
```

---

## 4. API HTTP (`/api/assist/*`)

Toutes les routes détaillées figurent dans [factory/API.md](../factory/API.md) :

- `GET  /api/assist/guide` : guide Markdown dynamique pointant sur l'URL et le projet ouverts.
- `GET  /api/assist/context` : snapshot compact de diagnostic (projet, phase, jalon, `blocked`, `external`, `inProgress`, `recentFailures`, `perf`, `reserved`).
- `GET  /api/assist/tickets/:id` : ticket complet, `worktree`, `runs`, `lastDiff`, `history`.
- `POST /api/assist/tickets` : crée un ticket (`assignTo: "self" | "worker" | "draft"`). Accepte `body` Markdown ou champs structurés (`contexte`, `contrats`, `comportement`, `contraintes`, `criteres`, `tests`).
- `POST /api/assist/tickets/:id/claim` : attribue un ticket existant à `externe:<agent>` et prépare le worktree.
- `POST /api/assist/tickets/:id/complete` : vérifie, fusionne dans `main`, nettoie le worktree, met à jour les jalons et prévient le pilote.
- `POST /api/assist/tickets/:id/release` : rend un ticket (`worker`, `draft`, `blocked`).
- `POST /api/assist/tickets/:id/comment` : ajoute une note au journal (et optionnellement au pilote).
- `POST /api/tickets/:id/action` (`{ action: "pilote", note? }`, ou `./tools/assist.sh escalate <ID>`) : remonte un ticket bloqué au pilote de l'usine.

---

## 5. Intégration par outil IA (compatible nativement dès la création du jeu)

Chaque jeu créé par `usine-godot` embarque automatiquement les fichiers suivants (skills **`usine-assist`** et **`usine-debloquer`**) :

| Outil IA | Découverte automatique dans le dépôt du jeu |
|---|---|
| **pi.dev** | Lit `.agents/skills/usine-assist/SKILL.md`, `.agents/skills/usine-debloquer/SKILL.md` et `AGENTS.md` |
| **Gemini CLI** | Lit `GEMINI.md`, `AGENTS.md` et `.agents/skills/usine-{assist,debloquer}/SKILL.md` |
| **Claude Code** | Lit `CLAUDE.md` et `.claude/skills/usine-{assist,debloquer}/SKILL.md` |
| **Codex / Cursor / Antigravity** | Lisent `AGENTS.md` et `.agents/skills/usine-{assist,debloquer}/SKILL.md` |
| **Tout autre agent / script** | Lit `GET http://127.0.0.1:4800/api/assist/guide` ou exécute `./tools/assist.sh guide` |

### Mettre à jour un jeu créé avant cette fonctionnalité

Copie depuis `template/` vers la racine du dépôt de ton jeu :
- `tools/assist.sh` (`chmod +x`)
- `.agents/skills/usine-assist/SKILL.md`, `.agents/skills/usine-debloquer/SKILL.md` et leurs équivalents dans `.claude/skills/`
- `CLAUDE.md`, `GEMINI.md` (en remplaçant `{{NOM}}` par le nom du jeu) et le bloc correspondant dans `AGENTS.md` + `usine.yaml` (`workspace.reserved`).
