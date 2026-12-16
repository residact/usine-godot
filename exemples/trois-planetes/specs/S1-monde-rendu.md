# S1 : Monde et rendu (spécification fonctionnelle de reconstruction)

> **Lecture pour Godot** (ajouté le 2026-12-16 — cet encadré passe AVANT le texte de la spec)
>
> 1. Les **valeurs, formules, comportements et critères** de cette spec restent la référence. Ne pas les changer.
> 2. Les détails d'implémentation Three.js / navigateur se traduisent avec `docs/07-correspondances.md`.
> 3. Chemins et noms Godot : `docs/03-architecture-godot.md` § 7 (ex. `src/sim/flight.ts` → `src/sim/flight_sim.gd`, `FlightSim`).
> 4. Clés : `CONFIG.bloc.cleEnCamel` → `Cfg.Bloc.CLE_EN_SNAKE`. Tests : `tests/x.test.ts` → `tests/unit/test_x.gd` (GUT).
> 5. Repère : la spec dit « +Z avant, −X droite ». Godot : **−Z avant, +X droite**. Cotes : x → −x, z → −z.
> 6. Tout ce qui parle de `logdepthbuf` est caduc. Seuils de durée des tests : ×10 (DECISIONS D-22).
> 7. **Caducs (Voxel Tools, D-03)** : § 2 (cube-sphère), § 6 (quadtree), § 7 (worker de chunk), § 8 (pool de workers),
>    § 9.1 (`chunkMesh`), § 9.2 (`PlanetRenderer`), `lod.maxUploadsPerFrame`. Remplacés par `planet_generator.gd` et `planet.gd`
>    (J1-09, J1-10). Le critère « jamais de trou » reste (vérifié par capture).
> 8. § 3 : `simplex-noise` → `FastNoiseLite` ; re-régler `Cfg.Terrain` jusqu'aux stats de biomes du § 3 (D-21).
> 9. § 5 : « refaite dans chaque worker » est caduc. Le site est calculé une fois et mis en cache.
> 10. § 9.3 : plus de couleur de sommet. Le biome (§ 4 `biomeAt`) est calculé dans `terrain.gdshader` ; détail avec les textures
>     Material Maker (J3-08, J3-09). Fondus, amplitudes et ordre des étapes restent.
> 11. § 9.4 : océan = sphère r = 1000 par planète ; profondeur par la texture de profondeur au lieu de `aHeight` (D-20).
> 12. § 1 : `WebGLRenderer` → `WorldEnvironment` + `Camera3D` (fov 70, near 0,5, far 60000). `renderOrder` → `render_priority`.
> 13. § 11.2 étoiles → `ArrayMesh` de points ; § 15 ciel lointain → `shader_type sky` (le test de profondeur devient inutile).
> 14. § 14 : `environment.ts` → `src/world/universe.gd`. § 14.2 : la perspective aérienne devient le ticket J3-07.
> 15. § 17.2 : `InstancedMesh` → `MultiMeshInstance3D`. Tickets § 19 : voir `docs/04-plan-jalons.md` (S1-02, 11, 16, 17, 18, 22 supprimés).


Projet « Trois Planètes ». Domaine : relief, LOD de cube-sphere, workers, matériaux terrain et océan, ciel (soleil, étoiles, ciel lointain, atmosphère, nuages), géante gazeuse, astéroïdes (génération et rendu).
Source de vérité en cas de conflit : code actuel et `src/config.ts`, puis `DECISIONS.md`, puis `claude.md`. Ce document décrit l'état ACTUEL, pas le brief d'origine.

## 0. Écarts à connaître avant de lire `claude.md`

| Sujet | claude.md (obsolète) | Actuel |
|---|---|---|
| Rayon de la coque atmosphérique | 1300 m | `planet.atmosphereRadius` = 1600 |
| Densité de l'air | exp(-alt/80), plafond 300 m | `air.scaleHeight` 160, `air.ceiling` 600 |
| Hauteur d'échelle Rayleigh / Mie | non précisé | 160 / 60 m, `atmosphere.opticalScale` 0,5 (coefficients de palette ×0,5) |
| Intensité du soleil (diffusion) | non précisé | `atmosphere.sunIntensity` 13 (22 saturait avec ACES) |
| Perspective aérienne terrain/océan | prévue (4.2) | NON implémentée : `atmosphere_common.glsl` n'est inclus que par le fragment de l'atmosphère |
| Relief | octaves 4, etc. | réglé le 2026-12-15 (voir section 3) |
| Ambiance | 0,06 | `sun.ambient` 0,15 |
| Nuages, ciel lointain, géante gazeuse, astéroïdes | absents | présents (sections 11 à 17) |

Conventions transverses :
- Unités : mètres, secondes, radians. Planètes fixes (ni orbite ni rotation) : repère local planète = repère monde translaté du centre.
- Trois planètes : A Terra (0,0,0) g0 9 seed 1337 ; B Kharon (16000,0,0) g0 11 seed 6661 ; C Mineria (9000,0,6000) g0 7 seed 4242. Rayon 1000 m, niveau de la mer 1000 m, hauteur relief bornée à [-120 ; +180] m (`planet.minHeight`, `planet.maxHeight`), sphère d'influence 3000 m.
- `src/sim/*` est pur (seules classes math de three, aucun DOM/Worker/Mesh). Aucune allocation dans les fonctions appelées par frame (temporaires au niveau du module). Fichiers de 300 lignes maximum.
- Tout `ShaderMaterial` inclut les quatre chunks `logdepthbuf_pars_vertex`, `logdepthbuf_vertex`, `logdepthbuf_pars_fragment`, `logdepthbuf_fragment`. Les shaders terrain et océan incluent aussi `tonemapping_fragment` et `colorspace_fragment` (voir 14.1).
- Fichiers GLSL importés en `?raw` ; Vite gère les workers (`new Worker(new URL(...), {type: "module"})`).

## 1. Rendu global (`src/render/scene.ts`, clés `render.*`)

Rôle : créer renderer, scène, caméra.
Contrat : `createRenderContext(container)` renvoie `{renderer, scene, camera, dispose}`. Le renderer est un `WebGLRenderer` avec `antialias: true` et `logarithmicDepthBuffer: true`, tone mapping ACES Filmic, pixel ratio = min(devicePixelRatio, `render.maxPixelRatio`=2). Scène : fond noir. Caméra perspective fov `render.fov`=70, near `render.near`=0,5, far `render.far`=60000. Un écouteur `resize` met à jour aspect, projection et taille ; `dispose` le retire, libère le renderer et retire le canvas du DOM.
Valeurs : `render.maxDrawCalls`=300 (budget, non appliqué par code).
Critères : pas de test unitaire (DOM) ; vérification visuelle : aucun scintillement de profondeur entre 0,5 m et 30 km.

## 2. Conventions du cube-sphere (`src/sim/quadtree.ts`, partie géométrie)

Rôle : repère commun de chunks pour le worker, le renderer et les tests.
- `chunkId(key)` : texte `face:depth:x:y`.
- `chunkSize(depth, R)` = (π/2 × R) / 2^depth (arête approximative en m). R=1000 : profondeur 0 ≈ 1570,8 ; profondeur 6 ≈ 24,54.
- `faceUvToDir(face, u, v, out)` : (u,v) ∈ [-1,1]² sur la face du cube, puis projection « spherified cube » : composante x' = x·√(1 − y²/2 − z²/2 + y²z²/3) (et permutations), puis normalisation. Écrit dans `out` (renvoyé), unitaire. Table des faces (x,y,z avant sphérification) : face 0 = (1, v, −u) ; face 1 = (−1, v, u) ; face 2 = (u, 1, −v) ; face 3 = (u, −1, v) ; face 4 = (u, v, 1) ; face 5 = (−u, v, −1).
- `chunkCenterDir(key, out)` : u = −1 + (2x+1)/2^depth, idem v ; puis `faceUvToDir`.
- Garanties testées : unitaire sur 1000 (face,u,v) aléatoires ; centre de la face 4 profondeur 0 = (0,0,1) ; continuité aux arêtes (face 4, u=1, v=0) ≈ (face 0, u=−1, v=0) ; orientation : (∂u × ∂v) · dir > 0 sur chaque face (sens des triangles dépend de ça).

## 3. Relief brut (`src/sim/terrainRaw.ts`, clés `terrain.*`)

