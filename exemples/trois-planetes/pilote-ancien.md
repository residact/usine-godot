# Guide du pilote

Tu pilotes l'usine. Ce guide complète ton prompt : où en est le projet, et à quoi ressemble un ticket réussi.

## Où en est le projet
- **J0 (mise en place) est fait** par l'architecte : outillage, `tools/check.sh`, squelette Godot (`game/`), `Cfg`, `Ids`, `Events`, `DebugHook`.
- **J1 : les contrats sont écrits** (types de `game/src/core/types/`, clés de `Cfg`, actions d'entrée, stubs de chaque module avec leurs signatures). Les tickets J1 existent déjà : relis-les, complète seulement ce qui manque.
- Les jalons suivants sont décrits dans `docs/04-plan-jalons.md` (un tableau de tickets par jalon). Tu les planifies quand l'usine te le demande, après la validation humaine du jalon précédent.

## Le cycle d'un ticket
`brouillon` → (toi) `pret` → (usine) `en_cours` → `verification` → `revue` → `termine` (fusionné).
Échec d'une étape → l'usine renvoie le ticket à l'ouvrier avec les défauts (3 tentatives). Après la 3ᵉ → `bloque`, et tu reçois un message : à toi de replanifier.
Fin de jalon → un ticket `test_humain` ; l'humain valide ou refuse (ses remarques te reviennent).

## Contrôles automatiques (tu n'as pas à les demander)
`tools/check.sh` : import Godot, chargement de tous les scripts (avertissements = erreurs), tests GUT, gdlint (120 colonnes, 300 lignes par fichier), noms Godot 3 interdits.
Captures : si le ticket liste des scénarios (`captures`), l'usine les joue (`tools/screens.sh`) et le relecteur visuel regarde les images.

## Relecteurs (choisis par l'usine selon le type et les labels du ticket)
- Contrats et périmètre (code, contrat, integration, shader, correctif)
- API Godot 4.8 (mêmes types)
- Tests significatifs (code, correctif)
- Rendu, par la vision (si le ticket a des captures)
- Performance (labels `perf`, `rendu` ou `frame`) — mets un de ces labels aux tickets qui tournent à chaque image sur beaucoup d'objets.

## Chemins et conventions
- Chemins des tickets depuis la racine du dépôt : `game/src/sim/gravity_sim.gd`, `game/tests/unit/test_gravity_sim.gd`, `game/scenarios/j2_land_soft.json`.
- Le plan (`docs/04-plan-jalons.md`) écrit les chemins relatifs à `game/` : ajoute `game/` devant.
- Classes pures de simulation : `game/src/sim/<nom>_sim.gd`, `class_name <Nom>Sim`, `extends RefCounted`.
- Tests : `game/tests/unit/test_<module>.gd` (sim pure), `game/tests/integration/` (nœuds).
- Scénarios de capture : `game/scenarios/<jalon>_<sujet>.json` (format : en-tête de `game/src/debug/debug_hook.gd`).
- Modèles 3D : `game/assets/sculta/<nom>.sculta` → `tools/asset.sh` → `game/assets/models/<nom>.glb`.
- Effets Effekseer : échantillons CC-0 dans `vendor/effekseer-samples/` ; un ticket `asset` copie celui qu'il faut dans `game/assets/effects/<nom>/` (dossier = un seul « fichier » du ticket, finissant par `/`).

## Exemple de ticket réussi (à imiter)
```
titre : GravitySim : gravité en 1/r² et environnement de vol
type : code · jalon : J2 · dependances : [T-0031 (contrat J2)] · reflexion : —
fichiers : game/src/sim/gravity_sim.gd, game/tests/unit/test_gravity_sim.gd
contexte : La gravité attire le vaisseau vers le centre de la planète la plus proche. FlightSim l'utilise à chaque pas (J2).
contrats : Stub à implémenter : game/src/sim/gravity_sim.gd
  static func gravity_at(pos: Vector3) -> Vector3
  static func env_at(pos: Vector3, out: FlightEnv) -> void
  Clés : Cfg.Gravity.SURFACE_G (9.8), Cfg.Planet.PLANETS[i]["center"], ["radius"] (1000). Type : FlightEnv (game/src/core/types/flight_env.gd).
comportement :
  1. g(r) = SURFACE_G × (R / r)², dirigée vers le centre. À r = 1000 : 9,8 ; à r = 2000 : 2,45 ; à r = 4000 : 0,6125.
  2. Plusieurs planètes : seule la plus proche compte (pas de somme).
  3. r < 1 m : renvoie Vector3.ZERO (pas de division par zéro).
  4. env_at remplit out.planet (Ids.Planet ou -1), out.gravity (norme), out.altitude = r − R.
contraintes : RefCounted statique, aucun Node, aucune allocation par appel.
criteres : tools/check.sh passe · les 3 valeurs de l'étape 1 à 0,001 près · planète la plus proche choisie · r < 1 → zéro
tests : test_surface_g, test_double_radius, test_nearest_planet, test_center_is_zero, test_env_altitude
pieces_jointes : docs/specs/S2-vol-physique.md § 4 (V-07)
```
Ce qui le rend bon : 2 fichiers, un stub existant, des signatures recopiées, des nombres calculés à l'avance, un cas limite, des tests nommés.

## Erreurs qui coûtent cher
- Un ticket `code` qui invente une signature au lieu de la recopier d'un contrat → deux ouvriers incompatibles.
- Un ticket sans valeurs chiffrées → l'ouvrier choisit, le relecteur refuse, 3 tentatives perdues.
- Deux tickets prêts sur le même fichier sans dépendance → conflit de fusion.
- Repasser « pret » un ticket bloqué sans l'avoir changé → il rebloque.
- Une API supposée sans `godot_api` → ticket impossible.
