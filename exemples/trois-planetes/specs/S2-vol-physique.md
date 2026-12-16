# S2 — Vol, physique, contrôles, caméra, vaisseau joueur

> **Lecture pour Godot** (ajouté le 2026-12-16 — cet encadré passe AVANT le texte de la spec)
>
> 1. Les **valeurs, formules, comportements et critères** de cette spec restent la référence. Ne pas les changer.
> 2. Les détails d'implémentation Three.js / navigateur se traduisent avec `docs/07-correspondances.md`.
> 3. Chemins et noms Godot : `docs/03-architecture-godot.md` § 7 (ex. `src/sim/flight.ts` → `src/sim/flight_sim.gd`, `FlightSim`).
> 4. Clés : `CONFIG.bloc.cleEnCamel` → `Cfg.Bloc.CLE_EN_SNAKE`. Tests : `tests/x.test.ts` → `tests/unit/test_x.gd` (GUT).
> 5. Repère : la spec dit « +Z avant, −X droite ». Godot : **−Z avant, +X droite**. Cotes : x → −x, z → −z.
> 6. Tout ce qui parle de `logdepthbuf` est caduc. Seuils de durée des tests : ×10 (DECISIONS D-22).
> 7. § 0.1 signes (inchangés) : `pitch > 0` = nez monte ; `yaw > 0` = nez vers la droite ; `roll > 0` = aile droite descend.
>    Dans le repère Godot (x droite, y haut, z arrière), cible de vitesse angulaire FA ON : **x = +pitch × pitchRate,
>    y = −yaw × yawRate, z = −roll × rollRate** (FA OFF : mêmes signes × accel × dt). `strafe > 0` = accélération vers +X.
>    Tuyère vers +Z local. Les tests de signes du § 0.1 font foi : le ticket `contrat` les écrit en premier.
> 8. § 1 : `KeyboardEvent.code` → actions de l'InputMap (`02-stack-godot.md` § 2.1). Pointer lock → `MOUSE_MODE_CAPTURED`.
>    `preventDefault` et `contextmenu` caducs ; `blur` → perte du focus. Tests : `InputEvent` synthétiques passés à `ShipInput.feed_event`.
> 9. § 2 (boucle) caduc : ticks physiques à 60 Hz, `max_physics_steps_per_frame = 5`. V-02 supprimé.
> 10. § 6 : `resolveContact` reçoit la hauteur et la normale du sol de l'appelant (relief pur ou Terrain3D, D-18).
> 11. § 8 : `Player` = `RigidBody3D`, `custom_integrator = true` ; la sim calcule la vitesse, `_integrate_forces` l'applique (03 § 4.3).
>     `makeBasis(right, up, forward)` → `Basis(right, up, -forward)`.
> 12. § 9.2 : interpolation maison → `physics_interpolation` ; `snapView` → `reset_physics_interpolation()` ; `renderOrder 10` caduc.
> 13. § 13 : cône → `CylinderMesh` (`top_radius = 0`) + `thruster.gdshader` ; `PointLight` → `OmniLight3D`.
> 14. § 14 : le sens de `pivot.rotation.x` est à re-dériver ; le critère « π/2 → tuyère vers (0, −1, 0) » fait foi.
> 15. § 16 : `window.__debug` → commandes `DebugHook` en snake_case (`03-architecture-godot.md` § 8).


Spécification fonctionnelle pour reconstruire de zéro le sous-système « pilotage » de « Trois Planètes »
(Bun + TypeScript strict + Vite + Three.js 0.187, `WebGLRenderer` avec `logarithmicDepthBuffer`, GLSL en `ShaderMaterial`).

Sources de vérité, par ordre de priorité : le code actuel et `src/config.ts` > `DECISIONS.md` > `claude.md` (brief d'origine).
Toutes les valeurs ci-dessous sont celles de `src/config.ts` à la date du 2026-12-16. Quand un test existant porte encore
une ancienne valeur dans son intitulé (ex. « exp(−200/80) », « 150 m/s »), c'est le code et la config qui font foi.

Hors périmètre de ce document (autres spécifications) : terrain (`heightAt`, `normalAt`), rendu des planètes/atmosphères/ciel,
combat, ennemis, HUD (sauf les champs alimentés par ce domaine), minicarte, base, économie, audio, sauvegarde.
Ce domaine ne les consomme que via les interfaces citées.

---

## 0. Conventions transversales

### 0.1 Repères et axes
- Repère LOCAL du vaisseau (celui des modèles glTF) : **+Z = avant (nez)**, **+Y = haut**, **−X = droite** (donc +X = gauche).
- Repère monde : planètes de rayon 1000 m au niveau de la mer ; la verticale locale d'une planète est (position − centre) normalisée.
- `ShipState.angularVelocity` est exprimée en repère LOCAL : x = tangage, y = lacet, z = roulis (rad/s).
- Signes des commandes (vérifiés par test) :
  - `pitch > 0` → nez vers +Y (monte). Souris vers le haut = `pitch > 0`.
  - `yaw > 0` → nez vers −X (donc vers la droite). Souris vers la droite = `yaw > 0`.
  - `roll > 0` → l'aile droite (−X) descend vers −Y (roulis à droite, touche D en AZERTY).
  - `thrust > 0` avant ; `strafe > 0` vers la droite (accélération le long de −X) ; `lift > 0` vers +Y local.
- Conséquences d'implémentation : en FA ON, la cible de vitesse angulaire est (x : −pitch × pitchRate ; y : −yaw × yawRate ;
  z : +roll × rollRate). En FA OFF, intégration `ω.x −= pitch × accel × dt`, `ω.y −= yaw × accel × dt`, `ω.z += roll × accel × dt`.
- Mise à jour de l'attitude : quaternion `q ← q · Δq` (post-multiplication, rotation locale) avec Δq = rotation d'axe ω/|ω| et
  d'angle |ω|·dt, puis renormalisation. Après 10 000 pas combinés, |q| reste 1 à 1e-9 près.