Rôle : fonction de hauteur pure et déterministe, indépendante des bases (casse la dépendance baseSite ↔ relief).
Contrat :
- `mulberry32(seed)` : PRNG standard mulberry32 (sortie [0,1)), exporté aussi via `terrain.ts`.
- `smoothstep(e0, e1, x)` : t = clamp((x−e0)/(e1−e0), 0, 1), t²(3−2t) ; si e0 = e1, renvoie 0 si x < e0 sinon 1.
- `rawHeightAt(planet, dir)` : `dir` unitaire locale, renvoie une hauteur en m par rapport à la mer, bornée [minHeight ; maxHeight]. Aucune allocation. Planète inconnue → `Error`.
Algorithme :
1. Deux bruits simplex 3D (`simplex-noise` v4 `createNoise3D`) par planète, créés paresseusement et mis en cache : continent = `mulberry32(seed)`, crêtes = `mulberry32(seed+1)`.
2. c = fBm(continent, dir, octaves, baseFrequency, lacunarity, persistence) + `continentBias`. fBm = Σ amp_i·n(dir·f_i) / Σ amp_i, amp_0 = 1, amp_{i+1} = amp_i·persistence, f_{i+1} = f_i·lacunarity.
3. r = fBm « ridged » : Σ amp_i·(1 − |n|)² / Σ amp_i, `ridgeOctaves` octaves, fréquence de départ `ridgeFrequency`, lacunarité 2, amplitude ×0,5 par octave. r ∈ [0,1].
4. m = smoothstep(0, `mountainOnset`, c). h = c·`continentAmplitude` + m·r·`mountainAmplitude`. Résultat borné.
Valeurs (clé CONFIG) : `terrain.octaves` 5 ; `baseFrequency` 0,9 ; `lacunarity` 2,0 ; `persistence` 0,45 ; `continentAmplitude` 60 ; `continentBias` 0,08 ; `ridgeOctaves` 3 ; `ridgeFrequency` 2,0 ; `mountainAmplitude` 150 ; `mountainOnset` 0,45 ; `normalEpsilon` 1 (m).
Cas limites : seed identique → suites identiques (déterminisme total, nécessaire car le worker et la simulation recalculent chacun) ; ampSum = 0 → 0.
Pièges : le premier réglage (octaves 4, fréquence plus haute) donnait 33 % de neige et pente médiane des plaines 14°, incompatible avec gisements < 15° et base < 5° ; réglage actuel validé : sur A, 20 000 points : fonds 38 %, herbe 32 %, roche 13 %, neige 9 %, sable 8 %, pente médiane des plaines ≈ 7°.
Critères (tests) : déterminisme (deux appels égaux) ; 10 000 directions dans les bornes ; reliefs différents entre A, B, C ; sur A entre 25 % et 75 % des directions sous l'eau ; 100 000 appels de `heightAt` en moins de 400 ms. Statistique de biomes de A proche des chiffres ci-dessus (tolérance ±5 points).

## 4. Relief public (`src/sim/terrain.ts`)

Rôle : SEULE source de vérité du relief pour worker (géométrie) et simulation (collisions, bases, gisements).
Contrat :
- `heightAt(planet, dir)` = relief brut APLANI autour du site de base. Soit `site = baseSite(planet)` ; si null → brut. Sinon d = R·acos(clamp(dir·site.up, −1, 1)) ; w = 1 si d ≤ `base.flattenRadius` (100) ; sinon w = 1 − smoothstep(100, 100+`base.flattenBlend` (40), d) ; h = clamp(brut + w·(site.height − brut), minHeight, maxHeight).
- `surfaceRadius(planet, dir)` = `planet.radius` + heightAt.
- `normalAt(planet, dir, out)` : normale unitaire sortante par différences finies sur la surface. e = `normalEpsilon`/R ; base tangente (réf (0,1,0), sinon (1,0,0) si |y| > 0,99) ; quatre points P(±t1), P(±t2) = normalize(·)×surfaceRadius ; n = (P(+t1)−P(−t1)) × (P(+t2)−P(−t2)) ; orientée vers l'extérieur (n·dir > 0). `dir` de norme quasi nulle → (0,1,0) ; produit vectoriel dégénéré → renvoie `dir`. `dir` n'a pas besoin d'être normalisé.
- `biomeAt(height, slope, latitude)` (pente et latitude en rad), ordre des tests : height < 0 → `seabed` ; height ≥ snowLine → `snow` avec snowLine = `snowMinHeight` − `snowPolarDrop`·|sin(lat)| ; slope > `rockSlope` → `rock` ; height < `sandMaxHeight` → `sand` ; sinon `grass`.
- `biomeColor(planet, biome, out)` copie la couleur de palette (`planet.list[i].palette[biome]`) ; planète inconnue → Error.
- `sampleTerrain(planet, dir, out)` : height, normal, biome ; pente = acos(normal·dir), latitude = asin(dir.y).
Valeurs : `sandMaxHeight` 6 ; `snowMinHeight` 140 ; `snowPolarDrop` 50 ; `rockSlope` 40° (0,698 rad).
Palettes (RGB 0..1) : voir l'annexe, section 18.
Cas limites : dir nul ; pôles (|y| > 0,99) ; planète sans base (C) → aucun aplanissement.
Pièges : l'aplanissement doit vivre DANS `heightAt` (pas dans le shader) pour que collisions, placement des gisements et rendu concordent. `terrain.ts` importe `baseSite.ts` qui importe `heightAt` pour les points d'ancrage : dépendance circulaire tolérée car la recherche du site n'utilise QUE `rawHeightAt`.
Critères (tests) : `normalAt` unitaire, dot(n, dir) > 0 partout, presque plat → ≈ dir, terrain plat → pente 0 ; `biomeAt` : un test par branche + neige plus basse à latitude 80° qu'à 0° ; `sampleTerrain` cohérent avec `heightAt/normalAt/biomeAt` ; pente et latitude dans les bornes.

## 5. Site de base et aplanissement (`src/sim/baseSite.ts`, clés `base.*`, `enemyBase.*`)

Rôle (seulement recherche et aplanissement pour ce domaine) : trouver de façon déterministe, sur le relief BRUT, un plateau pour la base joueur (A) et la base ennemie (B). C n'a pas de base (`baseSite("C")` = null).
Contrat : `baseSite(planet)` renvoie `BaseSite {planet, up, east, north, height}` (vecteurs unitaires orthogonaux), mémoïsé par planète (même objet à chaque appel), ou null. Première recherche (A) en moins de 300 ms ; elle est refaite dans CHAQUE worker (≈ 100 ms au démarrage).
Algorithme de `findSite` :
1. A : seed `base.placementSeed` 99, emplacements `base.slots`, filtre solaire ON. B : seed `enemyBase.placementSeed` 7, `enemyBase.slots`, pas de filtre solaire. Autre planète : null.
2. Pour `base.siteCandidates` (4000) tirages avec `mulberry32(seed)` : u = 2·rnd−1, φ = 2π·rnd, direction uniforme sur la sphère (ordre des appels : u puis φ).
3. Filtre solaire (A) : élévation = asin(up · sunDirection(`base.startSunPhase` 0,62)) doit être dans `base.startSunElevation` = [15°, 50°] (matinée).
4. Empreinte (hauteurs brutes) : centre ; 16 points sur un cercle de rayon 0,6 × `flattenRadius` = 60 m (repère tangent) ; tous les emplacements (est, nord) de la table (listes imbriquées de tourelles comprises). Rejet si une hauteur < `base.minPlacementAltitude` (10) − 5 = 5 m (eau).
5. Score = max − min des hauteurs de l'empreinte. Meilleur candidat = score minimal avec pente brute au centre < `base.maxPlacementSlope` (5°) ; repli = meilleur score sans le filtre de pente.
6. `height` du site = moyenne des hauteurs de l'empreinte, au moins `minPlacementAltitude` (10 m).
7. Repère tangent : north = projection de (0,1,0) sur le plan tangent, repli (0,0,−1) aux pôles ; east = cross(up, north) normalisé.
Aides (même fichier) : `siteOffsetDir(site, east, north, out)` direction unitaire du point à (est, nord) m ; `siteGroundPoint` = centre planète + dir × (R + `heightAt`) en monde ; `siteQuaternion` : +Y verticale locale, +Z nord projeté (Gram-Schmidt, repli sur est), +X = Y × Z.
Valeurs : `flattenRadius` 100, `flattenBlend` 40, `siteCandidates` 4000, `startSunPhase` 0,62.
Critères (tests) : A < 300 ms ; mémoïsation ; élévation du soleil dans la plage ; B non nul, C nul ; repère orthonormé ; chaque emplacement de `base.slots` à la hauteur du site (±tolérance) ; au-delà de 140 m `heightAt` = `rawHeightAt` ; pas de saut > 1 m entre deux points à 1 m dans le raccord ; hauteur ≥ 10 et bornée ; `siteGroundPoint(0,0)` à R + site.height dans la direction up ; `siteQuaternion` : +Y = vertical, +Z ≈ nord.

