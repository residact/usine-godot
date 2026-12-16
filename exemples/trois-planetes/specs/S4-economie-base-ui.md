# S4 — Économie du joueur, minage, base et défenses, interface, audio, sauvegarde

> **Lecture pour Godot** (ajouté le 2026-12-16 — cet encadré passe AVANT le texte de la spec)
>
> 1. Les **valeurs, formules, comportements et critères** de cette spec restent la référence. Ne pas les changer.
> 2. Les détails d'implémentation Three.js / navigateur se traduisent avec `docs/07-correspondances.md`.
> 3. Chemins et noms Godot : `docs/03-architecture-godot.md` § 7 (ex. `src/sim/flight.ts` → `src/sim/flight_sim.gd`, `FlightSim`).
> 4. Clés : `CONFIG.bloc.cleEnCamel` → `Cfg.Bloc.CLE_EN_SNAKE`. Tests : `tests/x.test.ts` → `tests/unit/test_x.gd` (GUT).
> 5. Repère : la spec dit « +Z avant, −X droite ». Godot : **−Z avant, +X droite**. Cotes : x → −x, z → −z.
> 6. Tout ce qui parle de `logdepthbuf` est caduc. Seuils de durée des tests : ×10 (DECISIONS D-22).
> 7. DOM, CSS, happy-dom → `Control`, `Theme`, shaders `canvas_item`, tests d'intégration GUT (`docs/07-correspondances.md` § 6).
> 8. § 6.3 : les panneaux sont à plat (l'humain a refusé l'inclinaison 3D). Le recul (`translateZ`) → `scale`/`position` du conteneur.
> 9. § 7.3 minicarte → `Control._draw()` ; `devicePixelRatio` caduc. § 7.4 scanner → `SubViewport` (`own_world_3d = true`).
> 10. § 9 audio : WebAudio → `AudioStreamGenerator` ; formules de synthèse et gains inchangés ; « sans AudioContext » → « sans lecteur ».
> 11. § 10 : `localStorage` → `user://save.json` (chemin injectable pour les tests). Format version 1 inchangé. Niveaux bornés.
> 12. § 3.2 `drillFactor` sur astéroïdes : DIVISER (`docs/README.md` § 4.1).
> 13. § 4.5 drone : se déplace avec `NavigationAgent3D` sur le navmesh du plateau (D-06, J9-09, J9-10).
> 14. § 8.1 pause : « perte du pointer lock » → perte du focus de la fenêtre. § 8.3 crédit : `index.html` → `Ui/Credit`.
> 15. § 12 : tickets `[ORCH]` → tickets `integration` ; numérotation dans `docs/04-plan-jalons.md`.


Spécification fonctionnelle de reconstruction « de zéro » (jeu « Trois Planètes » : Bun + TypeScript strict + Vite + Three.js 0.187).
Sources de vérité, par ordre de priorité : le code actuel et `src/config.ts` > `DECISIONS.md` > `claude.md` (§2, §5.5 à 5.11).
Toutes les valeurs chiffrées ci-dessous sont celles de `CONFIG` à la date du 2026-12-16 ; en cas de divergence, `CONFIG` gagne.
Règle générale : aucune constante de gameplay ne doit être écrite en dur hors de `CONFIG` (les constantes purement visuelles
signalées « hors CONFIG » sont tolérées). Unités : mètres, secondes, radians sauf mention.

Périmètre : économie (soute, vente, améliorations), gisements et minage (sol, vol stationnaire, astéroïdes), rayon extracteur,
base du joueur (structures, bâtiments, défenses, dôme, drones, réparation), HUD/ATH, marqueurs, messages, minicarte, scanner 3D,
menu de base, pause, victoire, audio procédural, sauvegarde. Hors périmètre (autres specs) : physique du vol, terrain, ennemis et
leur IA, tourelles et missiles (la logique de tir), rendu planétaire. Les points de contact sont listés à chaque sous-système.

---

## 0. Vue d'ensemble et contrats transversaux

