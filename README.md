# Usine de jeux Godot — des agents qui conçoivent puis construisent un jeu

Une usine logicielle **générique** : tu décris un jeu, elle le construit ticket par ticket avec un modèle local
(Qwen4-35B-A3B, vision), sur Godot 4.8 et son outillage (Jolt, Voxel Tools, Terrain3D, LimboAI, Recast, Effekseer,
Material Maker, meshoptimizer, godot-mcp). Chaque jeu est **un dépôt git séparé** (par défaut `~/DEV/jeux/<nom>`),
créé et suivi depuis l'interface web de l'usine.

## Démarrer
```bash
tools/setup.sh                       # une fois : Godot 4.8, addons, outils, référence d'API, dépendances (aucun sudo)
/docker/compose/basalt/switch.sh     # le serveur du modèle (http://127.0.0.1:8003/v1), s'il ne tourne pas déjà
tools/usine.sh                       # l'usine ; ouvrir http://127.0.0.1:4800 puis « Nouveau jeu »
```
Ctrl-C arrête proprement ; un relancement rouvre le dernier projet et reprend chaque run et chaque conversation.

## Comment un jeu se construit
1. **Nouveau jeu** : nom, description, et éventuellement des documents de référence (pitch, specs, images) qui
   pré-remplissent l'entretien. L'usine crée le dépôt depuis `template/`.
2. **Conception** : l'agent **concepteur** t'interroge par formulaires (pitch, gameplay, contrôles, caméra, monde, décor,
   personnages, direction artistique, interface, audio, technique, périmètre), te demande des **assets** (tu envoies un
   fichier, ou l'usine le génère, ou on s'en passe), et écrit le document de conception (`docs/conception/`) et les jalons.
   Le code refuse de la soumettre tant qu'il manque une section, un jalon chiffré ou une réponse.
3. **Validation** : tu approuves (ou refuses avec une note).
4. **Architecture** : un ticket spécial pose les fondations (contrats, configuration chiffrée, scène de départ, tests,
   `docs/architecture.md`, `docs/plan.md`, skills propres au jeu).
5. **Production** : le **superviseur** (pilote) découpe chaque jalon en petits tickets (1 à 4 fichiers) ; l'usine les
   donne aux **ouvriers spécialisés** (contrat, code, intégration, shader, asset…), chacun dans son worktree, avec les
   skills de sa spécialité. **Le code valide** : périmètre des fichiers, `tools/check.sh` (import, scripts, tests GUT,
   gdlint), captures d'écran ; puis des **relecteurs spécialisés** (périmètre, API Godot, tests, visuel, performances).
   Tout vert → fusion. Fin de jalon → tu testes et valides.

## Où lire
| Pour | Lire |
|---|---|
| Utiliser l'usine, l'interface, ce que fait l'humain | `docs/README.md` |
| Le manifeste d'un jeu (`usine.yaml`) | `docs/manifeste.md` |
| L'API HTTP (serveur ↔ interface) | `factory/API.md` |
| Règles pour qui modifie l'usine | `AGENTS.md` |
| Exemple : les documents de « Trois Planètes » (référence pour son entretien de conception) | `exemples/trois-planetes/` |

## Arborescence
```
factory/            l'usine (TypeScript, pi-durable) : src/, prompts/ (agents, spécialités, relecteurs), skills/, web/, schema/, scripts/
template/           le gabarit copié dans chaque nouveau jeu : game/ (Godot), tools/ (check, test, captures, assets), usine.yaml, AGENTS.md
tools/              setup.sh, usine.sh, versions.env, checksums.txt
docs/               documentation de l'usine
exemples/           documents d'exemple (Trois Planètes)
vendor/ .bin/ .venv/ .cache/ .usine/   installés ou produits localement (ignorés par git) ; .usine/projets.json = registre des jeux
```