## 6. Quadtree de LOD (`src/sim/quadtree.ts`, clés `lod.*`)

Rôle : décider quelles feuilles (chunks) d'une planète sont désirées selon la caméra. Logique pure ; le « jamais de trou » est géré par le renderer.
Contrat : classe `PlanetQuadtree(radius)` : 6 racines (faces, profondeur 0). `update(cameraLocal)` renvoie true si l'ensemble de feuilles change. `leaves(out)` vide puis remplit `out` (liste de `ChunkKey`). `splitTo(depth)` force toutes les feuilles à ≥ la profondeur donnée.
Algorithme (par nœud, distance = |caméra − centre_du_nœud × R|, s = `chunkSize(depth)`) :
- Feuille : se divise en 4 enfants (profondeur+1) si depth < `lod.maxDepth` ET distance < s × `lod.splitFactor` ; les enfants sont évalués aussitôt (division en cascade).
- Nœud interne : redevient feuille (enfants supprimés) si distance > s × `lod.mergeFactor` ; sinon évalue ses enfants.
- Hystérésis entre 2,0 s et 2,6 s : aucun changement.
Valeurs : `maxDepth` 6 (≈ 25 m), `splitFactor` 2,0, `mergeFactor` 2,6, `startupDepth` 2 (96 feuilles par planète).
Cas limites : le centre du nœud est pris à la sphère de rayon R (hauteur du relief ignorée) ; caméra au centre de la planète ; `splitTo` ne doit jamais boucler (un bug de boucle infinie synchrone a bloqué une vague : le test doit avoir un timeout).
Critères (tests) : caméra à 10 000 m → 6 feuilles et `update` suivant renvoie false ; `splitTo(2)` → 96 feuilles ; caméra à 1005 m au-dessus de (0,0,1) → une feuille de profondeur 6, et les feuilles de la face 5 (opposée) ≤ profondeur 1 ; hystérésis (déplacement entre les seuils → false) ; mise à jour répétée sans mouvement → false.

## 7. Génération d'un chunk (`src/render/planet/terrainWorker.ts`, clés `lod.*`)