- Une tuyère pointe vers −Z local (flamme vers l'arrière).

### 0.2 Règles de code communes
- Aucune allocation par pas/frame dans les chemins chauds (`stepFlight`, `pre/postFlightAssist`, `resolveContact`, `gravityAt`,
  `computeEnvironment`, `ChaseCamera.update`, `WingPods.aim`, `EngineFx.update`, `HullPlasma.update`) : temporaires au niveau du module.
- Les fonctions de `src/sim/*` sont pures (pas de DOM, pas de scène Three) ; elles modifient l'état passé en paramètre.
- `Math.min/max/clamp` : `clamp(v, min, max)` de `sim/mathUtils.ts` échange les bornes si min > max ; `lerp(a,b,t)` non borné ;
  `angleBetween(a,b)` ∈ [0, π], 0 si un vecteur est nul.
- La simulation tourne à pas fixe 1/60 s (`CONFIG.sim.dt`), le rendu à la fréquence écran avec interpolation (§9).

### 0.3 Types du contrat (`src/types.ts`)
- `ShipControls` : `thrust, strafe, lift, pitch, yaw, roll` ∈ [−1, 1] ; `boost, fire, missile, interact` booléens.
- `ShipState` : `position, velocity` (Vector3 monde), `quaternion`, `angularVelocity` (local), `boostRemaining` (s),
  `boostDepleted`, `gearDown`, `landed`, `flightAssist` (FA, défaut true).
- `FlightParams` : `thrustMain, thrustVertical, thrustLateral, boostMultiplier, boostDuration, boostRecharge, maxSpeedAtmo,
  maxSpeedSpace, dragAtmo, dragSpace, pitchRate, yawRate, rollRate, pitchAccel, yawAccel, rollAccel, reverseFactor,
  safetyMaxSpeed, assistResponse`.
- `Environment` : `planet: PlanetId | null`, `gravity: Vector3` (écrit sur place), `airDensity` 0..1, `altitude` (m / mer, `Infinity` si
  `planet` null), `gasDensity?` (géante gazeuse).
- `PodDemand` : `forward` (−1..1, négatif = freinage), `up` (−1..1), `roll` (−1..1), `main` (0..1, réacteur principal).
- `ContactResult` : `kind ∈ none | landed | bounce | destroyed | water | drowned`, `damage` (PV, `Infinity` = mort), `impactSpeed`.
- `DamageCause` : `crash | water | combat | heat | pressure`.
- Événements émis par ce domaine : `player:spawned {position}`, `player:destroyed {cause}`, `player:landed {planet,onPad}`,
  `player:tookOff {planet}`, `player:damaged {amount,hp,cause?}`, `message {text,kind,duration?}`.

---

## 1. Entrées (`src/core/input.ts`, clés `CONFIG.keys`, `CONFIG.ship.mouseSensitivity`, `CONFIG.ship.mouseRecenter`)

### 1.1 Rôle
Transformer clavier/souris en un objet `ShipControls` unique (même instance renvoyée à chaque `poll`), plus des fronts montants et le
« manche virtuel » de la souris (`stick`, −1..1, y positif = vers le bas de l'écran) lu par le viseur flottant et par la visée.

### 1.2 Table des commandes (identification par `KeyboardEvent.code`, positions physiques : AZERTY = QWERTY physique)

| Action | `code` (clé CONFIG) | Touche AZERTY | Effet |
|---|---|---|---|
| Poussée avant | `KeyW` (`thrustForward`) | Z | `thrust +1` |
| Frein / marche arrière | `KeyS` (`thrustBack`) | S | `thrust −1` (W + S → 0) |
| Roulis gauche | `KeyA` (`rollLeft`) | Q | `roll −1` |
| Roulis droite | `KeyD` (`rollRight`) | D | `roll +1` |
| Lacet gauche (clavier) | `KeyQ` (`yawLeft`) | A | s'ajoute au manche souris, borné [−1,1] |
| Lacet droite (clavier) | `KeyE` (`yawRight`) | E | idem |
| Translation gauche / droite | `ArrowLeft` / `ArrowRight` | flèches | `strafe −1 / +1` |
| Monter | `Space` (`up`) | Espace | `lift +1` |
| Descendre | `ControlLeft` (`down`) | Ctrl gauche | `lift −1` |
| Turbo (boost) | `ShiftLeft` (`boost`) | Maj gauche | `boost = true` (maintenu) |
| Extracteur / minage / interaction | `KeyF` (`interact`) | F | `interact = true` (maintenu) |
| Train d'atterrissage | `KeyG` (`gear`) | G | front montant : sort/rentre le train |
| Assistance de vol (FA) | `KeyV` (`flightAssist`) | V | front montant : bascule FA |
| Menu de base | `KeyB` (`baseMenu`) | B | front montant (consommé hors S2) |
| Missile | `KeyR` (`missile`) ou clic droit | R | front montant → `controls.missile` |
| Minicarte | `KeyM` (`minimap`) | ,  (même position physique : touche M) | front montant (hors S2) |
| Pause | `Escape` (`pause`) | Échap | front montant (hors S2) |
| Tangage / lacet | souris (pointer lock) | — | manche virtuel (§1.3) |
| Tir laser | bouton gauche, pointeur verrouillé | — | `fire = true` |

Remarques : `ArrowUp/ArrowDown` ne sont pas utilisées. Le schéma est celui de « No Man's Sky » PC (demande d'Alexis) : souris =
tangage/lacet, A/D (Q/D AZERTY) = roulis. La Maj est l'unique touche de boost.

### 1.3 Algorithme de `poll(dt)` (appelé une fois par pas de simulation)
1. Axes clavier : `thrust = W − S`, `strafe = droite − gauche`, `lift = Espace − Ctrl`, `roll = D − A`, `boost`, `interact`.
2. Si le pointeur est verrouillé : `stick ← clamp1(stick + deltaCumulé × mouseSensitivity)` par axe (0,004 par pixel), puis
   décroissance exponentielle `stick ×= exp(−mouseRecenter × dt)` (0,8 /s). Sinon `stick = 0`. Les deltas cumulés sont remis à 0.
3. `yaw = clamp1(stick.x + (E − Q))` ; `pitch = −stick.y` (en protégeant `−0` : si `stick.y === 0` → `0`).
4. `fire = bouton gauche enfoncé ET pointeur verrouillé`.
5. `missile = front montant de KeyR ou de MouseRight` (clic droit pris en compte seulement si verrouillé).
6. Vide l'ensemble des fronts montants en attente ; renvoie l'objet `controls`.

### 1.4 Détails d'événements
- `keydown` avec `event.repeat` ignoré (pas de nouveau front). `preventDefault` sur Espace et Ctrl gauche **seulement** si le pointeur
  est verrouillé. `contextmenu` toujours empêché sur la cible. Clic sur la cible (canvas) → `requestPointerLock()` si non verrouillé.
- `blur` fenêtre : touches, fronts, boutons et deltas remis à zéro. Perte du pointer lock : manche et deltas remis à zéro.
- `pressed(code)` : vrai une seule fois par appui, jusqu'au prochain `poll()`. `isDown(code)` : état courant.
- `dispose()` retire exactement les écouteurs ajoutés et quitte le pointer lock s'il est actif.

### 1.5 Piège
Les fronts montants (G, V, B, M, Échap) doivent être lus AVANT `poll()`, qui les purge. (Bug historique : G ne marchait jamais.)

### 1.6 Critères d'acceptation
Tests `tests/input.test.ts` : W→thrust 1 ; W+S→0 ; D→roll 1, A→−1, E/Q→lacet ; flèches→strafe ; codes physiques (pas `'w'`) ;
`pressed("KeyG")` une seule fois ; pas de front sur répétition ; `preventDefault` conditionné au verrouillage ; souris +100 px →
`0 < yaw ≤ 1` ; sans mouvement le yaw décroît à chaque poll ; souris vers le haut → `pitch > 0` ; non verrouillé → yaw = pitch = 0
et `fire` faux ; `blur` → tout à 0 ; même objet renvoyé ; `dispose` symétrique ; `CONFIG.keys` source des codes.
Ressenti humain : la souris ne « colle » pas à un bord, le manche revient doucement au centre, aucune touche fantôme après Alt-Tab.

---

## 2. Boucle de simulation (`src/core/loop.ts`, `CONFIG.sim`)

- `FixedLoop(callbacks)` ; `callbacks.step(dt)` et `callbacks.render(alpha, frameDt)`.
- `advance(elapsedSeconds)` : `acc += min(elapsed, dt × maxStepsPerFrame)` (dt = 1/60 s ; `maxStepsPerFrame` = 5, anti-spirale) ; tant que
  `acc ≥ dt` : si non `paused`, appeler `step(dt)` ; `acc −= dt` (le temps s'écoule même en pause) ; renvoie le nombre de pas.
- Frame `requestAnimationFrame` : `elapsed = (now − last)/1000` ; `advance` ; `render(acc/dt, elapsed)`.
- `start`/`stop` idempotents ; `paused` est un champ public.
- Critères : 1/60 s écoulé → 1 pas ; un temps énorme est borné à 5 pas (`tests/loop.test.ts`).

---

## 3. Physique de vol (`src/sim/flight.ts`, `src/sim/mathUtils.ts`)

### 3.1 Rôle
Intégrer un pas de vol d'un vaisseau (joueur ET IA) : boost, rotation, poussée, assistance de vol (FA) selon l'environnement, gravité,
traînée, frottement de l'air, position. Fonction : `stepFlight(state, controls, params, env, dt)` ; modifie `state` sur place.

### 3.2 Valeurs (`CONFIG.ship`, niveaux moteur `CONFIG.upgrades.engine.values = [1, 1.2, 1.4, 1.6]`)

| Clé | Valeur | Sens |
|---|---|---|
| `thrustMain` | 60 m/s² | poussée avant (× boost) |
| `thrustVertical` | 25 m/s² | poussée haut/bas |
| `thrustLateral` | 20 m/s² | poussée latérale |
| `reverseFactor` | 0,9 | poussée arrière = thrustMain × 0,9 (FA OFF) |
| `boostMultiplier` / `boostDuration` / `boostRecharge` | 4 / 5 s / 8 s | turbo ×4 (vide seulement), 5 s de jauge, recharge complète en 8 s |
| `maxSpeedAtmo` | 80 m/s | vitesse max dans l'air (survol) |
| `maxSpeedSpace` | 350 m/s | vitesse max dans le vide (turbo : 1400) |
| `atmoFullDensity` | 0,25 | densité à partir de laquelle vMax = maxSpeedAtmo (≈ 220 m d'altitude) |
| `safetyMaxSpeed` | 1500 m/s | plafond de sécurité dans le vide (FA ON et OFF) |
| `atmoBrake` | 0,6 /s | frottement de l'air au-dessus de vMax |
| `spaceSteerRate` | 1,5 rad/s | FA ON, vide, poussée avant : la vitesse tourne vers le nez |
| `dragAtmo` / `dragSpace` | 0,4 / 0 | traînée linéaire (1/s) à densité 1 / vide |
| `brakeAccel` | 90 m/s² | freinage intelligent (FA ON, S) |
| `retroBrakeBonus` | 0,8 | bonus de freinage vaisseau retourné |
| `pitchRate` / `yawRate` / `rollRate` | 1,8 / 1,5 / 2,6 rad/s | vitesses angulaires cibles (FA ON) |
| `pitchAccel` / `yawAccel` / `rollAccel` | 4 / 3,5 / 6 rad/s² | accélérations angulaires |
| `assistResponse` | 0,6 s | constante de temps de l'annulation de dérive (air) |
| `radius` | 5 m | rayon de collision du joueur |

`playerFlightParams(level)` : niveau borné 0..3 (arrondi) ; multiplie par `values[level]` : `thrustMain`, `thrustVertical`, `thrustLateral`,
`maxSpeedAtmo`, `maxSpeedSpace` (niveau 2 → thrustMain = 84). Les autres champs sont copiés tels quels. (`gameplay.ts` réaffecte
`player.params` à l'achat d'un moteur.)

### 3.3 Fonctions annexes
- `airDensity(alt)` : `alt < 0` → 1 ; `alt > air.ceiling` (600 m) → 0 ; sinon `exp(−alt / air.scaleHeight)` (160 m). Discontinuité assumée au
  plafond (densité ≈ 0,024 → 0).
- `maxSpeed(params, density, boosting)` : si `density > 0` : `lerp(maxSpeedSpace, maxSpeedAtmo, min(1, density / atmoFullDensity))`
  (pas de turbo dans l'air) ; sinon `maxSpeedSpace × (boosting ? boostMultiplier : 1)`. Donc : 80 m/s dès 220 m d'altitude, raccord
  progressif vers 350 m/s en haute atmosphère.

### 3.4 Ordre d'un pas (a → i), à respecter exactement
Commandes d'abord bornées à [−1, 1].
- **a. Posé** : si `state.landed` et `thrust = strafe = lift = 0` → vitesses linéaire et angulaire mises à 0, **retour immédiat** (pas de
  recharge de boost non plus). Sinon `landed = false` et on continue (un `S` ou une translation décollent aussi).
- **b. Boost** : `boosting = boost && env.airDensity === 0 && !boostDepleted && boostRemaining > 0`. Si boosting : `boostRemaining −= dt` ;
  à ≤ 1e-6 → 0 et `boostDepleted = true`. Sinon recharge de `dt × boostDuration / boostRecharge` plafonnée à `boostDuration` ;
  à plein (tolérance 1e-6), `boostDepleted = false`. La recharge complète est obligatoire après épuisement (hystérésis).
- **c. Rotation** (local) : FA ON → chaque composante de ω se rapproche de sa cible (§0.1) de `accel × dt` au plus (fonction `approach`, sans
  dépassement). FA OFF → intégration pure, ω borné à ±2 × rate de l'axe. Puis `q ← normalize(q · Δq)` si |ω| > 0.
- **d. Poussée commandée locale** : `ax = −strafe × thrustLateral` ; `ay = lift × thrustVertical` ; `az = thrust × thrustMain` (×
  `reverseFactor` si thrust < 0) ; × `boostMultiplier` si boosting (le boost s'applique aussi à la poussée arrière).
- **e. Assistance en ATMOSPHÈRE seulement** (FA ON ET `airDensity > 0`) : on exprime vitesse `v` et gravité `g` en repère local ; si
  `strafe = 0` : `ax = clamp(−v.x / assistResponse − g.x, ±thrustLateral)` ; si `lift = 0` : `ay = clamp(−v.y / assistResponse − g.y,
  ±thrustVertical)` ; si `thrust = 0` : `az = clamp(−g.z, −thrustMain × reverseFactor, +thrustMain)` (compense la gravité mais ne touche pas la
  vitesse avant : la croisière est conservée). Effet : stationnaire sans commande, dérive latérale/verticale annulée.
  **Dans le vide : aucune assistance de translation ni de compensation de gravité** (inertie pure, seule la gravité agit).
- **e2. Vide, FA ON, `thrust > 0`** : la direction de `v` est tournée vers le nez d'au plus `spaceSteerRate × dt` (norme conservée ;
  cas antiparallèle : axe perpendiculaire arbitraire). Pas de redirection au freinage.
- **f. Intégration de la vitesse** : `v += R(q)·(ax, ay, az) × dt + gravité × dt`. **Freinage intelligent** (FA ON et `thrust < 0`) : `az` forcé à
  0, puis, après l'ajout de l'accélération, `v ← v × max(0, |v| − dv)/|v|` avec `dv = −thrust × brakeAccel × (1 + retroBrakeBonus × retro) ×
  (boosting ? boostMultiplier : 1) × dt` ; `retro = max(0, −nez·v/|v|)` (1 si le vaisseau est retourné). Décélération toujours opposée à la
  VITESSE RÉELLE, quelle que soit l'orientation, jusqu'à l'arrêt, **jamais de marche arrière**. (Le modèle FA OFF garde la poussée arrière le long du nez.)
- **g. Traînée** : `drag = lerp(dragSpace, dragAtmo, airDensity) + gasGiant.drag × (gasDensity ?? 0)` ; `v ×= max(0, 1 − drag × dt)`.
- **h. Frottement/limiteurs** : si `airDensity > 0` et `|v| > vMax` (via `maxSpeed`) : `v ×= max(vMax/|v|, 1 − atmoBrake × (0,35 + 0,65√densité) × dt)`
  (progressif, pas de coupure nette ; actif FA ON **et** FA OFF). Si `airDensity = 0` et `|v| > safetyMaxSpeed` : mise à l'échelle à 1500.
- **i. Position** : `p += v × dt`.

### 3.5 Les deux physiques (résumé pour l'orchestrateur)
| | Air (densité > 0) | Vide (densité 0) |
|---|---|---|
| Vitesse max | 80 m/s (≥ densité 0,25) → 350 (haut de l'air), frottement progressif au-delà | aucune ; sécurité 1500 m/s |
| Turbo | coupé (jauge se recharge, message « Turbo indisponible dans l'atmosphère ») | ×4 poussée, 5 s |
| FA ON | annule dérive, compense gravité, garde l'avance | inertie pure ; vitesse tournée vers le nez en poussée avant ; frein intelligent |
| Traînée | 0,4 × densité | 0 |

### 3.6 Cas limites
`dt = 0` ne change rien (aucune division). Commandes hors [−1,1] bornées. Vitesse nulle : pas de NaN dans la redirection ni le frein. Atterri
sans commande : tout à zéro. Vitesse > 1500 en FA OFF dans le vide : plafonnée aussi.

### 3.7 Pièges rencontrés
- Le freinage par poussée nez-arrière ne s'opposait plus à la vitesse après un virage et faisait reculer → freinage intelligent (§3.4 f).
- Dans le vide, vitesse tournée vers le nez seulement en poussée avant, sinon on ne pourrait plus « glisser » (fronde gravitationnelle).
- Plafond de vitesse atmosphérique : une coupure nette à l'entrée de l'air était brutale → frottement progressif.
- `dragAtmo` 0,6 → 0,4 (terminal 150 m/s du brief) ; le plafond atmosphérique est ensuite passé à 80 m/s (survol) par décision d'Alexis.

### 3.8 Critères d'acceptation (`tests/flight.test.ts`)
Paramètres par niveau (84 au niveau 2, borné 0..3) ; `airDensity` (alt = scaleHeight → e⁻¹, négative → 1, > plafond → 0) ; `maxSpeed` (densité 1 →
atmo, 0 → espace, boost ×4) ; FA OFF conserve la vitesse après poussée ; FA ON atmosphère annule X/Y de dérive, vide et FA OFF non ;
rotation inertielle FA OFF (ω.x reste à −0,5 × pitchAccel après 0,5 s de pitch = 1 relâché) ; FA ON : ω → 0 au relâchement et plafonne à pitchRate ;
signes pitch/yaw/roll (§0.1) ; q unitaire après 10 000 pas ; gravité (0,−9,0) compensée en atmosphère FA ON (|v| < 0,05 après 10 s), FA OFF tombe
(v.y ≈ −90) ; poussée 60 s dans le vide : plafonnée à 1500 ; marche arrière FA OFF : v.z ≈ −36 après 1 s ; vide : 600 m/s conservés 10 s ;
boost puis relâche : inertie ; frein intelligent (décélération 90, sans marche arrière) ; poussée avant à 90° du vecteur vitesse : la vitesse tourne
vers le nez à norme constante ; atmosphère, entrée à 800 m/s : décroissance continue sans saut ; jauge de boost 5 s / 8 s ; frein + boost ×4 ;
atterri sans commande immobile ; `dt = 0` sans effet.
Ressenti à faire valider : le vol dans l'air est « lourd » (80 m/s, vol stationnaire stable), le vide « glissant » ; le boost est brutal et lisible.

---

## 4. Gravité et environnement (`src/sim/gravity.ts`, `CONFIG.planet`, `CONFIG.gravity`)

### 4.1 Planètes (`CONFIG.planet.list`)
| id | nom | centre (m) | g0 (m/s²) |
|---|---|---|---|
| A | Terra | (0, 0, 0) | 9 |
| B | Kharon | (16000, 0, 0) | 11 |
| C | Mineria | (9000, 0, 6000) | 7 |

Rayon de chaque planète `planet.radius` = 1000 (niveau de mer, `seaLevel` 1000) ; relief entre −120 et +180 m ; `atmosphereRadius` 1600 ; `soiRadius` 3000.

### 4.2 Fonctions
- `planetCenter(id, out)` : centre dans `out` (id inconnu → origine, jamais d'exception).
- `nearestPlanet(pos)` : planète dont le centre est le plus proche, `null` si à plus de `soiRadius` (3000 m) du centre.
- `gravityAt(pos, out)` : **somme sur TOUTES les planètes** (même hors de la sphère d'influence : plus de coupure) de
  `g0 × (R/r)² × m(r)` dirigée vers leur centre ; `r` borné à `R/2` (500 m) en minimum (gravité finie ≤ 4 g0) ; si `r < 1e-9` la planète est ignorée ;
  `m(r) = 1 + (spaceMul − 1) × smoothstep(atmosphereRadius, atmosphereRadius + blend, r)` avec `spaceMul = 3` et `blend = 400` (continue, 1 jusqu'à
  1600 m du centre, 3 à partir de 2000 m : la « fronde »). Puis ajout de la gravité de la géante gazeuse (§5). Écrit dans `out`.
- `computeEnvironment(pos, out)` : `planet = nearestPlanet`, `gravity = gravityAt`, `gasDensity = gasDensityAtDepth(gasGiantDepth)` ; si `planet = null` →
  `altitude = Infinity`, `airDensity = 0` ; sinon `altitude = |pos − centre| − R` (au-dessus de la MER) et `airDensity = airDensity(altitude)`.
  `out.gravity` reste le même objet (aucune allocation).

### 4.3 Pièges
- La gravité sommée est non nulle loin de tout ; ne jamais supposer `gravity = 0` quand `planet = null`.
- Le multiplicateur ×3 hors atmosphère existe pour rendre la fronde sensible (à 250 m/s, déviation ≈ 10° → ≈ 30°).
- `smoothstep` dégénéré (edge1 ≤ edge0) : 0 sous edge0, 1 au-dessus.

### 4.4 Critères (`tests/gravity.test.ts`)
Centres conformes ; A/B/C reconnues près de leur centre ; `null` au-delà de 3000 m ; gravité = somme de référence avec multiplicateur ;
direction vers le centre le plus proche ; continuité (pas de saut) à 1600 et 2000 m ; milieu de A et B ≈ 0 en x ; centre de planète sans NaN ;
`r < R/2` → traction de A = 4·g0 = 36 ; lancé à 250 m/s passant à ~1900 m du centre de A : déviation > 20° et |v| conservé à ±5 % (fronde).

---

## 5. Géante gazeuse « Tempestas » (`src/sim/gasGiant.ts`, `CONFIG.gasGiant`) et sa zone de jeu (`src/gasGiantZone.ts`)

### 5.1 Valeurs
Centre (−17000, 2500, 13000) ; rayon de sommet des nuages `radius` 4000 ; brume `haze` 900 au-dessus ; `g0` 14 ; `influence` 12000 ; `fade` 3000 ;
`drag` 0,12 /s à densité 1 ; `densityDepth` 1500 ; `safeDepth` 300 ; `crushDepth` 1000 ; `crushRate` 6 PV/s ; `warnDepth` 600 ; `criticalDepth` 1400.
Couleurs des bandes (RGB 0..1, utilisées aussi par le voile CSS : bandB) : bandA (0,86 0,66 0,42), bandB (0,62 0,38 0,22), bandC (0,95 0,88 0,74), storm (0,78 0,28 0,16).
Elle n'est PAS dans `CONFIG.planet.list` : pas de terrain, pas de sol, pas de contact.

### 5.2 Physique pure
- Gravité en `pos` : `d` = vecteur vers le centre, `r = |d|`. Nulle si `r < 1e-6` ou `r ≥ influence + fade` (15 km). Au-dessus des nuages (r ≥ R) :
  `g0 × R²/r²` ; dessous : `g0 × r / R` (sphère homogène, tend vers 0 au centre). Au-delà de `influence` (12 km) : multipliée par `1 − smoothstep(0,1,t)`,
  `t = (r − influence)/fade`. Épargne Terra (gravité de Tempestas nulle sur les trois planètes). Ajoutée à `out`.
- `gasGiantDepth(pos) = radius − distance` (négatif au-dessus des nuages).
- `gasDensityAtDepth(depth)` : `depth ≤ −haze` → 0 ; `−haze < depth < 0` → `0,15 × (1 + depth/haze)²` ; `depth ≥ 0` → `0,15 + depth/densityDepth`
  (peut dépasser 1). Alimente `Environment.gasDensity` → traînée (§3.4 g) SANS plafond de vitesse (la gravité accélère toujours).
- `crushRate(depth)` : 0 si `depth ≤ safeDepth` ; sinon `crushRate × ((depth − safeDepth)/crushDepth)²` (≈ 3 PV/s à 1 km, ≈ 17 PV/s à 2 km).

### 5.3 Zone de jeu `GasGiantZone.render(dt, player, camera)` (par frame, après la caméra de poursuite)
1. `depth` = profondeur du joueur (−∞ si mort). Palier : 5 si `depth ≥ 1400` ; 4 si `≥ 600` ; 3 si `≥ 0` ; 2 si `≥ −haze` ; 1 si `≥ −12000` ; 0 sinon.
2. Messages seulement quand le palier **augmente** : 1 « Tempestas : gravité de la géante gazeuse, vous êtes attiré » (info) ; 2 « Entrée dans Tempestas —
   pas de sol, la pression monte avec la profondeur » (warn) ; 4 « ⚠ PRESSION ÉLEVÉE — la coque se déforme, remontez » (warn) ; 5 « ☢ PRESSION
   CRITIQUE — la coque cède ! » (danger). Palier 3 muet. Durée 3 s.
3. Dégâts : `pending += crushRate(depth) × dt` ; toutes les 0,25 s, `player.damage(pending, "pressure")` si > 0 puis `pending = 0`. Jamais instantané.
4. Voile CSS plein écran (dégradé radial de la couleur bandB) : opacité `clamp((depth + 150)/2200, 0, 0,9)`. Éclairs sous les nuages (`depth > 0`) : probabilité
   `dt × 0,25` de déclencher `flash = 1`, décroissance 4 /s, `filter: brightness(1 + 2,5 × flash)`.
5. Tremblement de caméra si `depth > 0` : amplitude `min(0,4 ; 0,1 + depth/5000)` m, sinusoïdes `sin(37t)` en x et `sin(29t + 1)` en y, dans le repère de la caméra,
   ajouté à `camera.position`.
6. `fillHud` : si aucune planète proche et `depth > −12000` : nom « Tempestas » (« · sous les nuages » si depth > 0) et distance `|depth|`.

### 5.4 Critères (`tests/gasGiant.test.ts`)
g0 au sommet des nuages, vers le centre ; attire encore à 10 km, rien au-delà de 15 km ; décroît vers le centre sous les nuages (jamais infinie) ;
aucune influence sur A/B/C ; incluse dans `gravityAt` ; profondeur signée ; densité nulle hors brume puis croissante ; pression nulle en surface,
progressive. Ressenti : on peut plonger, être écrasé lentement (≈ 20 s à 1,5 km), jamais « mort subite ».

---

## 6. Contact sol/eau et atterrissage (`src/sim/landing.ts`, `CONFIG.landing`)

### 6.1 Valeurs
`gearHeight` 1,75 m (centre → sol, train sorti : 0,55 d'ancrage + 1,2 de jambe) ; `bellyHeight` 0,6 m ; `maxSpeed` 6 m/s ; `maxTilt` 25° ; `damagePerMs` 5 ;
`minDamage` 5 ; `bounce` 0,3 ; `destroySpeed` 10 m/s ; `waterDps` 20 ; `waterDrag` 3 /s ; `waterKillDepth` 0 ; `padRadius` 25 ; `padRepairRate` 2 (hors S2) ;
`gearAutoRetractAltitude` 40 m.

### 6.2 Fonctions
- `altitudeAboveSurface(planet, pos) = r − (R + max(h, 0))` (h = relief signé de `heightAt` ; sol immergé → surface = mer).
- `verticalSpeed(planet, pos, vel) = vel · radial` (positif = on s'éloigne).
- `autoRetractGear(state, alt)` : `gearDown = false` si `alt > 40`.
- `resolveContact(state, planet, dt, out) → ContactResult` (par pas, après `stepFlight`), `out` réinitialisé à `none/0/0` :
  1. **Déjà posé** : position recalée à `R + h + gearHeight` le long du radial, vitesse nulle, `kind = landed`.
  2. **Sol émergé (h ≥ 0)** : `hc = gearDown ? gearHeight : bellyHeight` ; contact si `r < R + h + hc`. `speed = |v|` (vitesse TOTALE, tangentielle incluse) :
     `speed > destroySpeed (10)` → `destroyed`, `damage = ∞`. Sinon calcul du tilt = angle entre le haut du vaisseau (0,1,0)·q et la normale du sol.
     `gearDown && speed < 6 && tilt < 25°` → atterrissage : recalage sur le train, `v = 0`, `landed = true`, `kind = landed`.
     Sinon `bounce` : `damage = max(minDamage, (speed − 6) × 5)` ; la composante normale entrante est inversée amortie (`v += n × −(1 + 0,3) × vn` si `vn < 0`) ; position
     remontée à `R + h + hc`.
  3. **Eau (h < 0)** : surface au rayon R. `r < R − waterKillDepth` (r < R) → `drowned`, `damage = ∞`. Si `r < R + bellyHeight` : vitesse d'impact radiale entrante
     `> destroySpeed` → `destroyed` (∞) ; sinon `water` : `damage = waterDps × dt` (20 PV/s), `v ×= max(0, 1 − waterDrag × dt)`, composante radiale entrante annulée (pas de plongée).
  4. Sinon `none`.

### 6.3 Cas limites et pièges
- Vitesse d'impact au sol : **totale**, pas verticale ; 10 m/s détruit (au lieu de 30 prévus à l'origine, décision d'Alexis) ; impact dans l'eau idem en vitesse radiale.
- Poser avec `lift` maintenu ne doit pas redéclencher un décollage (la garde au sol est inactive à hauteur de contact, cf. §7).
- Les centres de planète sont mis en cache ; id inconnu → exception (contrairement à `gravity.planetCenter`).
- `bounce` ne détruit jamais directement mais cumule les dégâts via `Player.damage`.

### 6.4 Critères (`tests/landing.test.ts`)
Altitude sur l'eau = r − R, sur le sol = r − (R + h) ; vitesse verticale = −|v| en descente radiale, 0 en tangentiel ; atterrissage réussi (train sorti, 3 m/s, droit) →
`landed` ; train rentré à faible vitesse → `bounce` avec `minDamage` ; 8 m/s train sorti → `bounce`, dégâts (8−6)×5, rebond radial positif ; au-delà de `destroySpeed` → `destroyed`
(∞) ; incliné de 40° à 2 m/s → `bounce` ; posé sans mouvement reste immobile ; loin du sol → `none` ; eau → `water` avec `waterDps × dt` ; sous la surface → `drowned` ;
rentrée du train à 50 m, inchangé à 30 m.

---

## 7. Assistance de vol (`src/sim/assist.ts`, `CONFIG.landing.ground*`, `takeoffThrustScale`, `descent*`)

### 7.1 Rôle
Encadrer `stepFlight` pour le joueur : décollage doux, suivi d'horizon, garde au sol, limiteur de descente, et calcul de la demande des nacelles (`PodDemand`).
Active uniquement si `state.flightAssist` ET une planète proche (`env.planet ≠ null`). Mémoire : `AssistMemory {prevUp: Vector3, takingOff: boolean}`.

### 7.2 Valeurs (`CONFIG.landing`)
`groundClearance` 6 m ; `groundClimbSpeed` 60 m/s ; `groundLookAhead` 1 s ; `groundResponse` 0,4 s ; `takeoffThrustScale` 0,15 ; `descentMinSpeed` 4 m/s ;
`descentRate` 1,5 /s.

### 7.3 `preFlightAssist(state, controls, env, altitudeAboveSurface, mem, out)` — avant `stepFlight`
1. `out` ← copie des commandes (thrust, strafe, lift, pitch, yaw, roll, boost, fire, interact ; `missile` n'est pas copié, lu directement par game.ts).
2. Si `env.planet = null` : `takingOff = false`, fin.
3. `prevUp` ← verticale locale actuelle (centre → position, normalisée), même si FA OFF (non écrasée si le vecteur est nul).
4. FA OFF : `takingOff = false`, fin.
5. Décollage : si `landed` et (`thrust > 0` ou `lift > 0`) → `takingOff = true`. Si `takingOff` et `altitude ≥ groundClearance (6 m)` → `takingOff = false`.
6. Si `takingOff` et `out.thrust > 0` : `out.thrust = thrust × takeoffThrustScale (0,15)` (le vaisseau se soulève d'abord, avance ensuite). Poussée négative inchangée.

### 7.4 `postFlightAssist(state, controls, env, altitude, mem, dt, demand)` — après `stepFlight`, avant `resolveContact`
Si planète ET FA ON, avec `dir` = verticale locale actuelle, `r` = distance au centre :
- **a. Suivi d'horizon** (si non posé, `airDensity > 0`, `prevUp` non nul) : rotation de transport `T = rotation(prevUp → dir)` ; `q ← T · q` (pré-multiplication) ;
  `v ← T · v`. L'attitude ET la vitesse suivent la courbure (sans cela, sur une planète de 2 km, voler droit = s'éloigner du sol). **Pas dans le vide** (ni attitude ni vitesse :
  inertie pure, correctif T-186).
- **b. Garde au sol** : si non posé, `altitude ≥ contactHeight` (`gearDown ? 1,75 : 0,6`) et (`thrust > 0` et `lift ≥ 0`, ou `takingOff`) : `ground = max(0, h(ici), h(position + v × 1 s))` ;
  `cible = min(60, (R + ground + 6 − r) / 0,4)` ; vitesse radiale `vr = v · dir` ; si `vr < cible` : `v += dir × (cible − vr)` et `guardPushed = true`.
- **c. Limiteur de descente** (non posé) : `vrMin = −max(4, (altitude − 1,75) × 1,5)` ; si `vr < vrMin` : `v += dir × (vrMin − vr)` (composante radiale seulement). Consequence : en FA ON on ne peut pas
  s'écraser verticalement ; FA OFF oui.
- **d. Demande des nacelles** (`PodDemand`) :
  - posé → tout à 0 ;
  - FA ON (planète) : `hover = |g| / thrustVertical` ; `climb = (guardPushed ou takingOff) ? 1 : 0` ; `forward = takingOff && thrust > 0 ? thrust × 0,15 : (thrust < 0 && |v|² < 1 ? 0 : thrust)` ; `up = clamp(lift + hover + climb, −1, 1)` ; `roll = controls.roll` ;
    `main = max(0, forward)` ; puis `brakeDemand` peut écraser forward/up/main ;
  - FA OFF ou pas de planète : demande brute (`forward = thrust`, `up = lift`, `roll`, `main = max(0, thrust)`) puis `brakeDemand`.
- `brakeDemand(state, controls, baseUp, demand) → boolean` : faux si FA OFF, `thrust ≥ 0` ou `|v|² < 1`. Sinon `k = −thrust`, `b` = −v normalisée exprimée en repère vaisseau : `forward = b.z × k` ; `up =
  clamp(baseUp + b.y × k, −1, 1)` ; `main = max(0, b.z) × k`. Les nacelles et le réacteur principal reflètent donc la force réelle de freinage (vaisseau retourné → réacteur principal allumé).

### 7.5 Pièges (DECISIONS.md)
- Décoller avec W faisait frotter le sol (FA garde 1,75 m) et détruisait en ~2 s → décollage assisté + garde au sol anticipée + suivi d'horizon.
- Le vaisseau posé avec `lift` maintenu ne doit pas décoller : la garde au sol exige `altitude ≥ contactHeight`.
- Test déterministe de croisière : décollage → ~55 m en croisière, v/s → 0, aucun contact.

### 7.6 Critères (`tests/assist.test.ts`, `tests/playerAssist.test.ts`, `tests/reentry.test.ts` partie « freinage cohérent »)
Poussée réduite × 0,15 pendant le décollage puis pleine après 6 m ; FA OFF → pas d'échelle et `takingOff = false` ; poussée négative inchangée ; limiteur de descente (−50 m/s à 20 m →
−max(4, 18,25×1,5)) ; garde au sol inactive avec `lift < 0` ; vide : attitude et vitesse NON tournées, atmosphère : tournées ; posé → demande nulle ; stationnaire : `up ≈ |g|/thrustVertical` ;
décollage : `up` saturé à 1 ; FA OFF : `forward = thrust` brut. Intégration : décollage 0,5 s posé puis W 5 s → aucun dégât, altitude ≥ 6 m ; suivi d'horizon FA ON → avant à < 2° de l'horizontale locale après
5 s ; FA OFF → > 2° ; descente volontaire (lift −1) : se pose sans dégât ; freinage : nacelles retournées si nez dans le sens de la vitesse (réacteur coupé), tout pousse vers l'arrière si retourné ; vitesse vers le bas →
nacelles vers le haut ; freinage plus fort quand retourné.

---

## 8. Vaisseau joueur (`src/entities/player.ts`)

### 8.1 Rôle
Entité `Player` (id 1, équipe "player", rayon 5) : porte l'état physique, les commandes, les PV, branche gravité + assistance + vol + contact, émet les événements, synchronise le `Object3D`.
PV : `CONFIG.ship.hull` = 100 (upgrade coque 100/150/220/300, hors S2) ; soute 10.

### 8.2 API à fournir
`state`, `params`, `controls`, `hp/maxHp/alive`, `nearestPlanet`, `altitude` (m/mer), `altitudeAboveSurface`, `verticalSpeed`, `lastContact`, `podDemand`, `inAir` (densité > 0),
`position/velocity/quaternion` (raccourcis sur `state`), `object3d`, `toggleGear()`, `damage(amount, cause)`, `placeAt(planet, altitude, latDeg, lonDeg)`,
`respawn(planet, lat, lon)`, `respawnAt(position, quaternion)`, `setControls(c)`, `update(dt, world)`, `dispose()`.

### 8.3 Comportement
- **Construction** : `object3d` = Group « player » contenant le modèle ; état initial : `boostRemaining = boostDuration`, `gearDown = false`, `landed = false`, `flightAssist = true`, `params = playerFlightParams(0)`.
- **setControls** copie champ par champ (thrust, strafe, lift, pitch, yaw, roll, boost, fire, interact ; pas de référence partagée).
- **toggleGear** inverse `gearDown` en vol ; sans effet si posé.
- **damage(amount, cause)** : ignoré si mort ou `amount ≤ 0` ; `hp = max(0, hp − amount)` ; émet `player:damaged {amount,hp,cause}` ; à 0 → `alive = false` et `player:destroyed {cause}`.
- **placeAt** : `dir = (cosLat·sinLon, sinLat, cosLat·cosLon)` ; position = centre + dir × (R + max(h,0) + altitude) ; vitesse nulle ; orientation : haut = dir, avant = nord local (projection de (0,1,0) sur le plan tangent) ;
  aux pôles (|dir.y| > 0,99) repli du « nord » sur (0,0,−1) ; base (droite, haut, avant) → quaternion (`right = dir × forward`... via `makeBasis(right, up, forward)`). Aucune NaN au pôle.
- **respawn(planet, lat, lon)** : PV pleins, vivant, `placeAt(...,0,...)`, recalé à `R + max(h,0) + gearHeight`, vitesse nulle, train sorti, posé, boost plein et non épuisé, `takingOff = false`,
  `lastContact = landed`.
- **respawnAt(position, quaternion)** : idem mais pose imposée (pad de la base ; angularVelocity remise à 0) ; recalcule `nearestPlanet` et `altitude`.
- **update(dt, world)** — ordre :
  1. si mort : rien ; mémoriser le bus d'événements ;
  2. `env = computeEnvironment(position)` ; `nearestPlanet`, `altitude` ;
  3. `wasLanded`, `altBefore = altitudeAboveSurface` (∞ si pas de planète) ; `preFlightAssist` ; `stepFlight(effectiveControls)` ; `altAfter` ; `postFlightAssist` (avec les commandes d'origine) ;
  4. si planète : `resolveContact` ; si `kind = landed` et `!wasLanded` → `player:landed {planet, onPad:false}` ; si `damage > 0` → `damage(damage, kind ∈ {water, drowned} ? "water" : "crash")` ;
     sinon `lastContact = none` ;
  5. si `!landed && wasLanded && planète` → `player:tookOff {planet}` ;
  6. `altitudeAboveSurface`, `verticalSpeed` mis à jour (∞ / 0 hors planète) ; `autoRetractGear` ;
  7. synchroniser `object3d` (position, quaternion).
- Aucune allocation par frame (env, controls effectifs, demande des nacelles préalloués).

### 8.4 Critères (`tests/player.test.ts`)
État initial ; `placeAt('A',100,0,0)` : sur l'axe +Z, haut = verticale, avant = nord ; pôle nord sans NaN ; poussée avant 1 s : la vitesse suit le nez ; `nearestPlanet` A/C/null ;
`setControls` copie ; mort → `update` inerte ; lâché à 50 m FA OFF : tombe ; `lift` 0,4 au-dessus de B : descente douce puis `player:landed` émis une seule fois ; pleine vitesse vers le sol FA OFF → `player:destroyed`
cause `crash` ; `toggleGear` (inversé en vol, sans effet posé) ; `respawn` (PV pleins, posé sur son train, vitesse/boost réinitialisés) ; décollage avec `lift` 1 → `player:tookOff` émis une fois ; train rentré > 40 m, sorti en dessous ;
`damage` ignoré si ≤ 0 ou mort.

---

## 9. Boucle de jeu, interpolation, mort/réapparition, retour caméra (`src/game.ts`, `src/gameMessages.ts`)

### 9.1 Pas de simulation `step(dt)` — ordre exact
1. Si non démarré : rien.
2. Lire les fronts montants AVANT `poll()` : G (train), V (FA), B (menu base), Échap, M. Puis `controls = input.poll(dt)`.
3. Échap (hors menu de base) bascule la pause ; en pause : retour sans avancer. (Pause aussi à la perte de pointer lock hors menu, hors S2.)
4. `world.time += dt`.
5. **Mort** : si `respawnTimer ≥ 0` : décompter `dt` ; à l'échéance → `spawnOnPad()` (pose pad avec rotation de 180° autour de Y ; `Player.respawnAt` ; train snap sorti ; nacelles snap à `restAngle` ; modèle visible),
   `chase.unfreeze()`, `snapView()`, `player:spawned`. Retour immédiat : la simulation (ennemis compris) est suspendue pendant la mort.
6. G → `player.toggleGear()` ; V → `toggleFlightAssist` (inverse `state.flightAssist`, message « Assistance de vol ACTIVÉE/DÉSACTIVÉE », 1,5 s, info/warn).
7. Menu de base ouvert : toutes les commandes de pilotage remises à 0 (thrust, strafe, lift, pitch, yaw, roll, boost, fire, missile).
8. `player.setControls(controls)` ; **mémoriser prevPos/prevQuat** (position et quaternion AVANT) ; `player.update(dt, world)` ; puis guerre, extras, environnement (hors S2).

### 9.2 Rendu `render(alpha, frameDt)`
- Interpolation : `drawPos = lerp(prevPos, pos, alpha)`, `drawQuat = slerp(prevQuat, quat, alpha)` (alpha = `acc/dt`) appliqués à `object3d` et à la caméra ; supprime le tremblement du décor à grande vitesse
  (pas fixe 60 Hz vs écran plus rapide). Avant le démarrage : pas d'interpolation, caméra en `snap`.
- Retour de caméra (style NMS) : `turbo = boost && boostRemaining > 0 && !inAir` ; `boosting = turbo && thrust > 0` ; `braking = (thrust < 0 && vitesse > 2) ? (turbo ? 1 : 0,6) : 0` ;
  `chase.setFeedback(|v| / maxSpeedSpace (350), boosting, braking)` ; `chase.update(drawPos, drawQuat, frameDt, !started)`.
  Le boost pendant un freinage ne déclenche plus l'effet d'accélération (FOV élargi).
- Ordre ensuite : environnement/ciel avec la position caméra → marqueurs → `gear.update(frameDt, gearDown)` → `engines.update(frameDt, podDemand.main, boosting, time)` → audio → `pods.aim(frameDt, podDemand, boosting,
  time)` → … → `extras.render` (c'est là que `AtmosEntry` et `GasGiantZone` ajoutent leurs tremblements APRÈS la caméra de poursuite) → HUD → rendu Three.
- Le vaisseau est rendu après l'atmosphère (matériaux transparents, `renderOrder` 10) ; le moteur de flammes est enfant du modèle (caché avec lui à la mort).
- `snapView()` (après téléportation/réapparition) : `prevPos/prevQuat` = état courant ; `chase.update(..., 0, true)`.
- Crédit visible en permanence : « Vaisseau d'après le S-32 Kite de madashstudio (CC BY 4.0) » (hors S2, mais lié au modèle).

### 9.3 Mort (messages dans `gameMessages.ts`)
- `player:destroyed {cause}` → message danger « {Raison} — cargaison perdue » pendant `CONFIG.death.respawnDelay` (3 s) ; raisons : `heat` → « Désintégré à la rentrée atmosphérique » ; `pressure` → « Écrasé par la
  pression de la géante gazeuse » ; autre → « Vaisseau détruit ». Puis callback : `respawnTimer = 3`, `object3d.visible = false`, `chase.freeze()`.
- Explosion visuelle du joueur : déclenchée par `extras.ts` (grande boule de feu 9 puis 5). Missiles remis à zéro.
- `player:landed` → message info « Posé sur {nom} » (2 s). `player:damaged` : ignoré pour `pressure`/`heat` (alertes propres) ; si `lastContact.kind = water` → « Contact avec l'eau ! » (warn, 1 s) ; sinon si `hp > 0`
  → « Impact : −N PV » (warn, 1,5 s).
- `CONFIG.camera.deathFreezeTime` (3) existe mais la durée réelle de gel est `death.respawnDelay`.
- Piège : pendant le gel de la caméra, `AtmosEntry`/`GasGiantZone` continuent de décaler `camera.position` (tremblements non remis à zéro par `update`) ; à reconstruire en remettant la position, ou en coupant les
  tremblements quand le joueur est mort (`vis`/`depth` sont déjà nuls à la mort : `alive = false` → `depth = −∞`, `inside = false`, mais `load`/`heat` peuvent persister quelques frames : à borner).

### 9.4 Critères
Interpolation : aucun tremblement du décor à 250 m/s sur écran 144 Hz ; pause ne fait pas avancer `world.time` ; mort → pas de simulation pendant 3 s, caméra figée, puis réapparition posée sur le pad, train sorti, PV
pleins, boost plein ; G / V effectifs (régression du bug « fronts purgés par poll ») ; menu de base ouvert → vaisseau sans commande. Validation humaine : la caméra ne « saute » pas à la réapparition ni après un `teleport`.

---

## 10. Caméra de poursuite (`src/render/camera.ts`, `CONFIG.camera`, `CONFIG.render`)

### 10.1 Valeurs
`render.fov` 70° (near 0,5 ; far 60000) ; `followDistance` 24 m ; `followHeight` 6 m ; `rotationStiffness` 7 /s ; `lookAhead` 30 m ; `lookHeight` 2,5 m ; `fovSpeedBonus` 10° ; `fovBoostBonus` 16° ;
`fovSmoothing` 4 /s ; `boostShake` 0,1 m ; `surgeBack` 5 m ; `surgeBrake` 9 m ; `surgeSmoothing` 3 /s ; `brakeFov` 8° ; `brakeShake` 0,12 m. (`stiffness` 8 et `deathFreezeTime` 3 sont des restes inutilisés.)

### 10.2 `ChaseCamera(camera)` ; `update(targetPos, targetQuat, dt, snap?)`
1. Gelée → ne rien faire.
2. `k = snap ? 1 : 1 − exp(−7 × dt)` ; `camQuat ← slerp(camQuat, targetQuat, k)` (réinitialiser à `targetQuat` si norme nulle). Retard de ROTATION uniquement : **aucune dérive de position** (la position suit exactement
   la cible chaque frame ; un ressort de position faisait dériver la caméra de dizaines de mètres à 150 m/s).
3. Élan : `surgeTarget = boosting ? 1 : −braking` ; `surge` lissé à `3 /s` (`snap` → direct) ; `surgeDist = surge > 0 ? surge × 5 : surge × 9` (positif : recule ; négatif : avance vers le vaisseau).
4. Position = `targetPos + camQuat · (0, 6, −(24 + surgeDist))`.
5. Tremblement : `shake = (boosting ? 0,1 : 0) + 0,12 × max(0, −surge)` ; décalage `(shake·sin(37 t), shake·sin(53 t + 1), 0)` dans le repère camQuat.
6. `camera.up = camQuat·(0,1,0)` normalisé (repli (0,1,0)) ; `lookAt(targetPos + camQuat·(0, 2.5, 30))` (le vaisseau apparaît sous le centre de l'écran).
7. FOV cible = `70 + clamp(speedRatio, 0, 1) × 10 + (boosting ? 16 : 0) + min(0, surge) × 8` ; lissé `1 − exp(−4 dt)` ; `updateProjectionMatrix` seulement si l'écart > 0,01.
- `setFeedback(speedRatio, boosting, braking = 0)` : bornes 0..1 ; valeurs non finies → 0. `freeze()` / `unfreeze()`.

### 10.3 Critères (`tests/camera.test.ts`)
Snap avec q identité et cible à l'origine → position (0, 6, −24) ; regarde vers +Z ; position sans retard (cible +100 m → caméra suit dans le même update) ; lacet de 90° : 5–20 % après 1/60 s, alignée (< 1°)
après 2 s ; roulis de 90° → `camera.up` ≈ haut du vaisseau ; FOV (speedRatio 1) → 80 ; avec boost → 96 ; sans boost, pas de tremblement ; avec boost tremblement ≤ 0,1·√2 ; freinage → caméra plus proche et FOV
resserré ; `freeze` fige, `unfreeze` reprend. Ressenti humain : la caméra « traîne » en virage mais ne se décolle jamais du vaisseau ; l'effet d'élan est perceptible sans donner mal au cœur.

---

## 11. Viseur flottant et vecteur vitesse (`src/ui/floatingReticle.ts` + `src/aiming.ts`, `CONFIG.aim`)

- `FloatingReticle(ui)` : crée anneau de débattement, réticule vert (cercle 30 px + point), ligne centre→réticule, marqueur de vecteur vitesse bleu (« prograde »). `update(sx, sy, radius, prograde, visible)` : position écran =
  centre + (sx, sy) × radius ; `visible = false` masque tout ; `screen` conserve la dernière position (px) ; `radiusPx(f) = min(largeur, hauteur) × f`.
- Valeurs : `reticleRadius` 0,22 (de min(w,h)) ; `reticleGimbal` 20° (les lasers tirent vers le viseur dans ce cône autour du nez) ; `reticleDistance` 600 m ; assistance d'interception : cible dans `laser.gimbalAngle` 4° du
  viseur → tir aligné sur le point d'interception.
- Direction de tir : rayon caméra → NDC `(stick.x × r / (w/2), −stick.y × r / (h/2))`, point à 600 m, direction depuis l'origine du tir, ramenée dans un cône de 20° autour du nez (`clampCone`).
- Marqueur prograde : si |v| > 3 m/s, projeter `camera.position + v × (2000/|v|)` ; affiché seulement si dans l'écran (`|ndc| < 1`, `z < 1`).
- Le viseur se recentre à 0,8 /s ; le vaisseau tourne vers le viseur via le manche (le manche est la commande de lacet/tangage).
- Critère humain : le viseur reste visible, ne sort jamais du cercle, le point d'impact des lasers coïncide avec lui à 600 m.

---

## 12. Train d'atterrissage (`src/entities/landingGear.ts`, `CONFIG.ship.gear`)

- Trois jambes en modèles séparés (`player_gear_nose`, `player_gear_main` cloné pour la 2e), pivot à l'origine du modèle (pendent vers −Y déployées), groupe nommé « landing-gear ».
- Cotes (repère vaisseau) : nez `mount (0, −0,55, 2,4)` repli axe X angle −90° ; principale 1 `(1,3, −0,55, −0,9)` axe Z −90° ; principale 2 `(−1,3, −0,55, −0,9)` axe Z +90°. `deployTime` 1,5 s ; `legLength` 1,2.
- Angle de pivot = `stowAngle × (1 − smoothstep(fraction))` (smoothstep = 3f² − 2f³) sur l'axe de repli, l'autre axe à 0 ; jambes invisibles quand `fraction = 0`.
- `update(dt, down)` : fraction ± `dt / deployTime` vers la cible (bornée [0,1]) ; `snap(down)` ; `deployment` ; `dispose`.
- La logique (sorti/rentré) est dans `state.gearDown` ; le train sert aussi de hauteur de contact (`gearHeight` 1,75 / `bellyHeight` 0,6).
- Critères (`tests/landingGear.test.ts`) : 3 pivots aux positions ; `deployed = true` → fraction 1, rotations nulles ; `false` → angles = stowAngle sur le bon axe ; mi-course → 0,5 et angle = stowAngle × 0,5 (au smoothstep près de la
  moitié) ; après `deployTime` → 1 ; dt énorme borné ; 2e jambe clone distinct ; `snap` ; `dispose`.

---

## 13. Flammes des réacteurs (`src/entities/engineFx.ts`, `CONFIG.ship.engines`, shaders `thruster.vert/frag.glsl`)

- Valeurs : tuyères principales à `(±0,48, 0, −4,3)` rayon 0,32 m ; `flameIdle` 0,8 m ; `flameMax` 9 m ; `boostLengthMul` 2,2 ; `response` 8 /s ; `coreColor` (0,75 0,9 1) ; `outerColor` (0,2 0,5 1) ; lumière : intensité 6, portée 25 m.
- `flameLength(level, boosting) = (idle + (max − idle) × clamp(level)) × (boosting ? 2,2 : 1)`. `smoothLevel(cur, target, dt) = cur + (target − cur) × (1 − exp(−8 × max(0, dt)))` (sans dépassement ; `dt ≤ 0` ne bouge pas).
- `EngineFx(nozzles = engines.nozzles)` : par tuyère, un cône additif (`CylinderGeometry(0, 1, 1, 20, 6, true)` ouvert, base en z=0, pointe vers −Z) avec `ShaderMaterial` additif, `transparent`, `depthWrite` faux,
  `DoubleSide`, uniforms `uTime`, `uLevel`, `uBoost`, `uCore`, `uOuter` ; un disque de lueur additif (opacité 0,6) ; une `PointLight` au milieu des tuyères (z − 1).
  Les shaders incluent les 4 chunks logdepthbuf et `common`.
- `update(dt, throttle, boosting, time)` : niveau = `smoothLevel(level, max(0, throttle))` ; longueur = `flameLength` (échelle z de chaque cône) ; lumière = `6 × (0,2 + 0,8 × level) × (boosting ? 1,5 : 1)`.
  La poussée affichée du réacteur principal = `podDemand.main` (réelle, y compris freinage vaisseau retourné), pas `controls.thrust`.
- `setVisible`, `dispose`, getter `level`. Critères (`tests/engineFx.test.ts`) : longueur idle/max/boost ; saturation ; convergence monotone ; `dt` nul/négatif ; shaders contiennent logdepthbuf et `uTime`.

---

## 14. Nacelles orientables d'aile (`src/entities/wingPods.ts`, `CONFIG.ship.wingPods`)

### 14.1 Rôle
Deux propulseurs intégrés au milieu des ailes (baie traversante), qui pivotent librement (360°) autour de X pour refléter la poussée qui s'applique réellement : arrière (croisière), bas (décollage/stationnaire), avant (freinage).

### 14.2 Valeurs
`mounts` `(3,4, −0,03, −0,08)` et `(−3,4, −0,03, −0,08)` ; `rotateSpeed` 12 rad/s ; `rotateResponse` 16 /s ; `restAngle` 0 ; `rollGain` 0,8 ; `idleDelay` 0,4 s ; `idleDemand` 0,05 ; `boostMaxAngle` 30° ;
tuyère `(0, 0, −1,05)` rayon 0,22 ; modèle `player_wing_pod` (nacelle de 2,0 m). Restes inutilisés : `flipAngle`, `flipTime`, `brakeThreshold`.

### 14.3 `WingPods(model)` / `aim(dt, demand, boosting, time)`
- Un `Group` « wing-pods » ; par montage : un pivot (positionné au mount) contenant un clone du modèle et un `EngineFx` à une tuyère. Démarre rangé (angle `restAngle`) et éteint. Signe de roulis : +1 pour le montage 0 (x > 0), −1 pour l'autre.
- Rotation visuelle : `pivot.rotation.x = −angle`. Angle = direction de la poussée dans le plan (forward, up) : angle 0 → tuyère vers −Z (poussée avant, croisière), π/2 → tuyère vers −Y (poussée vers le haut, décollage/stationnaire), ±π → tuyère vers l'avant (freinage) ; vérifié : π/2 → (0,−1,0), 0 → (0,0,−1).
- Par nacelle i : `u_i = demand.up + signe_i × demand.roll × 0,8` ; si `hypot(forward, u_i) < 0,05` la nacelle est inactive (sa cible suit son angle courant) ; sinon `cible_i = atan2(u_i, forward)` sur tout le cercle. Le roulis oppose donc
  les deux nacelles (l'une en haut, l'autre en bas : demande ±1 seule → ±π/2).
- Si AUCUNE nacelle n'est active pendant `idleDelay` (0,4 s) : cibles = `wrap(restAngle)` (rangement) ; le chrono repart à 0 dès qu'une nacelle est active.
- Rotation : écart signé le plus court `wrap(cible − angle)` ∈ (−π, π] ; `move = delta × (1 − exp(−16 dt))` borné à ±`12 × dt` ; jamais de saut > `rotateSpeed × dt`, y compris sur demande opposée ; passage par ±180° respecté (170° → −170° par π).
  `wrap` : π reste π, −π devient π.
- Flammes : niveau = `min(1, hypot(forward, u_i)) × max(0, cos(angle − cible))` si active, sinon 0 ; flammes visibles si active ou si `fx.level ≥ 0,02` ; boost seulement si `boosting && active && cos(angle − cible) ≥ cos(30°)`.
- `angles` (lecture), `angle` (première nacelle), `snap(angle)` (angle ramené dans (−π, π], flammes éteintes), `dispose`.

### 14.4 Pièges (DECISIONS.md)
Une nacelle sous l'aile ne pouvait pas basculer à la verticale → déplacée en bout puis au milieu de l'aile dans une baie traversante ; la flamme à 0° traversait la bande arrière de l'aile (effet additif accepté) ; les nacelles
inutilisées doivent être rangées et éteintes ; posé = rangé.

### 14.5 Critères (`tests/wingPods.test.ts`)
Un pivot par mount avec clone et flamme ; angles initiaux = `restAngle`, flammes invisibles ; demandes types (avant, bas, haut, frein) → angles attendus sur les deux nacelles ; roulis ±1 seul → nacelles opposées à ±π/2 ; roll + avant →
deux angles de signes opposés entre 0 et ±π/2 ; angle toujours dans (−π, π] ; demande < `idleDemand` pendant < `idleDelay` → angles inchangés ; rangement au-delà puis réveil ; sur-chemin ±180° ; aucun saut > `rotateSpeed × dt` ; flammes
cohérentes ; boost n'éclaire que la nacelle alignée ; `snap` ; `dispose`.

---

## 15. Rentrée atmosphérique

### 15.1 Charge thermique (`src/sim/reentry.ts`, `CONFIG.reentry`)
Valeurs : `safeSpeed` 260 m/s ; `speedRef` 400 ; `gain` 0,3 ; `shallow` 0,35 ; `steep` 2,6 ; `depth` 240 m ; `cool` 0,15 /s ; `warn` 0,3 ; `critical` 0,7.
- `reentryHeatRate(speed, radialSpeed, altitude)` : 0 si `altitude ≥ 600` (plafond de l'air) ou `speed ≤ 260`. Sinon `depth_f = min(1, (600 − alt)/240)` ; `excess = (speed − 260)/400` ; `sinPente = clamp(−radialSpeed/speed, 0, 1)` ;
  taux = `0,3 × depth_f × excess² × (0,35 + 2,6 × sinPente²)` (1/s).
- `stepReentryLoad(load, rate, dt) = clamp(load + (rate − 0,15) × dt, 0, 1)`.
- `reentryAlert(load)` : 2 si `≥ 0,7`, 1 si `≥ 0,3`, sinon 0.
- Résultats simulés (DECISIONS.md) : rasant ≤ 15° survit jusqu'à ~1600 m/s ; ≥ 50° au-delà de 1200 m/s FA OFF → désintégré (le limiteur de descente FA ON empêche d'atteindre ces vitesses en piqué bas).
- Critères (`tests/reentry.test.ts`) : rien sous `safeSpeed` ni hors air ; plus de chauffe en piqué qu'en rasant et avec la vitesse ; nulle au plafond, pleine à `depth` dessous ; la charge monte, retombe, reste dans 0..1 ; seuils.

### 15.2 Effets et alertes (`src/atmosEntry.ts`, appelé par `extras.render`)
Constantes locales : `HEAT_RANGE` 250 m/s ; `VIS_RANGE` 100 m/s ; `HEAT_DEPTH` 120 m ; montée 4 /s, retombée 2,5 /s ; tremblement 0,35 m ; lueur max 0,6 ; `ANNOUNCE_SPEED` 60 ; `APPROACH_RANGE` 900 m ; `APPROACH_DANGER` 0,45.
Par frame (`render(dt, player, camera)`) :
1. `inside = vivant && planète proche && altitude < 600` ; `depth = inside ? min(1, (600 − alt)/120) : 0` ; `vMax = maxSpeed(paramsNiveau0, airDensity(alt), boost && thrust > 0)` ;
   `excess = max(0, vitesse − vMax)` (**le plasma n'existe que lorsque l'air freine le vaisseau**, pas en vol boosté à basse altitude : dans l'air `vMax` ne dépend pas du boost) ;
   `target = depth × min(1, excess/250)` ; `heat` lissé exponentiellement (4 /s montée, 2,5 /s descente), remis à 0 sous 1e-3.
2. Charge thermique (`thermalStep`) : joueur mort ou pas de planète → charge et alerte à 0. Sinon `vr` = vitesse radiale ; **approche** : à l'extérieur (alt entre 600 et 1500), en descente, si le taux prévu à pleine profondeur
   (`reentryHeatRate(speed, vr, 600 − 240)`) > 0,45 et pas encore signalé → message warn 3 s « Approche trop rapide (V m/s, pente P°) : ralentissez, entrez en rasant » ; ré-armé au-delà de 1500 m.
   `load = stepReentryLoad(load, rate(speed, vr, alt), dt)` ; passage au niveau 1 → « ⚠ SURCHAUFFE — remontez ou ralentissez » (warn 2,5 s) ; niveau 2 → « ☢ COQUE EN FUSION — sortez de l'atmosphère ! » (danger 2,5 s) ; `load ≥ 1` → `load = 0`
   et `player.damage(∞, "heat")`. Jauge « CHALEUR » du HUD = `load` (`HudData.heat`).
3. Message « Entrée atmosphérique — {nom} » (warn 2,5 s) en franchissant le plafond vers l'intérieur à plus de 60 m/s. Message « Turbo indisponible dans l'atmosphère » (info 1,5 s) quand `boost` est enfoncé à l'intérieur (réarmé au relâchement).
4. Visuel : `vis = max(√heat × min(1, excess/100), load)` ; `HullPlasma.update(time, vis, velocity)` ; opacité de la lueur écran radiale orange = `vis × 0,6` (bords de l'écran, `mix-blend-mode: screen`) ; si `vis > 0` : tremblement caméra
   `0,35 × vis` (sinusoïdes 61 t et 47 t + 2, repère caméra).
- Pièges : (a) l'onde de choc sphérique d'origine était visible à l'arrêt et ne collait pas au vaisseau → supprimée, remplacée par le plasma sur coque ; (b) plasma borné par la vitesse instantanée (rien sous 80 m/s) — la charge `load` peut
  cependant laisser un halo résiduel à faible vitesse jusqu'à son refroidissement ; (c) taux de chauffe (profondeur 240 m) ≠ profondeur visuelle (120 m) : volontaire.

### 15.3 Plasma sur coque (`src/render/hullPlasma.ts`, shaders `hullPlasma.vert/frag.glsl`)
- Construction `HullPlasma(source)` : parcourt le modèle ; pour chaque `Mesh` « solide » (matériau unique, non `ShaderMaterial`, `depthWrite` vrai ; **ne pas tester `transparent`** car tout le vaisseau est marqué transparent pour l'ordre de rendu),
  crée une coque `Mesh` qui PARTAGE la géométrie, enfant du Mesh source (hérite de sa transformation), `renderOrder` 11, `frustumCulled = false`, invisible au départ. UN seul `ShaderMaterial` partagé : additif, `transparent`, `depthWrite` faux, `FrontSide`,
  `#include <common>` + les 4 chunks logdepthbuf ; uniforms `uTime`, `uIntensity`, `uVelDir` (Vector3 partagé), `uPushMin`, `uPush`, `uTail`.
- Constantes exportées : `PUSH_MIN` 0,1 m ; `PUSH` 0,5 m ; `TAIL` 12 m ; seuil de visibilité 0,01.
- Vertex (monde) : `facing = dot(normaleMonde, uVelDir)` ; gonflement `uIntensity × (PUSH_MIN + PUSH × max(facing, 0))` le long de la normale ; traîne : les sommets avec `facing < 0` sont tirés vers `−uVelDir` de `uIntensity × TAIL × (−facing) ×
  (0,6 + 0,4 × bruit animé(position, time))`. Varyings : facing, longueur de traîne relative (0 corps → 1 bout), position.
- Fragment : couleur selon `facing` — face au vent blanc-jaune (1, 0,95, 0,8), flancs orange (1, 0,5, 0,12), traîne rouge (0,9, 0,18, 0,05) qui s'efface vers le bout ; fresnel léger ; scintillement ±20 % ; `alpha = uIntensity × (0,25 + 0,75 × max(facing,0) +
  0,5 × fresnel) × (1 − bout de traîne)` borné [0, 1].
- `update(time, intensity, velocity)` : intensité bornée [0,1] ; `uVelDir` = vitesse normalisée si `|v| ≥ 1` (sinon direction précédente) ; coques visibles ssi intensité > 0,01. `shellCount`, `intensity`, `dispose` (retire les coques, libère le matériau, pas les géométries).
- Critères (`tests/hullPlasma.test.ts`) : une coque par Mesh solide seulement (2 dans le test) ; coque enfant du Mesh source avec géométrie et matériau partagés ; intensité 0 → invisibles, 0,6 → visibles avec les uniforms attendus ; bornage ;
  `uVelDir` normalisée et conservée si `|v| < 1` ; `dispose` ; sources des shaders incluent les 4 chunks logdepthbuf et `common`. Ressenti humain : les flammes épousent la coque, s'étirent derrière, disparaissent dès que la vitesse retombe sous 80 m/s.

---

## 16. API de debug (`src/debug.ts`, `window.__debug`, DEV seulement : `import.meta.env.DEV`)

Dépendances injectées : `player`, `env`, `ctx`, accesseurs `gameplay/war/extras`, `fps`, `resetInterpolation`. Les fonctions qui déplacent le joueur appellent `resetInterpolation()` (= `snapView()`).
Fonctions de ce domaine :
- `teleport(planet, altitude, latDeg, lonDeg, pitchDeg = 0)` : `placeAt` (altitude comptée au-dessus du sol ou de la mer si immergé : à 50 m la téléportation retombait dans une montagne) ; multiplie le quaternion par une rotation autour de X de `−pitchDeg`
  (négatif = nez vers le sol) ; `landed = altitude ≤ 0` ; vitesse nulle (sans cela, l'état « posé » du départ recollait le vaisseau au sol → caméra sous le relief, « rubans de terrain »).
- `lookDir(x, y, z)` : nez (+Z) vers la direction monde. `setSpeed(v)` : vitesse v le long du nez, `landed = false`.
- `gotoGasGiant(alt)` : à `radius + alt` du centre le long de (0,3, 0,5, −0,81) normalisé, nez vers le centre (`alt < 0` : sous les nuages).
- `gotoDeposit(i, dist = 12)`, `gotoEnemyBase`, `gotoPlayerBase`, `gotoAsteroid`, `gotoConvoy`, `dropLoot` : téléportations utilitaires (le reste dépend d'autres domaines ; contrat : `landed = false`, vitesse nulle sauf convoi, resetInterpolation).
- `setSunPhase(phase)`, `stats()` (fps, drawCalls, triangles, chunks), `giveCredits`, `forceFire`, `enemies`, `faceNearestEnemy`, `startRaid`, `damageEnemyHq`, `spawnConvoy`, `convoy`, `missiles`, `turrets`, `playerBase`, `asteroid` : voir spécifications des autres domaines.
Critère : `tools/screens.ts` (captures Playwright) doit pouvoir téléporter aux 5 points de référence sans erreur console.

---

## 17. Découpage en tickets

Convention : chaque ticket = 1 sujet, 1 à 3 fichiers, avec test unitaire (bun test) ou critère visuel. Contrats (types, CONFIG) d'abord. « // » = peut tourner en parallèle après ses dépendances.

| Id | Titre | Fichiers | Dép. | Critères d'acceptation |
|---|---|---|---|---|
| V-00 | Contrats types + sections CONFIG du domaine | `src/types.ts` (ShipControls, ShipState, FlightParams, Environment, PodDemand, ContactResult, DamageCause, EventMap joueur), `src/config.ts` (sim, ship, landing, air, gravity, reentry, gasGiant, camera, aim, death, keys, upgrades.engine) | — | `tsc` strict OK ; valeurs identiques aux tableaux §3.2, §4.1, §5.1, §6.1, §7.2, §10.1 |
| V-01 | `mathUtils` | `src/sim/mathUtils.ts` | V-00 | clamp (bornes échangées), lerp, angleBetween (0 si nul) |
| V-02 | Boucle à pas fixe | `src/core/loop.ts` | V-00 | `tests/loop.test.ts` |
| V-03 | Entrées | `src/core/input.ts` | V-00 | `tests/input.test.ts` (§1.6) |
| V-04 | Paramètres de vol, densité de l'air, vitesse max | `src/sim/flight.ts` (`playerFlightParams`, `airDensity`, `maxSpeed` seulement) | V-00, V-01 | tests §3.8 : paramètres, airDensity, maxSpeed |
| V-05 | `stepFlight` partie boost + rotation + atterri (a, b, c) | `src/sim/flight.ts` | V-04 | signes §0.1 ; FA OFF inertielle ; FA ON plafonne à rate ; q unitaire ; jauge boost 5/8 s ; atterri immobile |
| V-06 | `stepFlight` partie translation (d à i) | `src/sim/flight.ts` | V-05 | FA ON air (dérive, gravité) ; vide (inertie, steer) ; frein intelligent ; traînée ; frottement progressif ; sécurité 1500 |
| V-07 | Gravité des planètes + environnement | `src/sim/gravity.ts` | V-00, V-04 | `tests/gravity.test.ts` (hors gaz) |
| V-08 | Géante gazeuse physique | `src/sim/gasGiant.ts` ; branchement dans `gravity.ts` | V-07 | `tests/gasGiant.test.ts` ; `gravityAt` l'inclut ; `gasDensity` dans `computeEnvironment` |
| V-09 | Contact sol / eau / atterrissage | `src/sim/landing.ts` | V-00, V-01 (terrain existant) | `tests/landing.test.ts` |
| V-10 | Assistance : avant-pas + freinage (`preFlightAssist`, `brakeDemand`, mémoire) | `src/sim/assist.ts` | V-06, V-07 | tests décollage assisté, demande de freinage |
| V-11 | Assistance : après-pas (suivi d'horizon, garde au sol, limiteur, demande des nacelles) | `src/sim/assist.ts` | V-10, V-09 | `tests/assist.test.ts` |
| V-12 | Entité `Player` : état, placeAt, respawn, damage, toggleGear | `src/entities/player.ts` | V-00, V-07 | tests player (placeAt, pôle, respawn, damage, toggleGear) |
| V-13 | `Player.update` : orchestration + événements | `src/entities/player.ts` | V-11, V-12, V-09, V-06 | `tests/player.test.ts`, `tests/playerAssist.test.ts` |
| V-14 | Caméra de poursuite | `src/render/camera.ts` | V-00 | `tests/camera.test.ts` |
| V-15 | Flammes des réacteurs + shaders thruster | `src/entities/engineFx.ts`, `src/render/shaders/thruster.vert.glsl`, `thruster.frag.glsl` | V-00 | `tests/engineFx.test.ts` ; visuel : flamme bleue qui s'allonge avec la poussée et ×2,2 en boost |
| V-16 | Animation du train | `src/entities/landingGear.ts` | V-00 | `tests/landingGear.test.ts` |
| V-17 | Nacelles d'aile orientables | `src/entities/wingPods.ts` | V-15 | `tests/wingPods.test.ts` |
| V-18 | Plasma sur coque + shaders | `src/render/hullPlasma.ts`, `src/render/shaders/hullPlasma.vert.glsl`, `hullPlasma.frag.glsl` | V-00 | `tests/hullPlasma.test.ts` ; visuel : coque incandescente, traîne vers l'arrière |
| V-19 | Charge thermique de rentrée | `src/sim/reentry.ts` | V-00 | `tests/reentry.test.ts` (partie chauffe) |
| V-20 | Orchestration rentrée : alertes, plasma, lueur, tremblement | `src/atmosEntry.ts` | V-18, V-19, V-04, V-13 | messages §15.2 ; pas de plasma à l'arrêt ; mort par `heat` à load = 1 ; validation humaine d'une rentrée à 700 → 150 m/s (~3 s) |
| V-21 | Zone de la géante gazeuse (alertes, pression, voile, éclairs) | `src/gasGiantZone.ts` | V-08, V-13 | paliers et messages §5.3 ; dégâts par paquets de 0,25 s ; HUD nom/distance |
| V-22 | Viseur flottant + vecteur vitesse | `src/ui/floatingReticle.ts` | V-03 | position = centre + stick × rayon ; masquage ; prograde optionnel |
| V-23 | Boucle du jeu : pas, interpolation, mort/réapparition, retour caméra | `src/game.ts` (sections step/render/snapView/spawnOnPad) | V-02, V-03, V-13, V-14, V-16, V-17, V-15 | §9.1–9.4 ; `src/game.ts` reste ≤ 300 lignes |
| V-24 | Messages du vaisseau | `src/gameMessages.ts` | V-12 | textes §9.3 ; `toggleFlightAssist` |
| V-25 | API de debug (volet déplacement) | `src/debug.ts` | V-12, V-23 | `teleport`, `lookDir`, `setSpeed`, `gotoGasGiant` ; `tools/screens.ts` sans erreur console |

### Ordonnancement et parallélisme
- Vague 0 : V-00 (seul). Vague 1 en parallèle : V-01, V-02, V-03, V-14, V-15, V-16, V-18, V-19, V-22.
- Vague 2 en parallèle : V-04 (après V-01), V-09, V-17 (après V-15).
- Vague 3 : V-05 → V-06 (séquentiels, même fichier) ; V-07 → V-08 (même fichier `gravity.ts` en partie) peuvent avancer en parallèle de V-05/V-06.
- Vague 4 : V-10 → V-11 (même fichier) ; V-12 en parallèle.
- Vague 5 : V-13 ; en parallèle V-24 (dépend de V-12 seulement).
- Vague 6 en parallèle : V-20, V-21, V-23, V-25.
- Fichiers partagés à ne pas modifier en parallèle : `flight.ts` (V-04/05/06), `gravity.ts` (V-07/08), `assist.ts` (V-10/11), `player.ts` (V-12/13), `game.ts` (V-23).

### Points à faire valider par un humain (non testables en unitaire)
Ressenti du vol air/vide ; retard et élan de la caméra ; lisibilité du plasma de rentrée ; cohérence visuelle des nacelles avec la poussée réelle ; décollage sans frottement du sol ; plongée dans Tempestas (progressivité de la pression).
