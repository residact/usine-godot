# S3 : Combat, armes, effets, ennemis et leur économie

> **Lecture pour Godot** (ajouté le 2026-12-16 — cet encadré passe AVANT le texte de la spec)
>
> 1. Les **valeurs, formules, comportements et critères** de cette spec restent la référence. Ne pas les changer.
> 2. Les détails d'implémentation Three.js / navigateur se traduisent avec `docs/07-correspondances.md`.
> 3. Chemins et noms Godot : `docs/03-architecture-godot.md` § 7 (ex. `src/sim/flight.ts` → `src/sim/flight_sim.gd`, `FlightSim`).
> 4. Clés : `CONFIG.bloc.cleEnCamel` → `Cfg.Bloc.CLE_EN_SNAKE`. Tests : `tests/x.test.ts` → `tests/unit/test_x.gd` (GUT).
> 5. Repère : la spec dit « +Z avant, −X droite ». Godot : **−Z avant, +X droite**. Cotes : x → −x, z → −z.
> 6. Tout ce qui parle de `logdepthbuf` est caduc. Seuils de durée des tests : ×10 (DECISIONS D-22).
> 7. § 0.2 règle 1 : maths Three → `Vector3`, `Quaternion`, `Basis` de Godot. Règle 5 (shaders logdepthbuf) caduque ;
>    `InstancedMesh` → `MultiMeshInstance3D`. Règle 6 (pools à capacité fixe) inchangée. `Math.random` → `RandomNumberGenerator`.
> 8. § 0.3 `AiBody` : le nez est l'axe local **−Z** (Godot).
> 9. § 5 à § 10 (IA) : les calculs (`steerShip`, interception, `leadDirection`, menace, raids, ligne de vue) restent purs dans
>    `src/sim/*_sim.gd`. Les états deviennent des `LimboHSM` ; les séquences (passe de mitraillage, cycle de minage) des
>    `BehaviorTree` construits en code (D-05). Critères « thinkFighter » : règles en tests unitaires, transitions en tests
>    d'intégration (`update_mode = MANUAL`, `hsm.update(dt)`).
> 10. § 13.1 lasers : `MultiMeshInstance3D` (512) + `laser.gdshader`. Valeurs (couleurs, largeurs, éclairs) inchangées.
> 11. § 13.2 et § 13.3 : impacts (64, 0,25 s), explosions (24, 1,5 s), grosses explosions (12) → pool d'`EffekseerEmitter3D`
>     (D-07) + 4 `OmniLight3D` (courbe de lumière inchangée). Tests sur les shaders, étincelles et fumée : caducs ;
>     tests de pool (actifs, recyclage, durée) : gardés. C-18, C-19 → J6-06, J6-07.
> 12. § 2, § 4.5 : indicateurs SVG → `Control._draw()`. Ennemis, missiles, projectiles : pas de corps Jolt (D-19).
> 13. § 16 : tickets `I-xx` (orchestrateur) → tickets `integration` (`docs/04-plan-jalons.md`).


Spécification fonctionnelle de reconstruction de zéro. Domaine : tirs et projectiles, visée prédictive, missiles, tourelles,
IA des chasseurs / récolteurs / convois, économie et menace ennemies, raids, butin, astéroïdes destructibles, effets
visuels de combat et indicateurs HUD associés.

Sources de vérité, par ordre de priorité : le code actuel et `src/config.ts` ; `DECISIONS.md` (prime sur `claude.md`) ;
`claude.md` parties 2 et 5 (brief d'origine). Quand le code diverge du brief, ce document décrit le code et signale l'écart
(rubrique « Écart »). Toutes les valeurs ci-dessous sont celles de `CONFIG` à la date du 2026-12-16 ; la clé est indiquée.

---

## 0. Cadre et conventions

### 0.1 Périmètre

Dans le périmètre (fichiers à produire) :

| Couche | Fichiers |
|---|---|
| Simulation pure (`src/sim/`) | `combat.ts`, `aim.ts`, `lockOn.ts`, `missile.ts`, `aiFlight.ts`, `fighterAI.ts`, `harvesterAI.ts`, `convoyAI.ts`, `enemyEconomy.ts`, `raid.ts`, `turretAI.ts` |
| Entités (`src/entities/`) | `playerMissiles.ts`, `turret.ts`, `loot.ts`, `missileBattery.ts` |
| Rendu (`src/render/`) | `effects.ts`, `laserBolts.ts`, `blasts.ts`, `missileTrail.ts` + shaders `effects.{vert,frag}.glsl`, `laser.{vert,frag}.glsl`, `blast.{vert,frag}.glsl`, `missileTrail.{vert,frag}.glsl` |
| UI (`src/ui/`) | `leadIndicator.ts`, `lockReticle.ts` |
| Intégration (racine `src/`) | `combatSystem.ts`, `warfare.ts`, `enemies.ts`, `enemyShip.ts`, `convoys.ts`, `turrets.ts`, `aiming.ts`, `asteroidTargets.ts`, `missilePylons.ts` |

Hors périmètre mais consommé (contrats à ne pas redéfinir) : `types.ts` (Hittable, Projectile, ShipCommand, AiBody,
DepositState, ShieldState, EventMap, StructureKind), `entities/structure.ts` (PV, `damage`, `repair`, `alive`),
`entities/player.ts` (`damage(amount, cause)`, `controls.fire`, `velocity`, `quaternion`), `sim/gravity.ts`
(`nearestPlanet`, `planetCenter`, `gravityAt`), `sim/terrain.ts` (`surfaceRadius(planet, dirUnitaire)`),
`sim/flight.ts` (`airDensity`), `sim/mathUtils.ts` (`clamp`, `lerp`, `angleBetween`), `sim/economy.ts` (calcule `ShipStats`),
`core/ids.ts` (`nextEntityId`), `baseManager.ts` / `baseBuildings.ts` (dôme, radar, achat de tourelles et batterie),
`extras.ts` (câblage des missiles joueur), `ui/floatingReticle.ts`, `sim/asteroids.ts`.

### 0.2 Règles transverses (valables pour tous les sous-systèmes)

1. **Simulation pure et sans allocation à chaud.** Les fichiers `sim/*` n'importent ni `three` (hormis `Vector3`, `Quaternion`,
   `Matrix4`, `MathUtils`) ni DOM. Aucune allocation dans les fonctions appelées à chaque pas : temporaires de module réutilisés.
2. **Pas fixe de 60 Hz** (`CONFIG.sim`). Les `dt` reçus sont les pas fixes ; le rendu interpole côté `game.ts` (hors périmètre),
   sauf les effets qui avancent à `dt` de frame (`render(dt)`).