Rôle : produire la géométrie d'un chunk dans un Web Worker, via `sim/terrain.ts` uniquement.
Contrat : `buildChunkData(req: ChunkRequest)` (exporté pour les tests, pur) renvoie `ChunkGeometryData {id, planet, key, center, positions, normals, colors, heights, indices, minHeight, maxHeight}`. `transferables(data)` liste les 5 buffers (`positions`, `normals`, `colors`, `heights`, `indices`). Le point d'entrée du worker (onmessage) est inactif hors worker (test `WorkerGlobalScope` absent et `document` absent) pour que les tests importent le module.
Algorithme :
1. N = `lod.chunkResolution` (33). u0 = −1 + 2x/2^depth, v0 idem, pas = 2/2^depth/(N−1). `center` = `chunkCenterDir` × R (sur la sphère de rayon R, coordonnées locales planète). Le mesh est positionné à `center` ; les positions des sommets sont RELATIVES à `center` (précision Float32).
2. Grille N×N, index = j·N + i (i suit u, j suit v). Chaque sommet : `faceUvToDir` → `sampleTerrain` → position = dir × (R + height) − center ; normale = normale du terrain ; couleur = `biomeColor` de la palette de la planète ; `heights[idx]` = hauteur (sert de profondeur à l'océan). `minHeight`/`maxHeight` calculés sur la grille seule.
3. Jupes : 4·N sommets supplémentaires après la grille, ordre des bords : v min (j=0, i croissant), u max (i=N−1, j croissant), v max (j=N−1, i croissant), u min (i=0, j croissant). Chaque sommet de jupe = sommet de bord abaissé radialement de `chunkSize(depth) × lod.skirtDepthFactor` (0,05) ; normale, couleur, hauteur copiées du bord.
4. Indices (Uint16) : par cellule (a, a+1, a+N+1) et (a, a+N+1, a+N) (anti-horaire vu de l'extérieur) ; puis par segment de bord un quad vers la jupe, enroulement inversé pour les bords e=0 et e=1 par rapport à e=2 et e=3 (l'orientation doit être vers l'extérieur du carré du chunk). Total sommets N²+4N = 1221 ; total indices 6(N−1)² + 6·4(N−1) = 6912.
Cas limites : voisins de LOD différents : coïncidence des bords en position à < 1e-3 m (deux chunks voisins de même profondeur échantillonnent les mêmes (u,v)) ; le trou entre profondeurs différentes est masqué par les jupes.
Critères (tests) : tailles de buffers ci-dessus ; 5 transferables ; distance des sommets de grille au centre dans [R−120 ; R+180] ; normales unitaires ; indices < nombre de sommets ; 10 triangles de grille avec normale géométrique orientée vers l'extérieur ; triangles de jupe orientés vers l'extérieur ; bords voisins coïncidents ; déterminisme ; `minHeight/maxHeight` exacts ; jupes plus basses que leur bord.

## 8. Pool de workers (`src/render/planet/workerPool.ts`)

Rôle : exécuter les demandes de chunks sur `lod.workerCount` (4) workers avec file de priorité.
Contrat : `new TerrainWorkerPool(count?, factory?)` (défaut : `CONFIG.lod.workerCount` workers, factory injectable pour les tests ; piège historique : un `count ?? 0` créait zéro worker, invisible aux tests qui passent toujours `count`).
- `request(planet, key, priority)` → id. Même (planète, chunkId) déjà en file ou en cours : pas de doublon, la priorité est mise à jour, l'id existant est renvoyé. Démarre immédiatement `dispatch`.
- `cancel(id)` : retire de la file ; si déjà envoyée au worker, son résultat sera ignoré à l'arrivée.
- `drain(out, max)` transvase au plus `max` résultats (FIFO) et renvoie le nombre ajouté. `pending` = file + occupés. `dispose` termine les workers, vide tout.
- `dispatch` : tant qu'un worker est libre, envoie la demande de plus petite priorité (égalité : id le plus petit, donc la plus ancienne).
- Erreur d'un worker : log `console.error`, demande abandonnée, worker libéré.
Message envoyé au worker : `{id, planet, key}`. Le pool est partagé par les 3 planètes.
Critères (tests avec worker factice) : jamais plus de 4 occupés ; plus petite priorité d'abord ; dédoublonnage ; annulation en cours → résultat ignoré ; annulation en file → jamais envoyé ; `drain` respecte `max` ; `onerror` libère le worker ; `dispose` appelle `terminate`.

## 9. Rendu d'une planète (`PlanetRenderer`, `chunkMesh`, matériaux terrain et océan)

### 9.1 `chunkMesh.ts`
`buildChunkGeometry(data)` crée une `BufferGeometry` avec attributs `position`, `normal`, `color` (3), `aHeight` (1), index, et `computeBoundingSphere()`. Les Float32Array du worker sont utilisés tels quels (sans copie). Tests : itemSize, absence de copie, boundingSphere contenant les sommets.

### 9.2 `PlanetRenderer.ts`
Rôle : gérer les chunks LOD d'une planète, garantir « jamais de trou ».
Contrat : `new PlanetRenderer(planet, pool, terrainMaterial, oceanMaterial?)`. `object3d` est un `Group` nommé `planet-X` positionné au centre de la planète. `preload()` fait `splitTo(startupDepth)` et demande les 96 feuilles (priorité = profondeur). `ready` vrai quand toutes les feuilles désirées ont un mesh. `update(cameraWorld)` met à jour le quadtree (caméra convertie en repère local) et, si changement ou chunk en attente, demande les feuilles manquantes avec priorité = distance caméra-centre / `chunkSize` (plus petit = plus urgent). `onChunk(data)` reçoit un résultat du pool (ignoré si la planète diffère, si l'entrée a disparu ou si l'id de requête ne correspond plus). `visibleChunks`, `dispose` (annule les requêtes, libère les géométries ; ne libère pas les matériaux partagés).
Règles de visibilité (`computeVisibility`) :
- Une feuille désirée avec mesh est visible, sauf si un de ses ancêtres est « remplaçant ».
- Une feuille désirée sans mesh est couverte par son plus proche ancêtre ayant un mesh (« remplaçant », rendu visible).
- Cas du merge : si la feuille n'a ni mesh ni ancêtre meshé, ses descendants meshés restent visibles (récursif).
- Nettoyage : un chunk non désiré dont le mesh n'est pas visible est supprimé (géométrie libérée) et sa requête annulée ; un chunk non désiré visible est conservé.
Océan : à `onChunk`, si `oceanMaterial` est fourni ET `data.minHeight < 0`, un mesh d'océan est ajouté comme ENFANT du mesh de terrain, partageant la MÊME géométrie (`renderOrder` 1, `frustumCulled` false). Visibilité et retrait suivent le parent ; la géométrie n'est libérée que par le terrain. Aucun travail de worker supplémentaire.
Pièges : un `mesh` est créé `visible = false` et rendu visible uniquement par `computeVisibility` ; zéro allocation quand rien ne change (pas de `update` redondant, pas de requête redondante).
Critères (tests avec pool factice) : groupe positionné à la planète ; `preload` demande 6×4^startupDepth chunks, `ready` faux puis vrai ; split : le parent reste visible tant qu'un enfant manque ; merge : les enfants restent visibles jusqu'à l'arrivée du parent ; requêtes obsolètes annulées et `onChunk` obsolète ignoré ; `dispose` vide ; couverture exacte : 100 directions aléatoires couvertes par exactement un mesh visible ; océan enfant seulement si `minHeight < 0` et matériau fourni.
Budget : `lod.maxUploadsPerFrame` 6 résultats par frame (appliqué par `Environment.update` via `pool.drain`).

### 9.3 `terrainMaterial.ts` et `terrain.vert/frag.glsl`
Matériau : un `ShaderMaterial` par planète, `vertexColors: true`, uniforms : `uSunDir` (monde, vers le soleil), `uSunIntensity` = `sun.intensity` 3,0, `uAmbient` = `sun.ambient` 0,15, `uPlanetCenter` = position de la planète, `uSeed` = (seed mod 997) × 0,173. Test : aucun uniform déclaré dans les shaders hors de cette liste ; les varyings du vertex sont exactement ceux du fragment.
Vertex : normale monde, couleur de sommet, `aHeight`, position monde, position locale planète (monde − `uPlanetCenter`, pour une texture sans couture entre niveaux de LOD).
Fragment (ordre) :
1. Albédo = couleur de sommet convertie sRGB → linéaire (pow 2,2).
2. Verticale locale = vLocalPos normalisé. Fondus par distance caméra : grain fin (échelle 1,5 m) éteint entre 40 et 200 m ; grain moyen (12 m) entre 150 et 600 m ; bump entre 150 et 400 m.
3. Détail multi-échelle : bruit de valeur 3D (hash `fract(p·0,3183099+(0,1;0,2;0,3))`, interpolation smooth trilinéaire) à 1,5 / 12 / 90 m, pondérés 0,4/0,35/0,25 (fondus), modulation d'albédo ±18 % (`DETAIL_AMPLITUDE` 0,18).
4. Herbe (masque : le vert domine) : décalage de teinte ±16 % suivant le grain fin.
5. Roche sur pente : pente = 1 − dot(normale, verticale) ; mélange smoothstep(0,25 ; 0,5) vers `rockTint` (couleur de sommet désaturée de moitié ×(0,68;0,66;0,64)) modulée par des strates horizontales (période 6 m, tremblement 1,6 m, luminance 0,82 + 0,36·bande).
6. Sable (masque : clair, saturé, chaud) : ondulations (période 1,1 m), ±16 %.
7. Éclairage : normale perturbée par un bump (différences finies sur le bruit fin, bras de levier 0,4 m) près de la caméra ; couleur = albédo × (max(n·sun,0) × `uSunIntensity` + `uAmbient`). Neige (masque : clair peu saturé) : Blinn-Phong spéculaire 0,22, exposant 64, côté éclairé.
8. Sortie opaque + `tonemapping_fragment` + `colorspace_fragment`.
Coût borné : au plus 12 évaluations de bruit par fragment (test sur le source). Pas de perspective aérienne, pas de teinte de coucher de soleil sur le terrain (voir 14.2).

### 9.4 `oceanMaterial.ts` et `ocean.vert/frag.glsl`
Matériau : `transparent: true`, `depthWrite: true`. Uniforms : `uSunDir`, `uTime`, `uPlanetCenter`, `uShallow` = palette.oceanShallow, `uDeep` = palette.oceanDeep, `uSkyColor` = rayleigh / max(rayleigh), `uRadius` = 1000, `uSunIntensity` 3,0, `uAmbient` 0,15.
Vertex : projette chaque sommet du chunk de terrain sur la sphère de rayon `uRadius` (niveau de la mer) ; `vDepth` = −`aHeight` ; normale = direction radiale.
Fragment : profondeur d = max(vDepth, 0) ; normale perturbée par 3 sinusoïdes par axe tangent (amplitude 0,05, nombres d'onde 0,52 / 0,25 / 0,16, vitesses ±(0,5..1,4)) ; couleur de base = mix(shallow, deep, smoothstep(0, 40, d)) ; écume = blanc près de la côte (poids 1 − smoothstep(0, 1,5, d)) × bruit animé ; diffus + ambiant ; Fresnel Schlick (0,02 + 0,98·(1 − n·v)^5) vers `uSkyColor` ; spéculaire Blinn-Phong exposant 200 × intensité du soleil × (1 − écume) ; alpha = mix(0,93 ; 0,99 ; smoothstep(0, 12, d)). Tone mapping + colorspace comme le terrain.
Critères (tests) : les shaders incluent les 4 chunks logdepthbuf ; `uShallow/uDeep` égaux à la palette C ; `uRadius` = rayon ; transparent avec depthWrite ; enfant océan selon `minHeight`.

## 10. Soleil et trajectoire (`src/sim/sunPath.ts`, `src/render/sun.ts`, clés `sun.*`)

- `sunDirection(phase, out)` : θ = 2π·phase ; direction VERS le soleil = (cos θ, sin θ·sin(inclinaison), sin θ·cos(inclinaison)). Phase 0 → (1,0,0) ; phase 0,25 → y = sin(inclinaison) ; unitaire pour toute phase. Pur, partagé avec la simulation (filtre solaire de `baseSite`).
- Classe `Sun` : `direction` (Vector3 unitaire), `light` (`DirectionalLight` blanche, intensité `sun.intensity`), `object3d` (Group : lumière + cible + disque), `phase`, `setPhase(p)` (modulo 1, debug/départ), `update(dt, cameraPos)` : phase += dt / `sun.cyclePeriod` (mod 1) ; disque replacé à caméra + direction × `sun.distance` × 0,9 ; position de la lumière = direction × 1000. `dispose` libère géométrie et matériau.
- Disque : sphère de rayon 800 m (16×8 segments), `MeshBasicMaterial` couleur 0xfff2cc, sans brouillard.
Valeurs : `sun.distance` 50 000 ; `sun.cyclePeriod` 1200 s ; `sun.inclination` 20° ; `sun.intensity` 3,0 ; `sun.ambient` 0,15. Le jeu démarre à la phase `base.startSunPhase` 0,62.
Critères (tests) : direction unitaire ; `setPhase(0)` → (1,0,0) ; `setPhase(0,25)` → y = sin(inclinaison) ; `update(cyclePeriod/4)` depuis 0 → phase 0,25 ; tour complet → phase ≈ 0 ; disque à distance × 0,9 de la caméra.

## 11. Ciel vu de la caméra (`src/sim/sky.ts`) et étoiles (`src/render/stars.ts`)

### 11.1 `sky.ts` (pur, sans allocation)
Géométrie : r = |caméra − centre planète| ; t = clamp((r − R)/(atmosphereRadius − R), 0, 1) ; e = up · sunDir (sinus de l'élévation, sunDir normalisé). Si r ≈ 0 ou t ≥ 1 (hors atmosphère) → cas « espace ».
- `skyBrightness(planet|null, cameraPos, sunDir)` ∈ [0,1] = (1 − t)^1,5 × smoothstep(−0,15 ; 0,15 ; e). Planète null ou hors atmosphère → 0. Monotone : sol > 150 m > 290 m (soleil au zénith) ; soleil sous l'horizon (e = −0,3) → 0.
- `sunLight(planet|null, cameraPos, sunDir, outColor)` renvoie un facteur d'intensité = smoothstep(−0,08 ; 0,05 ; e) et écrit une teinte 0..1 dans `outColor`. Espace/planète null → blanc, facteur 1. Sinon : masse d'air = min(1/max(e, 0,03), 12) ; ext = EXTINCTION_SCALE × airMass × (1 − t) / max(rayleigh) avec EXTINCTION_SCALE = `atmosphere.rayleighScaleHeight` / (atmosphereRadius − R) = 160/600 ; teinte_c = exp(−rayleigh_c × ext), renormalisée pour que le canal max vaille 1 ; max(rayleigh) ≈ 0 → blanc.
Critères (tests) : planète null → 0 ; hors atmosphère → 0 ; zénith au sol → luminosité élevée et teinte quasi blanche (composante min > 0,8, facteur 1) ; soleil à 2° sur Terra → rouge > vert > bleu ; coucher sur Kharon (palette inversée) → bleu > vert > rouge ; e = −0,3 → facteur 0 ; teinte et facteur dans [0,1] pour toute élévation ; direction nulle sans NaN.

### 11.2 `stars.ts`
Rôle : fond d'étoiles. `new Stars(count, seed, hole?)` : `Points` sur une sphère de rayon 40 000 m qui suit la caméra (`update(cameraPos)`), taille 1,5 px sans atténuation, couleurs par sommet, `transparent`, `depthWrite: false`, `frustumCulled: false`. `setOpacity(o)` (visible si o > 0,01). Instancié par `Environment` avec 5000 étoiles, seed 1.
Algorithme (déterministe, ordre des tirages `mulberry32(seed)` : z, angle, teinte de base, [survie], variation) : z uniforme [−1,1], angle uniforme ; teinte de base parmi blanc (1,1,1), bleuté (0,8 ; 0,86 ; 1), jaune (1 ; 0,93 ; 0,78) ; variation ±0,12 par canal bornée [0,1]. Trou (`hole = {dir, radius}`) : probabilité de survie = keep², keep = clamp((angle_à_dir − 0,3·radius)/(0,7·radius), 0, 1) → aucune étoile au centre, densité normale au bord (étoiles « aspirées » par le trou noir : `deepSky.holeDir`, `deepSky.holeVoid` 0,4 rad). Les buffers sont tronqués au nombre d'étoiles conservées.
Opacité pilotée par `Environment` : 1 − `skyBrightness`.

## 12. Atmosphère (`src/render/atmosphere.ts`, `atmosphere_common.glsl`, `atmosphere.vert/frag.glsl`, clés `atmosphere.*`)

Rôle : halo vu de l'espace, ciel et couchers de soleil vus de l'intérieur, avec UN seul shader.
Contrat : `new Atmosphere(planet)` ; `object3d` = `Mesh` sphère (64×32) de rayon `planet.atmosphereRadius` 1600 positionnée au centre de la planète, `BackSide`, `transparent`, `depthWrite: false`, `premultipliedAlpha: true`. Planète inconnue → Error. `update(cameraWorld, sunDir)` ne fait que copier `uSunDir` (la position caméra vient de l'uniform natif `cameraPosition`). `dispose` libère géométrie et matériau. Le fragment shader est la concaténation « common + frag ».
Uniforms : `uSunDir`, `uPlanetCenter`, `uPlanetRadius` 1000, `uAtmoRadius` 1600, `uRayleigh` = palette.rayleigh × `opticalScale` (0,5), `uMie` = palette.mie × 0,5, `uRayleighH` 160, `uMieH` 60, `uMieG` 0,76, `uSunIntensity` 13.
Algorithme (`atmosphereScatter`) : diffusion simple. Le rayon part de la caméra si elle est dans l'atmosphère, sinon de son point d'entrée ; il finit à la sortie de la coque ou à la surface de la planète si elle est touchée. Intégration sur `viewSamples` = 10 pas (`VIEW_SAMPLES`), et pour chaque pas `lightSamples` = 6 pas vers le soleil (`LIGHT_SAMPLES`) jusqu'à la sortie de l'atmosphère. Densité à l'altitude h : exp(−h/H) × coefficient (Rayleigh par canal, Mie scalaire). Phase de Rayleigh 3/(16π)(1 + cos²θ) ; phase de Mie Henyey-Greenstein (g = 0,76). Contribution : exp(−(profondeur optique vue + soleil)) × (rayleigh × phaseR + mie × phaseM) × pas × `sunIntensity`. Un pas dont le rayon vers le soleil touche la planète est ignoré (ombre de la planète). Sortie prémultipliée : rgb = lumière diffusée, alpha = 1 − min(transmittance) (le ciel plein jour cache les étoiles ; l'espace reste visible). Fragments sans trajet utile : `discard`. Tone mapping + colorspace en fin.
Pièges :
- Les nombres d'échantillons des `#define` GLSL doivent rester égaux à `atmosphere.viewSamples` / `lightSamples` (test de synchronisation) ; `atmosphere_common.glsl` ne contient aucun `#include` (préfixable n'importe où).
- L'atmosphère intègre jusqu'au sol sans connaître la profondeur de scène : tout objet proche de la caméra (le vaisseau) doit être rendu APRÈS elle : `drawAfterAtmosphere(root)` (dans `environment.ts`) force `renderOrder` 10 et `transparent` sur chaque matériau du sous-arbre.
- Coque épaissie de 1300 à 1600 m avec coefficients ×0,5 pour garder la même opacité.
Critères (tests) : sources incluent les 4 chunks logdepthbuf ; common définit `raySphere`, `atmosphereScatter` et les uniforms ; `#define` synchronisés avec CONFIG ; `atmosphere.ts` préfixe le fragment par le common ; mesh positionné au centre de A puis de B, `BackSide`, rayon 1600 ; uniforms issus de CONFIG ; `update` sans allocation ; planète inconnue → erreur ; `dispose`. Visuel : ciel bleu de jour sur A, orangé sur B, violet pâle sur C ; coucher de soleil rouge/orange ; halo fin vu de l'espace.

## 13. Nuages (`src/render/clouds.ts`, `clouds.vert/frag.glsl`, clés `clouds.*`)

Rôle : couche nuageuse procédurale par planète.
Contrat : `new CloudLayer(planet)` ; `object3d` = `Mesh` sphère (96×48) de rayon `planet.seaLevel` + `clouds.height` (1220), au centre de la planète, `renderOrder` = `CLOUD_RENDER_ORDER` = 5 (après l'atmosphère, avant le vaisseau à 10), `DoubleSide`, `transparent`, `depthWrite: false`, `depthTest: true`, blending normal. `update(time, sunDir, cameraWorld)` : rotation Y du mesh = `driftSpeed` × time ; `uSunDir` copié ; `uFade` = `cloudFade(altitude caméra − seaLevel, height, fadeDistance)`. `cloudFade(camAlt, layerAlt, fadeDist)` = smoothstep(0, fadeDist, |camAlt − layerAlt|) : 0 dans la couche, 1 à ≥ fadeDist, symétrique, monotone ; fadeDist ≤ 0 → 1.
Fragment : fBm de bruit de valeur 3D, 5 octaves (lacunarité 2, gain 0,5, normalisé 0..1), échantillonné sur la direction locale × `noiseScale` + `uSeed` ; densité = smoothstep(1 − couverture − 0,08 ; 1 − couverture + 0,18 ; n) ; éclairage = clamp(dot(normale monde, sun) × 0,6 + 0,45 ; 0,06 ; 1) (côté nuit sombre mais pas noir) ; alpha = densité × `opacity` × `uFade` ; alpha ≤ 0 → discard. Pas de tone mapping dans ce shader.
Valeurs : `clouds.height` 220 ; `driftSpeed` 0,003 rad/s ; `noiseScale` 3,5 ; `opacity` 0,7 ; `fadeDistance` 60 ; couverture/teinte : A 0,38 blanc (1,1,1) ; B 0,5 brun (0,55 ; 0,47 ; 0,4) ; C 0,25 ocre (0,98 ; 0,88 ; 0,75). `uSeed` = (seed mod 1000) × 0,37. Historique : 1re passe trop couvrante sur Terra → couvertures actuelles.
Critères (tests) : `cloudFade` (0 dans la couche, 1 loin, monotone, symétrique, ≤ 0 → 1) ; rotation Y = driftSpeed × time ; `uFade` ≈ 0 à l'altitude de la couche et 1 loin ; planète inconnue → Error ; shaders incluent les chunks logdepthbuf.

## 14. Orchestration (`src/render/environment.ts`) et pièges transverses

Rôle : regrouper tout ce que `game.ts` orchestrait (pour rester sous 300 lignes).
Contenu de `Environment` : `sun`, `stars` (5000, seed 1, trou), `deepSky`, `gasGiant`, un `TerrainWorkerPool`, et pour chaque planète : matériau terrain, matériau océan, `PlanetRenderer`, `Atmosphere`, `CloudLayer`, ajoutés à la scène. `cameraPlanet` (planète la plus proche dans la SOI, via `nearestPlanet`), `brightness`.
- `preload()` : `preload` de chaque `PlanetRenderer` ; `readyCount` = planètes prêtes (seul écran de chargement du jeu).
- `step(dt, cameraPos)` (pas fixe) : avance le soleil.
- `update(cameraPos, time)` (par frame), dans l'ordre : vider au plus `lod.maxUploadsPerFrame` résultats du pool vers les `PlanetRenderer` ; `update` LOD ; pousser `uSunDir` (et `uTime` pour les océans) ; `Atmosphere.update` ; `CloudLayer.update` ; étoiles suivent la caméra ; `cameraPlanet` ; `brightness = skyBrightness` ; opacité des étoiles = 1 − brightness ; `deepSky.update(cam, time, 1 − brightness)` ; `gasGiant.update` ; couleur de la lumière directionnelle = `sunLight(...)` (teinte), intensité = `sun.intensity` × facteur.
Critères visuels : passage espace → sol sans écran de chargement ; aucun trou dans le terrain en vol rapide (150 à 1000 m/s) ni au décollage ; les étoiles s'estompent à l'entrée dans l'atmosphère de jour ; nuit visible avec étoiles, ciel lointain, trou noir.

### 14.1 Pièges de rendu (repris des décisions et des commentaires)
- Buffer de profondeur logarithmique : sans les chunks `logdepthbuf_*` dans CHAQUE ShaderMaterial, scintillement ; `logdepthbuf_fragment` est placé en tête (terrain, océan, atmosphère) ou en fin de `main` (nuages, ciel lointain, géante) selon le shader ; les shaders nuages, ciel lointain et géante n'incluent ni tone mapping ni conversion colorspace.
- Soleil 22 → 13 pour la diffusion : ciel moins blanc (ACES saturait). Ambiance 0,06 → 0,15 : faces à l'ombre illisibles.
- Aucun tremblement notable sans origine flottante dans l'étendue actuelle (≤ 20 km) : positions en doubles côté CPU, sommets de chunks en coordonnées relatives au centre du chunk.
- « Rubans » de terrain dans le ciel : artefact de téléportation de debug (caméra sous le relief), pas un défaut de géométrie.
- Ordre de tri (renderOrder) : atmosphère (renderOrder 0, transparente) → océan (1) → nuages (5) / brume géante (5) → vaisseau et effets (10) ; ciel lointain −100.
### 14.2 Lacunes assumées (à ne pas « corriger » sans décision)
- Perspective aérienne du terrain/océan : non faite (la fonction de diffusion est seulement utilisée par la coque atmosphérique).
- La teinte de coucher de soleil (`sunLight`) n'agit que sur la `DirectionalLight` (objets en matériaux three standard : astéroïdes, vaisseau), pas sur le shader du terrain (`uSunIntensity` constant, ni sur l'océan).
- Pas de vagues en déplacement de géométrie : océan = sphère parfaite au niveau de la mer, vagues seulement dans la normale.

## 15. Ciel lointain (`src/render/deepSky.ts`, `deepSky.vert/frag.glsl`, clés `deepSky.*`)

Rôle : décor inaccessible : nébuleuse et trou noir supermassif peints sur un dôme additif qui suit la caméra, derrière les étoiles, effacé de jour.
Contrat : `skyDir(v)` normalise un triplet de config (défaut z si vide). `new DeepSky()` : `Mesh` sphère de rayon `deepSky.radius` 45 000 (64×32), `BackSide`, `AdditiveBlending`, `transparent`, `depthWrite: false`, `frustumCulled: false`, `renderOrder` −100. `update(cameraPos, time, visible)` : position = caméra ; uniforms `uTime`, `uVisible` ; mesh invisible si visible ≤ 0,01 (visible = 1 − brightness). `dispose`.
Valeurs : nébuleuse : direction (−0,55 ; 0,35 ; 0,76) normalisée, taille angulaire 0,75 rad, intensité 1,1. Trou noir : direction (0,62 ; 0,22 ; −0,75) normalisée, rayon de l'ombre 0,045 rad, rayon du disque 0,21, vide d'étoiles 0,4, inclinaison du disque 0,45 rad.
Algorithme du fragment (en repère monde, direction de vue du dôme) :
- Nébuleuse : masque gaussien en angle autour de sa direction ; bruit fBm 5 octaves à domain warping ; mélange bleu / magenta / sarcelle ; filaments clairs ; voiles de poussière (assombrissement jusqu'à −75 %) ; quelques étoiles jeunes brillantes. Intensité × `uNebulaIntensity`.
- Trou noir (devant le trou, dans un rayon de 2 × `uVoid`) : lentille gravitationnelle (rayon source = r − θE²/r avec θE = 1,6 × ombre), champ d'étoiles procédural vu à travers la lentille et clairsemé vers le centre, bras spiraux d'étoiles aspirées (spirale logarithmique, lente rotation), disque d'accrétion incliné aplati (rapport 0,22) avec effet Doppler (+85 % d'un côté), dégradé blanc chaud → orange, anneau de photons très fin à 1,12 × ombre, arc relevé par la lentille à 1,55 × ombre, halo diffus, ombre noire absolue (lissage 0,98 à 1,04 × rayon d'ombre). Sortie = couleur × `uVisible`, alpha 1 (additif).
Critères : pas de test unitaire dans le dépôt (source GLSL) ; test conseillé : le fragment contient les chunks logdepthbuf, `skyDir` renvoie un vecteur unitaire, `update(…, 0)` masque le mesh ; vérification visuelle de nuit : nébuleuse colorée, ombre noire cerclée d'un anneau lumineux, aucune étoile « Points » au centre du trou, rien de visible de jour.

## 16. Géante gazeuse Tempestas (rendu : `src/render/gasGiant.ts`, `gasGiant*.glsl` ; physique : `src/sim/gasGiant.ts`, clés `gasGiant.*`)

Rôle : planète sans sol, explorable : bandes animées, brume, gravité forte, pression.
Rendu : `GasGiantRenderer` (`object3d` = Group nommé `gas-giant` au centre `gasGiant.position` (−17000 ; 2500 ; 13000)). Deux meshes : corps = sphère de rayon `radius` 4000 (160×80), `DoubleSide`, opaque ; brume = sphère de rayon radius + `haze` (4000 + 900 ; 96×48), `BackSide`, additive, transparente, `depthWrite: false`, `renderOrder` 5. `update(cameraPos, sunDir, time)` : `uTime`, `uSunDir` (corps et brume). `dispose`.
Fragment du corps : latitude = normale objet y ; rotation différentielle (longitude + temps × (0,006 + 0,004·sin(9·lat))) ; turbulence fBm (5 octaves) ; bandes = sin(26·lat + 3,2·turb) mélangées entre `bandB` et `bandA`, fines bandes `bandC` (sin(71·lat + 6·turb), smoothstep 0,65 à 0,95, poids 0,55), modulation fBm ; tempête ovale tournante (hémisphère sud, couleur `storm`, poids 0,85) ; pôles assombris bleutés ; éclairage : smoothstep(−0,15 ; 0,6 ; n·sun) × 1,05 + 0,04 plus lueur de limbe (1 − n·v)³ orangée côté jour. Vue de l'intérieur (dot(N, V) < 0) : voile uniforme sombre = moyenne(bandB, bandA) × 0,35. Le bruit ne dépend que de la normale OBJET (bandes fixes sur la sphère).
Fragment de la brume : distance minimale du rayon de vue au centre ; h = (d − radius)/haze ; lueur = 0 si h < 0 sinon exp(−3h) ; × (0,15 + 0,85 × éclairage du point de tangence) × 0,8 × couleur `bandC`.
Valeurs : `radius` 4000 ; `haze` 900 ; `g0` 14 ; `influence` 12000 ; `fade` 3000 ; `drag` 0,12 ; `densityDepth` 1500 ; `safeDepth` 300 ; `crushDepth` 1000 ; `crushRate` 6 ; `warnDepth` 600 ; `criticalDepth` 1400 ; `bandA` (0,86 ; 0,66 ; 0,42) ; `bandB` (0,62 ; 0,38 ; 0,22) ; `bandC` (0,95 ; 0,88 ; 0,74) ; `storm` (0,78 ; 0,28 ; 0,16).
Physique (pure, testée par `tests/gasGiant.test.ts`) : gravité au-dessus des nuages g0·(R/r)², sous les nuages g0·r/R (jamais infinie), estompée par smoothstep de `influence` à `influence + fade`, nulle au-delà (n'affecte pas les 3 planètes) ; profondeur signée = radius − distance ; densité : 0 hors de la brume, 0,15·(1 + prof/haze)² dans la brume, 0,15 + prof/densityDepth sous les nuages ; dégâts de pression = crushRate·((prof − safeDepth)/crushDepth)² au-delà de `safeDepth`, nuls avant (références des décisions : ≈ 3 PV/s à 1 km de profondeur, ≈ 17 PV/s à 2 km).
Critères visuels : bandes ocre/brun, tempête rouge, halo de limbe côté jour, bascule vers le voile uniforme en entrant dans la sphère.

## 17. Astéroïdes (génération : `src/sim/asteroids.ts` ; rendu : `src/render/asteroidField.ts`, clés `asteroids.*`)

### 17.1 Génération (`generateAsteroids()`)
Rôle : positions, tailles, rotations déterministes ; (minage, contact et dégâts relèvent d'une autre spécification mais partagent le fichier).
Contrat : renvoie `AsteroidState[]` : ceinture d'abord (ids 0..319) puis champ (320..429). Champs : `id`, `position`, `radius`, `spinAxis` (unitaire), `spinRate`, `shape` (0..3), `zone` ("belt"|"field"), `units`, `maxUnits`, `respawnTimer`. Déterministe pour `asteroids.seed` (9001), PRNG `mulberry32`, jamais `Math.random`.
Algorithme :
- Ceinture (`belt`, planète C) : rayon r uniforme dans [`innerRadius` 2100 ; `outerRadius` 2700], angle φ uniforme, décalage perpendiculaire uniforme dans ±`thickness`/2 (140), coordonnées locales (r cos φ, décalage, r sin φ) puis inclinaison `tilt` (18°) autour de l'axe X monde, autour du centre de C. Taille = min + (max − min)·u² (biais vers les petits) : `minSize` 4, `maxSize` 34, `count` 320.
- Champ : position uniforme dans la boîte `min` (−3000 ; −2500 ; −6000) / `max` (19000 ; 2500 ; 10000), rejet si à moins de `minPlanetDistance` 1800 du centre d'une planète (50 essais maximum) ; taille 8 à 60, biais u² ; `count` 110.
- Non-recouvrement : distance des centres ≥ somme des rayons + 2 m ; sinon nouveau tirage (500 essais pour la ceinture ; au dernier essai on accepte la dernière position).
- Rotation : axe uniforme sur la sphère, `spinRate` uniforme [0,05 ; 0,5] rad/s, `shape` = floor(4·rng) bornée à 3 ; `maxUnits` = round(lerp(`mining.units` [3 ; 12], t)) avec t = (rayon − minSize)/(maxSize − minSize) de la zone ; `units` = `maxUnits`.
Les astéroïdes sont FIXES (aucune orbite) : seule la rotation visuelle tourne.
Critères (tests) : nombre total et ids ; déterminisme ; ceinture : distance au centre de C dans [inner ; outer] ± thickness, écart au plan incliné ≤ thickness/2 ; champ dans la boîte et à ≥ 1800 m de chaque planète ; aucun recouvrement ; tailles dans les bornes de zone ; `maxUnits` dans [3 ; 12] et `units` = `maxUnits`.

### 17.2 Rendu (`AsteroidField`)
Contrat : `new AsteroidField(asteroids)` ; `object3d` Group de 4 `InstancedMesh` (un par forme, capacité = astéroïdes de cette forme) partageant un `MeshStandardMaterial` (rugosité 0,95, métal 0,05) éclairé par le soleil de la scène. `update(time, cameraPos)` par frame ; `dispose`. `SPIN_DISTANCE` exporté = 4000.
Géométrie d'une forme : icosaèdre rayon 1, détail 3 ; sommets déplacés radialement par bruit simplex 3D (fréquence 1,15) dans [1 − 0,35 ; 1 + 0,35], plus 3 cratères sphériques (demi-angle entre 0,28 et 0,6 rad, profondeur max 0,22 × rayon, profil smoothstep) ; rayon borné [0,65 ; 1,35] ; normales recalculées. Graine de forme = `asteroids.seed` + 977 × (forme + 1) (bruit) et +13 pour les cratères. Déterministe.
Instances : matrice = position × rotation(axe, `spinRate` × time) × échelle(radius) ; astéroïde épuisé (`respawnTimer` > 0) → échelle 0 ; les matrices et couleurs ne sont réécrites que pour les astéroïdes à moins de 4000 m de la caméra ou quand l'état change (épuisement/réapparition), pas d'allocation par frame. `computeBoundingSphere` après placement initial (culling par forme actif).
Couleur par instance (HSL) : teinte ceinture 0,075 (ocre), champ 0,1 ; saturation 0,34 / 0,1 ; luminosité 0,3 + 0,26 × (units/maxUnits) ; jitters ±0,015 (teinte), ±0,04 (saturation), ±0,04 (luminosité) tirés par `mulberry32(id × 7919 + seed)` ; réchauffement de teinte +0,012 × ratio de minerai.
Critères (tests) : 4 InstancedMesh dont les `count` somment au nombre d'astéroïdes ; chaque instance à la position et à l'échelle de son astéroïde ; épuisé → échelle 0, puis réapparition → échelle = radius ; rotation qui varie avec `time` près de la caméra et figée au-delà de `SPIN_DISTANCE` ; géométries déformées déterministes (rayons non constants dans [0,65 ; 1,35]) ; couleurs d'instance définies et variables selon la zone ; `dispose`.

## 18. Annexe : palettes (RGB 0..1) et rayleigh

| Clé | A Terra | B Kharon | C Mineria |
|---|---|---|---|
| seabed | 0,32 0,30 0,22 | 0,12 0,10 0,08 | 0,40 0,35 0,30 |
| sand | 0,82 0,76 0,55 | 0,30 0,22 0,18 | 0,85 0,70 0,45 |
| grass | 0,28 0,50 0,20 | 0,22 0,16 0,13 | 0,72 0,50 0,25 |
| rock | 0,42 0,40 0,38 | 0,14 0,12 0,12 | 0,55 0,38 0,22 |
| snow | 0,95 0,96 0,98 | 0,55 0,50 0,45 | 0,90 0,85 0,80 |
| oceanShallow | 0,12 0,55 0,65 | 0,45 0,85 0,15 | 0,20 0,85 0,80 |
| oceanDeep | 0,02 0,12 0,30 | 0,10 0,30 0,05 | 0,05 0,35 0,45 |
| rayleigh (1/m) | 0,83e-3 1,95e-3 3,36e-3 | 3,3e-3 1,65e-3 0,6e-3 | 2,1e-3 1,35e-3 3,0e-3 |
| mie | 1e-3 | 2e-3 | 1e-3 |

Sans CONFIG supplémentaire : tailles et seeds divers en dur (taille de point des étoiles 1,5 ; rayon du disque solaire 800 ; 5000 étoiles) : à laisser en constantes de module, sauf décision contraire.

## 19. Découpage en tickets

Légende : chaque ticket = 1 à 3 fichiers, un sujet. `D:` dépendances. Les contrats (`src/config.ts`, `src/types.ts`) sont écrits par l'orchestrateur AVANT. Chaque ticket a pour critère commun : `timeout 180 bun run check` passe (tsc strict, tests, biome), fichiers ≤ 300 lignes, aucune allocation en boucle chaude, tests de la section citée.

### Vague 1 (tous indépendants, parallélisables)
- **S1-01 : bruit et relief brut.** Fichiers : `src/sim/terrainRaw.ts`, `tests/terrain.test.ts` (partie mulberry32/rawHeightAt). D: aucune. Accept. : section 3 (déterminisme, bornes, reliefs différents, ratio sous l'eau de A, perf).
- **S1-02 : géométrie du cube-sphere.** Fichiers : `src/sim/quadtree.ts` (chunkId, chunkSize, faceUvToDir, chunkCenterDir seulement), `tests/quadtree.test.ts` (partie géométrie). D: aucune. Accept. : section 2.
- **S1-03 : trajectoire du soleil et ciel CPU.** Fichiers : `src/sim/sunPath.ts`, `src/sim/sky.ts`, `tests/sky.test.ts`. D: `sim/gravity.ts` existant (`planetCenter`). Accept. : 11.1 et 10 (sunDirection).
- **S1-04 : génération d'astéroïdes.** Fichiers : `src/sim/asteroids.ts` (génération seulement : `generateAsteroids`, types), `tests/asteroids.test.ts` (partie génération). D: S1-01 (mulberry32). Accept. : 17.1.
- **S1-05 : shader et module atmosphère.** Fichiers : `src/render/atmosphere.ts`, `src/render/shaders/atmosphere_common.glsl`, `atmosphere.frag.glsl`, `atmosphere.vert.glsl` (3 à 4 fichiers : tolérable car un seul sujet ; sinon scinder GLSL / TS), `tests/atmosphere.test.ts`. D: aucune. Accept. : section 12.
- **S1-06 : nuages.** Fichiers : `src/render/clouds.ts`, `clouds.vert.glsl`, `clouds.frag.glsl`, `tests/clouds.test.ts`. D: aucune. Accept. : section 13.
- **S1-07 : scène de base.** Fichiers : `src/render/scene.ts`. D: aucune. Accept. : section 1.
- **S1-08 : soleil.** Fichiers : `src/render/sun.ts`, `tests/sun.test.ts`. D: S1-03 pour la formule commune (sinon recopier la formule). Accept. : section 10.

### Vague 2
- **S1-09 : aplanissement et relief public.** Fichiers : `src/sim/terrain.ts`, `tests/terrain.test.ts` (heightAt/normalAt/biomes). D: S1-01, stub de `baseSite`. Accept. : section 4. Peut tourner en parallèle de S1-10 (stub partagé).
- **S1-10 : site de base (recherche).** Fichiers : `src/sim/baseSite.ts` (findSite, baseSite, tangentFrame, pente brute), `tests/baseSite.test.ts` (partie recherche). D: S1-01, S1-03. Accept. : section 5, points 1 à 7 (A < 300 ms, mémoïsation, soleil, B/C).
- **S1-11 : quadtree de LOD.** Fichiers : `src/sim/quadtree.ts` (classe `PlanetQuadtree`), `tests/quadtree.test.ts`. D: S1-02 (même fichier : séquentiel, pas en parallèle). Accept. : section 6.
- **S1-12 : étoiles.** Fichiers : `src/render/stars.ts`. D: S1-01. Accept. : 11.2 (déterminisme, tronquage du trou).
- **S1-13 : ciel lointain.** Fichiers : `src/render/deepSky.ts`, `deepSky.vert.glsl`, `deepSky.frag.glsl`. D: aucune. Accept. : section 15.
- **S1-14 : géante gazeuse (rendu).** Fichiers : `src/render/gasGiant.ts`, `gasGiant.vert.glsl`, `gasGiant.frag.glsl`, `gasGiantHaze.frag.glsl`. D: `sim/gasGiant.ts` existant. Accept. : section 16 (rendu).
- **S1-15 : rendu des astéroïdes.** Fichiers : `src/render/asteroidField.ts`, `tests/asteroidField.test.ts`. D: S1-04. Accept. : 17.2.
- **S1-16 : géométrie de chunk (CPU).** Fichiers : `src/render/planet/chunkMesh.ts`, `tests/chunkMesh.test.ts`. D: aucune (contrat de `ChunkGeometryData`). Accept. : 9.1.

### Vague 3
- **S1-17 : worker de terrain.** Fichiers : `src/render/planet/terrainWorker.ts`, `tests/terrainWorker.test.ts`. D: S1-02, S1-09, S1-10. Accept. : section 7. Ticket le plus risqué (indices de jupes) : fournir les formules d'enroulement du test (normale sortante) dans le ticket.
- **S1-18 : pool de workers.** Fichiers : `src/render/planet/workerPool.ts`, `tests/workerPool.test.ts`. D: S1-02 (`chunkId`). Accept. : section 8. Parallèle avec S1-17.
- **S1-19 : shader de terrain (éclairage de base).** Fichiers : `src/render/planet/terrainMaterial.ts`, `terrain.vert.glsl`, `terrain.frag.glsl` (version minimale : albédo sRGB→linéaire, diffus + ambiant, tone mapping). D: S1-16. Accept. : 9.3 points 1 et 7, 8 ; tests `terrainShader` (chunks, varyings identiques, uniforms limités).
- **S1-20 : matériau et shaders d'océan.** Fichiers : `src/render/planet/oceanMaterial.ts`, `ocean.vert.glsl`, `ocean.frag.glsl`, `tests/ocean.test.ts` (partie matériau). D: aucune (contrat d'attribut `aHeight`). Accept. : 9.4. Parallèle avec S1-19.

### Vague 4
- **S1-21 : détail procédural du terrain.** Fichiers : `terrain.frag.glsl`, `tests/terrainShader.test.ts`. D: S1-19. Accept. : 9.3 points 2 à 6, ≤ 12 évaluations de bruit, fondus par distance caméra.
- **S1-22 : renderer de planète.** Fichiers : `src/render/planet/PlanetRenderer.ts`, `tests/planetRenderer.test.ts`, `tests/ocean.test.ts` (partie enfant océan). D: S1-11, S1-16, S1-18. Accept. : 9.2 (couverture exacte, jamais de trou, annulations). Ticket délicat : à découper en deux si le modèle local échoue (S1-22a : demandes, `onChunk`, `dispose` ; S1-22b : `computeVisibility` et `cullAndCancel`).
- **S1-23 : environnement.** Fichiers : `src/render/environment.ts`. D: tous les précédents. Accept. : section 14 (ordre des mises à jour, 6 uploads par frame, `drawAfterAtmosphere`) ; intégration vérifiée visuellement (captures `tools/screens.ts`).

### Parallélisme résumé
- Parallèles en vague 1 : S1-01 à S1-08 (sauf S1-04 après S1-01 et S1-08 après S1-03 si l'on veut réutiliser la formule).
- Vague 2 : S1-09 ∥ S1-10 ∥ S1-12 ∥ S1-13 ∥ S1-14 ∥ S1-15 ∥ S1-16 ; S1-11 après S1-02 (même fichier).
- Vague 3 : S1-17 ∥ S1-18 ∥ S1-19 ∥ S1-20.
- Vague 4 : S1-21 ∥ S1-22 ; S1-23 en dernier (intégration par l'orchestrateur).
- Règle : deux tickets qui touchent le même fichier (`quadtree.ts`, `terrain.frag.glsl`, `tests/terrain.test.ts`, `tests/ocean.test.ts`, `tests/quadtree.test.ts`) ne partent pas dans la même vague.
- Vérification finale (orchestrateur) : captures aux 5 points de `tools/screens.ts` (sol A, décollage, orbite, approche de B, nuit), aucune erreur console, 60 FPS visés, moins de 300 draw calls.
