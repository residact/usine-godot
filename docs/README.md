# L'usine

Une usine logicielle durable qui **conçoit puis construit** des jeux Godot. Un **concepteur** interroge l'humain et écrit
la conception ; un **architecte** pose les fondations ; un **superviseur** (pilote) découpe chaque jalon en tickets ; des
**ouvriers spécialisés** les implémentent dans des worktrees git isolés ; des **contrôles** déterministes puis des
**relecteurs spécialisés** les vérifient, et l'usine fusionne. Tous les agents tournent sur un modèle local
(Qwen4-35B-A3B, vision) via un serveur compatible OpenAI. Le moteur d'agents est **pi-durable** : chaque conversation et
l'état de chaque run sont dans une base SQLite (`<jeu>/.usine/usine.sqlite`), si bien qu'un arrêt reprend là où il en était.

Principe : **le code décide, le modèle fait le travail ouvert.** Phases, ordonnancement, périmètre des fichiers,
contrôles, fusion, tentatives, complétude de la conception : du code. Interroger, écrire, coder, juger un rendu : le modèle.

## Lancer
```bash
tools/setup.sh            # une fois (et après un changement de tools/versions.env)
tools/usine.sh            # le hub ; interface : http://127.0.0.1:4800
tools/usine.sh --paused   # les projets s'ouvrent en pause (rien ne part avant « Reprendre »)
tools/usine.sh --projet=<slug>            # ouvre ce jeu (sinon le dernier ouvert)
tools/usine.sh --ajouter=~/DEV/jeux/x     # enregistre un dépôt de jeu existant
```
Un seul jeu ouvert à la fois (changer de jeu dans l'interface ferme proprement le précédent). Registre : `.usine/projets.json`.

## Les phases d'un jeu
| Phase | Ce qui se passe | L'humain |
|---|---|---|
| `conception` | le concepteur lit `docs/reference/`, pose des questions par formulaires, demande des assets, écrit `docs/conception/` (10 sections) et les jalons | répond aux formulaires, envoie des fichiers, écrit au concepteur |
| `validation_conception` | la conception est complète (vérifié par le code) et soumise | approuve, ou refuse avec une note |
| `architecture` | un seul ticket tourne : fondations, contrats, `docs/architecture.md`, `docs/plan.md`, skills du jeu | regarde |
| `production` | le superviseur planifie le jalon courant, les ouvriers réalisent, les relecteurs vérifient | teste chaque jalon, valide ou refuse |

## Spécialités des ouvriers
Chaque type de ticket a sa spécialité (`agents.specialites` de `usine.yaml`) : un prompt ajouté à celui de l'ouvrier
(`factory/prompts/specialites/`), des outils en plus (ex. `godot_asset` pour les assets) et des **skills** joints au
brief. Les skills (`factory/skills/`, plus `skills/` du jeu, prioritaires) sont des guides vérifiés : API Godot 4.8 et
extensions, recettes, pièges. Un skill est aussi proposé d'office quand un ticket touche ses fichiers ou cite ses mots-clés.

## Le cycle d'un ticket
| Statut | Qui | Sens |
|---|---|---|
| `brouillon` | humain ou pilote | idée, pas encore au format ouvrier. Un brouillon créé par l'humain est envoyé au pilote |
| `pret` | pilote / humain | autonome : l'usine le prend dès que ses dépendances sont terminées et que son jalon est ouvert |
| `en_cours` | ouvrier | worktree `../<jeu>-wt/<ID>`, branche `t/<ID>` |
| `verification` | usine | périmètre des fichiers, `tools/check.sh`, captures |
| `revue` | relecteurs | en parallèle, chacun sa grille ; un point bloquant KO → correction |
| `termine` | usine | fusionné dans `main` (`--no-ff`, après re-vérification si `main` a bougé) |
| `test_humain` | humain | fin de jalon, ou question du pilote |
| `bloque` | — | 3 tentatives ratées : le pilote replanifie |
| `abandonne` | humain | — |

Une tentative ratée renvoie le ticket à un **nouvel** ouvrier (conversation neuve), sur la branche déjà avancée, avec la liste
précise des défauts à corriger. Au bout de `max_attempts`, le ticket est `bloque` et le pilote est prévenu.

## Les agents
| Rôle | Outils | Prompt |
|---|---|---|
| Concepteur (une conversation durable) | lire (images comprises), shell en lecture, `godot_api`, `skill`, outils de conception | `factory/prompts/concepteur.md` |
| Superviseur / pilote (une conversation durable) | lire, shell en lecture, `godot_api`, `skill`, outils de tickets, vision | `factory/prompts/pilote.md` |
| Ouvrier (une conversation par tentative) | lire/écrire/éditer, bash (gardé, 300 s max par commande), `run_check`, `godot_api`, `godot_test`, `godot_screenshot`, godot-mcp, `skill`, `rapport` (refusé tant que `tools/check.sh` échoue) + outils de sa spécialité | `factory/prompts/ouvrier.md` + `factory/prompts/specialites/<type>.md` |
| Relecteurs | lire, shell en lecture, `verdict` + outils de leur spécialité | `factory/prompts/relecteur-commun.md` + `factory/prompts/relecteurs/*.md` |

Garde-fous du bash des ouvriers (`factory/src/tools.ts`) : pas de `git commit/push/reset`, pas de `sudo`, pas d'installation, pas de
téléchargement, pas de `rm -rf` hors du worktree, Godot seulement en `--headless`. Le périmètre est vérifié après coup par git : tout
fichier hors de la liste du ticket fait échouer la tentative.

## L'interface web
- **Tickets** : kanban par statut, filtres (jalon, type, label, texte), glisser-déposer (sauf colonnes de l'usine), création avec gabarit.
- **Détail d'un ticket** : en-tête et corps éditables, actions (relancer, arrêter, abandonner, valider, refuser avec note), commentaire
  (transmis au pilote), runs (phases, contrôles, périmètre, verdicts point par point, captures), diff, conversations des agents.
- **Usine** : pause/reprise, nombre d'ouvriers simultanés, état du modèle, jalons, métriques (réussite au premier essai, durée médiane,
  jetons), journal en direct.
- **Pilote** : la conversation du superviseur, et un champ pour lui écrire.
- **Projets** : liste des jeux, création (« Nouveau jeu »), changement de jeu.
- **Conception** : la conversation du concepteur, ses formulaires de questions, les demandes d'assets (envoi de fichiers),
  le document de conception section par section, les jalons, ce qui manque, et l'approbation.

## Ce que fait l'humain
1. Créer un jeu, répondre au concepteur (le plus précisément possible : tout ce qui n'est pas dit sera deviné), approuver la conception.
2. Lancer, regarder, mettre en pause si besoin.
3. Écrire des tickets en `brouillon` (le pilote les met au format) ou directement en `pret`.
4. **Fin de jalon** : le ticket `test_humain` liste quoi essayer. Lancer le jeu (`tools/jouer.sh` dans le dépôt du jeu : il réimporte puis ouvre la fenêtre), tester, puis
   « Valider » (le jalon suivant démarre) ou « Refuser » avec une note (le pilote crée des correctifs).
5. Répondre aux questions du pilote (tickets `test_humain` « Question : … ») par un commentaire, puis « Valider ».

## Un jeu = un dépôt
Tout ce qui est propre au jeu est dans son dépôt : `usine.yaml` (format : `docs/manifeste.md`), `docs/` (référence,
conception, architecture, plan), `skills/`, `tickets/`, `game/`, `tools/` (copiés du gabarit). Pour adapter un agent à un
jeu, copier son prompt de `factory/prompts/` dans le dépôt du jeu au même chemin : il prime sur celui de l'usine. Le code
de `factory/` est générique ; le pack d'outils `godot` ne s'active que si `toolpacks.godot` est présent.

## Dépannage
- **« Modèle indisponible »** dans la barre du haut : le serveur de `models.endpoint` ne répond pas. L'usine attend, rien n'est perdu.
- **Un ticket tourne en rond** : ouvrir son détail, onglet Runs : la raison de chaque échec y est, avec les journaux des contrôles
  (`.usine/logs/<run>/`). « Arrêter », corriger le ticket, « Relancer ».
- **Fusion refusée « changements non commités »** : quelqu'un a modifié `main` à la main. Commiter ou annuler, puis relancer le ticket.
- **Repartir de zéro** (perd l'historique des agents) : arrêter l'usine, supprimer `<jeu>/.usine/`, `git worktree prune` dans le jeu.
- **Le concepteur ne répond plus** : vérifier le modèle ; lui écrire un message depuis la page Conception relance son tour.