### 0.1 Architecture en couches (à respecter)
- `sim/*` : logique pure (aucun DOM, aucun Three « rendu », pas d'allocation par pas), testable sous `bun test`.
- `entities/*`, `render/*` : objets Three (modèles clonés, matériaux, shaders). Géométries partagées avec le modèle source.
- `ui/*` : DOM/CSS ou canvas 2D, en pool, écriture du DOM seulement quand une valeur change.
- Intégration (`gameplay.ts`, `extraction.ts`, `extras.ts`, `baseManager.ts`, `baseBuildings.ts`, `gameAudio.ts`, `game.ts`) : colle,
  écrite par l'orchestrateur, jamais par un petit modèle. `game.ts` reste ≤ 300 lignes.

### 0.2 Bus d'événements (EventMap, partie concernée)
| Événement | Charge utile | Émetteur | Consommateurs |
|---|---|---|---|
| `message` | texte, `kind` info/warn/danger, `duration?` (s) | partout | `ui/messages.ts` |
| `cargo:changed` | `cargo` | minage, vente, butin, mort | (HUD lit directement l'état) |
| `credits:changed` | `credits` | marché, chantier, défenses, état | – |
| `upgrade:bought` | clé, niveau | chantier | `Gameplay` (recalcule les stats), `BaseManager` (sauvegarde) |
| `defense:bought` | clé, niveau | défenses, économie | `BaseManager` (apply + sauvegarde) |
| `base:repaired` | hp, coût | onglet État | `BaseManager` (sauvegarde) |
| `player:destroyed` | cause | joueur | `Gameplay` (soute vidée, menu fermé), audio, messages |
| `player:landed` | planète, onPad | joueur | `Gameplay` (message gisement / pad) |
| `player:spawned` | position | jeu | briefing de nouvelle partie |
| `player:damaged` | montant, hp, cause | joueur | audio (alerte), messages |
| `raid:warning` / `raid:started` | eta / taille | ennemis | audio (sirène) |
| `entity:destroyed` | id, équipe, position | structures, ennemis | statistiques de victoire |
| `victory` | temps | warfare | `Extras` (écran après 3 s) |

### 0.3 Données partagées (types.ts, à reproduire à l'identique)
- `Cargo` : trois compteurs `iron`, `crystal`, `plasma` (entiers ≥ 0).
- `EconomyState` : `credits`, `cargo`, `upgrades` (niveau par clé : hull, engine, cargo, weapon, shield, drill), `refineryLevel`.
- `DefenseState` : `turrets` (nombre construit), `turretLevel`, `missileBattery`, `baseShield`, `radar`, `repairDrones`.
- `DefenseKey` : turret, turretLevel, missileBattery, baseShield, radar, repairDrones, refinery (la raffinerie vit dans `EconomyState`).
- `BaseShieldState` : `hp`, `max`, `sinceDamage` (s).
- `RepairableStructure` : `kind`, `hp`, `maxHp`, `alive`, `repair(amount)`.
- `StructureKind` : hq, pad, hangar, hq_enemy, turret, missileBattery, shieldGenerator, radar, refinery, droneBay.
- `DepositState` : id, type, planète, `dir`, `position`, `quantity`, `maxQuantity`, `respawnTimer`, `reservedBy` (récolteur ennemi ou null).
- `ShipStats` : maxHull, engineMul, cargoMax, laserDamage, fireRateMul, maxShield, drillFactor.
- `HudData` : voir §6.2 (liste complète des champs).

---

## 1. Ressources, soute, vente, améliorations (`sim/economy.ts`)

### 1.1 Rôle
État économique du joueur et opérations pures dessus. Aucune dépendance DOM ni Three.

### 1.2 Valeurs (`CONFIG.resources`)
| Ressource | Prix de base (`price`) | Gisements sur Mineria (`deposits`) | Quantité min–max par gisement |
|---|---|---|---|
| fer (`iron`) | 10 | 60 | 10–25 |
| cristal (`crystal`) | 25 | 32 | 8–18 |
| plasma (`plasma`) | 60 | 14 | 5–10 |

(Le brief d'origine disait 10/5/2 gisements ; les gisements ont été multipliés par 3 puis par 2, cf. DECISIONS « Gisements ×3 » et « fer 30 → 60 ».
Les tests doivent lire `CONFIG`, ne jamais coder 10/5/2.)

### 1.3 Améliorations (`CONFIG.upgrades`, niveaux 0 à 3, prix de passage niv. 1 / 2 / 3)
| Clé | Libellé UI | Valeurs niv. 0→3 | Prix | Effet |
|---|---|---|---|---|
| `hull` | Coque | 100, 150, 220, 300 | 200 / 500 / 1200 | PV max ; à l'achat, les PV courants augmentent du même écart |
| `engine` | Moteurs | 1, 1.2, 1.4, 1.6 | 150 / 400 / 1000 | multiplicateur poussée et vitesse max (`playerFlightParams`) ; affiché « +20 % » |
| `cargo` | Soute | 10, 20, 35, 50 | 150 / 450 / 1100 | capacité en unités |
| `weapon` | Armes | 10, 14, 20, 28 (dégâts) ; `fireRateBonus` 0,1 | 250 / 600 / 1500 | cadence = 1 + 0,1 × niveau |
| `shield` | Bouclier | 0, 50, 100, 160 | 300 / 700 / 1600 | `regenRate` 5/s après `regenDelay` 4 s (`CONFIG.shield`) |
| `drill` | Foreuse | 1, 0.75, 0.5625, 0.421875 | 100 / 300 / 800 | facteur multiplicatif sur le temps de minage |

### 1.4 Fonctions (contrat)
- `createEconomy()` : crédits = `CONFIG.base.startingCredits` (**0**), soute à 0, niveaux à 0, raffinerie 0.
- `cargoTotal(cargo)` : somme des trois types.
- `addCargo(cargo, type, n, max)` : ajoute au plus la place restante (`max` − total), renvoie le nombre réellement ajouté ; `n` négatif traité comme 0.
- `emptyCargo(cargo)` : remet tout à 0.
- `unitPrice(type, refineryLevel)` : `floor(prix × (1 + bonus))`, bonus = 0 si niveau 0, sinon `CONFIG.defenses.refinery.bonus[niveau − 1]` (0,15 puis 0,30 ; niveau au-delà du tableau → dernier bonus). Exemples : cristal au niveau 2 = floor(25 × 1,3) = 32 ; fer niv. 1 = 11 ; plasma niv. 2 = 78.
- `sell(econ, "iron"|"crystal"|"plasma"|"all")` : crédite quantité × prix unitaire, vide les types vendus, renvoie le gain ; ne touche pas aux autres types ; rien à vendre → 0 et crédits inchangés.
- `upgradePrice(key, niveau)` : `prices[niveau]`, `null` si niveau ≥ 3.
- `buyUpgrade(econ, key)` : refuse (false) si prix null ou crédits insuffisants, état inchangé ; sinon débite exactement le prix, niveau + 1.
- `shipStats(levels, out)` : remplit `ShipStats` depuis les tables ci-dessus (réutilise `out`, aucune allocation). Valeur absente → 0 (1 pour engine et drill).

### 1.5 Cas limites
- Niveaux non entiers ou hors table (sauvegarde corrompue) : lectures « ?? » avec valeurs de repli, jamais d'exception.
- Vente avec soute vide : bouton actif mais sans effet, aucun message.
- La mort vide la soute (`emptyCargo`) mais conserve crédits et améliorations.

### 1.6 Critères d'acceptation (tests : `economy.test.ts`)
Initial = 0 crédit / soute vide ; `addCargo` borné ; vente fer 5 + cristal 2 sans raffinerie = 100 ; raffinerie 2 → `floor(prix×1,3)` par unité ;
vente d'un type isolé ; vente à vide = 0 ; achat refusé sans crédits ; achat jusqu'au niveau 3 puis refus et prix `null` ; débit exact ;
`shipStats` niveaux 0 et 3 conformes aux tables.

---

## 2. Gisements et minage au sol / en vol stationnaire (`sim/mining.ts`, `entities/deposit.ts`, `gameplay.ts`)

### 2.1 Génération (`generateDeposits`)
- Déterministe : PRNG `mulberry32(CONFIG.mining.depositSeed = 777)`. Planète `CONFIG.mining.depositPlanet = "C"` (Mineria).
- Ordre de génération : plasma, puis cristal, puis fer (le plasma, rare, prend d'abord les meilleurs emplacements). Quantités tirées par gisement dans `[minQty, maxQty]`.
- Tirage : direction uniforme sur la sphère (u = 2·r−1, φ = 2π·r) ; hauteur `heightAt(planète, dir)` ; rejet si hauteur < altitude minimale.
- Altitude minimale : `CONFIG.mining.minAltitude = 3` m (fer, cristal) ; `plasmaMinAltitude = 60` m (zones exposées, hauts reliefs).
- Rejet si pente ≥ `CONFIG.mining.maxSlope = 15°` (angle entre normale et verticale locale).
- Position = centre planète + dir × (rayon + hauteur). Espacement : distance (corde) ≥ `minSpacing = 60` m avec tout gisement déjà placé.
- Budget : 20 000 essais au total ; au-delà, erreur explicite indiquant type et nombre placé.
- Chaque gisement : `id` unique (`nextEntityId`), `quantity = maxQuantity`, `respawnTimer = 0`, `reservedBy = null`.

### 2.2 Minage (`nearestMinable`, `stepMining`, `updateDeposits`)
- `nearestMinable(deposits, pos, range = CONFIG.mining.range = 20)` : gisement non épuisé le plus proche dans la portée (distance au centre), sinon `null`.
- `stepMining(progress, dt, drillFactor, deposit, cargo, cargoMax)` :
  - le chrono avance de `dt` ; seuil = `CONFIG.mining.interval (1,5 s) × drillFactor` ;
  - soute pleine ou gisement vide → chrono remis à 0, renvoie `null` ;
  - seuil atteint → chrono remis à 0, −1 sur le gisement, +1 en soute du type du gisement, renvoie ce type ;
  - gisement vidé → `quantity = 0`, `respawnTimer = CONFIG.mining.respawnTime (180 s)`, `reservedBy = null`.
- `updateDeposits(deposits, dt)` : un gisement épuisé décompte son chrono ; à ≤ 0, `quantity = maxQuantity`, chrono 0. Un gisement plein n'est pas modifié.
- Les gisements sont partagés avec les récolteurs ennemis (autre spec) : seul `reservedBy` les relie.

### 2.3 Boucle de minage du joueur (`gameplay.ts`, par pas fixe)
1. `updateDeposits`. `miningTarget` remis à null.
2. Menu : `B` (front montant) ou `Échap` menu ouvert bascule le menu. Le menu se ferme tout seul si le joueur n'est plus posé sur le pad.
3. Réparation du pad : si vivant, posé, sur le pad et coque < max : `+CONFIG.landing.padRepairRate = 2` PV/s.
4. Conditions de minage : joueur vivant, `F` maintenu, menu fermé, ET (posé OU en vol stationnaire). Vol stationnaire = non posé et vitesse ≤ `CONFIG.mining.hoverMaxSpeed = 8` m/s. Sinon chrono à 0.
5. Portée : posé → `mining.range` 20 m ; stationnaire → `mining.hoverRange` 50 m.
6. Aucun gisement à portée : rien (le message « Rien à miner ici… » vient du module d'extraction, §3).
7. Soute pleine : message « Soute pleine — rentrez vendre à la base » (warn, 2,5 s) une seule fois (drapeau réarmé quand de la place se libère).
8. Sinon `miningTarget = position du gisement` (cible du rayon extracteur), `stepMining` ; à chaque unité : événement `cargo:changed` et message « +1 fer (n/max) » (info, 1,2 s) ; si le gisement tombe à 0 : « Gisement épuisé » (warn, 2 s).
- Au `player:landed` : si un gisement est à portée → message « Gisement de fer (qté) — maintenez F pour miner » ; sinon si sur le pad → « Sur votre pad : réparation en cours — B pour le menu de la base ».
- À `player:destroyed` : soute vidée, événement `cargo:changed`, menu fermé.
- `upgrade:bought` : recalcul des stats ; coque : PV courants += écart de PV max ; `applyUpgrades` met à jour `player.maxHp`, `player.hp = min(hp, max)`, et `player.params` via `playerFlightParams(niveau moteur)`.
- `pickUp(type, n)` : ramassage de butin ; ajoute dans la limite de la soute ; renvoie la quantité prise (0 si plein).
- `fillHud` : cargo, cargoMax, crédits, maxShield.

### 2.4 Rendu du gisement (`DepositView`)
- Clone du modèle `deposit_<type>` (fer, cristal, plasma), posé à `position`, +Y aligné sur `dir`, spin autour de +Y = `(id × angle d'or) mod 2π` (stable).
- Échelle = 0,5 + 0,5 × ratio, ratio = quantité/max lissé (`smoothLevel`) ; plein = 1, moitié = 0,75. Caché à quantité 0, visible dès qu'elle redevient > 0.
- Plasma uniquement : matériaux émissifs clonés propres au gisement, intensité `1,5 + sin(3·t)`. Les autres types partagent les matériaux du modèle source (les originaux ne sont jamais modifiés).
- `dispose` : libère les matériaux clonés (pas les géométries), détache.

### 2.5 Pièges
- **Minage « impossible »** (DECISIONS J11 V2) : se poser à moins de 20 m d'un gisement était trop difficile ; d'où le minage en vol stationnaire (50 m, ≤ 8 m/s) et le message si F est maintenu sans rien à portée. Ne jamais supprimer cette voie.
- Les fronts montants (`B`, `Échap`, `G`, `V`, `M`) doivent être lus AVANT `input.poll()` qui les purge (bug « G ne marchait pas »).
- Les gisements sont tous sur Mineria : le marqueur « Mineria » est le seul guide visuel.

### 2.6 Critères d'acceptation (`mining.test.ts`, `deposit.test.ts`)
- Effectifs par type = `CONFIG.resources[type].deposits` ; deux appels → positions identiques ; tous sur la planète C, au-dessus de la mer, pente < 15° ; cordes ≥ 60 m ; quantités dans [min, max], ids uniques, chrono 0, `reservedBy` null.
- `nearestMinable` : 15 m trouvé, 25 m null, épuisé null. `stepMining` : 1,5 s → 1 unité ; foreuse 0,75 → 1,125 s ; soute pleine → null et chrono 0 ; vidage → `respawnTimer = 180`. `updateDeposits` : après 180 s, quantité restaurée.
- `DepositView` : clone positionné, +Y vers `dir` (y compris `dir` nul sans plantage), spin stable, échelle 1 / 0,75, visibilité selon quantité, échelle lissée monotone bornée, plasma pulsé, dispose propre.
- Visuel : en jeu, un gisement vidé rétrécit puis disparaît, réapparaît après 180 s.

---

## 3. Astéroïdes minables et rayon extracteur (`sim/asteroids.ts` partie minage, `extraction.ts`, `render/extractorBeam.ts`)

La génération des astéroïdes (ceinture autour de Mineria : 320, rayon 4–34 m ; champ épars : 110, rayon 8–60 m) est décrite dans la spec monde ;
ici seulement le minage, les collisions et le rayon.

### 3.1 Valeurs (`CONFIG.asteroids.mining`, `CONFIG.asteroids`)
| Clé | Valeur |
|---|---|
| `range` (distance vaisseau ↔ SURFACE) | 40 m |
| `interval` | 1,2 s |
| `yieldChance` | 0,55 |
| `weights` | fer 0,6 ; cristal 0,3 ; plasma 0,1 |
| `units` (extractibles, interpolés selon la taille) | 3 à 12 |
| `respawnTime` | 240 s |
| `maxSpeed` (vitesse relative max pour miner) | 25 m/s |
| `collisionDamage` | 0,5 PV par m/s d'impact au-delà de 8 m/s |

### 3.2 Règles
- `nearestMinableAsteroid` : astéroïde actif (units > 0, pas de chrono de respawn) dont la distance à la surface (centre − rayon) ≤ 40 m, le plus proche.
- `stepAsteroidMining(progress, dt, drillFactor, ast, cargo, cargoMax, rng)` : le chrono avance de `dt × drillFactor` (voir le piège de cohérence ci-dessous) ; à chaque `interval` : −1 unité ; tirage `rng() < 0,55` → une ressource selon les poids cumulés (un seul tirage pour le type) ajoutée si la soute n'est pas pleine ; renvoie le type, `"nothing"` (cycle sans gain : message « Fragment stérile »), ou `null` (pas de cycle). Épuisé → `respawnTimer = 240`, chrono 0. `while` : plusieurs cycles possibles par gros `dt`.
- `updateAsteroids` : réapparition après `respawnTime` (units = maxUnits).
- `collisionDamage(v)` : 0 sous 8 m/s, sinon `(v − 8) × 0,5`.
- Collision joueur (module `Extraction.collide`) : dégagement le long de la normale, rebond de 40 % de la vitesse normale (restituée), dégâts de cause « crash ».

**Piège de cohérence (à trancher par l'orchestrateur)** : au sol, `drillFactor` (0,75…) **réduit le seuil** (minage plus rapide) ; pour les astéroïdes le code actuel
**multiplie le temps accumulé** par `drillFactor` (donc une foreuse améliorée ralentit le minage d'astéroïde). C'est un défaut connu, non couvert par DECISIONS.
La reconstruction doit soit conserver ce comportement (fidélité), soit le corriger en divisant : préférer corriger (`dt / drillFactor`) et le consigner dans DECISIONS.

### 3.3 Module d'extraction (`Extraction.step`, F maintenu)
Ordre de décision à chaque pas :
1. Mise à jour des astéroïdes et de leurs cibles de combat ; collisions si vivant.
2. `combat.tractor = F maintenu ET en vol`. Cible du rayon = gisement miné par `Gameplay` (miningTarget) sinon cible d'aspiration du butin.
3. F relâché ou posé : chrono à 0, fin.
4. Un gisement est miné (stationnaire) : rayon dessus, pas d'aspiration, fin.
5. Sinon astéroïde minable ? Non : cible = butin aspiré ; s'il n'y en a pas, message (warn, au plus 1 / 3 s) « Rien à miner ici : survolez un gisement à basse altitude, ou approchez un astéroïde ».
6. Oui : **ancrage** (les astéroïdes sont fixes, le vaisseau tomberait) : la vitesse est corrigée de `−gravité·dt` puis amortie par `exp(−1,5·dt)`.
7. Vitesse > 25 m/s : « Trop rapide pour miner : ralentissez ». Soute pleine : « Soute pleine — rentrez vendre à la base ».
8. Sinon minage d'astéroïde, messages « +1 fer (n/max) » ou « Fragment stérile » ou « Astéroïde épuisé ».
- Aspiration du butin (`CONFIG.extractor`) : automatique sans touche dans `autoRange = 400` m ; avec F : `lootRange = 120` m ; vitesse d'aspiration `pullSpeed = 70` m/s + vitesse du vaisseau ; ramassage à `mining.lootPickupRange = 10` m ; conteneur refusé (soute pleine) ignoré `refuseDelay = 5` s. Le rayon s'affiche sur le conteneur le plus proche.
- Astéroïdes destructibles (cibles de combat à < 1 500 m, rafraîchies toutes les 0,5 s) : 1,2 PV par mètre de rayon, 60 % de chance de lâcher 1 à 3 unités ; détruit = épuisé jusqu'à respawn.

### 3.4 Visuel du rayon (`ExtractorBeam`)
Émetteur = point du vaisseau (0 ; −0,8 ; 1,5) en repère local, cible = gisement/astéroïde/butin. Éléments :
- ruban face caméra, largeur 1,6 m (émetteur) → 3 m (cible), additif : cœur clair, bords #5cffd0 → #39b8ff, bandes d'énergie défilant de la cible vers le vaisseau, ondulation 0,06 m ;
- 64 particules additives en spirale (rayon 1,5 m côté cible, torsion 4π), taille 0,3–0,6 m, 0,9 tour/s ;
- impact : disque pulsé (rayon 3 m) + anneau qui s'élargit en 0,8 s (boucle) ;
- fondu : 0→1 en 0,2 s, 1→0 en 0,25 s, tout masqué à 0 ;
- shaders avec les quatre chunks `logdepthbuf` ; `depthWrite` faux ; aucune allocation par frame ; `from = to` sans NaN ;
- constantes visuelles hors CONFIG (acceptées).

### 3.5 Critères d'acceptation (`asteroids.test.ts` partie minage, `extractorBeam.test.ts`)
Portée mesurée à la surface ; `stepAsteroidMining` avec `rng` injecté (tirage < 0,55 → ressource selon poids ; ≥ → « nothing ») ; respawn ; dégâts 0 à 8 m/s et 0,5 par m/s au-delà.
Rayon : invisible et intensité 0 au départ ; fondu ≈ 0,2 s / 0,25 s ; extrémités du ruban à < 0,1 m de `from`/`to` ; particules projetées dans [0, longueur] ; matériaux additifs, `depthWrite` faux, chunks logdepthbuf présents ; `dispose` sans erreur.

---

## 4. Base du joueur : structures, bâtiments, défenses

### 4.1 Structures de base (`entities/structure.ts`, `entities/base.ts`, `bases.ts`)
**Structure** : entité fixe (id, équipe, type, position, quaternion, rayon de collision, `hp`, `maxHp`, `alive`) avec modèle cloné.
- `damage(n, world)` : sans effet si morte ou n ≤ 0 ; PV plancher 0 ; à 0 : `alive = false`, pose détruite (enfoncée de 40 % de la hauteur du modèle le long de la verticale locale, inclinée de 8° autour de X), événement `entity:destroyed`. Renvoie true si elle vient d'être détruite.
- `repair(n)` : PV plafonnés à `maxHp` ; une structure détruite ressuscite dès que hp > 0 et restaure sa pose intacte.
- `dispose` : retrait de la scène seulement (matériaux/géométries partagés).

**Base** (groupe de structures posées sur un `BaseSite`, repère tangent est/nord/haut) :
| Structure | Modèle | PV (clé) | Rayon de collision | Slot (est, nord) m |
|---|---|---|---|---|
| QG joueur `hq` | `hq_player` | 1500 (`base.hqHp`) | 14 | (0, 40) |
| Pad `pad` | `pad` | 600 (`base.padHp`) | 25 (`landing.padRadius`) | (0, 0) |
| Hangar `hangar` | `hangar` | 800 (`base.hangarHp`) | 12 | (−45, 30) |
| QG ennemi `hq_enemy` (base B) | `hq_enemy` | 3000 (`enemyBase.hqHp`) | 16 | (0, 0) ; pad (0, −60) |

- Site : placement déterministe (`placementSeed` 99) sur terrain plat (pente < 5°, altitude > 10 m), côté jour au démarrage ; terrain aplani rayon plein 100 m + raccord 40 m (spec terrain).
- `padPose` : point du sol du pad + `gearHeight` (1,75 m) le long de la verticale, orientation du site. Le joueur réapparaît sur le pad, nez tourné vers le sud (`spawnPose`, rotation de π autour de Y).
- `isOnPad(pos)` : hauteur au-dessus du sol du pad < 30 m ET distance horizontale < 25 m (vrai au centre à 2 m ; faux à 30 m de rayon, faux au-dessus de 30 m).
- Éclairage nocturne : `setNight(n ∈ [0,1])` : lumière ponctuelle à 12 m au-dessus du pad, portée 80 m, intensité = `n × 60`, couleur bleue 0x66aaff (joueur) ou 0xff4422 (ennemi) ; matériaux émissifs = `0,4 + 2,1 × n` (seuls les matériaux déjà émissifs). `n` calculé par le jeu : `clamp(0,5 − 4 × (up · direction_soleil))`.
- `bases.ts` : construit les deux bases et les cibles de marqueurs (§7.2) ; erreur s'il n'y a aucun site sur A.

### 4.2 Bâtiments construits à l'achat (`baseBuildings.ts`, orchestrateur)
| Bâtiment | Déclencheur | Modèle | PV | Rayon | Slot (est, nord) |
|---|---|---|---|---|---|
| Batterie de missiles | `missileBattery ≥ 1` | `missile_battery` (+ `missile`) | 300 (`missileBattery.hp`) | – | (70, 45) |
| Générateur de bouclier | `baseShield ≥ 1` | `shield_generator` | 300 | 4 | (−25, 55) |
| Radar | `radar ≥ 1` | `radar_base` + `radar_dish` à +10 m, rotation 1,2 rad/s tant que debout | 250 (`radar.hp`) | 4 | (30, 75) |
| Raffinerie | `refineryLevel ≥ 1` | `refinery` | 400 (`refinery.hp`) | 9 | (−70, −10) |
| Drones | `repairDrones` = nb de drones | `repair_drone` | – | – | point d'attache (−55, −45) |
| Tourelles joueur (6 slots) | `defense.turrets` | (spec combat) | 200 × multiplicateur | – | (60,0) (−60,0) (40,60) (−40,60) (40,−50) (−40,−50) |

- `ensure(defense, refineryLevel)` est **idempotent** : construit seulement ce qui n'existe pas encore ; chaque structure est enregistrée comme cible (liste des structures du joueur + cible du système de combat) ; ses dégâts passent par le filtre du dôme.
- Un bâtiment détruit reste en place (pose détruite) et reste réparable ; il n'est pas reconstruit gratuitement.

### 4.3 Défenses et prix (`CONFIG.defenses`, `sim/baseDefense.ts`)
| Clé | Niveau départ | Niveaux max | Prix (achat n° 1, 2, …) | Effet |
|---|---|---|---|---|
| `turret` | 2 offertes (`base.startingTurrets`) | 6 (`turret.maxSlots`) | 400 chacune (`turret.price`) | +1 tourelle |
| `turretLevel` | 0 | 3 | 500 / 1200 / 2500 | multiplicateur 1 + 0,25 × niveau (dégâts, portée, PV) |
| `missileBattery` | 0 | 2 | 900 / 1800 | portée 1500 m, dégâts 60, salve toutes les 6 s, 1 puis 2 missiles par salve, vitesse 220, virage 2,5 rad/s, vie 10 s |
| `baseShield` | 0 | 3 | 1000 / 2200 / 4000 | dôme : capacité 500 / 1000 / 2000, régénération 20/s après 8 s sans dégât, rayon 120 m |
| `radar` | 0 | 2 | 600 / 1400 | alerte de raid 45 s à l'avance ; portée des marqueurs ennemis 2000 puis 5000 m ; niveau 2 : récolteurs visibles partout |
| `repairDrones` | 0 | 2 | 700 / 1500 | 10 puis 25 PV/s, hors combat (délai 5 s) |
| `refinery` (état dans `EconomyState`) | 0 | 2 | 800 / 2000 | prix de vente +15 % puis +30 % |

Fonctions pures :
- `createDefenseState()` : tourelles = 2, le reste 0.
- `defenseLevel(state, econ, key)` : `turret` → nombre de tourelles ; `refinery` → `econ.refineryLevel` ; sinon le champ.
- `defensePrice(...)` : tourelle → 400 tant que `turrets < 6`, sinon `null` ; autres → `prices[niveau]`, `null` au-delà.
- `buyDefense(...)` : refuse si prix null ou crédits insuffisants (crédits inchangés, jamais négatifs) ; sinon débite et incrémente (raffinerie : `econ.refineryLevel`).
- `turretMultiplier(niveau)` = 1 + 0,25 × max(0, niveau) → 1 / 1,25 / 1,5 / 1,75.
- `repairCost(structures)` : somme sur chaque structure de `ceil(PV manquants × 0,5)` (`base.repairCreditsPerHp`).
- `repairAll(econ, structures)` : deux passes — d'abord le QG, puis toutes les autres ; une structure est réparée en entier si `crédits ≥ coût` ; sinon réparation **partielle** avec les crédits restants (`floor(crédits / 0,5)` PV, soit 2 PV par crédit) puis arrêt ; renvoie `{hp, cost}` ; une structure détruite est ranimée par `repair()`.
- `updateBaseShieldMax(shield, niveau)` : `max = capacity[niveau − 1]` (0 sans dôme), `hp = min(hp, max)`.
- `absorbBaseShield(shield, dégât)` : le dôme absorbe d'abord ; renvoie le reste pour la structure ; `sinceDamage = 0` si dégât > 0.
- `regenBaseShield(shield, dt)` : `sinceDamage += dt` ; après 8 s : `hp += 20 × dt` plafonné à `max`.
- `droneRepair(structures, niveau, sinceCombat, dt)` : 0 si niveau 0 ou `sinceCombat < 5` ; sinon répare la structure la plus endommagée (vivante ou détruite) de `rate[niveau − 1] × dt` ; renvoie les PV réparés.

### 4.4 Gestionnaire de base (`baseManager.ts`, orchestrateur)
- `apply()` (appelé à chaque `defense:bought` et à l'init) : construit les tourelles manquantes (jusqu'à `defense.turrets`) ; réapplique le multiplicateur de niveau aux PV max des tourelles (les PV courants augmentent du même écart si vivante) et le met dans `playerMul` = dégâts, portée, PV ; `updateBaseShieldMax` ; `buildings.ensure` ; réglage ennemis : alerte de raid = 45 s si radar ≥ 1 sinon 0 ; portée de marqueur = 1200 m sans radar (`enemyRange[niveau − 1]` sinon) ; récolteurs à portée infinie au radar 2.
- Achat du dôme : `shield.hp = max` (rempli à l'achat). À l'init : dôme plein.
- Filtre de dégâts du joueur (appliqué à tout dégât sur une structure du joueur) : `sinceCombat = 0` ; si le générateur n'est pas debout ou dôme vide → dégât intégral ; sinon ondulation sur le dôme au point le plus proche et `absorbBaseShield`. **Le dôme ne protège que si le générateur est debout** (DECISIONS J9).
- Par pas : `sinceCombat += dt`, régénération du dôme, drones (cible visuelle = structure la plus endommagée), bâtiments (batterie), sauvegarde auto.
- `servicesOnline` = le QG est vivant. QG détruit : marché, chantier, achats de défenses **et** de raffinerie hors service ; l'onglet État (réparation) reste actif ; réapparition et tourelles continuent.

### 4.5 Drone de réparation (`entities/repairDrone.ts`, visuel seul)
Constantes visuelles (hors CONFIG) : au repos orbite à 12 m au-dessus du point d'attache, rayon 4 m, 0,5 rad/s, flottement ±0,3 m à 1,2 rad/s ; avec cible : vol à 12 m/s max, orbite à 6 m au-dessus de la cible (rayon 3 m, 1 rad/s), faisceau bleu additif (#4db3ff) scintillant à 20 rad/s ; faisceau caché au repos ; nez lissé (6/s), approche 4/s ; aucune allocation par frame. Les drones sont phasés (décalage de temps `i × 3`).

### 4.6 Dôme de bouclier (`render/shieldDome.ts` + `shield.vert/frag.glsl`)
Hémisphère translucide de rayon 120 m (64 × 32 segments) + jupe cylindrique de 5 m sous le sol ; shader Fresnel additif avec motif hexagonal (0,5 cellule/m) et scintillement (6 rad/s, profondeur 0,06) ; jusqu'à 8 ondulations simultanées (propagation 55 m/s, largeur 3 m, amplitude 0,6 m, durée 1,2 s) ; intensité proportionnelle à la charge `hp/max` ; invisible si générateur détruit ou charge nulle. Centre = sol du centre de base, +Y = verticale du site. `hit(point)` déclenche une ondulation.

### 4.7 Critères d'acceptation (`baseDefense.test.ts`, `base.test.ts`, `repairDrone.test.ts`)
- Tous les cas de §4.3 : état initial ; lecture des niveaux ; prix de tourelle fixe puis `null` à 6 ; prix par niveau puis `null` ; achat refusé sans crédits, refusé au max, débit exact, raffinerie via `econ` ; multiplicateurs 1/1,25/1,5/1,75 ; coût de réparation (3 PV → 2 crédits) ; `repairAll` complet, QG prioritaire, partielle avec peu de crédits, ranime les détruites ; dôme (max par niveau, baisse bride `hp`, absorption totale puis partielle, régénération seulement après 8 s) ; drones (niveau 0 → rien, délai 5 s, plus endommagée, détruite aussi, rien à réparer → 0).
- Base : 3 structures avec PV de CONFIG ; base ennemie 2 structures ; positions = slots dans le repère du site ; `padPose` ; `isOnPad` ; lumière (couleur, portée, hauteur) ; `setNight` (n × 60, 0,4 + 2,1 n) ; `damage` jusqu'à 0 (un seul événement) ; `repair` restaure la pose ; `Player.respawnAt`.
- Drone : clone ; repos à 12 ± 1 m ; avec cible ne dépasse pas 12 m/s par pas ; arrive à ~6 m et faisceau visible ; retour au repos faisceau invisible.
- Visuel : acheter le dôme affiche l'hémisphère ; un tir ennemi fait une ondulation ; détruire le générateur éteint le dôme.

---

## 5. Menu de base (`ui/baseMenu/*`)

### 5.1 Ouverture et fermeture
- `B` ouvre le menu **seulement si** le joueur est posé sur son pad ; sinon message « Menu de base : posez-vous sur votre pad » (warn, 2 s). `B` ou `Échap` ou le bouton « × » ferme. Fermé automatiquement si le joueur décolle ou meurt.
- À l'ouverture : `exitPointerLock` (la souris doit être libre), `refresh` de tous les panneaux. Pendant l'ouverture : contrôles de vol remis à zéro, F ignoré, messages masqués (`setHidden`), scanner 3D masqué.
- La touche `Échap` avec menu ouvert ferme le menu et **n'ouvre pas** la pause.

### 5.2 Mise en page
```
+--------------------------------------------------------------+
| BASE — Terra                         1 250 cr             [x]  |  en-tête
| [Marché] [Chantier] [Défenses] [Économie] [État]               |  onglets
|--------------------------------------------------------------|
|  contenu de l'onglet actif (défilement vertical)               |
+--------------------------------------------------------------+
```
- Overlay plein écran `position: fixed`, **z-index 20** (au-dessus du HUD, sinon le menu passe dessous : piège DECISIONS J9), fond rgba(0,10,14,0.55), `pointer-events: none` sur le fond et `auto` sur le panneau (largeur min(900px, 92vw), hauteur min(600px, 86vh)).
- Police monospace 14 px ; cadre cyan rgba(90,220,255,0.45), rayon 6 px, ombre cyan légère ; fond panneau rgba(2,14,20,0.92) ; titre #6ee7ff (espacement 2 px) ; crédits #8ee6c8 alignés à droite.
- Onglet actif : texte #6ee7ff, fond cyan 12 %. Boutons : fond cyan 10 %, bordure cyan 45 %, désactivé à 40 % d'opacité. Les onglets J9 n'existent que si `defense` et `structures` sont fournis (rétrocompatibilité : sans eux, 2 onglets seulement). Onglet par défaut : Marché.
- Feuille de style injectée une fois, retirée au dernier `dispose`.
- Formatage des crédits : « 1 250 cr » avec espace fine insécable U+202F entre milliers, arrondi, signe moins pour le négatif.

### 5.3 Onglets
- **Marché** : une ligne par ressource (nom en minuscules, quantité « n u », prix « p cr/u » avec bonus de raffinerie, total de ligne) + bouton « Vendre » ; pied : « Soute : n u » et « Tout vendre ». Une vente réussie émet `credits:changed`, `cargo:changed` et un message « +X crédits ». Vente à 0 gain : aucune émission.
- **Chantier** : grille de cartes (≥ 240 px) une par amélioration : titre, « niveau x/3 », effet « actuel → suivant » (« → max » au dernier niveau), prix ou « — », bouton « Améliorer ». Formats d'effet : moteurs « +20 % » ; foreuse « ×0,75 » (virgule, 2 décimales) ; les autres valeur brute. Achat réussi : `upgrade:bought`, `credits:changed`, message « Coque au niveau 2 ».
- **Défenses** : grille de 5 colonnes (14 em, 4 em, flexible, 7 em, 8 em) : nom, niveau « n/max », effet du prochain niveau, prix, bouton (« Construire » pour tourelle, « Acheter » sinon). Lignes : Tourelle anti-vaisseaux, Niveau des tourelles, Batterie de missiles, Bouclier de base, Radar, Drones de réparation. Textes d'effet : « +1 tourelle (3/6) » ; « Tourelles +25 % de puissance » ; « 1 missile par salve » / « 2 missiles par salve » ; « Dôme de bouclier : 500 PV » ; « Alerte raid 45 s, détection 2000 m » ; « Réparation hors combat : 10 PV/s » ; « maximum atteint » au max.
- **Économie** : ligne Raffinerie (« Construire » à 0, « Améliorer » ensuite ; effet « Vente raffinée : +15 % ») + tableau des prix de vente courants « fer 11 cr/u »…
- **État** : une ligne par structure (nom lisible : QG, Pad, Hangar, Tourelle, Batterie de missiles, Générateur de bouclier, Radar, Raffinerie…) avec barre de PV, « hp / max PV » ou « DÉTRUIT » (rouge #ff9c9c) ; pied « Coût : N cr » ou « Aucune réparation nécessaire » + bouton « Tout réparer » (désactivé si coût 0 ou crédits 0) ; réussite → `base:repaired`, `credits:changed`, message « Base réparée : +N PV ». Les lignes sont reconstruites à chaque refresh (le nombre de structures varie). **Toujours actif, même QG détruit.**
- Hors ligne (QG détruit) : bandeau rouge « QG détruit — services hors ligne » dans Marché, Chantier, Défenses (et Économie : boutons désactivés) ; tous leurs boutons désactivés, même si les crédits suffisent.

### 5.4 Critères d'acceptation (`baseMenu.test.ts`, `baseMenuJ9.test.ts`)
`formatCredits` (0, 1 250, 1 234 567, arrondi, négatif) ; `upgradeEffectText` (coque niveau 0 et max, moteurs en %, soute, armes, bouclier, foreuse « ×0,75 ») ; 5 onglets dans l'ordre avec `defense`+`structures`, 2 sans ; clic onglet = panneau affiché et autres masqués ; boutons Améliorer désactivés sans crédits, activés avec ; hors ligne : bandeau + boutons désactivés, masqué en ligne ; onglet État actif hors ligne ; réparation débite et émet.
Visuel : ouvrir B sur le pad : le menu est au-dessus du HUD, la souris est libre, aucun message flottant derrière.

---

## 6. ATH / HUD holographique (`ui/hud.ts`, `hudParts.ts`, `hudStyle.ts`, `hudData.ts`)

### 6.1 Rôle
Afficher l'état du vol, des systèmes et de l'économie en DOM. Mise à jour limitée à `CONFIG.hud.refreshRate = 15` Hz ; chaque champ n'est réécrit que si sa valeur a changé (cache clé → valeur).

### 6.2 Contrat d'entrée `HudData`
speed (m/s) ; altitude (m, `Infinity`/non fini → « — ») ; verticalSpeed (m/s, + = monte) ; gearDown ; landed ; hull, maxHull ; flightAssist ; shield, maxShield ; boost 0..1 ; cargo (3 types), cargoMax ; credits ; threat (1..5) ; nearestName (ou null), nearestDistance ; baseShield, baseShieldMax ; baseStatus (`ok`/`attack`/`hqDown`) ; missiles, missilesMax ; heat 0..1 optionnel.
Remplissage par morceaux : `fillPlayerHud` (vol, coque, boost, planète proche) ; `Gameplay.fillHud` (soute, crédits, maxShield) ; `Warfare.fillHud` (bouclier vaisseau, menace, dôme, statut de base : `hqDown` si QG mort, sinon `attack` si une structure a été touchée depuis < 5 s, sinon `ok`) ; `Extras.fillHud` (missiles, chaleur, zone géante gazeuse). Valeurs initiales : `createHudData` (menace 1, boost 1, train sorti, posé, soute max = `ship.cargo`, crédits = `startingCredits`).

### 6.3 Disposition (quatre panneaux inclinés en perspective)
```
+--------------------------------------------------------------------------+
| [minicarte 200x200]   NAVIGATION               OPÉRATIONS                 |
| (haut gauche, 44px)   Terra — 850 m           CRÉDITS   1250             |
|                       (panneau .tl, left 232)  MENACE    2                 |
|                                                SOUTE     7/20 (fer 5, ...)|
|                                                BASE      OK               |
|                                                DÔME      [#######---]     |
|                          messages (top 18 %, centrés)                     |
|                              +        (réticule central + indicateurs)   |
|                       [   scanner 3D (340x190), bas centre   ]            |
| VOL                                           SYSTÈMES                    |
|  ( jauge de vitesse circulaire )              COQUE     [########--]      |
|  ALT   120   V/S  -3,2   TRAIN  SORTI         BOUCLIER  [#####-----]      |
|  (POSÉ)                                       BOOST     [##########]      |
|                                               CHALEUR   (si > 1 %)        |
|          Vaisseau d'après le S-32 Kite... (CC BY 4.0) — bas, #credits     |
+--------------------------------------------------------------------------+
```
Positions : `.bl` bas 22 / gauche 22 ; `.br` bas 22 / droite 22 ; `.tr` haut 22 / droite 22 ; `.tl` haut 22 / gauche 232 (sous/à côté de la minicarte). Chaque panneau a un titre à losange « ◆ VOL / SYSTÈMES / OPÉRATIONS / NAVIGATION » (10 px, espacement 0,35 em, filet cyan).

### 6.4 Contenu et règles d'affichage
- **Vitesse** : nombre arrondi au centre de la jauge, « M/S », mention « ASSIST » / « LIBRE » (assistance de vol).
- **Jauge circulaire** : arc de 270° partant de 225° (dégradé conique #5fd8ff → #b8f0ff, reste 12 % d'opacité) ; ratio = `sqrt(clamp(vitesse / 1000, 0, 1))` (lisible à basse vitesse, sature au boost spatial) ; graduations tous les 13,5° (traits de 1,5°) ; lueur cyan.
- **ALT** : arrondie, « — » si non finie. **V/S** : une décimale (virgule non requise), couleur selon la **descente** : montée ou descente < 4 m/s = vert #7f7 ; 4 ≤ d < 6 = orange #fb4 ; ≥ 6 = rouge #f55 (`CONFIG.hud.verticalSpeedWarn = 4`, `verticalSpeedDanger = 6`). **TRAIN** : « SORTI » si `gearDown`, « RENTRÉ » sinon (piège : était inversé). Libellé « POSÉ » visible seulement si posé.
- **COQUE** : barre ; couleur de vert (teinte 120) à rouge (teinte 0) en fonction de `min(1, ratio / 0,3)` : donc vert pur au-dessus de 30 %, dégradé en dessous. **BOUCLIER** : barre bleue #7fb6ff, ligne masquée si `maxShield = 0`. **BOOST** : barre ambre #ffc14a. **CHALEUR** : barre dégradé orange → rouge, masquée si ≤ 1 %, clignote à ≥ `CONFIG.reentry.critical = 0,7`.
- **CRÉDITS** : entier arrondi. **MENACE** : niveau borné 1..5, couleur 1 vert #7f7, 2 jaune #ff5, 3 orange #fa0, 4–5 rouge #f55. **SOUTE** : « total/max (fer a, cristal b, plasma c) ». **BASE** : OK (vert) / ATTAQUÉE (rouge, clignote 1 Hz, classe `blink`) / QG DÉTRUIT (rouge fixe). **DÔME** : barre masquée si `baseShieldMax = 0`, ratio borné [0, 1].
- **NAVIGATION** : « Nom — distance » (`formatDistance` : « 850 m » sous 1 km, « 1,2 km » au-dessus, virgule, une décimale) ou « Espace profond » si `nearestName` nul. (Piège : la clé de cache omettait la distance et l'affichage restait figé.)
- Réticule central : croix 6 px cyan à 70 % (hors viseur flottant, qui est une autre brique).

### 6.5 Style visuel (hudStyle)
- Police monospace (Consolas / DejaVu Sans Mono) 12 px, texte #d8f4ff ; couleur d'accent = cyan du scanner `#5fd8ff` (rgb 95, 216, 255).
- Conteneur `perspective: 1100px`, origine 50 % 45 % ; chaque panneau = verre : dégradé 160° cyan 16 % → bleu nuit 62 % → 35 %, bordure cyan 45 %, ombre extérieure et intérieure cyan, `backdrop-filter: blur(3px)`, coins coupés (14 px en haut-gauche et bas-droite, `clip-path`), ombre de texte cyan.
- Lignes de balayage fixes (traits cyan 7 % tous les 3 px) + bande lumineuse qui descend en 5 s en boucle ; animation d'allumage à l'apparition (0,9 s, flou + sur-luminosité) ; léger scintillement toutes les 7 s.
- Barres : parallélogrammes (skew −24°), 132 × 9 px, segmentées par masque (9 px plein / 2 px vide), lueur de la couleur courante, transition 0,2 s.
- **Inertie** : la scène (`.stage`) recule en profondeur (`translateZ`) à l'accélération et avance au freinage : `accel = Δvitesse/Δt`, cible = `clamp(accel/120, −1, 1)`, lissage `sway += (cible − sway) × min(1, 6·dt)`, décalage = `−sway × 40` px.
- **Alerte coque** : si `0 < coque/max < 0,3` → classe `damaged` : bordures et lueurs rouges (rgba 255,70,60), animation de parasites (scintillement d'opacité 0,6 s par paliers).
- Feuille de style globale unique (id `hud-style`), comptée par le nombre de HUD vivants, retirée au dernier `dispose`. `pointer-events: none` partout.

### 6.6 Pièges (DECISIONS)
- **Libellés absents** : les helpers `row()`/`barRow()` renvoyaient l'élément de valeur et seul celui-ci était ajouté au panneau, d'où des valeurs sans libellés ni barres. Correctif : `lineOf(el)` remonte à la ligne `.row` complète. À reproduire : tout panneau reçoit des **lignes** complètes.
- Train inversé ; cache de la planète sans la distance (cf. ci-dessus).
- Menu de base sous le HUD (z-index) ; messages visibles derrière le menu (masqués tant qu'il est ouvert).
- Panneau « NAVIGATION » placé à left 232 px pour ne pas recouvrir la minicarte (200 px + 8).

### 6.7 Critères d'acceptation (`hud.test.ts`, happy-dom)
`verticalSpeedLevel` (montée ok, descente douce ok, −4 exactement = warn, −6 = danger) ; `formatDistance` ; `threatColor` (1 vert, 2 jaune, 3 orange, 4–5 rouge) ; statut de base : OK vert, ATTAQUÉE avec classe `blink`, QG DÉTRUIT rouge sans clignotement, changement réécrit texte et classes ; dôme masqué à 0, ratio reflété, borné ; menace bornée 1..5 avec couleur.
Visuel : tous les panneaux montrent libellé + valeur ; le train affiche SORTI posé ; coque à 25 % rend les panneaux rouges et instables ; la jauge de vitesse remplit ≈ 50 % de l'arc vers 250 m/s.

---

## 7. Marqueurs, messages, minicarte, scanner 3D

### 7.1 Messages (`ui/messages.ts`)
- `MessageQueue` (logique pure) : durée par défaut `CONFIG.messages.defaultDuration = 3` s ; `maxVisible = 4` : au-delà, le plus ancien est retiré ; un message de même texte et même `kind` déjà actif est **rafraîchi** (durée remise) au lieu d'être dupliqué ; `update(dt)` retire les expirés et renvoie true si la liste a changé ; ids croissants.
- DOM : conteneur centré, `top: 18 %`, colonne, interligne 4 px, sans pointer-events ; texte gras avec ombre ; couleurs info #fff, warn #fb4, danger #f55 ; fondu sur les 0,5 s finales (opacité = min(1, reste/0,5)) ; `setHidden` masque sans perdre la file.
- Messages issus de l'intégration : mort « Vaisseau détruit — cargaison perdue » (danger, 3 s ; variantes « Désintégré à la rentrée atmosphérique », « Écrasé par la pression de la géante gazeuse »), « Posé sur <planète> » (2 s), impacts « Impact : −N PV » (1,5 s), « Contact avec l'eau ! », assistance de vol ACTIVÉE/DÉSACTIVÉE (1,5 s). Briefing de nouvelle partie : 3 messages de 12 s au premier `player:spawned` si aucune sauvegarde n'existe.
- Critères (`messages.test.ts`) : durée par défaut et décrément ; expiration après 3,01 s ; 5 push → 4 actifs ; dédoublonnage ; `update` true seulement en cas de retrait ; ids croissants ; durée explicite respectée.

### 7.2 Marqueurs (`ui/markers.ts`, `markerTargets.ts`, `bases.ts`)
- Cible = {libellé, type, position monde, distance min, distance max}. `projectMarkers` calcule pour chaque cible visible (distance entre min et max) : position écran si devant la caméra et dans [−1,1]² ; sinon point collé au bord via `edgePlacement`, avec inversion de direction si la cible est **derrière** la caméra. Marges de bord : 40 px en X, 130 px en Y (les marqueurs hors écran restent entre les panneaux).
- `edgePlacement(nx, ny, largeur, hauteur, marge, out, margeY)` : pur ; direction nulle → centre ; direction non normalisée donne le même point ; angle = `atan2(ny, nx)` ; vers la droite → x = largeur − marge, y = hauteur/2.
- Rendu : pool d'éléments DOM (losange 10 px tourné à 45°, étiquette « Nom — distance » sous le losange si à l'écran, côté intérieur sinon ; chevron triangulaire hors écran orienté du centre vers le marqueur, décalé de 14 px). Opacité 0,9. Couleurs : base #5ad1ff, QG ennemi #ff5a4a, planète #e8e8e8 (losange **contour**), ennemi #ffa040 (losange plein). Éléments en trop cachés ; écritures conditionnelles par cache.
- Cibles fixes : « Base » (pad joueur, min 60 m, max ∞), « QG ennemi » (min 150 m), les trois planètes (min = atmosphère 1600 + 400 = 2000 m), « Tempestas » (min = 4000 + 900 + 600 m). Cibles dynamiques : chasseurs et récolteurs ennemis (« Chasseur », « Récolteur », type ennemi, max = portée radar : 1200 m sans radar, 2000/5000 m niveaux 1/2, récolteurs infinis au niveau 2) et « Convoi » (max 8000 m).
- Critères (`markers.test.ts`) : les six cas `edgePlacement` ci-dessus. Visuel : marqueur derrière soi collé au bord avec chevron dans la bonne direction.

### 7.3 Minicarte (`ui/minimap.ts`, `minimapProject.ts`)
- Canvas 2D de `CONFIG.minimap.size = 200` px CSS, net en `devicePixelRatio`, position absolue top 44 px / left 8 px, fond rgba(0,12,4,0.55), cadre cyan rgba(110,231,255,0.7), rayon 4 px. Vue de dessus (plan XZ ; +X droite, +Z bas), centre monde (8000, 3000), demi-largeur `range = 9500` m. Redessin limité à `refreshRate = 10` Hz. Touche `M` bascule la visibilité (visible par défaut).
- Projection (pure) : `px = size/2 + (x − cx)/range × size/2`, idem pour z ; `worldToMinimap` renvoie false hors cadre (sortie remplie quand même) ; `clampToEdge` ramène un point sur le bord du carré réduit de la marge le long du rayon centre → point ; `planetRadiusPx = max(minPx, rayon/range × size/2)`.
- Ordre de dessin : planètes (disque teinté = moyenne de grass/rock/oceanShallow de la palette, anneau d'atmosphère rayon × 1,3, nom 10 px dessous), bases (carré de 6 px : joueur #4ade80, ennemi #f87171), récolteurs et convois (point orange #fb923c ; les convois sont dessinés comme récolteurs par l'implémentation actuelle bien que le type « convoy » existe), chasseurs (point rouge #ef4444), joueur en dernier (flèche cyan #6ee7ff orientée par la direction, toujours visible : ramenée au bord, marge 8 px ; disque si pas de direction).
- Les ennemis ne s'affichent que dans la portée radar (cohérent avec les marqueurs) ; 32 entités ennemies max pré-allouées ; aucune allocation par redessin ; tolérant au contexte 2D nul (tests happy-dom).
- Critères (`minimap.test.ts`, `minimapProject.test.ts`) : taille CSS et placement ; netteté = size × dpr ; visible par défaut, `toggle`/`setVisible` ; update limité (dessin au 1er appel, ignoré à +0,01 s, redessin au-delà de 0,1 s) ; contexte nul sans exception ; `dispose` idempotent ; centre au milieu ; +X droite, +Z bas ; proportionnalité ; hors cadre false ; `clampToEdge` intérieur inchangé / extérieur sur le bord direction conservée / coin ; rayon de planète et minimum.

### 7.4 Scanner 3D (`render/scanner3d.ts`, `scannerFeed.ts`)
- **Principe** : radar 6DDL « à la Elite Dangerous » : disque de rayon 1 dans le plan XZ de sa propre scène, centré sur le vaisseau, orienté selon le vaisseau (avant du vaisseau = haut de l'incrustation). Caméra perspective fov 30° en (0 ; 1,35 ; 2,75) regardant (0 ; −0,12 ; 0,08), rapport = largeur/hauteur.
- **Incrustation** : après le rendu principal, `viewport + scissor` aux dimensions `CONFIG.scanner` (340 × 190 px CSS, centré, `bottom = 24` px), `autoClear` désactivé, `clearDepth`, rendu, puis **restauration** du viewport, du scissor, du test scissor et de `autoClear`. Rien ne se passe si `visible = false`. Masqué si un menu/écran modal est ouvert ou si le joueur est mort.
- **Repère** : `scannerPoint(posVaisseau, quatVaisseau, point, portée, out)` : relatif = (point − vaisseau) ramené dans le repère du vaisseau (inverse du quaternion ; vaisseau : +Z avant, +Y haut, −X droite) ; scène : x = −rel.x, y = rel.y, z = −rel.z, le tout divisé par `CONFIG.scanner.range = 2500` m ; si la norme dépasse 1 : ramené à norme 1 (direction conservée) et renvoie true (« au bord »). Devant (+Z monde, vaisseau identité) → z scène < 0 ; à droite (−X monde) → x > 0 ; au-dessus → y > 0 ; mi-portée → norme 0,5, false.
- **Décor** : disque #04141c translucide 0,55 (`depthWrite` faux) ; trois anneaux cyan #5fd8ff aux rayons 1/3, 2/3, 1 (opacités 0,25 / 0,25 / 0,6) ; croix fines (0,18) ; secteur de champ ±35° (0,35) ; triangle du vaisseau au centre (pointe −Z) ; anneau blanc de verrouillage pulsant à 1 Hz (échelle 1 + 0,3 × (0,5 + 0,5 sin 2πt)).
- **Contacts** : pool pré-alloué de `maxContacts = 64` (marqueur + tige + pied). Marqueur octaèdre (rayon 0,035) — cube pour les bases — couleur par type : chasseur #ff3b3b, récolteur #ff9a3c, astéroïde #9a8f80 (échelle 0,55, opacité 0,7), butin #4ade80, base #6ee7ff, QG ennemi #ff3b3b, planète #c8d6e5 (marqueur 0,06 **toujours au bord**, horizontal, sans tige), missile #ffe14a. Tige verticale du plan (y = 0) au marqueur, même couleur à 60 %, petit point (rayon 0,012) au pied. Hors portée : opacité 0,45 et **sans tige**. Au-delà de 64 contacts : ignorés.
- **Alimentation** (`ScannerFeed`, par ordre de priorité, les astéroïdes en dernier) : planètes, bases, chasseurs/récolteurs dans la portée radar, cargos de convoi, missiles actifs, butin et astéroïdes à ≤ 2500 m ; `locked` = id de la cible verrouillée des missiles.
- Matériaux three standards, depth buffer logarithmique natif ; aucune allocation par frame ; `dispose` libère géométries et matériaux.
- Critères (`scanner3d.test.ts`) : les six cas de `scannerPoint` (dont lacet de 90°) ; `shown = min(count, max)` ; marqueurs au-delà du max masqués ; marqueur au bon point ; contact au bord sans tige ; contact verrouillé → anneau visible, sinon masqué ; `render()` restaure viewport / scissor / autoClear ; `render()` sans effet si masqué ; `dispose` sans erreur. Visuel : un chasseur au-dessus apparaît avec tige montante, derrière = bas du disque ; une planète toujours sur le bord.

---

## 8. Pause, victoire, crédits

### 8.1 Pause (`ui/pause.ts`)
- Overlay plein écran (flou de fond rgba(0,8,12,0.6)) avec boîte 420 px min : titre « PAUSE » (#6ee7ff, espacement 4 px), tableau des commandes, boutons « Reprendre », « Son : activé/coupé » (bascule), « Nouvelle partie » (confirmation `confirm()` « Effacer la sauvegarde et recommencer ? » puis `clearSave` + rechargement de la page), mention « Vaisseau d'après le S-32 Kite de madashstudio (CC BY 4.0) ».
- Commandes affichées (AZERTY) : Souris, Z/S poussée, Q/D roulis, A/E lacet, ←/→ latéral, Espace/Ctrl vertical, Maj boost, clic gauche tir, clic droit/R missile, M minicarte, F miner/ramasser, G train, V assistance, B menu de base, Échap pause.
- Ouverture : `Échap` (hors menu de base) **ou** perte du pointer lock hors menu ouvert et hors écran modal (Chrome ne transmet pas Échap sous pointer lock : la perte du verrou **est** le signal). À l'ouverture, `exitPointerLock` ; en pause, la simulation ne tourne pas (le pas fixe retourne tôt).
- Piège : pas de `z-index` explicite (placée après le HUD dans le DOM) ; ne pas lui donner une valeur inférieure à 20 (menu) ni à 30 (victoire) si elles peuvent coexister.

### 8.2 Victoire (`ui/victory.ts`)
- Déclenchement : QG ennemi détruit → événement `victory` → **3 s** de délai (explosion, message) → affichage + `exitPointerLock`. À partir de là plus de spawns ni de raids, tourelles ennemies sans réapparition, butin de 2000 crédits (spec ennemis).
- Overlay `z-index: 30`, `pointer-events: auto` **seulement ouvert** (fermé : `display: none` — sinon il intercepte le clic de capture de la souris), fondu d'opacité 0 → 1 en 0,6 s (deux temps : `display`, puis classe `open` à l'image suivante). Titre « VICTOIRE » (28 px, espacement 8 px), sous-titre « Le QG de Kharon est détruit », tableau à 4 lignes, boutons « Continuer » (ferme, partie sans ennemis) et « Nouvelle partie ».
- Statistiques : durée (cumulée tant que `won` est faux), vaisseaux ennemis détruits (événements `entity:destroyed` d'équipe ennemie présents dans la liste des vaisseaux), crédits gagnés (somme des hausses de crédits, ventes et butin), structures du joueur perdues.
- Formats : `formatDuration` : < 60 s → « 45 s » ; < 1 h → « 12 min 05 s » ; sinon « 1 h 02 min » ; secondes **tronquées** ; négatif / non fini → « 0 s ». `formatNumber` : séparateur de milliers U+202F ; négatif / non fini → « 0 ». Crédits affichés « N cr ».
- Critères (`victory.test.ts`) : les trois groupes de formats ; `show` remplit 4 valeurs et rend visible ; titre et sous-titre ; `isOpen` faux avant `show` ; `hide` ferme ; « Continuer » appelle `onContinue` une fois et ferme ; « Nouvelle partie » idem ; `dispose` retire l'overlay ; feuille de style injectée une seule fois pour deux instances ; fermé = non affiché.

### 8.3 Crédit permanent
`index.html` contient `#credits` : « Vaisseau d'après le S-32 Kite de madashstudio (CC BY 4.0) » en bas centré, 10 px monospace, 35 % d'opacité, `pointer-events: none`, visible en permanence (exigence de licence). `#ui` : conteneur plein écran `pointer-events: none` ; `#loading` : « CHARGEMENT… » plein écran noir jusqu'à la fin du chargement ; `#app` accueille le canvas.

---

## 9. Audio procédural (`audio/sfx.ts`, `gameAudio.ts`)

Aucun fichier audio : tout est synthétisé WebAudio. Gain maître 0,6 derrière un compresseur dynamique (limiteur) ; coupure = rampe linéaire de 0,1 s vers 0. Sans `AudioContext` (tests, bun) : **tous les appels sont des no-op sans exception**. Le contexte se crée et se reprend sur geste utilisateur (`pointerdown`, `keydown`).

| Son | Synthèse | Gain / durée |
|---|---|---|
| Moteur (boucle) | bruit blanc 2 s → passe-bas ; + oscillateur dent de scie 50 Hz → même gain ; coupure du filtre = `(200 + 900 × poussée) × (1,8 si boost)` ; fréquence oscillateur = `50 + 40 × poussée` ; gain = `0,05 + 0,25 × poussée` ; rampes `setTargetAtTime` constante 0,08 s | continu, poussée = max(|poussée|, 0,5 × |vertical|) si en vol, 0 posé |
| Vent (boucle) | bruit → passe-bande ; fréquence = `300 + 4 × vitesse` ; gain = `min(0,4 ; densité × vitesse / 400)` | continu |
| Laser | oscillateur carré : joueur 1800 → 400 Hz, ennemi 900 → 200 Hz sur 0,12 s ; gain 0,3 × atténuation | 0,15 s |
| Explosion | bruit → passe-bas 800 → 80 Hz exponentiel ; durée 0,8 s × max(0,1 ; taille) ; gain 0,8 × atténuation ; taille = max(1, taille/3) | 0,8 s × taille |
| Impact | bruit → passe-haut 1200 Hz ; gain 0,35 × atténuation | 0,04 s (anti-rafale : 50 ms mini entre deux) |
| Ramassage | deux sinus 660 Hz puis 990 Hz | 0,12 et 0,14 s, crête 0,2 |
| Alerte raid | sirène carrée ×3 cycles de 0,5 s : 600 Hz puis 900 Hz | 3 × 0,5 s, crête 0,12 |
| Alerte dégâts | carré 160 → 120 Hz | 0,18 s, crête 0,2 (anti-rafale : 0,6 s mini) |
| Alerte info | sinus 440 Hz | 0,12 s, crête 0,15 |

- Atténuation par la distance : `gain = 1 / (1 + distance / 150)` ; l'auditeur = position de la caméra.
- Pont `GameAudio` : tirs (`onShot`), explosions (`onExplosion`), impacts (`onImpact`), butin (`onPickup`) du système de combat ; événements `raid:warning`/`raid:started` → alerte raid ; `player:destroyed` → explosion de taille 2 à distance 0 ; `player:damaged` → alerte dégâts ; `update` par frame (moteur : seulement vivant et non posé ; vent : densité d'air et vitesse) ; `toggleMute()` renvoie l'état coupé (utilisé par la pause).
- Critères (`sfx.test.ts`) : sans `AudioContext`, construction et tous les appels sans effet ni exception ; avec un faux `AudioContext` injecté, `resume()` crée contexte, boucles moteur/vent et bruit ; `laser()`/`explosion()` créent des nœuds ; mute. Vérification à l'oreille : moteur plus aigu en boost, vent audible en piqué dans l'air, silence dans le vide hors moteur.

---

## 10. Sauvegarde (`save.ts`) et restauration

### 10.1 Format
Clé `localStorage` : `trois-planetes/save`. JSON, **version 1** :
- `version` : 1 ;
- `credits` : nombre fini ≥ 0 ;
- `upgrades` : objet avec une clé numérique ≥ 0 pour **chacune** des clés de `CONFIG.upgrades` (hull, engine, cargo, weapon, shield, drill) ;
- `refineryLevel` : nombre fini ≥ 0 ;
- `defenses` : objet avec `turrets`, `turretLevel`, `missileBattery`, `baseShield`, `radar`, `repairDrones` (nombres finis ≥ 0) ;
- `enemy` : `treasury`, `delivered` (nombres finis ≥ 0) — la menace est **recalculée** depuis `delivered`.
Non sauvegardés : soute, position, état des gisements/astéroïdes, PV des structures, statistiques de victoire, mute, visibilité de la minicarte (une partie rechargée repart sur le pad, base réparée).

### 10.2 Contrat
- `saveGame(data, store?)` : écrit ; renvoie false sans stockage ou en cas d'exception (quota, mode privé) ; jamais de lancement d'exception.
- `loadGame(store?)` : renvoie les données ou `null` si absent, JSON invalide, autre version, champ manquant ou invalide (validation stricte de tous les champs ci-dessus). Une sauvegarde invalide est **ignorée** (nouvelle partie).
- `clearSave(store?)` : supprime la clé. Le stockage est injectable (`getItem`/`setItem`/`removeItem`) pour les tests.
- **Lacune connue** : la validation n'impose pas de borne supérieure sur les niveaux (un niveau > max donne des valeurs de repli via « ?? »). Une reconstruction peut borner (`min(niveau, max)`) ; le noter dans DECISIONS.

### 10.3 Quand sauvegarder / restaurer (`BaseManager`)
- Sauvegarde : toutes les `15 s`, à `upgrade:bought`, `defense:bought`, `base:repaired`.
- Restauration au démarrage, **avant** `apply()` : crédits, niveaux d'amélioration, raffinerie, défenses ; `applyUpgrades` ; trésor et total livré de l'ennemi (`deliver(econ, delivered)` pour recalculer la menace, puis `treasury` réécrit). Sans sauvegarde : briefing de 3 messages au premier `player:spawned`.
- Nouvelle partie : `clearSave()` puis rechargement complet de la page.
- Critères (`save.test.ts`) : aller-retour identique ; rien / JSON invalide / autre version / champ manquant → `null` ; `clearSave` efface ; sans stockage rien ne lève.

---

## 11. Pièges transversaux (synthèse)
1. HUD : libellés absents faute de ligne complète (`lineOf`) ; train inversé ; cache de la planète sans distance.
2. Menu de base sous le HUD (z-index) et messages visibles derrière : z-index 20, messages masqués menu ouvert, scanner masqué.
3. Fronts montants lus avant `input.poll()` (G ne marchait pas).
4. Minage « impossible » : portée de 20 m au sol difficile à tenir → vol stationnaire 50 m/8 m/s ; message d'aide si F sans cible.
5. Échap sous pointer lock : détecter la perte du verrou, mais pas quand un menu ou un écran modal est ouvert.
6. Overlay de victoire fermé : ne doit pas rester en `pointer-events: auto` (bloque la capture souris).
7. Le dôme n'agit que si le générateur est debout ; QG détruit = marché/chantier/achats hors ligne mais réparation possible.
8. Rayon extracteur : ancrage nécessaire sur les astéroïdes fixes ; aspiration du butin automatique (400 m) et vitesse relative au vaisseau.
9. Tests dépendant de CONFIG : ne jamais figer 10/5/2 gisements ni d'anciens prix.
10. `game.ts` ≤ 300 lignes : toute intégration nouvelle va dans un module dédié (`extras.ts`, `gameplay.ts`, `baseManager.ts`).
11. Contexte WebGL/2D/Audio absents en test : toutes les briques tolèrent leur absence.

---

## 12. Découpage en tickets

Convention : un ticket = un seul sujet, 1 à 3 fichiers (+ son test), critères vérifiables par `timeout 180 bun run check`. Les tickets « [ORCH] » sont à faire par l'orchestrateur lui-même (intégration, ambiguïté ou transversalité). Les valeurs viennent de `CONFIG` : le ticket S4-00 doit exister avant tous les autres.

### Vague A — fondations (séquentielle courte)
- **S4-00 [ORCH] Config et types.** Fichiers : `src/config.ts` (sections resources, mining, upgrades, shield, base, defenses, extractor, asteroids.mining, minimap, scanner, hud, messages, keys), `src/types.ts` (HudData, EventMap, EconomyState, DefenseState, DepositState…). Dépend : rien. Critère : `bun run typecheck` vert ; valeurs identiques aux tableaux de ce document.

### Vague B — logique pure (tous parallèles après S4-00)
- **S4-01 Économie.** `src/sim/economy.ts` + `tests/economy.test.ts`. Dép. S4-00. Critères : §1.6.
- **S4-02 Gisements et minage.** `src/sim/mining.ts` + `tests/mining.test.ts` (lecture de CONFIG). Dép. S4-00 (et utilitaires terrain/gravité/ids existants). Critères : §2.6 (partie sim).
- **S4-03 Défenses : prix, achats, multiplicateur.** `src/sim/baseDefense.ts` (createDefenseState, defenseLevel, defensePrice, buyDefense, turretMultiplier) + tests. Dép. S4-00. Critères : §4.7 (premiers groupes).
- **S4-04 Défenses : réparation, dôme, drones.** Même fichier `baseDefense.ts` (repairCost, repairAll, dôme, droneRepair) + tests. Dép. S4-03 (séquentiel sur le même fichier). Critères : §4.7 (réparation/dôme/drones).
- **S4-05 Minage d'astéroïdes.** `src/sim/asteroids.ts` (partie minage seule : `nearestMinableAsteroid`, `stepAsteroidMining`, `updateAsteroids`, `collisionDamage`) + test. Dép. S4-00 et S4-01 (`addCargo`). Critères : §3.5. **Décision à prendre par l'orchestrateur avant le ticket** : sens de `drillFactor` (§3.2).
- **S4-06 Sauvegarde.** `src/save.ts` + `tests/save.test.ts`. Dép. S4-00. Critères : §10.
- **S4-07 Formatteurs purs de l'UI.** `src/ui/hudParts.ts` (verticalSpeedLevel, formatDistance, threatColor, speedRatio, constructeurs DOM `div/row/barRow/lineOf`) + `src/ui/hudData.ts`. Dép. S4-00. Critères : §6.7 (fonctions pures) et libellés présents dans chaque ligne.
- **S4-08 Projection de minicarte.** `src/ui/minimapProject.ts` + test. Dép. S4-00. Critères : §7.3 (projection).
- **S4-09 File de messages.** `src/ui/messages.ts` + test. Dép. S4-00. Critères : §7.1.
- **S4-10 Placement des marqueurs.** `src/ui/markers.ts` (`edgePlacement` d'abord, puis pool DOM) + test. Dép. S4-00, S4-07 (`formatDistance`). Critères : §7.2.
- **S4-11 Formats de victoire.** `src/ui/victory.ts` (`formatDuration`, `formatNumber`, `VictoryScreen`) + test. Dép. S4-00. Critères : §8.2.
- **S4-12 Synthèse audio.** `src/audio/sfx.ts` + test (faux AudioContext). Dép. S4-00. Critères : §9.

### Vague C — entités et rendu (parallèles, dépendent de B pour les types)
- **S4-13 Structure + Base.** `src/entities/structure.ts`, `src/entities/base.ts` (+ tests base). Dép. S4-00 et le site de base (spec terrain : `sim/baseSite.ts`). Critères : §4.7 (base).
- **S4-14 Vue de gisement.** `src/entities/deposit.ts` + test. Dép. S4-00, `engineFx.smoothLevel`. Critères : §2.6 (vue).
- **S4-15 Drone de réparation.** `src/entities/repairDrone.ts` + test. Dép. S4-00. Critères : §4.7 (drone).
- **S4-16 Dôme de bouclier.** `src/render/shieldDome.ts`, `src/render/shaders/shield.vert.glsl`, `shield.frag.glsl`. Dép. S4-00. Critères : §4.6 + vérification visuelle (capture).
- **S4-17 Rayon extracteur.** `src/render/extractorBeam.ts`, `src/render/shaders/extractor.vert.glsl`, `extractor.frag.glsl` + test. Dép. S4-00. Critères : §3.5.
- **S4-18 Scanner 3D (scène).** `src/render/scanner3d.ts` + test. Dép. S4-00. Critères : §7.4 (tous sauf alimentation).

### Vague D — interface (parallèles, dépendent de B)
- **S4-19 Style du HUD.** `src/ui/hudStyle.ts`. Dép. S4-00. Critère : feuille de style conforme à §6.5 (variables : cyan 95,216,255), capture visuelle.
- **S4-20 HUD.** `src/ui/hud.ts` + `tests/hud.test.ts`. Dép. S4-07, S4-19. Critères : §6.7 ; chaque ligne a libellé et valeur.
- **S4-21 Marqueurs : projection d'écran.** `src/ui/markerTargets.ts`. Dép. S4-10. Critère : cible derrière la caméra collée au bord opposé ; marges 40/130.
- **S4-22 Minicarte (canvas).** `src/ui/minimap.ts` + test. Dép. S4-08. Critères : §7.3 (canvas).
- **S4-23 Menu : socle, Marché, Chantier.** `src/ui/baseMenu/market.ts` (MenuPanel, formatCredits, OFFLINE_TEXT, createMarket), `src/ui/baseMenu/shipyard.ts` + tests `baseMenu`. Dép. S4-01. Critères : §5.3 (Marché, Chantier), §5.4.
- **S4-24 Menu : Défenses et Économie.** `src/ui/baseMenu/defenses.ts`, `src/ui/baseMenu/economy.ts`. Dép. S4-03, S4-23 (types MenuPanel). Critères : §5.3 ; test de désactivation par crédits.
- **S4-25 Menu : État.** `src/ui/baseMenu/status.ts`. Dép. S4-04, S4-23. Critères : §5.3 (État actif hors ligne, réparation).
- **S4-26 Menu : assemblage.** `src/ui/baseMenu/index.ts` + `tests/baseMenuJ9.test.ts`. Dép. S4-23, S4-24, S4-25. Critères : onglets dans l'ordre, rétrocompatibilité 2 onglets, z-index 20, `open/close/refresh`.
- **S4-27 Pause.** `src/ui/pause.ts`. Dép. S4-00. Critères : §8.1.

### Vague E — intégration (par l'orchestrateur, séquentielle)
- **S4-28 [ORCH] Gameplay économique.** `src/gameplay.ts` (minage sol/stationnaire, menu, pad, vente via événements, soute vidée à la mort, `fillHud`). Dép. S4-02, S4-14, S4-26, S4-01.
- **S4-29 [ORCH] Extraction.** `src/extraction.ts` (rayon extracteur, astéroïdes, aspiration, ancrage). Dép. S4-05, S4-17, S4-28.
- **S4-30 [ORCH] Bâtiments et gestionnaire de base.** `src/baseBuildings.ts`, `src/baseManager.ts`, `src/bases.ts`. Dép. S4-03, S4-04, S4-06, S4-13, S4-15, S4-16 (+ spec combat pour tourelles/batterie).
- **S4-31 [ORCH] Scanner : alimentation.** `src/scannerFeed.ts`. Dép. S4-18 + listes d'ennemis, missiles, butin (autres specs).
- **S4-32 [ORCH] Extras.** `src/extras.ts` (minicarte, scanner, victoire, statistiques, recharge missiles sur le pad). Dép. S4-11, S4-22, S4-31, S4-29.
- **S4-33 [ORCH] Pont audio.** `src/gameAudio.ts`. Dép. S4-12 + hooks du système de combat (autre spec).
- **S4-34 [ORCH] Assemblage final.** `src/game.ts` (ordre d'appels du §Annexe), `index.html`, `src/gameMessages.ts`. Dép. tout. Critères : jeu lancé, aucune erreur console (`tools/screens.ts`), `game.ts` ≤ 300 lignes.

### Parallélisme
- Après S4-00 : S4-01, 02, 03, 06, 07, 08, 09, 11, 12, 13, 14, 15, 16, 17, 18, 19, 27 sont **indépendants** (17 tickets, lançables simultanément). S4-04 attend S4-03 ; S4-05 attend S4-01 ; S4-10 attend S4-07 ; S4-20 attend S4-07 et S4-19 ; S4-21 attend S4-10 ; S4-22 attend S4-08 ; S4-23 attend S4-01 ; S4-24 et S4-25 attendent S4-23 (et 03/04) ; S4-26 attend 23-25.
- Goulets : S4-00 (config) et l'assemblage final S4-34. Les tickets de la vague E dépendent des autres specs (combat, ennemis, terrain) et ne se délèguent pas.

### Ce que l'orchestrateur doit intégrer lui-même
1. Config et types (S4-00) : fichiers réservés ; les agents lisent seulement.
2. Décisions d'équilibrage ou de comportement ambigu : sens de `drillFactor` pour les astéroïdes (§3.2), bornes supérieures de la sauvegarde (§10.2), rendu du type « convoy » sur la minicarte.
3. Tout le câblage (vague E) : ordre d'appel par pas fixe (entrées → `gameplay.step` → joueur → guerre → extras → environnement) et par frame (interpolation → marqueurs → audio → gameplay.render → guerre → extras → messages `setHidden(menu)` → HUD → rendu principal → scanner en incrustation).
4. Vérifications visuelles (captures via `tools/screens.ts`) : HUD (libellés, train, alerte coque), menu au-dessus du HUD, dôme, rayon, scanner, minicarte, pause, victoire ; aucune erreur console.
5. Consigner dans `DECISIONS.md` tout écart pris à la reconstruction.

### Annexe — ordre d'intégration dans `game.ts` (référence)
Construction : marqueurs, HUD, messages, pont audio, nouvelle partie (`clearSave` + rechargement), extras, pause (blocage si menu ou écran modal), messages du vaisseau. Pas fixe : lecture des fronts (G, V, B, Échap, M) avant `poll`, pause (retour anticipé), compte à rebours de réapparition (3 s, caméra figée), `gameplay.step`, remise à zéro des contrôles si menu ouvert, joueur, guerre, extras. Frame : voir point 3 ci-dessus.