3. **Repère monde unique** ; les planètes sont fixes (A en (0,0,0), B en (16000,0,0), C en (9000,0,6000), rayon 1000 m).
   La « verticale locale » est toujours radiale par rapport à la planète la plus proche (`nearestPlanet`, sphère d'influence 3000 m).
4. **Équipes** : `player`, `enemy`, `neutral`. Un projectile ne touche jamais sa propre équipe ni son propriétaire.
5. **Shaders** : tout ShaderMaterial inclut les 4 chunks `logdepthbuf` (pars_vertex, vertex, pars_fragment, fragment) ; les
   effets sont additifs (sauf fumées), `transparent`, `depthWrite` à faux, `frustumCulled` à faux sur les InstancedMesh.
6. **Pools à capacité fixe** partout (projectiles, éclairs, impacts, explosions, missiles, bouffées) ; au-delà : recyclage du
   plus ancien ou tir refusé, jamais d'allocation ni d'exception.
7. **Aucune valeur de gameplay en dur** hors de `CONFIG`, sauf celles listées en annexe A (constantes propres à un module).
   Les constantes de rendu pures restent dans les modules de rendu.
8. **Événements** émis par ce domaine (clés déjà présentes dans `EventMap`) : `entity:destroyed {id, team, position}`,
   `threat:changed {level}`, `raid:warning {eta}`, `raid:started {size}`, `missile:fired {targetId, ammo}`, `victory {time}`,
   `message {text, kind, duration}`. (`missile:locked` est déclaré mais jamais émis aujourd'hui.)

### 0.3 Contrats de données partagés (sans les redéfinir)

- **Hittable** : `id`, `team`, `position`, `radius`, `alive`. Toute cible de projectile.
- **Projectile** (pool) : `active`, `team`, `ownerId`, `position`, `velocity`, `damage`, `life` (s restantes).
- **ShipCommand** (sortie des IA) : `desiredDir` (monde, unitaire), `throttle` 0..1, `fire`, `land`.
- **AiBody** : `position`, `velocity`, `quaternion`, `landed`. Le nez est l'axe local +Z.
- **Ship** (`enemyShip.ts`) : Hittable + `velocity`, `quaternion`, `landed`, `hp`, `maxHp`, `object3d`, `cmd`, `sinceHit` (s depuis
  le dernier coup reçu, initialisé à 99). `Fighter` ajoute `brain`, `cooldown`, `raider` ; `Harvester` ajoute `brain` ;
  `Cargo` (convois) ajoute `brain` (convoi) et `route`.
- **DamageTarget** (CombatSystem) : `hittable`, `hit(amount) → bool détruit par ce coup`, `onDestroyed?()`.
- **DepositState** : `id`, `type`, `position`, `quantity`, `respawnTimer`, `reservedBy` (id d'entité ou null).

---

## 1. Projectiles, collisions, boucliers, visée prédictive : `sim/combat.ts`

### Rôle
Pool de projectiles, intégration et collision segment/sphère, relief, absorption par le bouclier, solveur d'interception.

### Entrées / sorties
- `ProjectilePool(capacité = CONFIG.combat.maxProjectiles = 512)` : tableau `items` préalloué d'objets Projectile inactifs.
  `spawn(team, ownerId, position, velocity, damage, range)` copie les vecteurs (pas d'aliasing), fixe
  `life = (range / |velocity|) × CONFIG.combat.projectileLifetimeMargin (1,1)`, renvoie l'objet ou `null` si le pool est plein
  **ou** si la vitesse est nulle (norme < 1e-9). `activeCount`, `clear()`.
- `stepProjectiles(pool, dt, targets, onHit(projectile, cible|null, point))` : un pas. `null` = impact relief. Le `point` est un
  temporaire de module à consommer immédiatement.
- `absorbDamage(shield, amount) → dégâts de coque` ; `regenShield(shield, dt)`.
- `leadDirection(tireur, vitesseTireur, cible, vitesseCible, vitesseProjectile, out) → bool`.

### Algorithme de `stepProjectiles`
Pour chaque projectile actif : `life -= dt` ; `life ≤ 0` → désactivé sans impact. Sinon déplacement `d = v·dt`, extrémité `b = p + d`.
1. **Cibles** : parmi les cibles `alive`, d'équipe différente et d'id différent de `ownerId`, intersection du segment `[p, p+d]`
   avec la sphère (`position`, `radius`) ; on garde la plus petite racine `t ∈ [0,1]` (0 si le segment démarre dans la sphère).
2. **Relief** : planète la plus proche ; si `|b − centre| ≤ R + maxHeight` (1000 + 180), `surf = max(surfaceRadius(planète, dir(b)), R)`
   (la mer compte) ; si `|b − centre| < surf` → impact relief, point ramené sur la surface le long de `dir(b)`.
3. **Arbitrage** : si une cible est touchée et (pas de relief ou `t < 1`) → impact cible au point `p + d·t` ; sinon si relief → impact
   relief ; sinon avance. Premier contact : projectile désactivé, `onHit` appelé une fois.

Pas d'effet tunnel : le test est sur le segment, pas sur la position finale.

### Bouclier (valeurs `CONFIG.shield`)
`absorbDamage` retire du bouclier `min(bouclier, montant)`, remet `sinceDamage = 0`, renvoie le reste pour la coque.
`regenShield` : `sinceDamage += dt` ; au-delà de `regenDelay = 4 s`, bouclier `+= regenRate (5)/s` plafonné à `maxShield`.

### Visée prédictive (`leadDirection`)
Repère relatif **du tireur** : `R0 = cible − tireur`, `V = vCible − vTireur`. On cherche `t > 0` minimal tel que
`|R0 + V·t| = vitesseProjectile × t` (équation du second degré ; cas dégénéré `|A| < 1e-9` résolu en linéaire). La direction rendue
est `(R0 + V·t)` normalisée. `false` (out inchangé) sans racine positive ou si le vecteur est nul.

### Cas limites
- Cible plus rapide que le projectile et qui s'éloigne : pas de solution → `false` (l'appelant retombe sur le nez ou ne tire pas).
- Cible confondue avec le tireur : pas de racine positive → `false`.
- Pool saturé : le tir est perdu silencieusement.
- Projectile qui naît à l'intérieur d'une sphère amie : ignoré (équipe/propriétaire) ; à l'intérieur d'une sphère ennemie : touche à t = 0.

### Pièges (DECISIONS.md)
- **Direction dans le repère du tireur.** Le projectile hérite de la vitesse du tireur ; le solveur doit utiliser la vitesse
  relative et renvoyer `R0 + V·t` (et non la position absolue du point d'interception). Une première version ratait ~95 % des
  tirs d'un chasseur à 150 m/s. Test de régression obligatoire.
- La durée de vie utilise la norme de la vitesse **totale** (héritée comprise) : la portée effective varie légèrement avec la
  vitesse du tireur. C'est le comportement actuel, à conserver.

### Critères d'acceptation (tests `combat.test.ts`)
- Pool : capacité par défaut préallouée, `spawn` jusqu'à saturation puis `null` ; capacité personnalisée ; réutilisation du premier
  inactif ; copie des vecteurs ; vitesse nulle refusée.
- Cible traversée entre deux pas : touchée. Propriétaire et équipe ignorés. Tir depuis 50 m au-dessus de A vers le bas : impact relief.
  Expiration après `range/speed × 1,1` sans impact.
- Performance : 300 projectiles × 50 cibles × 60 pas en moins de 50 ms.
- Bouclier : absorbe d'abord puis la coque ; pas de régénération avant le délai.
- `leadDirection` : cible immobile = direction directe ; cible mobile = interception vérifiée numériquement (< 0,5 m) ; cible fuyante
  plus rapide = `false` out inchangé ; **tireur en mouvement** : le projectile (vitesse du tireur + vitesse × dir) atteint la cible.

---

## 2. Visée du joueur : `sim/aim.ts`, `aiming.ts`, `ui/leadIndicator.ts`

### Rôle
Aider le joueur à toucher : calcul du point d'interception, assistance de cardan (« gimbal »), viseur flottant, indicateurs HUD.

### `sim/aim.ts`
- `interceptPoint(tireur, vTireur, cible, vCible, vitesse, out) → t` : même résolution que `leadDirection`, mais écrit le **point monde**
  `tireur + R0 + V·t` et renvoie `t` (secondes) ou `−1` (out inchangé) sans solution.
- `gimbalAim(forward, aimDir, maxAngle, out) → bool` : si l'angle (cosinus borné à [−1,1]) est ≤ `maxAngle`, `out = aimDir` et `true` ;
  sinon `out = forward` et `false`. Angle limite exact : accepté.

### `aiming.ts` (intégration, orchestrateur)
Entrées : `Warfare.enemyShips` (chasseurs, récolteurs, cargos), `Player`, position du manche virtuel (`stick.x/y`, ±1), caméra.
- **Direction du viseur flottant** : le point écran du réticule = centre + `stick × rayonPx` où `rayonPx = reticleRadius (0,22) × min(largeur, hauteur)`.
  On dé-projette ce point en rayon caméra, on prend le point à `reticleDistance = 600 m` sur ce rayon, la direction origine-canon → point
  est **ramenée dans un cône de `reticleGimbal = 20°`** autour du nez (rotation partielle par slerp ; si l'angle ≤ 20° elle est gardée telle quelle).
  Sans caméra connue : le nez.
- **Assistance** (`aimAssist`, appelée par `CombatSystem` à chaque tir) : pour chaque ennemi vivant à ≤ `ship.laser.range` (800 m) avec solution
  d'interception (vitesse 900 m/s, vitesse du joueur héritée), on retient celui dont la direction d'interception est la plus proche de la
  direction du viseur (produit scalaire maximal). Si l'écart est ≤ `ship.laser.gimbalAngle = 4°`, le tir part sur le point d'interception ;
  sinon sur la direction du viseur. **La fonction renvoie toujours vrai** (le tir suit donc toujours le viseur flottant, jamais le nez brut, dès qu'une caméra existe).
- **Indicateurs** (`LeadIndicators`) : par frame, jusqu'à `aim.maxIndicators = 6` ennemis vivants à ≤ `aim.range = 1200 m`, dans l'ordre de la liste
  (pas triés par distance), avec solution d'interception et devant la caméra. Pour chacun : position écran de la cible, du point d'interception,
  distance. `onTarget` si le point d'interception est à moins de `aim.onTargetPx = 18 px` du réticule flottant (et non du centre de l'écran).
- **Marqueur de vecteur vitesse** : point à 2000 m dans la direction de la vitesse, affiché si vitesse > 3 m/s et visible à l'écran.

### `ui/leadIndicator.ts`
Overlay SVG plein écran, `position: fixed`, `inset: 0`, `pointer-events: none`, `z-index: 5`. `max` jeux d'éléments préalloués (groupe, trait,
losange, libellé) masqués par défaut.
- Trait pointillé (`6 4`, 1,5 px) de la cible vers le point d'interception, losange de 12 px (demi-diagonale 6) au point, libellé de distance
  (« 640 m », monospace 10 px) décalé de 10 px à droite et 4 px en bas.
- Couleur normale `#ff9a3c` (losange vide) ; `onTarget` : `#ff3b3b`, losange plein, trait plein (sans pointillé).
- Écritures DOM minimales : valeurs arrondies au pixel, un attribut n'est réécrit que s'il change. `update(views, count)` n'affiche que `count` jeux.
  `isOnTarget(lx, ly, cx, cy, rayon)` : vrai si la distance est strictement inférieure au rayon. `dispose()` retire l'overlay.

### Critères d'acceptation
`aim.test.ts` : cible fixe (point = cible, `t = distance/vitesse`) ; tireur mobile, cible fixe ; cible mobile (erreur < 0,5 m, tireur immobile puis mobile) ;
cible fuyante plus rapide : −1 out inchangé ; cible confondue : −1 ; `gimbalAim` dans le cône / hors cône / angle limite / directions opposées.
`leadIndicator.test.ts` : `isOnTarget` (rayon, bord exclu, centre) ; overlay fixe plein écran `pointer-events none`, `z-index 5` ; `update` n'affiche que `count` jeux ;
positionnement trait + losange + libellé ; basculement `onTarget` et retour ; aucune réécriture si la vue ne change pas ; seuls les attributs modifiés sont réécrits ; `dispose`.
En jeu : le losange rouge apparaît quand le viseur recouvre le point d'interception d'un chasseur en mouvement et un tir à cet instant le touche.

---

## 3. Tirs du joueur, dégâts, explosions, butin : `combatSystem.ts`, `entities/loot.ts` (intégration, orchestrateur)

### Rôle
Façade unique du combat : possède le pool de projectiles, les effets (`Effects`, `LaserBolts`, `Blasts`), le registre des cibles et les conteneurs de butin.
Le reste du jeu n'appelle que `add / remove / fire / explode / damage / dropLoot / step / render`.

### Registre de cibles
`add(DamageTarget)` / `remove(hittable)` maintiennent deux listes parallèles (cibles, hittables). `damage(id, montant)` : retrouve la cible vivante, appelle
`hit`; si détruite : `explode(position, radius)` puis `onDestroyed()`. Cible `joueur` (`playerTarget`) : `hit` passe par `absorbDamage(bouclier)` puis `player.damage(coque, "combat")` ; renvoie « mort » si le joueur n'est plus vivant.

### Pas fixe (`step`)
1. Bouclier : `maxShield = stats.maxShield` ; `regenShield`.
2. **Tir du joueur** si vivant et (`controls.fire` ou tir forcé de debug) et cooldown ≤ 0 :
   `cooldown = 1 / (ship.laser.fireRate (6) × stats.fireRateMul)`. Alternance de deux bouches dans le repère vaisseau (+1,5 / 0,02 / 2,9 puis −1,5 / 0,02 / 2,9).
   Direction = nez, remplacée par la sortie de `aimAssist` si fournie. Vitesse = vitesse du vaisseau + direction × `projectileSpeed (900)`.
   Dégâts = `stats.laserDamage` (10 → 14 → 20 → 28 selon `upgrades.weapon`), portée `ship.laser.range (800)`.
3. `stepProjectiles` ; à chaque impact : étincelle d'impact (couleur d'équipe) ; si cible : `hit(dégâts)` ; si détruite → `explode(position, radius)` + `onDestroyed`.
4. **Butin** : voir ci-dessous.

### `fire`, `explode`, hooks
- `fire(team, ownerId, position, velocity, damage, range)` : `pool.spawn` ; si accepté, hook `onShot(team, position)` et éclair de bouche dans la direction de la vitesse.
- `explode(at, size)` : `Effects.explosion(at, size)` + `Blasts.spawn(at, size, verticaleLocale(at))` + hook `onExplosion(at, size)`. La verticale locale est celle de la planète la plus proche (repli +Y).
- Hooks audio : `onShot`, `onImpact`, `onExplosion`, `onPickup` (affectés par l'orchestrateur ; absents = sans effet).

### Butin (conteneurs `Loot`)
- `dropLoot(position, type | "credits", montant)` : conteneur éjecté avec une vitesse initiale = (alea − 0,5, 1, alea − 0,5) × 8 m/s (donc montée de 8 m/s, dérive horizontale ≤ 4 m/s).
- `Loot.update(dt, temps)` : gravité de la planète la plus proche (`gravityAt`), traînée exponentielle (`exp(−0,5·dt)`), contact sol quand `r < max(surfaceRadius, R) + 0,6 m` → posé (vitesse nulle, collé à la surface) ; rotation lente autour de la verticale locale (0,8 rad/s) ;
  posé : flottement vertical ±0,15 m de pulsation 1,6 rad/s sur l'affichage seulement (la position logique ne bouge pas). `collected` → caché. Hors sphère d'influence : dérive avec traînée, sans plantage.
- `inRange(posVaisseau)` : distance < `mining.lootPickupRange (10 m)`.
- **Aspiration automatique** (sans F, DECISIONS J11 V2) : `autoTractor` actif par défaut ; portée = `max(extractor.autoRange 400, extractor.lootRange 120)` = 400 m.
  Le conteneur non refusé le plus proche est la cible du rayon ; **tout** conteneur à portée est attiré vers le vaisseau à `extractor.pullSpeed (70) + |vitesse du vaisseau|` m/s (la vitesse du conteneur est annulée, il quitte l'état « posé »).
  `tractorTarget` = position de la cible du rayon (pour l'affichage du rayon).
- **Ramassage** : conteneur à moins de 10 m. `credits` → ajoute les crédits, message « +N crédits ». Ressource → `pickUp(type, n)` renvoie la quantité acceptée (limitée par la soute) ; le reste reste dans le conteneur ;
  si rien n'est accepté (soute pleine) le conteneur est ignoré par l'aspiration pendant `extractor.refuseDelay (5 s)`. Conteneur vide → `collected`, caché, hook `onPickup`, message « Butin récupéré » (info, 1,5 s).

### `render(dt)` (par frame)
`LaserBolts.sync(pool, caméra)` puis `update(dt)`, `Effects.update(dt)`, `Blasts.update(dt, caméra)`. **Note** : `Effects.syncProjectiles` (boîtes) existe et est testé mais n'est plus appelé : les traits sont rendus par `LaserBolts` (DECISIONS J11 V2).

### Critères d'acceptation
Tests existants : `loot.test.ts` (clone et attributs ; lâché à 20 m au-dessus de A, se pose en < 5 s à vitesse nulle ; `inRange` vrai à 8 m, faux à 12 m ; rotation lente ; flottement ±0,15 m autour de la position logique ; `collected` caché ; dérive sans plantage hors sphère ; `dispose` détache).
Vérifications en jeu : tirer sur une tourelle ennemie la détruit en (200 PV / 10) = 20 coups au niveau d'arme 0 ; passer à moins de 400 m d'un conteneur l'attire ; soute pleine : le conteneur n'est pas ramassé mais reste aspirable après 5 s ; mort du joueur → explosion visuelle.

---

## 4. Missiles : `sim/missile.ts`, `sim/lockOn.ts`, `entities/playerMissiles.ts`, `missilePylons.ts`, `ui/lockReticle.ts`, `entities/missileBattery.ts`

### 4.1 `sim/missile.ts` : guidage à tête chercheuse
Etat `MissileState` : `active`, `position`, `velocity`, `targetId`, `life`, `damage`. Paramètres `{speed, turnRate}`.
`steerMissile(m, cible|null, params, dt)` :
1. `life = max(0, life − dt)` ; à 0 → inactif, **position et vitesse gelées**.
2. Direction voulue = vers `cible.position + cible.velocity × (distance / speed)` (anticipation simple, pas un solveur exact). Sans cible : aucune direction voulue, le missile continue tout droit.
3. La direction de vol tourne vers la direction voulue d'au plus `turnRate × dt` (rotation autour de l'axe `dir × voulue`; cas opposé : axe perpendiculaire arbitraire stable).
4. Vitesse = `speed` constante (norme), puis avance. Vitesse nulle au départ : prend la direction voulue si elle existe, sinon reste sur place.
`missileHits(m, positionCible, rayon, dt)` : distance du point cible au **segment parcouru ce pas** (`position − velocity·dt → position`) ≤ rayon. Dégénérés (dt nul, vitesse nulle) : distance au point.

Critères (`missile.test.ts`) : vitesse constante = speed ; rotation bornée à `turnRate × dt` (aussi sur grand angle, sans dépassement) ; atteint une cible fixe (contact < 8 s) et mobile à 100 m/s (contact < 8 s, sans manquer) ; cible null → tout droit ; vie expirée → inactif et gelé ; `missileHits` traverse sans tunnel / faux hors segment / dégénérés.

### 4.2 `sim/lockOn.ts` : verrouillage
`LockState {targetId, progress, locked}`, `LockParams {range, cone, lockTime}`, `LockCandidate {id, position, velocity, alive}`.
- `angleTo(origine, avant, point)` : angle en radians ; π si point confondu avec l'origine.
- `stepLock(state, origine, avant, candidats, params, dt) → true uniquement au pas où `locked` passe à vrai` :
  - Si la cible courante existe encore, est vivante, à ≤ `1,2 × range` et à ≤ `2 × cone` (hystérésis) : `progress = min(progress + dt, lockTime)` ; `locked = progress ≥ lockTime`.
  - Sinon : remise à zéro (cible nulle, progress 0, non verrouillé) puis choix, parmi les candidats vivants à ≤ `range` et ≤ `cone`, de celui au **plus petit angle avec l'axe** ; progress repart de 0 (pas d'incrément ce pas-ci).
- `resetLock` : tir, mort du joueur.
Valeurs `playerMissiles` : `lockRange 1500`, `lockCone 10°`, `lockTime 1,2 s`.
Critères (`lockOn.test.ts`) : angle (identique 0, orthogonal π/2, opposé π, confondu π, plan XY) ; ignore morts / hors portée / hors cône ; plus proche de l'axe ; verrou après `lockTime` et un seul `true` ; hystérésis cône (1,5× gardée, 2,5× perdue) et portée (≤ 1,2× gardée) ; changement de cible repart de 0 ; cible morte perdue ; `resetLock`.

### 4.3 `entities/playerMissiles.ts` : lance-missiles du joueur
Pool fixe `POOL_SIZE = 6` de clones du modèle « missile » (masqués). Munitions `ammo` (départ `playerMissiles.ammo = 6`), `cooldown 1,5 s`.
`setShip(vitesse, bas)` copie la vitesse du vaisseau et son axe « bas » avant chaque `step`.
`step(dt, origine, avant, cibles, veutTirer, onHit(id, dégâts, point)) → id de cible | −1 (tir sans verrou) | null (pas de tir)` :
1. `stepLock` avec les valeurs ci-dessus.
2. **Tir** si `veutTirer`, `ammo > 0`, cooldown écoulé, emplacement libre : sans verrou → cible `null` (renvoie −1, mode « dumb »). Le missile apparaît à `origine + bas × 2 m`, vitesse = vitesse du vaisseau + bas × `dropSpeed 16`, `life = lifetime 8 s`, `damage 60`.
   `ammo −= 1`, cooldown relancé, verrou remis à zéro. Le point de convergence du tir sans verrou = `origine + avant × 800 m`.
3. **Phases d'un missile** :
   - *Largage* (`dropTime 0,45 s`) : chute libre à vitesse constante, aucun guidage, aucune collision, poussée visuelle 0 ; la vie diminue ; si elle atteint 0 : autodestruction.
   - *Allumage* (`boostTime 0,9 s`) : à la fin du largage, la vitesse scalaire de départ est celle du largage ; rampe **linéaire** de cette valeur vers `speed 480` ; guidage actif (`turnRate 3,2 rad/s`) ; poussée visuelle = progression 0 → 1. Sans verrou : à l'allumage la vitesse est orientée vers le point de convergence, puis le missile vole droit.
   - *Croisière* : vitesse 480, poussée visuelle 1.
4. **Impact** : missile guidé : seulement contre **sa** cible (rayon = rayon de la cible). Missile sans verrou : contre **n'importe quelle cible vivante** sur sa route. Impact → `onHit(id, 60, point)` et missile inactif (pas de détonation d'autodestruction).
5. **Fin de vie sans impact** : `onDetonate(position)` appelé une fois, missile inactif.
- `refill()` (pad de la base), `reset()` (mort / nouvelle partie : missiles inactifs, `visuals` à zéro, verrou à zéro, cooldown à 0), `activeCount`, `render()` (position, nez +Z orienté selon la vitesse, masqué si inactif).
- `visuals[i]` (longueur `POOL_SIZE`) : `{active, position, velocity, thrust}` partageant les vecteurs de l'état ; alimente `MissileTrails`.
- Cible disparue en vol : le missile continue tout droit jusqu'à expiration.
Câblage (`extras.ts`, hors périmètre mais contrat) : l'impact appelle `explode(point, 4)` puis `combat.damage(id, 60)` ; `onDetonate` → `explode(position, 5)` ; événement `missile:fired {targetId, ammo}` ; recharge complète quand le vaisseau est posé sur le pad ; cibles = `Warfare.missileTargets` (chasseurs, récolteurs, cargos) + astéroïdes proches.
Critères (`playerMissiles.test.ts`) : pool de 6 clones masqués ; tir sans verrou en ligne droite renvoie −1 et touche une cible sur la route ; tir après verrou : ammo −1, verrou remis à zéro, renvoie l'id ; cooldown respecté ; ammo 0 → pas de tir ; atteint une cible fixe à 600 m (un seul `onHit`) et mobile à 100 m/s ; cible disparue → tout droit puis expiration ; `refill`, `reset` ; `render` masque / pose / oriente ; largage (vitesse = vaisseau + bas × 16, position origine + bas × 2) ; pendant le largage : descente le long de bas, pas de rotation ni de collision, poussée 0 ; rampe de vitesse ≈ `boostTime` ; poussée 0 → rampe → 1 ; `onDetonate` une seule fois en fin de vie ; impact : `onHit` oui, `onDetonate` non.

### 4.4 `missilePylons.ts`
Deux clones du modèle « missile » (échelle 0,8) accrochés au vaisseau en (±2,1 ; −0,95 ; 0,3). Les tirs alternent gauche / droite : `launchPoint` donne la position monde du pylône courant ; `fired()` vide ce pylône pendant `playerMissiles.cooldown` et passe à l'autre ; `step(dt, ammo)` recharge et rend visible un pylône seulement s'il est rechargé et que les munitions suffisent (1 pour le pylône courant, 2 pour l'autre).

### 4.5 `ui/lockReticle.ts`
Carré DOM centré sur la cible en cours d'acquisition : 96 px à progress 0, 44 px à progress 1 (borné à [0,1]) ; jaune `#ffe14a` pendant l'acquisition, rouge `#ff3030` avec fond rouge translucide une fois verrouillé (classe `locked`) ; transition de taille 0,12 s ; libellé « MISSILES n/max » sous le carré. Masqué si `screen` est null (aucune cible ou derrière la caméra). Aucune écriture DOM si l'état ne change pas ; `dispose` retire l'élément.
Critères (`lockReticle.test.ts`) : masqué sans cible ; 96 px à 0, 44 px à 1, centré ; progress borné ; couleurs et classe ; texte des munitions ; pas de réécriture inutile ; `dispose`.

### 4.6 `entities/missileBattery.ts` : batterie sol-air (défense du joueur)
Structure `missileBattery` (équipe joueur, `hp 300`, rayon de collision 5 m) + pool fixe de 8 missiles.
Valeurs `defenses.missileBattery` : `range 1500`, `damage 60`, `salvoInterval 6 s`, `missilesPerSalvo [1, 2]` (niveau 1 / 2), `missileSpeed 220`, `missileTurnRate 2,5`, `missileLifetime 10`, prix `[900, 1800]`.
`step(dt, niveau, cibles, onHit)` :
- Si la structure est vivante et `niveau ≥ 1` : le chrono de salve diminue ; à ≤ 0, si une cible vivante est à ≤ 1500 m du pied (la plus proche), il est rechargé de `salvoInterval` et la salve est mise en file (`missilesPerSalvo[niveau−1]` missiles, écart de 0,25 s entre départs, tous vers la même cible). Le chrono n'est rechargé **que** si une cible existe (la première salve part dès qu'une cible entre en portée).
- Lancement : depuis 6 m au-dessus du pied, à la vitesse `missileSpeed` selon la verticale locale de la structure (+Y du socle), vie 10 s.
- Guidage `steerMissile` (cible retrouvée par id ; morte → tout droit) ; contact à ≤ 4 m (`missileHits`) → `onHit(id, 60, point)`, missile inactif. Pool plein : salve perdue. `render()`, `dispose()`.
Câblage : `baseBuildings.ts` passe `Warfare.enemyShips` comme cibles et applique `combat.damage(id, dégâts)`.

---

## 5. Vol des IA : `sim/aiFlight.ts`

### Rôle
Intégrateur commun (chasseurs, récolteurs, cargos) qui transforme une `ShipCommand` en mouvement. Pas de physique newtonienne : consigne de vitesse le long du nez.

### Paramètres (`AiFlightParams`)
`maxSpeedAtmo`, `maxSpeedSpace`, `thrust` (m/s², accélération max), `turnRate` (rad/s), `minTerrainClearance` (m).

| Type | maxSpeedAtmo | maxSpeedSpace | thrust | turnRate | minTerrainClearance | Source |
|---|---|---|---|---|---|---|
| Chasseur | 140 | 350 | 70 | 1,8 | 30 | `enemy.fighter.*` |
| Récolteur | 80 | 155 | 45 | 1,2 | 25 | vitesses : `enemy.harvester.*` ; thrust, turnRate, clearance **en dur** dans `enemyShip.ts` |
| Cargo de convoi | 60 | 120 | 35 | 0,8 | 40 | `enemy.convoy.*` |

### `steerShip(body, cmd, params, dt)`
1. Verticale locale = radiale de la planète la plus proche (absente si hors sphère d'influence).
2. **Posé** : vitesse mise à 0 ; si `cmd.land` rien d'autre ; sinon décollage (`landed = false`) et le pas continue.
3. **Atterrissage** (`cmd.land`, hors posé) : s'il n'y a pas de planète, la commande est **ignorée et le corps ne bouge pas ce pas-ci** ; sinon descente verticale à `landing.maxSpeed (6 m/s)` ; quand l'altitude au-dessus du relief ≤ 0 : plaqué à la surface, `landed = true`, vitesse nulle. Retour immédiat (pas de rotation).
4. **Vitesse cible** = `lerp(maxSpeedSpace, maxSpeedAtmo, clamp(densité, 0, 1)) × clamp(throttle, 0, 1)` ; densité = `airDensity(altitude)` (exp(−h/160) jusqu'à 600 m, 0 au-delà, 1 sous le niveau de la mer).
5. **Direction de nez souhaitée** = `desiredDir` normalisée (vecteur nul : le nez courant).
6. **Garde au sol** : altitude ici et à `position + vitesse × 1 s` ; si le minimum < `minTerrainClearance` : la direction souhaitée reçoit `+0,6 × verticale` (renormalisée) et la composante radiale de la vitesse est replancherée à `(clearance − altitude)` si elle est inférieure.
7. **Rotation** : quaternion cible = nez vers la direction souhaitée, haut au plus proche de la verticale (roulis ≈ 0) ; slerp borné à `turnRate × dt`.
8. **Accélération** : `Δv = nez × vitesseCible − vitesse`, norme bornée à `thrust × dt` ; puis intégration de la position.

### Cas limites
Direction souhaitée parallèle à la verticale : axe de référence alterné (pas de NaN). Position confondue avec un centre de planète : pas de verticale (garde au sol désactivée).

### Critères (`fighterAI.test.ts`, bloc `steerShip`)
Tourne d'au plus `turnRate × dt` par pas et converge ; converge vers la vitesse max sans la dépasser ; piqué depuis 50 m vers A ne passe jamais sous `minTerrainClearance − 5` ; `land` → posé (vitesse nulle) puis décollage si `!land`.

---

## 6. Chasseurs ennemis : `sim/fighterAI.ts`, `enemyShip.ts`, tir dans `enemies.ts`

### Rôle
Machine à états du chasseur (patrouille, escorte, poursuite, attaque, raid, fuite, retour) et tir ennemi.

### Valeurs `enemy.fighter`
PV 40 (× `hpMul` de la menace), rayon de collision 3, `escortDistance 60`, `escortThreatRadius 800`, `detectRange 1500`, `attackRange 600`, `fireCone 8°`, `evadeMin/Max 2 / 4 s`, `fleeHpFraction 0,25`, `loseTargetTime 10 s`, laser `{damage 6, fireRate 3, range 500, spread 2°, projectileSpeed 800}`, butin `{lootCreditsMin 30, lootCreditsMax 60, lootCrystalChance 0,3, lootCrystalMin 1, lootCrystalMax 2}`. Vol : voir §5.
Constantes propres au module (annexe A) : rayon « point atteint » = `escortDistance` (60 m), distance de dégagement 180 m, poids d'orbite 0,3, durée d'évitement 1 s, constante de temps d'escorte 3 s.

### Perception fournie à `thinkFighter` (par `enemies.ts`)
`self`, `hp`, `maxHp`, `player` (vivant, sinon null ; **pour un raider : null au-delà de 350 m**), `escort` (récolteur ou cargo escorté, vivant : position, vitesse, `threat` = joueur s'il est à moins de 800 m de l'escorté, sinon null), `raidTarget` (position de la structure choisie par `pickRaidTarget`, raiders seulement), `home` (pad ennemi), `patrol` (4 points).

### États et transitions
États : `PATROL, ESCORT, CHASE, ATTACK, RAID, FLEE, RETURN`. État initial : `RAID` si raider, sinon `ESCORT` si un escorté est fourni, sinon `PATROL`. Chaque pas, dans cet ordre :
1. **Détection** : `seen` = joueur non nul et à < 1500 m. `lostTimer = 0` si vu, sinon `+= dt`. En CHASE/ATTACK le chrono d'évitement décroît.
2. **FLEE** depuis n'importe quel état si `hp < 25 % maxHp`. **FLEE est absorbant** : aucune transition de sortie (le chasseur rentre au home à pleine vitesse puis tourne autour ; il ne se répare pas). *Écart* : le brief dit « rentre se réparer à B » ; il n'existe aucune réparation. À conserver tel quel sauf décision contraire.
3. **RETURN** : depuis CHASE, ou ATTACK **sans** `raidTarget`, quand `lostTimer ≥ 10 s`. (Pendant un raid la règle ne s'applique pas : « joueur perdu → RETURN » faisait rentrer les raiders avant de tirer.)
4. En FLEE ou RETURN : cap sur le home, `throttle 1`, jamais de tir. En RETURN, home atteint (≤ 60 m) → `lostTimer = 0`, état = `RAID` si `raidTarget`, sinon `ESCORT` si l'escorte existe, sinon `PATROL`.
5. **Choix de cible** (priorité) : (a) menace d'escorte à < 800 m de **soi** ; (b) joueur non nul (même non « vu » : voir 6) ; (c) structure de raid.
6. **Transitions** :
   - ESCORT sans escorte vivante → PATROL.
   - ATTACK : se maintient tant qu'une cible existe (aucun retour vers CHASE) ; plus de cible → reprise de mission (ESCORT / RAID / PATROL).
   - cible = menace ou (joueur **et** vu) : distance < 600 → ATTACK, sinon CHASE. *Conséquence réelle* : tout chasseur (escorte comprise) à moins de 1500 m du joueur le poursuit, pas seulement quand le joueur menace l'escorté.
   - cible = structure de raid : distance < 600 → ATTACK, sinon RAID.
   - Sans cible valable en CHASE : reste en CHASE si le joueur existe encore, sinon reprise de mission ; en RAID sans `raidTarget` : reprise de mission.
7. **Exécution** : PATROL (points de passage en boucle, `throttle 0,6`, rayon d'arrivée 60 m ; sans point : cap sur le home) ; ESCORT ; CHASE et RAID (cap droit sur la cible, `throttle 1`) ; ATTACK ; cas dégradé (pas de cible) : cap sur le home.

### ESCORT
Vitesse souhaitée = vitesse de l'escorté + correction longitudinale `(position relative le long de sa vitesse − 60) / 3` + correction latérale `écart / 3`. L'écart cible est de 60 m (devant ou derrière selon le signe, la correction ramène à 60 m). Escorté à l'arrêt : approche proportionnelle jusqu'à 60 m puis arrêt. La commande est une vitesse (direction + throttle = vitesse / vitesse max locale) ; pas de tir.

### ATTACK : passes de mitraillage
- Tant que la **manœuvre d'évitement** est active (1 s), direction = `evadeDir` (aléatoire perpendiculaire à la direction de la cible). Elle se déclenche quand le chrono d'évitement (aléatoire 2–4 s, décrémenté seulement en CHASE/ATTACK) atteint 0.
- Sinon : mélange `direction cible × w + tangente × (1 − w)` où la tangente = verticale locale × direction cible ; **`w = 0,95` au-delà de 180 m (passe droite sur la cible), `w = 0,3` en deçà (dégagement en orbite)**. `throttle 1`.
- **Tir** (`cmd.fire`) si distance ≤ `laser.range (500)` et l'angle entre le nez et la direction vers la position prédite (`cible + vitesse cible × distance / 800`) est < `fireCone (8°)`. Le chrono d'évitement n'interdit pas le tir.

### Tir effectif (`enemies.ts`)
Quand `cmd.fire` et `cooldown ≤ 0` : `cooldown = 1/3 s`. Direction = `leadDirection` dans le repère du chasseur (vitesse du tireur incluse) vers le joueur, ou vers la structure visée (cible immobile) pour un raider qui ne voit pas le joueur, sinon le nez. Dispersion : chaque composante reçoit `(alea − 0,5) × spread` (spread 2° en radians), puis renormalisation. Apparition du projectile à `position + direction × (rayon 3 + 1)` ; vitesse = direction × 800 + vitesse du chasseur ; dégâts = `6 × turretDmgMul(menace)` (et non `hpMul`) ; portée 500.

### Dégâts reçus, mort, butin
`hit(montant)` : `hp −= montant`, `sinceHit = 0` ; `hp ≤ 0` → `alive = false`, destruction. `onDestroyed` → `dropShipLoot` : crédits `round(30 + alea × 30)` en un conteneur ; avec 30 % de chance un conteneur de cristal `round(1 + alea)` unités ; événement `entity:destroyed`. Les morts sont retirés (scène + registre) en fin de pas.

### Critères (`fighterAI.test.ts`, bloc `thinkFighter`)
PATROL → CHASE → ATTACK selon la distance du joueur ; ATTACK tire seulement dans le cône ; FLEE sous 25 % (cap home, throttle 1, pas de tir) ; RETURN après 10 s sans le joueur puis PATROL au home ; RAID : vers la cible puis ATTACK ; ESCORT suit à ≈ 60 m ; ESCORT attaque la menace (joueur) ; `desiredDir` toujours unitaire même sans point de passage.
En jeu : un chasseur au contact passe droit sur le joueur puis dégage, tire en rafales de 3 coups/s uniquement dans l'axe, les tirs ennemis sont **verts** et touchent un joueur immobile ≥ 50 % du temps à 300 m.

---

## 7. Récolteurs ennemis : `sim/harvesterAI.ts`

### Rôle
Boucle économique ennemie : aller sur C, choisir un gisement, se poser, miner, rentrer, livrer.

### Valeurs
`enemy.harvester` : `hp 120` (× `hpMul`), `maxSpeedAtmo 80`, `maxSpeedSpace 155`, `cargo 20`, `mineInterval 4 s`/unité (*Écart* : brief 2 s, relevé à 4 pour l'équilibrage de la menace), `baseCount 2`, `maxCount 4`, `radius 6`. Prix de livraison : `CONFIG.resources.*.price` (fer 10, cristal 25, plasma 60). Respawn d'un gisement épuisé : `mining.respawnTime 180 s`.

### Perception et cerveau
Cerveau : `id` (id du vaisseau), `state`, `deposit`, `cargo` (plasma/cristal/fer), `mineTimer` (chrono d'état et verrou), `delivered` (valeur à livrer, remise à 0 par l'appelant après lecture). Perception : `self`, `home` (pad ennemi), `mineArea` (point au-dessus de C, côté B, à `R + 200 m` du centre), `deposits`, `attacked` (= `sinceHit < 2 s`), `escortAlive` (un chasseur a `escortId` = cet id).

### Machine à états
Constantes (annexe A) : altitude de départ 80 m, rayon de sélection 400 m, hauteur d'approche au-dessus du gisement 30 m, rayon d'arrivée 15 m, rayon du pad 60 m, délai entre tentatives de sélection 1 s.
- **Fuite globale** (testée avant l'état) : `attacked` et pas d'escorte vivante et état ∉ {DELIVER, FLEE} → libère le gisement puis FLEE.
- `DEPART` : cap sur la verticale locale de B, `throttle 0,5` ; altitude relative au pad ≥ 80 m → TRAVEL.
- `TRAVEL` : cap sur `mineArea`, `throttle 1` ; distance < 400 m → SELECT (première tentative immédiate).
- `SELECT` : vol stationnaire (throttle 0, cap sur la verticale de C), tentative de choix toutes les 1 s : gisement non épuisé, **non réservé par un autre** (réservé par soi accepté), priorité **plasma > cristal > fer** puis le plus proche à priorité égale ; le gagnant est **réservé** (`reservedBy = id`) → LAND. Aucun gisement : reste en SELECT indéfiniment (nouvelle tentative chaque seconde).
- `LAND` : sans gisement → SELECT. Phase 1 : cap sur le point à 30 m au-dessus du gisement avec **freinage proportionnel** `throttle = clamp(distance / 250, 0,08, 1)` ; distance ≤ 15 m → verrou d'atterrissage (`mineTimer = 1`). Phase 2 (verrouillée) : cap sur le gisement, `throttle 0`, `land = true` (descente à 6 m/s). Corps posé → MINE.
- `MINE` : `land = true`, `throttle 0`. Soute pleine (somme ≥ 20) ou gisement vide → libère, RETURN. Chaque `mineInterval` : `gisement.quantity −= 1`, `cargo[type] += 1` ; si le gisement tombe à 0 → libère (arme son `respawnTimer = 180`) puis RETURN.
- `RETURN` : cap sur le home, `throttle 1` ; à ≤ 60 m du pad : `land = true`, `throttle 0` ; posé → DELIVER.
- `DELIVER` : `delivered += Σ cargo × prix`, soute vidée, décollage (cap vertical, `throttle 0,5`) → DEPART (le même pas).
- `FLEE` : comme RETURN (cap home, pleine vitesse, atterrit à ≤ 60 m) ; posé → DELIVER (la soute partielle est livrée).
`releaseDeposit` : retire la réservation si elle est à soi ; si la quantité est ≤ 0, arme `respawnTimer = mining.respawnTime`.

### Cas limites
- **Deux IA sur le même gisement** : la sélection est séquentielle dans le pas ; le second voit `reservedBy ≠ null` et passe au suivant. Un gisement réservé n'est jamais choisi par un autre récolteur. Le joueur, lui, n'est pas bloqué par la réservation : si le joueur épuise le gisement pendant LAND, MINE détecte `quantity ≤ 0` et rentre à vide.
- Récolteur détruit : la réservation est libérée par `dropShipLoot`, la quantité déjà extraite reste dans sa soute (lâchée en butin).
- Gisement épuisé par le récolteur : seul `releaseDeposit` arme le chrono de réapparition côté IA.

### Pièges (DECISIONS J7)
- **Récolteurs bloqués en LAND** : un point d'approche à moins que la garde au sol (25 m) les faisait tourner autour sans jamais l'atteindre. Correctifs : approche à **30 m** (> 25 m) et **freinage proportionnel** à la distance. Test indispensable : un cycle complet doit aboutir.
- Le minage ennemi a été ralenti (2 → 4 s/u) plutôt que de relever les seuils de menace figés par les tests.

### Critères (`harvesterAI.test.ts`)
Cycle complet DEPART → TRAVEL → SELECT → LAND → MINE → RETURN → DELIVER avec livraison (valeur = Σ unités × prix) ; préférence plasma > cristal > fer, puis le plus proche ; **réservation respectée par un 2ᵉ récolteur** ; FLEE si attaqué sans escorte, pas avec escorte, **jamais depuis DELIVER**.

---

## 8. Économie ennemie, menace, apparitions, raids : `sim/enemyEconomy.ts`, `sim/raid.ts`, `enemies.ts`

### 8.1 `sim/enemyEconomy.ts`
État : `treasury`, `delivered` (cumul de valeur), `threat` (1..5), `raidTimer` (Infinity au départ), `warned`.

| Menace | `delivered` ≥ | maxFighters | hpMul | turretDmgMul | raidInterval (s) | raidSize |
|---|---|---|---|---|---|---|
| 1 | 0 | 3 | 1,0 | 1,0 | 0 | 0 |
| 2 | 400 | 4 | 1,1 | 1,1 | 360 | 3 |
| 3 | 1000 | 5 | 1,2 | 1,2 | 300 | 4 |
| 4 | 2000 | 6 | 1,3 | 1,3 | 240 | 5 |
| 5 | 3500 | 8 | 1,4 | 1,4 | 180 | 6 |

(clé `CONFIG.enemy.threat`, tableau d'objets ; les seuils sont figés par les tests.)
- `deliver(econ, valeur) → bool` : ajoute au trésor et au cumul ; recalcule le niveau (plus haut seuil atteint) ; **renvoie vrai seulement si le niveau change**, et alors réarme `raidTimer = raidInterval du nouveau niveau` (Infinity si 0) et `warned = false`.
- `enemyLimits(econ) → {maxFighters, maxHarvesters, hpMul, turretDmgMul}` ; `maxHarvesters = min(maxCount 4, baseCount 2 + (menace − 1))`.
- `stepRaids(econ, dt, warnAt, onWarning(eta)) → taille du raid à lancer ce pas (0 sinon)` : chrono infini → 0 ; sinon décrémente ; si `warnAt > 0`, pas encore averti et chrono ≤ `warnAt` → `onWarning(chrono)` **une seule fois** ; à ≤ 0 : renvoie `raidSize`, réarme le chrono à l'intervalle et `warned = false`.
Critères (`enemyEconomy.test.ts`) : état initial ; livraison cumulative ; seuils 0/400/1000/2000/3500 → 1..5 ; `true` seulement au changement de niveau et réarmement ; limites par niveau ; récolteurs plafonnés ; aucun raid en menace 1 ; menace 2 → raid de 3 après 360 s puis réarmement ; avertissement unique ; réarmé après un raid.

### 8.2 `sim/raid.ts`
- `pickRaidTarget(structures, depuis) → structure | null` : parmi les structures vivantes, plus haute priorité puis la plus proche. Ordre : `turret` (0) > `missileBattery` (1) > `shieldGenerator` (2) > `radar` (3) > `refinery` (4) > `droneBay` (5) > `hq`/`hq_enemy` (6) > `hangar` (7). **Le pad n'est jamais visé.** Liste vide ou tout détruit : null.
- `raidApproachPoint(centreBase, verticale, depuis, index, count, rayon, altitude, out)` : point d'arrivée en éventail (pas de 25° entre raiders adjacents, centré), du côté de `depuis` projeté sur le plan tangent, à `rayon` m et `altitude` m. Direction dégénérée : axe de repli. **Non utilisée par l'intégration actuelle** (les raiders vont directement sur leur structure) ; à fournir et tester, sans l'appeler.
Critères (`raid.test.ts`) : tourelle vivante préférée au QG ; ignore les détruites ; plus proche à priorité égale ; ordre complet ; jamais le pad ; null si vide ; point d'arrivée à radius horizontal et altitude verticale du côté de `depuis` ; points distincts par index ; `depuis` en l'air projeté.

### 8.3 Apparitions et raids (`enemies.ts`, orchestrateur)
- Chrono d'apparition : initial 2 s, puis toutes les **20 s**. À chaque échéance : si `récolteurs < maxHarvesters` → un récolteur + (si `chasseurs < maxFighters`) un chasseur d'escorte ; sinon si `chasseurs < maxFighters` → un chasseur de patrouille. Apparition au-dessus du pad (+40 m) avec un décalage est-ouest aléatoire ±30 m, orientation du pad. PV = base × `hpMul`.
- **Les raiders et les escortes de convoi ignorent `maxFighters`** et comptent ensuite dans l'effectif (les apparitions normales sont bloquées tant que l'effectif dépasse la limite).
- Patrouille : 4 points (est, nord, ouest, sud) à 600 m du pad, 250 m d'altitude.
- `stepRaids` à chaque pas ; `warnAt = 45 s` si le radar est niveau ≥ 1 (réglé par `baseManager`), 0 sinon (annonce à l'arrivée seulement). Alerte : événement `raid:warning {eta}` + message danger « Raid ennemi dans N s ! ». Départ du raid : `raidSize` chasseurs `raider = true`, événements `raid:started {size}` et message « Raid ennemi en approche ! ».
- **Raider** : sa cible est `pickRaidTarget(structures du joueur, sa position)` recalculée à chaque pas ; il ne « voit » le joueur qu'à moins de **350 m**.
- Livraisons : à chaque `h.brain.delivered > 0`, `deliver` ; niveau changé → événement `threat:changed` + message « Menace ennemie : niveau N » (warn, 3 s) ; `delivered` remis à 0.
- **Victoire** (`defeated`) : plus d'apparitions (chrono maintenu à 20 s), `raidTimer = Infinity`, les existants restent.

### Pièges
- Raiders qui rentraient : règle « joueur perdu → RETURN » désactivée tant qu'une structure est visée (§6.3).
- Raiders et joueur : sans la limite de 350 m ils abandonnaient les structures pour le joueur.

---

## 9. Convois de plasma : `sim/convoyAI.ts`, `convoys.ts`

### Valeurs `enemy.convoy`
`firstDelay 150 s`, `interval 300 s`, `cargoCount 2`, `escorts 2` (donc 1 chasseur par cargo), `hp 360` (× `hpMul`), `radius 9`, `modelScale 1,8` (modèle provisoire : récolteur ×1,8), vitesses 60 (air) / 120 (espace), `thrust 35`, `turnRate 0,8`, `minTerrainClearance 40`, `cruiseRadius 2000`, `arcStep 40°`, `approachHeight 60`, `arriveRadius 80`, `slowRadius 400`, `spacing 60`, `plasma 15`, `lootContainers 3`, `lootCredits 120`. Marqueurs HUD visibles jusqu'à 8000 m.

### Route : `planConvoyRoute(planèteDépart, depuis, planèteArrivée, vers, params, out)`
Remplit `out` (vidé d'abord ; nouveaux Vector3 : appel unique au départ) dans l'ordre : (1) montée = `centre(départ) + dir(depuis) × cruiseRadius` ; (2) arc de grand cercle autour de la planète de départ, à `cruiseRadius`, de `dir(depuis)` vers la direction centre→centre, points tous les ≤ `arcStep`, point final inclus ; (3) arc autour de la planète d'arrivée, de la direction vers la planète de départ jusqu'à `dir(vers)` ; (4) point final = `vers + verticale(vers) × approachHeight`. Points consécutifs confondus non dupliqués. Aucun segment ne passe à moins de `planet.radius` (1000 m) d'un centre de planète. Arc antipodal (180°) sans NaN. `dir(p)` = (p − centre) normalisé, repli +Y.

### Pilotage : `thinkConvoy(brain, self, route, {arriveRadius, slowRadius}, out)`
États `CLIMB` (point 0) → `CRUISE` (points intermédiaires) → `APPROACH` (dernier point) → `ARRIVED` (terminal : `throttle 0`, `land true`, cap inchangé).
- Cap sur `route[waypoint]` ; point atteint si distance ≤ 80 m → suivant (borné à un passage par point par pas). Dernier point atteint → ARRIVED. Route vide ou point inatteignable (corrompu) → ARRIVED directement.
- `throttle 1` sauf en APPROACH : `clamp(distance restante / slowRadius, 0,25, 1)` (0,25 si `slowRadius = 0`). `fire` toujours faux.

### Intégration (`convoys.ts`)
- Premier convoi à 150 s de partie, puis un toutes les 300 s (aucun plafond de convois simultanés ; plus de lancement si `defeated`).
- Départ : cargos en file au-dessus de la zone de minage de C (`mineArea`), espacés de 60 m ; chaque cargo reçoit un chasseur d'escorte (position à ±40 m latéralement et +15 m, alternant) en état ESCORT sur l'id du cargo. Message warn « Convoi de plasma ennemi parti de Mineria vers Kharon : interceptez-le ! ».
- Les cargos sont des cibles de combat comme les autres vaisseaux (`enemyShips`, `missileTargets`, escortables des chasseurs).
- **Arrivée** : cargo retiré, `deliver(econ, 15 × 60 = 900)` (menace éventuelle, événement + message), message « Un cargo ennemi a livré son plasma à Kharon ». Les escortes restantes perdent leur escorté et passent en PATROL.
- **Destruction** : 3 conteneurs de plasma de `max(1, round(15/3)) = 5` unités chacun + 120 crédits ; événement `entity:destroyed` ; message « Cargo de convoi détruit : plasma largué ! ».
Critères (`convoyAI.test.ts`) : la route commence à `cruiseRadius` au-dessus de `depuis` et se termine à `approachHeight` au-dessus du pad ; pas d'arc > `arcStep` ; points d'arc à `cruiseRadius` ; aucun point/segment à moins de 1000 m d'un centre ; antipodal sans NaN ; pas de doublon ; `out` vidé ; `thinkConvoy` : passage au point suivant dans `arriveRadius`, séquence CLIMB → CRUISE → APPROACH → ARRIVED, throttle d'approche dans [0,25 ; 1], route vide → ARRIVED, direction unitaire ; **un cargo simulé de C vers B atteint ARRIVED en moins de 300 s**.

---

## 10. Tourelles : `sim/turretAI.ts`, `entities/turret.ts`, `turrets.ts`

### Valeurs `turret`
`hp 200`, `range 1200`, `turnRate 90°/s`, `damage 12`, `fireRate 1,5`, `projectileSpeed 500`, `respawnTime 90`, `enemyCount 8`, `enemyRingRadius 90`, `losSampleStep 20`. Niveau des tourelles du joueur (`defenses.turretLevel`) : `+0,25` par niveau sur dégâts, portée et PV (niveau 0..3, prix 500 / 1200 / 2500) ; prix d'une tourelle 400, 6 emplacements max, 2 offertes (`base.startingTurrets`). Tourelles ennemies : 8 sur B aux emplacements `enemyBase.slots.turrets`, dégâts × `turretDmgMul` de la menace (pas de bonus de PV ni de portée).
Constantes propres : tangage de la tête borné à [−10°, 85°], tolérance d'alignement avant tir 2°, longueur du canon 3,5 m, hauteur de la tête 4 m, rayon de collision 4 m.

### `hasLineOfSight(planète, depuis, verticale, cible, pas)`
Faux si la cible est sous ou sur l'horizon local (`(cible − depuis) · verticale ≤ 0`). Sinon on échantillonne le segment tous les `pas` m (i ≥ 1, extrémités exclues, **sur tout le segment**) ; faux si un échantillon passe sous `max(surfaceRadius, rayon de la mer)` ou au centre de la planète. Sinon vrai.

### `stepTurret(state, frame, cibles, params, dt, fireDir) → bool tire`
État : `yaw` (rad, autour de +Y du socle, 0 = +Z), `pitch` (0 = horizontal, + = haut), `cooldown`, `targetId`. Cadre : bouche (monde), quaternion du socle, planète.
1. `cooldown = max(0, cooldown − dt)`.
2. **Acquisition** : cibles vivantes, à ≤ portée de la bouche, avec ligne de vue ; **garde la cible courante tant qu'elle est valide**, sinon prend la plus proche valide.
3. **Visée prédictive** (`leadDirection`, tireur immobile) ; sans solution, la tête ne bouge pas et il n'y a pas de tir. Avec solution : direction exprimée dans le repère du socle (inverse du quaternion), `yawCible = atan2(x, z)`, `pitchCible = asin(y)` ; lacet par le plus court chemin enveloppé dans [−π, π], tangage ; chaque axe avance d'au plus `turnRate × dt` ; tangage borné à [−10°, 85°].
4. Axe de la tête en monde calculé (écrit dans `fireDir`). **Tir** si une solution existe, `cooldown ≤ 0` et l'axe de la tête est à moins de 2° de la visée : `cooldown = 1 / fireRate`.

### `entities/turret.ts`
Structure `turret` (socle, PV, destruction) + tête orientable enfant à (0, 4, 0), ordre d'Euler « YXZ » : rotation = (−pitch, yaw, 0). `muzzle(out)` = position monde de la tête + axe du canon × 3,5. `updateVisual()` applique yaw/pitch. `updateRespawn(dt, respawns, world)` : détruite et `respawns` → arme un chrono de 90 s au premier appel, à 0 → `structure.repair(maxHp)` ; vivante : chrono à 0 ; `respawns = false` : rien.

### `turrets.ts` (orchestrateur)
Construit les tourelles ennemies (au pied : `siteGroundPoint`/`siteQuaternion` de la base, tête initiale orientée vers l'extérieur `yaw = atan2(est, nord)`) et celles du joueur (emplacements `base.slots.turrets`, PV × `playerMul.hp`). `step(dt, ciblesPourEnnemies = [joueur], ciblesPourJoueur = vaisseaux ennemis)` : pour chaque tourelle vivante, `stepTurret` ; si tir : projectile de vitesse `500 × fireDir`, dégâts `12 × multiplicateur`, portée = portée courante (× `playerMul.range` pour le joueur), équipe et propriétaire de la structure. Les dégâts subis passent par `damageFilter` (dôme de la base du joueur). Les tourelles ennemies réapparaissent sauf `enemyRespawns = false` (victoire) ; celles du joueur ne réapparaissent pas.

### Critères (`turretAI.test.ts`, `turret.test.ts`)
LOS : plaine dégagée vraie, sous l'horizon fausse, **à travers une montagne** fausse, obstacle loin du premier échantillon détecté (régression). Acquisition : plus proche valide ; cible courante conservée même si une plus proche apparaît ; reprise à la mort ; hors portée ; sous l'horizon ignorée. Rotation : jamais plus de `turnRate·dt` par axe, lacet dans [−π, π], tangage dans [−10°, 85°] au zénith, sans solution la tête reste. Tir : pas de tir avant alignement (< 2°) ; cadence = `fireRate` ; cible mobile : projectile (`fireDir × 500`) passe à < 3 m. Entité : tête enfant à `headHeight`, `place` délègue, yaw π/2 → canon vers +X du socle, pitch positif vers le haut, bouche = tête + axe × 3,5, respawn après 90 s et pas avant, aucun respawn si désactivé, vivante : chrono à 0.

---

## 11. Astéroïdes destructibles : `asteroidTargets.ts`

Les astéroïdes (ceinture + champ épars, `CONFIG.asteroids`) deviennent des cibles de combat (équipe `neutral`, vitesse nulle) **seulement à moins de 1500 m + rayon du joueur**, rafraîchi toutes les 0,5 s (le test des projectiles est linéaire en nombre de cibles).
- PV = `rayon × 1,2` (donc un missile de 60 PV détruit jusqu'à 50 m de rayon). Détruit : `units = 0`, `respawnTimer = asteroids.mining.respawnTime (240 s)`, retiré du registre ; 60 % de chance de lâcher un conteneur de 1 à 3 unités (type tiré selon `asteroids.mining.weights` fer 0,6 / cristal 0,3 / plasma 0,1).
- Un astéroïde épuisé par le minage (`respawnTimer > 0`) n'est plus une cible ; à la réapparition (`respawnTimer ≤ 0`) il redevient vivant à PV pleins.
- `nearby` expose les cibles enregistrées (verrouillables par les missiles). Les tirs de toutes les équipes les touchent.
Critère en jeu : un astéroïde de 20 m de rayon (24 PV) tombe en 3 tirs de laser de niveau 0 ; un missile suffit jusqu'à 50 m ; il disparaît puis réapparaît après 240 s.

---

## 12. Assemblage : `warfare.ts` (orchestrateur)

`Warfare` crée `CombatSystem`, enregistre les structures non-pad des deux bases comme cibles (filtre de dégâts du dôme pour l'équipe joueur ; message danger « Votre base est attaquée ! » au plus une fois par fenêtre de 30 s), construit `TurretSystem`, `EnemySystem`, `Convoys`, `BaseManager`.
- **Destruction du QG ennemi** : `defeated = true`, tourelles ennemies sans réapparition, message « VICTOIRE — QG ennemi détruit : Kharon ne produit plus de vaisseaux » (10 s), butin de **2000 crédits**, événement `victory {time}`.
- Ordre du pas : `combat.step` → `enemies.step` → `convoys.step` → `base.step` → mise à jour de `enemyDamageMul` → reconstruction des listes `enemyShips` (chasseurs, récolteurs, cargos) et `missileTargets` (mêmes objets) → `turrets.step`.
- `fillHud` : bouclier, bouclier max, menace, état du dôme et de la base. `onRespawn` : bouclier plein.
- Marqueurs HUD : chasseurs et récolteurs jusqu'à `markerRange` (radar 0 : 1200 / 1500 m ; radar 1 : 2000 ; radar 2 : 5000 et récolteurs partout), convois jusqu'à 8000 m.

---

## 13. Rendu des effets de combat

Règles communes : `object3d` (Group) ajouté à la scène par `CombatSystem` ; aucune allocation par frame ; `dispose()` libère géométries et matériaux ; `frustumCulled = false` ; budget < 10 draw calls pour `Effects`.

### 13.1 `render/laserBolts.ts` + `laser.{vert,frag}.glsl`
- Un `InstancedMesh` de quads (capacité 512), un quad par projectile actif (au-delà : ignorés). Attributs d'instance : direction unitaire (vitesse normalisée ; vitesse nulle → direction nulle, **jamais de NaN**), couleur d'équipe, graine de scintillement.
- Couleurs (linéaires) : **joueur rouge (1,0 ; 0,12 ; 0,08)**, **ennemi vert (0,3 ; 1,0 ; 0,25)**, neutre jaune (1,0 ; 0,8 ; 0,3) (demande d'Alexis).
- Géométrie calculée dans le vertex shader : billboard **axial** (largeur = axe de tir × direction vers la caméra, normalisé ; secours croisé avec +Y puis +X si dégénéré). Tête du trait à la position du projectile, queue derrière. Largeur `max(1,8 m ; distanceCaméra × 0,0045)`, longueur `max(32 m ; distanceCaméra × 0,04)` : **le trait reste visible de loin** (≈ 3 px de large).
- Fragment : cœur blanc étroit (profil gaussien) + halo coloré large ; tête plus brillante, queue qui s'efface ; léger scintillement (temps + graine). Additif, transparent, `depthWrite` faux.
- **Éclairs de bouche** : pool de 16 sprites, durée 0,06 s, taille 2,5 m, couleur d'équipe, orientés selon la direction de tir ; recyclage circulaire au-delà de 16. `activeFlashes` = éclairs de moins de 0,06 s.
- API : `sync(pool, cameraPos)`, `muzzleFlash(at, dir, team)`, `update(dt)`, `count`, `dispose()`.
Critères (`laserBolts.test.ts`) : shaders avec chunks logdepthbuf ; `count` = projectiles actifs (inactifs ignorés, plafonné à 512) ; trait orienté selon la vitesse, tête à la position ; couleur d'instance = couleur d'équipe ; éclair éteint après `update(0,1)` ; couleur d'équipe de l'éclair ; recyclage au-delà de 16 ; matériaux additifs transparents sans écriture de profondeur ; vitesse nulle sans NaN.

### 13.2 `render/effects.ts` + `effects.{vert,frag}.glsl`
- Projectiles « boîtes » (`syncProjectiles`, un InstancedMesh par équipe, étiré ×14 m selon la vitesse ; couleurs joueur 0x66e0ff, ennemi 0xff5530, neutre 0xffcc55) : **hérité, plus appelé par `CombatSystem`**, à conserver pour les tests.
- **Impacts** : pool de 64 petites sphères additives (rayon 1,6 m, durée 0,25 s, taille décroissante linéaire, teinte d'équipe), recyclage du plus ancien.
- **Explosions** : pool de 24, durée 1,5 s. Boule de feu = sphère instanciée dont le rayon est calculé dans le vertex shader (0 → 2 × size en 0,6 s, bosses de flamme par produit de sinus) ; fragment : rampe blanc chaud → orange → rouge sombre (changement à t = 0,35), fondu de 0,4 à 1. Onde de choc : anneau plat, rayon 0 → 4 × size en 0,4 s, couleur 0xffaa55 éteinte linéairement. Débris : 12 cubes sombres (0x3a3a3a, 0,35 m) par explosion, vitesse radiale 14 ± 10 m/s, ralentissement `1 − 1,4·dt`, réduits sur les 0,4 dernières secondes. La durée du shader (1,5 s) doit rester synchronisée avec le module.
- API : `impact(point, team)`, `explosion(point, size)`, `update(dt)`, `activeImpacts`, `activeExplosions`.
Critères (`effects.test.ts`) : shaders avec chunks ; 3 projectiles joueur + 2 ennemis → counts 3 et 2, neutre 0 ; saturation à 512 par équipe ; un mesh par équipe, additif, non culled ; < 10 draw calls ; explosion puis `update(2)` → plus d'explosion active ; 100 impacts : pas de dépassement, le plus ancien recyclé ; impact orienté selon la vitesse sans allocation visible.

### 13.3 `render/blasts.ts` + `blast.{vert,frag}.glsl` (grosses explosions)
Pool de **12** explosions (`MAX_BLASTS`), chacune composée de trois billboards instanciés (orientés par la matrice de vue dans le vertex shader, un shader à 3 modes) et d'une lumière.
- **Flash** (additif) : rayon `4 × size` décroissant linéairement sur **0,12 s**.
- **Étincelles** (additif) : 24 par explosion, directions aléatoires, vitesse `(40 à 90) × size/4` m/s, durée 0,5 à 0,9 s, ralentissement `1 − 2·dt`, étirement proportionnel à la vitesse (borné de 0,5 à 8), jaune → orange.
- **Fumée** (blending normal) : 10 bouffées, rayon de `0,8 m` à `3 × size`, montée selon `up` (verticale locale ; nulle → +Y) de `0,2 × size/4` m/s, décalages initiaux aléatoires 0,35 × size, sombre qui s'éclaircit, fondu sur **3 s** (durée de vie d'une explosion).
- **Lumière** : pool de 4 PointLight orange (0xff8830), pic 500, décroissance linéaire sur 0,4 s, distance `60 × (0,5 + k·0,5)` avec `k = size/4`.
- Aléatoire **déterministe** (PRNG à graine interne, jamais `Math.random`) : deux instances donnent le même résultat. Recyclage du plus ancien au-delà de 12. `active` = explosions en cours.
Critères (`blasts.test.ts`) : shaders ; `spawn` → active 1 puis 0 après 3 s ; recyclage ; étincelles s'éloignent et ralentissent ; fumée grossit et monte selon `up` ; lumière allumée puis éteinte après 0,4 s ; taille proportionnelle à `size` ; pas de NaN si `up` nul ; déterminisme.

### 13.4 `render/missileTrail.ts` + `missileTrail.{vert,frag}.glsl`
Pour `POOL_SIZE` missiles : **flamme** (cône ouvert additif, 3 m × 0,8 m à pleine poussée, échelle × `thrust`, axe selon la vitesse, pointe à 1 m derrière le missile ; fragment : cœur 0xffe9b8 → extérieur 0xff5a14, scintillement sinusoïdal) ; **fumée** (pool `MAX_PUFFS = 400`, billboards en blending normal, une bouffée tous les `EMIT_SPACING = 3 m` parcourus par un missile qui pousse, diamètre 0,6 → 4 m, montée 1,2 m/s, vie `PUFF_LIFE = 2,5 s`, gris clair/foncé). Pas de flamme ni de fumée si `thrust = 0` (largage) ou missile inactif. Les bouffées **survivent** au missile (la traînée s'efface naturellement). Première frame de poussée : position de référence sans émission immédiate.
Critères (`missileTrail.test.ts`) : aucun effet sans missile actif ; pas de flamme inactif/thrust 0 ; bouffées ≈ distance / 3 ; plafonné à 400 ; expiration après 2,5 s ; traînée persistante après disparition ; `dispose` libère.

---

## 14. Synthèse des pièges de conception (DECISIONS.md)

| Piège | Symptôme | Règle à respecter |
|---|---|---|
| `leadDirection` dans le repère du tireur | Chasseur à 150 m/s rate 95 % des tirs | Vitesse relative ; direction = `R0 + V·t`. Test tireur mobile obligatoire. |
| Orbite à 50 % de tangente | Nez à 45° de la cible, jamais dans le cône de 8° | Passes de mitraillage : `w = 0,95` au-delà de 180 m, orbite seulement en deçà. |
| Récolteurs bloqués en LAND | Tournent autour d'un point plus bas que la garde au sol (25 m) | Approche à 30 m, freinage `distance/250` (min 0,08). |
| Raiders qui rentraient | « Joueur perdu → RETURN » avant d'avoir tiré | Règle désactivée tant qu'une structure est visée ; joueur ignoré au-delà de 350 m. |
| Missiles trop lents | 280 m/s ne rattrapait pas un chasseur à 350 m/s | `speed 480`, rampe d'allumage de 0,9 s. |
| Chasseurs semés | 220 m/s dans l'espace, le joueur les distançait | `maxSpeedSpace 350`. |
| Menace figée par les tests | Seuils 400/1000/2000/3500 | On règle l'équilibrage via `mineInterval` (4 s), pas via les seuils. |
| Lasers invisibles de loin | Trait trop fin à 800 m | Largeur et longueur minimales proportionnelles à la distance caméra. |
| Missile sans verrou inutile | Aucun tir possible sans cible | Tir « dumb » : ligne droite, convergence à 800 m, touche toute cible sur la route. |
| Astéroïdes trop nombreux comme cibles | Coût linéaire du test projectile × cibles | Enregistrement seulement à < 1500 m, rafraîchi toutes les 0,5 s. |
| Niveau de tourelle ambigu | Brief : « niv. 1 → 2 → 3 » avec 3 prix | Niveau 0 → 3, trois prix 500 / 1200 / 2500. |
| Cargo de convoi sans modèle | — | Modèle provisoire : récolteur × 1,8. |

---

## 15. Critères d'acceptation globaux (en jeu)

1. **Boucle de combat** : au départ, 3 chasseurs maximum et 2 récolteurs ; après ~20 s un récolteur sort de B avec son escorte et se dirige vers Mineria.
2. **Économie → menace** : laisser les récolteurs livrer ; après 400 de valeur livrée le HUD passe à la menace 2, le message « Menace ennemie : niveau 2 » apparaît, un raid de 3 chasseurs part 360 s plus tard (annoncé 45 s avant avec radar ≥ 1).
3. **Interception** : abattre un récolteur (120 PV, 12 coups à 10 dégâts) lâche sa soute en conteneurs + 40 crédits ; aspiré automatiquement à moins de 400 m.
4. **Raid** : les raiders attaquent d'abord les tourelles du joueur ; ils ne se détournent vers le joueur qu'à moins de 350 m ; ils ne rentrent pas tant qu'une structure vivante existe.
5. **Missiles** : maintenir le viseur 1,2 s dans un cône de 10° verrouille (carré jaune → rouge) ; un tir verrouillé détruit un chasseur de 40 PV (60 dégâts) ; un missile à 480 m/s rattrape un chasseur à 350 m/s ; 6 munitions, recharge complète au pad ; 2 missiles visibles sous les ailes.
6. **Visée** : le losange d'interception devient rouge plein quand il recouvre le viseur ; un tir à ce moment touche un chasseur qui traverse.
7. **Tourelles** : une tourelle ennemie ne tire jamais à travers le relief ni sur une cible sous l'horizon ; elle réapparaît 90 s après sa destruction ; détruire le QG ennemi (3000 PV) stoppe apparitions, raids et réapparitions.
8. **Convoi** : le premier convoi part à 150 s ; 2 cargos escortés suivent la route spatiale à 2000 m du centre ; livrés, ils ajoutent 900 à la valeur livrée par cargo ; détruits, 15 plasma en 3 conteneurs + 120 crédits chacun.
9. **Effets** : tirs joueur rouges, ennemis verts, éclairs de bouche, étincelles d'impact, grosses explosions avec fumée de 3 s et lumière brève, traînées de missiles avec flamme et fumée ; aucune erreur console WebGL ; profondeur logarithmique cohérente (les effets ne sont pas masqués par les planètes à grande distance).
10. **Performance** : 512 projectiles actifs, 12 explosions et 6 missiles sans chute sous 55 FPS sur la machine cible ; aucune allocation visible dans le profileur sur les boucles de pas.
11. **Qualité** : `bun run check` (tsc strict + biome + tests) vert ; tous les tests de la liste ci-dessus passent.

---

## 16. Découpage en tickets

Règle de taille : 1 à 3 fichiers, un seul sujet, critères vérifiables par un test. Les tickets de simulation ont un fichier de test associé (`tests/<nom>.test.ts`) à créer ou à faire passer (les critères d'acceptation de chaque section servent de cahier des tests). Tout ticket doit rappeler les règles de §0.2.

### 16.1 Tickets exécutables par un modèle local (parallélisables sauf mention)

| Id | Titre | Fichiers | Dépend de | Critères d'acceptation |
|---|---|---|---|---|
| C-01 | Pool de projectiles et collisions | `src/sim/combat.ts` (partie pool + `stepProjectiles`) | contrats `types.ts`, `gravity`, `terrain` | §1 : tests Pool + `stepProjectiles` (dont perf 300×50×60 < 50 ms). |
| C-02 | Bouclier et visée prédictive | `src/sim/combat.ts` (partie `absorbDamage`, `regenShield`, `leadDirection`) | C-01 (même fichier : **séquentiel**) | §1 : tests boucliers et `leadDirection` (dont tireur mobile). |
| C-03 | Point d'interception et cardan | `src/sim/aim.ts` | — | §2 : `aim.test.ts`. |
| C-04 | Verrouillage missile | `src/sim/lockOn.ts` | — | §4.2 : `lockOn.test.ts`. |
| C-05 | Guidage de missile | `src/sim/missile.ts` | — | §4.1 : `missile.test.ts`. |
| C-06 | Vol IA | `src/sim/aiFlight.ts` | `airDensity`, `gravity`, `terrain` | §5 : bloc `steerShip`. |
| C-07 | IA des chasseurs | `src/sim/fighterAI.ts` | C-06 (types seulement : `AiBody`, `ShipCommand`) | §6 : bloc `thinkFighter`. |
| C-08 | IA des récolteurs | `src/sim/harvesterAI.ts` | — | §7 : `harvesterAI.test.ts`. |
| C-09 | Économie et menace ennemies | `src/sim/enemyEconomy.ts` | — | §8.1 : `enemyEconomy.test.ts`. |
| C-10 | Choix des cibles de raid | `src/sim/raid.ts` | — | §8.2 : `raid.test.ts`. |
| C-11 | Route et pilotage de convoi | `src/sim/convoyAI.ts` | C-06 pour le test de simulation C → B | §9 : `convoyAI.test.ts` (dont 300 s). |
| C-12 | IA des tourelles | `src/sim/turretAI.ts` | C-02 (`leadDirection`) | §10 : `turretAI.test.ts`. |
| C-13 | Conteneur de butin | `src/entities/loot.ts` | `gravityAt`, `terrain` | §3 : `loot.test.ts`. |
| C-14 | Entité tourelle | `src/entities/turret.ts` | C-12 (`TurretState`), `entities/structure.ts` | §10 : `turret.test.ts`. |
| C-15 | Lance-missiles du joueur | `src/entities/playerMissiles.ts` | C-04, C-05, interface `MissileVisual` (voir C-20) | §4.3 : `playerMissiles.test.ts`. |
| C-16 | Batterie de missiles sol-air | `src/entities/missileBattery.ts` | C-05, `entities/structure.ts` | §4.6 : comportement listé (pas de test existant : en écrire un : salve, écart 0,25 s, chrono rechargé seulement avec une cible, contact 4 m, pool plein). |
| C-17 | Traits de laser et éclairs de bouche | `src/render/laserBolts.ts`, `src/render/shaders/laser.vert.glsl`, `laser.frag.glsl` | C-01 (type `ProjectilePool`) | §13.1 : `laserBolts.test.ts`. |
| C-18 | Effets de base (impacts, explosions) | `src/render/effects.ts`, `shaders/effects.vert.glsl`, `effects.frag.glsl` | C-01 (type pool) | §13.2 : `effects.test.ts`. |
| C-19 | Grosses explosions | `src/render/blasts.ts`, `shaders/blast.vert.glsl`, `blast.frag.glsl` | — | §13.3 : `blasts.test.ts`. |
| C-20 | Traînées de missiles | `src/render/missileTrail.ts`, `shaders/missileTrail.vert.glsl`, `missileTrail.frag.glsl` | — (exporte `MissileVisual`) | §13.4 : `missileTrail.test.ts`. |
| C-21 | Indicateurs d'interception SVG | `src/ui/leadIndicator.ts` | — | §2 : `leadIndicator.test.ts`. |
| C-22 | Réticule de verrouillage | `src/ui/lockReticle.ts` | — | §4.5 : `lockReticle.test.ts`. |
| C-23 | Pylônes de missiles | `src/missilePylons.ts` | `CONFIG.playerMissiles` | §4.4 : un petit test à écrire (alternance, vidage pendant le cooldown, visibilité selon les munitions). |
| C-24 | Astéroïdes cibles | `src/asteroidTargets.ts` | contrat `CombatSystem.add/remove/dropLoot` (interface figée par l'orchestrateur) | §11 : test à écrire (enregistrement < 1500 m, PV = 1,2 × rayon, réapparition). |
| C-25 | Types et butin des vaisseaux ennemis | `src/enemyShip.ts` | C-07, C-08 (types des cerveaux), contrat `CombatSystem.dropLoot` | §6 et §7 : paramètres `FIGHTER` / `HARVESTER` conformes au tableau §5 ; `dropShipLoot` (crédits 30–60 ; cristal 30 % ; soute + 40 crédits ; libération de la réservation ; événement). |

### 16.2 Parallélisation

- **Vague 1 (tous indépendants, parallèles)** : C-01, C-03, C-04, C-05, C-06, C-08, C-09, C-10, C-13, C-19, C-20, C-21, C-22.
- **Vague 2** (après leurs dépendances de contrat, parallèles entre eux) : C-02 (après C-01), C-07 (après C-06), C-11, C-12 (après C-02), C-14 (après C-12), C-15 (après C-04, C-05, C-20 pour l'interface `MissileVisual`), C-16 (après C-05), C-17 et C-18 (après C-01), C-23, C-24, C-25.
- Les tickets partageant un fichier (C-01 / C-02 sur `combat.ts`) ne tournent jamais en parallèle.
- `MissileVisual` (4 champs : `active`, `position`, `velocity`, `thrust`) est un contrat : l'orchestrateur l'écrit dans les contrats avant la vague 1 pour débloquer C-15 sans attendre C-20.

### 16.3 À intégrer par l'orchestrateur lui-même (couplage fort, plusieurs systèmes)

| Id | Sujet | Fichiers | Pourquoi |
|---|---|---|---|
| I-01 | Façade combat : registre de cibles, tirs joueur, impacts, explosions, butin et aspiration, hooks audio | `src/combatSystem.ts` | Touche pool, effets, loot, bouclier, joueur, économie (`pickUp`, `addCredits`). Contrats `DamageTarget` et signatures de `fire / explode / damage / dropLoot`. |
| I-02 | Système ennemi : apparitions (20 s), effectifs, perception des IA, tirs ennemis, livraisons, raids, marqueurs | `src/enemies.ts` | Assemble C-07, C-08, C-09, C-10, C-06, C-25 ; lit `playerStructures`, `deposits`, base ennemie. |
| I-03 | Convois : lancement, escortes, arrivée, destruction | `src/convoys.ts` | Dépend d'`EnemySystem` (escortables, `spawnFighter`, `deliver`). |
| I-04 | Tourelles des deux bases : construction, multiplicateurs, filtre dôme, réapparition | `src/turrets.ts` | Dépend de `Base`, `siteGroundPoint`, `baseManager` (niveau, dôme). |
| I-05 | Visée du joueur : viseur flottant, assistance, indicateurs, vecteur vitesse | `src/aiming.ts` | Dépend de la caméra, de `FloatingReticle`, de `Warfare`, du manche virtuel ; formules du §2. |
| I-06 | Assemblage `Warfare` : ordre des pas, listes `enemyShips` / `missileTargets`, victoire, HUD, marqueurs | `src/warfare.ts` | Point de jonction avec `game.ts`, `baseManager`, `extras`. |
| I-07 | Câblage des missiles joueur dans `extras.ts` (pylônes, verrou, réticule, traînées, recharge sur le pad, événement `missile:fired`) | `src/extras.ts` (extrait) | Fichier partagé avec minicarte, victoire, extraction. |
| I-08 | Contrats (`types.ts` : Hittable, Projectile, ShipCommand, AiBody, Cargo, DepositState ; `MissileVisual`; `MissileTarget`) et clés `CONFIG` du domaine | `src/types.ts`, `src/config.ts` (sections combat, ship.laser, playerMissiles, enemy, turret, defenses.missileBattery, aim, extractor) | À figer **avant** la vague 1 : toutes les clés de ce document avec leurs valeurs. |

### 16.4 Ordre recommandé

1. I-08 (contrats + `CONFIG`) → 2. vague 1 → 3. vague 2 → 4. I-01, I-04 → 5. I-02, I-03 → 6. I-05, I-07 → 7. I-06 → 8. passe de vérification en jeu (§15) et captures `tools/screens.ts`.

---

## Annexe A : constantes propres à un module (hors `CONFIG`)

| Module | Constante | Valeur |
|---|---|---|
| `aiFlight` | mélange de verticale quand le relief est trop proche | 0,6 |
| `aiFlight` | horizon de prévisualisation du relief | 1 s |
| `fighterAI` | rayon « point atteint » | 60 m (= `escortDistance`) |
| `fighterAI` | poids d'orbite / passe droite / distance de dégagement | 0,3 / 0,95 / 180 m |
| `fighterAI` | durée d'évitement / constante de temps d'escorte | 1 s / 3 s |
| `fighterAI` | throttle de patrouille | 0,6 |
| `harvesterAI` | altitude de départ / rayon de sélection | 80 m / 400 m |
| `harvesterAI` | hauteur d'approche / rayon d'arrivée / rayon du pad | 30 m / 15 m / 60 m |
| `harvesterAI` | délai de sélection / diviseur de freinage / throttle min | 1 s / 250 m / 0,08 |
| `enemyShip` | récolteur : thrust, turnRate, garde au sol | 45, 1,2, 25 m |
| `enemyShip` | butin d'un récolteur détruit | crédits 40 |
| `enemies` | intervalle d'apparition / délai initial | 20 s / 2 s |
| `enemies` | distance de perception du joueur par un raider | 350 m |
| `enemies` | patrouille : rayon / altitude | 600 m / 250 m |
| `convoyAI` | throttle min en approche | 0,25 |
| `convoys` | portée des marqueurs | 8000 m |
| `raid` | pas angulaire de l'éventail | 25° |
| `turretAI` | tangage min / max / tolérance de tir | −10° / 85° / 2° |
| `turret` | longueur du canon / hauteur de tête / rayon | 3,5 / 4 / 4 m |
| `lockOn` | hystérésis portée / cône | ×1,2 / ×2 |
| `playerMissiles` | décalage de largage / convergence sans verrou / pool | 2 m / 800 m / 6 |
| `missileBattery` | pool / rayon de contact / écart de salve / hauteur de lancement / rayon structure | 8 / 4 m / 0,25 s / 6 m / 5 m |
| `loot` | traînée / rotation / flottement (amplitude, pulsation) / marge sol | 0,5 /s / 0,8 rad/s / 0,15 m, 1,6 rad/s / 0,6 m |
| `combatSystem` | bouches du canon / éjection du butin | (±1,5 ; 0,02 ; 2,9) / (±0,5, 1, ±0,5) × 8 |
| `asteroidTargets` | rayon d'activation / période / PV par m / chance de butin / quantité max | 1500 m / 0,5 s / 1,2 / 0,6 / 3 |
| `effects` | impacts / explosions / débris | 64 (1,6 m, 0,25 s) / 24 (1,5 s) / 12 par explosion |
| `laserBolts` | longueur min / largeur min / pool d'éclairs | 32 m / 1,8 m / 16 (0,06 s, 2,5 m) |
| `blasts` | pool / étincelles / bouffées / lumières | 12 / 24 / 10 / 4 |
| `missileTrail` | flamme (longueur, largeur, écart) / bouffées | 3 m, 0,8 m, 1 m / 400 (2,5 s, 3 m) |

## Annexe B : points d'incertitude à valider avec le propriétaire du jeu

1. **FLEE absorbant** des chasseurs (aucune sortie ni réparation) : conserver, ou ajouter une réparation au home puis retour de mission ?
2. **Escortes qui poursuivent le joueur à < 1500 m** même quand l'escorté n'est pas menacé (contraire au brief : « attaque ce qui le menace dans un rayon de 800 m »).
3. `raidApproachPoint` jamais utilisé en jeu : le conserver comme utilitaire testé ou le supprimer.
4. `missile:locked` déclaré dans `EventMap` mais jamais émis ; `Effects.syncProjectiles` mort mais testé.
5. Récolteurs et cargos : paramètres de vol (thrust, turnRate) en dur hors `CONFIG` pour les récolteurs.
