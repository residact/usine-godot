# Dossier du jeu « Trois Planètes » — version Godot 4.8

Ce dossier décrit le jeu à construire et la façon de le construire avec Godot 4.8.
Il ne contient pas de code. Il contient : la vision, la stack, l'architecture, le plan, les leçons, la vérification.

Le fonctionnement de l'usine (format des tickets, rôles, prompts, lanceur, webui) est dans `docs/usine/`.
Ce dossier-ci ne le redécrit pas.

---

## 1. Contenu

| Fichier | Contenu | Lecteur |
|---|---|---|
| `README.md` | Ce fichier : index, ordre de lecture, principes | Tous |
| `01-vision.md` | Le jeu final : monde, boucle, vol, économie, ennemis, combat, interface | Pilote, humain |
| `02-stack-godot.md` | Versions, réglages du projet, règles GDScript, API Godot 3 interdites | Pilote, ouvriers, relecteurs |
| `03-architecture-godot.md` | Couches, arbre de scène, autoloads, frame physique, signaux, carte des modules | Pilote, relecteurs |
| `04-plan-jalons.md` | Jalons J0 → J14, tickets, critères de sortie, test humain | Pilote, humain |
| `05-lecons.md` | Décisions et pièges du projet d'origine, encore valables | Pilote, relecteurs |
| `06-verification.md` | GUT, `tools/check.sh`, scénarios DebugHook, captures, test humain, budget perf | Pilote, relecteurs |
| `07-correspondances.md` | Table Three.js / navigateur → Godot pour lire les specs | Pilote, ouvriers (extraits) |
| `DECISIONS.md` | Journal daté des décisions | Pilote, humain |
| `specs/S1-monde-rendu.md` | Relief, planètes, océan, atmosphère, nuages, ciel, géante, astéroïdes | Pilote |
| `specs/S2-vol-physique.md` | Entrées, vol, gravité, atterrissage, assistance, rentrée, caméra, vaisseau | Pilote |
| `specs/S3-combat-ennemis.md` | Combat, missiles, IA, menace, raids, tourelles, effets | Pilote |
| `specs/S4-economie-base-ui.md` | Minage, économie, base, défenses, ATH, menus, audio, sauvegarde | Pilote |
| `specs/S5-assets-3d.md` | Pipeline sculta et fiches des 26 modèles | Pilote, ouvriers « asset » |

Les specs S1 à S5 sont écrites pour l'ancienne version (Three.js, navigateur).
Chaque spec commence par un encadré « Lecture pour Godot ». Lis-le en premier.

---

## 2. Ordre de lecture

### 2.1 Pilote (Qwen, découpe et relit)

1. `docs/usine/` : ton rôle, le format des tickets.
2. `01-vision.md`.
3. `02-stack-godot.md` en entier. Les règles de code y sont non négociables.
4. `03-architecture-godot.md` en entier.
5. `05-lecons.md`.
6. `07-correspondances.md`.
7. `04-plan-jalons.md` : seulement le jalon en cours.
8. La spec `specs/S*.md` citée par le ticket en cours. Seulement les sections utiles.
9. `06-verification.md` avant chaque fin de jalon.
10. `DECISIONS.md` au début de chaque session.

### 2.2 Ouvrier (Qwen, code un ticket)

L'ouvrier ne lit PAS ce dossier en entier.
Il lit son ticket, les fichiers de contrat cités, et les extraits joints par le pilote.
Le pilote recopie dans le ticket les valeurs, formules et critères utiles. Il ne renvoie pas à « voir la spec ».

### 2.3 Relecteur spécialisé (Qwen)

Il lit : son prompt (`docs/usine/`), le ticket, le diff, `02-stack-godot.md` § 3 et § 4, `05-lecons.md`.

### 2.4 Humain

`01-vision.md`, `04-plan-jalons.md`, `06-verification.md` § 5 (test humain), `DECISIONS.md`.

---

## 3. Principes (non négociables)

1. **Les contrats d'abord.** Un ticket de type `contrat` écrit les signatures, les stubs `push_error("TODO T-NNNN")` et les clés `Cfg`.
   Les tickets d'implémentation viennent après. Ils ne changent jamais une signature.
2. **Une seule source pour les nombres** : `game/src/core/cfg.gd` (`class_name Cfg`, déjà écrit : `Cfg.Ship.MAX_SPEED_SPACE`). Aucun nombre magique ailleurs.
3. **Simulation pure séparée des nœuds.** Tout `game/src/sim/` est en `RefCounted`, sans `Node`. Tout se teste avec GUT, sans scène.
4. **Tickets petits, chiffrés, autonomes.** 1 à 3 fichiers. Exemples numériques. Liste des tests attendus.
   Un modèle d'environ 3 milliards de paramètres actifs réussit un ticket clair. Il échoue sur un ticket flou.
5. **Tickets indépendants en parallèle.** Deux tickets qui touchent le même fichier ne tournent jamais en même temps.
6. **Les fichiers d'intégration restent petits.** `game/src/main.gd` ≤ 300 lignes. Au-delà : un nouveau module d'intégration.
7. **Vérification à chaque ticket** (`tools/check.sh`), **captures** à chaque changement visible, **test humain** à chaque fin de jalon.
8. **Les scènes `.tscn` complexes ne s'écrivent pas à la main.** Elles sont créées avec godot-mcp ou construites en code.
9. **On ne touche jamais `game/addons/`** (code tiers).
10. **En cas de doute sur une API Godot : outil `godot_api`.** Jamais d'API devinée.

---

## 4. Ce qui reste ouvert (repris du projet d'origine)

| Sujet | État | Où c'est traité |
|---|---|---|
| Cargo de convoi dédié, nouveaux ennemis | Pas faits. L'humain fournira des images | J14, S5 § 5 |
| Performance sur vrai GPU | Jamais mesurée | J13, `06-verification.md` § 6 |
| Équilibrage de la menace | À valider sur une partie complète | J10 |
| Atmosphère sans profondeur (ennemis lointains trop voilés) | Corrigeable : Godot donne la texture de profondeur | J3 |
| Perspective aérienne terrain et océan | Jamais faite | J3 (ticket neuf) |
| Délai alerte → destruction en rentrée | Réglé par simulation, jamais ressenti | J3, J13 |

### 4.1 Anomalies du code d'origine (décision à prendre par le pilote, puis DECISIONS.md)

| Spec | Anomalie | Décision proposée |
|---|---|---|
| S4 | Astéroïdes : le chrono de minage est MULTIPLIÉ par le facteur de foreuse (la foreuse ralentit) | Diviser |
| S4 | Les tests de minage codent 10 / 5 / 2 gisements ; Cfg donne 60 / 32 / 14 | Lire `Cfg` dans les tests |
| S4 | Sauvegarde : niveaux non bornés par le haut | Borner : `mini(niveau, max)` |
| S4 | Minicarte : un convoi est dessiné comme un récolteur | Icône de convoi |
| S2 | Tremblements de caméra non annulés pendant le gel à la mort | Décalage remis à zéro à chaque frame |
| S2 | Clés inutilisées : `camera.stiffness`, `camera.deathFreezeTime`, `wingPods.flipAngle`, `flipTime`, `brakeThreshold` | Ne pas les créer dans `Cfg` |
| S3 | État de fuite des chasseurs sans sortie | Ajouter « réparé → patrouille » |
| S3 | Escortes qui chassent le joueur dès 1500 m | Restreindre à 800 m (zone de menace) |
| S3 | Code mort (`missile:locked` jamais émis, point d'approche des raids) | Ne pas le recréer |
