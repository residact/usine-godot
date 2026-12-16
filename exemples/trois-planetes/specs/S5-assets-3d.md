# S5 — Modèles 3D de « Trois Planètes » : spécification de reconstruction

> **Lecture pour Godot** (ajouté le 2026-12-16 — cet encadré passe AVANT le texte de la spec)
>
> 1. Les **valeurs, formules, comportements et critères** de cette spec restent la référence. Ne pas les changer.
> 2. Les détails d'implémentation Three.js / navigateur se traduisent avec `docs/07-correspondances.md`.
> 3. Chemins et noms Godot : `docs/03-architecture-godot.md` § 7 (ex. `src/sim/flight.ts` → `src/sim/flight_sim.gd`, `FlightSim`).
> 4. Clés : `CONFIG.bloc.cleEnCamel` → `Cfg.Bloc.CLE_EN_SNAKE`. Tests : `tests/x.test.ts` → `tests/unit/test_x.gd` (GUT).
> 5. **REPÈRE CHANGÉ (D-09)** : modèles nez vers **−Z** (Godot). Dans sculta : **nez = +Y sculta** (et non −Y), haut = +Z, droite = +X.
>    Toutes les cotes « repère du jeu » ci-dessous : x → −x, z → −z. Exemples : tuyère de nacelle (0 ; 0 ; −1,05) → (0 ; 0 ; +1,05) ;
>    tuyères (±0,48 ; 0 ; −4,30) → (±0,48 ; 0 ; +4,30) ; train avant (0 ; −0,55 ; 2,4) → (0 ; −0,55 ; −2,4) ;
>    pylônes (±2,1 ; −0,95 ; +0,30) → (±2,1 ; −0,95 ; −0,30). Les tailles (largeur × hauteur × longueur) ne changent pas.
> 6. Tout ce qui parle de `logdepthbuf` est caduc. Seuils de durée des tests : ×10 (DECISIONS D-22).
> 7. Build : `bun run assets` → outil de build de l'usine (`docs/usine/`) : sculta → `.glb` → gltfpack → `game/assets/models/`,
>    previews dans `game/assets/models/previews/`. Godot importe et génère les LOD. S5-T00 est fait (J0).
> 8. `GLTFLoader`, cache `src/core/assets.ts`, liste `MODELS` → `src/core/assets.gd` (préchargement, `instantiate_model`).
> 9. Les modèles restent sans texture (couleurs unies par matériau, § 1.1). Pièces mobiles toujours en `.glb` séparés.
> 10. Vue F de la preview : vérifier au premier ticket (J1-15) quelle face elle montre avec le nez en +Y sculta ; noter dans DECISIONS.
> 11. `bun run check` → `tools/check.sh`. S5-T16 (crédit) → `Ui/Credit` + `src/ui/pause.gd`. Jalons : `docs/04-plan-jalons.md`.


Public : orchestrateur IA + développeur humain expert. Objectif : permettre à une équipe de modèles locaux de
**reconstruire de zéro** les 26 modèles 3D du jeu, avec les mêmes cotes, les mêmes pièces séparées, les mêmes points
d'attache que ceux attendus par le code. Aucun script n'est recopié ici : tout est décrit en prose et en tableaux.
Les scripts actuels (`assets/sculta/*.sculta`) servent de référence de fait, mais cette spec suffit à les refaire.

Convention de lecture : toutes les cotes sont en **mètres, dans le repère du jeu** (+Y haut, nez ou canon vers +Z,
+X à droite du modèle vu de derrière). Quand le repère sculta est utile, il est dit explicitement.

---

## 1. Pipeline d'assets

### 1.1 Principe général

- Les modèles sont écrits en **sculta** (langage `Sculta-Pipe`, moteur de modélisation polyédrique Rust/WASM piloté par
  des agents), un fichier texte par modèle : `assets/sculta/<nom>.sculta`.
- Une commande de build (`bun run assets`, qui appelle `tools/build-assets.ts`) compile chaque script en
  `public/models/<nom>.glb` et produit une image `public/models/previews/<nom>.png`. Les `.glb` et les previews sont des
  fichiers générés : on ne les édite jamais à la main, on les régénère.
- Le jeu charge les `.glb` avec le `GLTFLoader` de Three.js, via un cache (`src/core/assets.ts`) : préchargement de la
  liste `MODELS` (`src/models.ts`) au démarrage, puis `get(nom)` renvoie un **clone** (géométries et matériaux partagés
  avec l'original). Un modèle absent de la liste n'est pas préchargé : `get` lève alors une erreur.
- Les matériaux PBR (couleur, métal, rugosité, émissif, alpha) sont définis dans le script et conservés par l'export GLB.
  Aucune texture : tout est couleur unie par matériau. Le rendu ne dépend que de ces paramètres.

### 1.2 Licence et dépendance

- Le paquet npm `sculta-3d` (version **épinglée**, 0.4.7 au moment de l'écriture) est sous **GPL-3.0**. Il est installé
  en **devDependency uniquement** et n'est importé **que** par `tools/build-assets.ts`.
- **Règle absolue : `sculta-3d` n'est jamais importé depuis `src/`.** Le jeu livré n'embarque donc aucun code GPL ;
  il ne contient que des fichiers `.glb` générés. Tout ticket qui ajouterait cet import dans `src/` est rejeté.
- Les agents n'installent aucune dépendance ; la liste autorisée est dans `claude.md` section 3.

### 1.3 Comportement du build (à reproduire en prose)

- Sans argument, le build compile tous les `.sculta` du dossier ; avec un ou plusieurs noms, uniquement ceux-là.
- Chaque script est évalué en **mode strict**, unité mètre. Un échec d'évaluation affiche le message du moteur et
  fait sortir le programme avec un code non nul ; les avertissements sont affichés mais n'échouent pas, un booléen
  approximatif est accepté avec un avertissement.
- **Une seule pièce exportée par défaut** : c'est la **dernière affectation** du script (en pratique une union de toutes
  les parties). Exception : si la première ligne du script est le commentaire spécial de scène, toutes les pièces
  nommées (hors celles préfixées par un souligné, qui sont des temporaires) sont exportées comme hiérarchie. Aucun
  des 26 modèles actuels n'utilise ce mode : tous sont une pièce unique multi-matériaux. Les **pièces mobiles sont
  donc livrées en fichiers `.glb` séparés** (tête de tourelle, parabole, jambes de train, nacelles) et assemblées dans le
  code.
- La preview est un PNG de 768 px montrant **quatre vues** : F (face au nez, on regarde depuis l'avant), R (profil
  droit), T (dessus), ISO. Pour un modèle à nez vers +Z jeu, le nez doit pointer vers le spectateur en vue F.
- Le build affiche pour chaque modèle : nombre de pièces, nombre de triangles, **taille dans le repère du jeu** (x, y, z),
  altitude du bas (« bas y »), poids du .glb. L'agent **doit** comparer cette taille aux cotes de la fiche.

### 1.4 Repère sculta → jeu (vérifié par export, consigné dans DECISIONS.md)

- Sculta est **Z-up**. L'export convertit un point sculta (x, y, z) en point jeu (x, z, −y).
- Donc : **haut du modèle = +Z sculta** ; **nez / canon / entrée de bâtiment = −Y sculta** (devient +Z jeu) ;
  **droite = +X** dans les deux repères. L'arrière d'un vaisseau est +Y sculta (−Z jeu).
- Cette conversion est faite par l'export : le code du jeu ne tourne **pas** les modèles au chargement.
- Pivots : vaisseaux et projectiles/drone/conteneur au **centre** (centre de masse approximatif) ; bâtiments **posés sur
  y = 0** avec, pour les grands bâtiments et le pad, des **fondations descendant à y = −3** (le terrain aplani n'est pas
  parfaitement plat) ; gisements enfoncés de 1 m (bas à y = −1) ; pièces mobiles avec le **pivot de rotation à l'origine**.
- Axe des roues, axes de pivot, directions de tuyères : toujours exprimés dans le repère jeu dans les fiches.

### 1.5 Boucle preview ↔ référence imposée aux agents

Les agents locaux (Qwen, lecteurs d'images) suivent cette boucle, imposée par `tools/worker_system.md` :

1. Lire `docs/sculta-spec.md` en entier avant d'écrire le moindre script (référence du langage, repère, pièges).
2. Écrire ou corriger le `.sculta`, lancer `bun tools/build-assets.ts <nom>`, lire la **taille jeu** affichée.
3. **Ouvrir la preview PNG avec l'outil de lecture d'image** et la comparer à (a) la fiche de ce document, (b) pour le
   vaisseau joueur, **toutes** les images de référence Kite (voir §3.1). Corriger et recommencer.
4. Minimum d'itérations exigé par ticket : 2 pour un modèle simple, 3 pour un bâtiment ou un vaisseau ennemi, 4 pour
   le vaisseau et ses ailes ; le rapport de l'agent résume les itérations (15 lignes max, hypothèses marquées « HYPOTHÈSE »).
5. L'agent supprime ses brouillons (scripts `_dbg`, previews temporaires) : tout fichier hors périmètre fait rejeter le ticket.
6. Revue par l'orchestrateur (ou humain) : **regarder la preview** avant fusion ; critères visuels dans chaque fiche.

Pièges sculta connus (à transmettre aux agents) : `rot()` en tout premier appel d'une chaîne dans une fonction ou une
compréhension échoue (encapsuler dans un `move` neutre avant) ; chaque booléen sur des pièces qui se chevauchent coûte
cher en triangles ; la composition des transformations se fait dans l'ordre de la chaîne, chacune en repère monde ;
éviter les surfaces coplanaires (z-fighting) en débordant de 1 à 2 cm.

### 1.6 Vérifications de taille et budgets

- Tolérance par défaut : ±20 % sur les cotes de bâtiments, ±5 % sur les cotes sensibles (vaisseau joueur, train,
  nacelles, tourelles, radar, missile : critères précis dans les fiches).
- Budgets de triangles indicatifs : vaisseau joueur 8 000–20 000 ; bâtiments 1 500–12 000 ; jambes de train < 3 000 ;
  nacelle 1 500–4 500 ; missile ≤ 800 ; drone ≤ 1 500 ; gisements 1 500–5 000. Les valeurs réelles actuelles sont données
  à titre de repère (colonne « tris »).
- Aucun nombre de gameplay n'est dans les modèles : tout vit dans `src/config.ts` ; les fiches citent les valeurs de
  CONFIG que la géométrie doit respecter.

---

## 2. Familles de style et matériaux communs

Le jeu a trois « familles » visuelles. Un modèle utilise **uniquement** les matériaux de sa famille (plus ses accents).
Les valeurs sont des couleurs linéaires 0..1 ; « métal » = metallic, « rug. » = roughness.

### 2.1 Famille joueur — vaisseau et train (gris acier froid)

| Matériau | Couleur | Métal | Rug. | Émissif | Usage |
|---|---|---|---|---|---|
| hull | (0.46, 0.49, 0.54) | 0.5 | 0.45 | — | coque, ailes, dérives, plaques |
| dark | (0.12, 0.13, 0.15) | 0.7 | 0.35 | — | tuyères, cadres, canons, antennes |
| glass | (0.05, 0.10, 0.15) | 0.3 | 0.05 | (0.01, 0.03, 0.05) | verrière |
| thruster | (0.30, 0.70, 1.00) | 0 | 0.5 | (0.5, 1.0, 2.0) | disques de fond de tuyère |
| stripe | (0.85, 0.86, 0.88) | 0 | 0.5 | — | bandes claires sur les ailes |
| strut | (0.70, 0.72, 0.75) | 0.8 | 0.3 | — | jambes de train |
| tire | (0.06, 0.06, 0.07) | 0 | 0.9 | — | pneus |
| rim | (0.45, 0.47, 0.50) | 0.7 | 0.4 | — | jantes |

La coque a été éclaircie à la revue de la 2e passe (première version trop sombre en jeu) : ne pas la re-foncer.

### 2.2 Famille base joueur (gris clair + liserés bleus)

Deux variantes cohabitent, selon l'époque de création ; les deux sont à conserver telles quelles.

| Variante | Modèles | Coque (hull) | Sombre (dark) | Bleu émissif (blue_glow) |
|---|---|---|---|---|
| « acier » | hq_player, pad, hangar | (0.46, 0.49, 0.54) m 0.5 r 0.45 | (0.12, 0.13, 0.15) m 0.6–0.7 r 0.35–0.5 | couleur (0.10, 0.30, 0.85), émissif (0.15, 0.55, 1.2), r 0.3 |
| « clair » | tourelle, batterie, générateur, radar, raffinerie, drone, missile | (0.70, 0.72, 0.75) m 0.55 r 0.40 | (0.16, 0.17, 0.19) m 0.70 r 0.40 | couleur (0.10, 0.30, 0.85), émissif (0.2, 0.6, 2.0), r 0.30 |

Matériaux additionnels des bâtiments « acier » : window (0.30, 0.42, 0.60) m 0.2 r 0.15 émissif (0.30, 0.55, 0.95) ;
door (0.28, 0.30, 0.34) m 0.6 r 0.45 ; glass de tour (0.08, 0.14, 0.22) émissif (0.06, 0.14, 0.28) ; radome
(0.75, 0.77, 0.80) r 0.6 ; deck du pad (0.34, 0.36, 0.40) m 0.4 r 0.6 ; marquages (0.85, 0.86, 0.88) r 0.7.
Matériau additionnel « clair » : tank (raffinerie) (0.62, 0.65, 0.68) m 0.65 r 0.35 ; black (batterie) (0.03, 0.03, 0.035).
Le style est « militaire propre » : panneaux, bandeaux lumineux bleus, fenêtres émissives. Les bandes émissives servent
au rendu de **nuit** (les bases s'éclairent) : elles doivent rester franchement émissives.

### 2.3 Famille ennemie Kharon (métal sombre + rouille + rouge émissif)

| Matériau | Couleur | Métal | Rug. | Émissif |
|---|---|---|---|---|
| metal | (0.15, 0.13, 0.14) | 0.75 | 0.45 | — |
| rust | (0.35, 0.18, 0.12) | 0.35 | 0.90 | — |
| glow / red_glow | (0.25, 0.03, 0.02) | 0 | 0.40 | (2.0, 0.25, 0.10) (QG : (2.0, 0.2, 0.1)) |
| dark | (0.07, 0.07, 0.08) | 0.7 | 0.40 | — |

Formes **anguleuses** (octogones, pans coupés, plaques rouillées « en levée »), jamais lisses ni arrondies.
Les ennemis doivent se distinguer du joueur au premier regard : sombre + rouge contre clair + bleu.

### 2.4 Matériaux d'ambiance spécifiques

- Missile : hull (0.70, 0.72, 0.75) m 0.55 ; dark (0.16, 0.17, 0.19) ; blue_glow émissif (0.2, 0.6, 2.0) ;
  **orange_glow** couleur (0.9, 0.35, 0.08) émissif (2.0, 0.7, 0.15) pour la tuyère.
- Conteneur de butin : voir fiche (bandes jaune-orange émissives).
- Gisements : voir fiches (fer rouille métallique, cristal translucide, plasma à cœurs magenta).

---

## 3. Fiches modèle

Format de chaque fiche : fichier, rôle et utilisation par le code, dimensions réelles (bbox jeu, mesurées sur les
`.glb` actuels : largeur X × hauteur Y × longueur Z), silhouette, matériaux, points d'attache, critères d'acceptation.
Les 26 modèles : 1 vaisseau joueur + 3 pièces mobiles de vaisseau, 3 bâtiments de base, 1 QG ennemi, 4 tourelles,
3 gisements, 1 conteneur, 2 ennemis, 6 bâtiments de défense/éco (+ parabole), missile, drone, caisse de test.

### 3.1 `player_ship` — vaisseau du joueur « S-32 Kite » (œuvre dérivée, CC BY 4.0)

- **Rôle** : le vaisseau du joueur, vu en permanence à la 3e personne (lisible de dos et de 3/4 arrière). Pivot au
  centre de masse, nez vers +Z.
- **Dimensions** : 12,48 (envergure) × 2,84 (hauteur dérives comprises) × 8,70 (longueur) m. Cotes d'origine de
  la référence : longueur 8,73, hauteur 2,85, envergure 12,5. Bbox : x ±6,24 ; y de −0,60 (ventre) à +2,24
  (sommet des dérives) ; z ±4,35. Origine ≈ ventre + 0,6 m, centre longitudinal. ~10 800 triangles, 5 matériaux
  (hull, glass, dark, thruster, stripe).
- **Références obligatoires** (dans `assets/reference/kite/`, à lire **toutes** avant de modéliser) : `top.png` (dessus,
  nez en haut), `side.png` (profil, nez à gauche), `front.png`, `front_3q.png`, `rear_3q.png`, `gear_deployed.png`
  (train sorti), plus `_v1_preview.png` (première passe jugée trop pauvre : à titre de contre-exemple). La boucle
  preview ↔ références est **imposée** : silhouettes de T, R, F à superposer mentalement.
- **Silhouette** (de l'avant vers l'arrière) :
  1. *Fuselage « raie manta »* en loft de ≥ 17 sections lissées : pointe de nez ronde et butée à z = +4,35 ; **bulbe**
     du nez large d'environ 2,2 m à ~1,2 m de la pointe ; le corps s'élargit en continu jusqu'à **~4,5 m aux emplantures**
     (à ~55 % de la longueur) puis se resserre vers l'arrière jusqu'à ~2 m. **Ventre plat** à y ≈ −0,6 ; **dos bombé**
     descendant doucement vers la queue ; section de coque à dix points (flancs, épaules, dessus à plat, ventre
     plat plus étroit). La verrière est une bosse fondue dans le dos (pas une pièce posée).
  2. *Verrière* à facettes, au premier tiers, ellipsoïde aplati (≈ 1,5 × 1,95 × 0,5 m) centré à ~1,55 m derrière le nez
     côté dos, matériau glass. Défaut connu : un peu haute et étroite (PROGRESS.md) — ne pas l'agrandir en hauteur.
  3. *Deux prises d'air* sombres sur le dos juste derrière la verrière (x = ±0,55), simples ouvertures avec fond dark.
  4. *Ailes* : aile unique par côté, **flèche cassée** : bord d'attaque fortement en flèche près du fuselage (~25°) puis
     quasi droit ; bord de fuite qui remonte vers l'avant en allant vers le saumon ; **corde d'emplanture ~4 m** (de 25 % à
     75 % de la longueur), **corde au saumon ~2 m**, saumon coupé en biais ; épaisseur 0,15 m ; **anhédral** de 2,5° (léger
     creux vers le bas aux bouts) ; arêtes biseautées. Trois **bandes claires** (stripe) en bout d'aile (x ≈ 4,75 ;
     5,15 ; 5,55), deux petites plaques de panneau en levée, deux rainures de panneau fines.
  5. *Fenêtre de nacelle dans chaque aile* (voir « Points d'attache ») : l'aile est **évidée** à mi-envergure par une
     fenêtre rectangulaire à coins arrondis, **fermée** vers l'arrière par une traverse (la nacelle y tourne sur 360°).
     Bande avant épaissie en **longeron** porteur (épaisseur totale 0,30 m) ; **cadre sombre en U** de 0,12 m de bordure
     autour de la fenêtre, épaisseur 0,30 m ; **paliers** (bourrelet + alésage) sur les deux flancs de la fenêtre au droit du
     pivot, là où entre le tourillon de la nacelle.
  6. *Dérives* : deux dérives verticales **inclinées d'environ 30° vers l'extérieur**, posées sur les bords du dos à
     l'arrière, bord d'attaque en flèche, sommet à y = +2,24.
  7. *Réacteurs* : deux nacelles **intégrées** à l'arrière (rayon 0,44, longueur 1,7), côte à côte (x = ±0,48),
     ne dépassant que de ~0,25 m du corps ; **tuyères creuses** sombres (pipe) et **disque émissif bleu** au fond.
     Entre elles et autour : **deux petites quilles ventrales** arrière inclinées d'environ 20° vers le bas et l'extérieur.
  8. *Armement et détails* : **deux canons** aux emplantures d'aile (boîtier + tuyau dark débordant vers l'avant, x = ±1,5),
     **antennes fines** (rayon 1,6 cm, 0,5 m) sur le dessus des ailes, **lignes de panneau** fines sur la coque (flancs,
     nez, dos, arrière), cadres fins de **trappes de train** dessinées à fleur du ventre.
  9. *Logements de train* : trois poches peu profondes dans le ventre (avant ; deux principales), **jamais de géométrie
     pleine dessous**.
- **Points d'attache exigés par le code** (repère jeu ; la correspondance avec sculta est (x, y, z)_sculta → (x, z, −y)) :

  | Usage | Valeur jeu | Source |
  |---|---|---|
  | Tuyères moteur (2) | position (±0,48 ; 0 ; −4,30), rayon 0,32 | `CONFIG.ship.engines.nozzles` |
  | Montage nacelles (2) | pivot (±3,4 ; −0,03 ; −0,08) | `CONFIG.ship.wingPods.mounts` |
  | Train avant | pivot (0 ; −0,55 ; +2,40) | `CONFIG.ship.gear.nose.mount` |
  | Trains principaux (2) | pivots (±1,3 ; −0,55 ; −0,90) | `CONFIG.ship.gear.mains[].mount` |
  | Missiles sous aile (2) | (±2,1 ; −0,95 ; +0,30), échelle 0,8 | `src/missilePylons.ts` |
  | Hauteur de posé | gearHeight 1,75 (= 0,55 + jambe 1,20) ; ventre 0,60 | `CONFIG.landing` |
  | Rayon de collision | 5 | `CONFIG.ship.radius` |

  Contraintes dérivées : le ventre doit être à **y = −0,60** autour des trois ancrages de train ; les fenêtres d'aile
  doivent être centrées sur le pivot de nacelle avec les cotes de la fiche `player_wing_pod` ; les flammes de tuyère
  sont dessinées par le code à (±0,48 ; 0 ; −4,30) : les disques émissifs du modèle doivent se trouver juste devant
  (z ≈ −4,30 jeu, soit y sculta = +4,30).
- **Fenêtre d'aile (cotes)** : pour chaque côté, ouverture de x = 2,85 à 3,95 (largeur 1,10 hors cadre), de y_sculta
  −1,04 (bord avant, coins arrondis r 0,15) à +1,24 (traverse arrière), centrée sur le pivot ; il reste ≥ 0,35 m
  de bande d'aile devant. Rien de la coque ne doit pénétrer le disque de rayon 1,12 m centré sur le pivot dans le plan YZ
  (la nacelle tourne dedans) ni la zone de flamme à 0° (axe Z, rayon 0,22 m) vers l'arrière.
  **Historique** (pour comprendre le contrat) : T-062 a créé une baie fermée ; T-063 l'a ouverte en encoche vers le bord de
  fuite pour supprimer une collision flamme/aile ; une passe ultérieure (DECISIONS) est revenue à une fenêtre **fermée** aux
  coins arrondis après le passage à une rotation libre à 360°. **Version à reproduire : fenêtre fermée.**
- **Critères d'acceptation visuels** : (a) vue T : silhouette en raie manta, aile à flèche cassée, deux fenêtres
  évidées avec cadre sombre, bandes claires en bout d'aile, dérives écartées ; (b) vue F : anhédral léger, dérives en V
  à 30°, ventre plat avec trappes ; (c) vue R : dos qui descend vers la queue, ventre plat, deux quilles, dérive haute ;
  (d) deux disques bleus lumineux à l'arrière ; (e) dimensions dans ±3 % des cotes ci-dessus ; (f) comparaison
  explicite aux six images Kite dans le rapport ; (g) aucune inscription, aucun décor de gueule de requin (modifications
  imposées par la licence : voir §4).

### 3.2 `player_gear_nose` — jambe avant du train

- **Rôle** : jambe avant du train tricycle, animée par `entities/landingGear.ts` (sortie 1,5 s ; rentrée par rotation
  autour d'un axe selon `CONFIG.ship.gear`). Modèle **séparé**, pivot en **haut de la jambe**.
- **Dimensions** : 0,22 × 1,20 × 0,45 m ; bbox y de −1,20 à 0,00 (rien au-dessus de +0,05) ; 1 262 triangles.
- **Silhouette** : jambe déployée pendant vers −Y jeu (donc −Z sculta). Fût cylindrique rayon 0,06 jusqu'à l'axe de
  roue (y = −1,0) ; **amortisseur** plus épais (rayon 0,09) du haut jusqu'à y = −0,45 ; **compas** : deux petites barres
  en V du côté arrière (−Z jeu) du fût ; **fourche** : deux plaques fines de part et d'autre de la roue (x = ±0,085)
  et un bloc de liaison sous l'amortisseur ; **une roue** : pneu (tube creux) rayon 0,20, largeur 0,14, centré à y = −1,0,
  **jante** plus claire en retrait (rayon 0,125), axe visible ; axe des roues **parallèle à X** (le vaisseau roule vers
  +Z) ; **petite trappe plate** 0,03 × 0,6 × 0,45 fixée sur le côté +X du fût, en haut (matériau hull sombre
  (0.33, 0.36, 0.40) m 0.55 r 0.45).
- **Matériaux** : strut, tire, rim, plus la trappe (voir §2.1).
- **Attache** : pivot à l'origine = (0 ; −0,55 ; 2,40) du vaisseau ; **bas des roues à y = −1,20 exactement**
  (= `CONFIG.ship.gear.legLength`), tolérance 0,02 m. Repliée : rotation de −90° autour de X (côté code).
- **Acceptation** : la sortie du build affiche « bas y = −1,20 » ; hauteur totale entre 1,2 et 1,3 ; preview : jambe
  qui pend en R et F, roue sombre à jante claire, compas visible.

### 3.3 `player_gear_main` — jambe principale (utilisée deux fois)

- **Rôle** : jambes principales gauche et droite (même modèle instancié deux fois ; l'asymétrie du repli est gérée par
  le code : axe Z, angle ∓90°).
- **Dimensions** : 0,48 × 1,25 × 0,60 m ; bbox y de −1,20 à +0,05 ; 2 260 triangles.
- **Silhouette** : même construction que la jambe avant, plus robuste : fût rayon 0,08 jusqu'à y = −0,95 ; amortisseur
  rayon 0,11 jusqu'à y = −0,50 ; compas en V à l'arrière ; **traverse** (yoke) 0,46 × 0,12 m à y = −0,80 ; plaques de
  fourche extérieures à x = ±0,23 ; **deux roues jumelées** rayon 0,25, largeur 0,16, centrées à y = −0,95, x = ±0,13, jantes
  rayon 0,155 ; **essieu visible** (rayon 0,03, longueur 0,48) ; **trappe** plus grande 0,03 × 0,8 × 0,6 sur le côté +X
  de l'amortisseur, en haut.
- **Attache** : pivots (±1,3 ; −0,55 ; −0,90) du vaisseau ; bas des roues à y = −1,20 (0,95 + 0,25).
- **Acceptation** : « bas y = −1,20 » ± 0,02 ; deux roues jumelées bien visibles de face ; hauteur 1,2–1,3.

### 3.4 `player_wing_pod` — nacelle basculante (propulseur de manœuvre)

- **Rôle** : propulseur monté à mi-aile dans la fenêtre découpée de la coque ; **un seul modèle symétrique en X**
  (aucun miroir) utilisé pour les deux ailes. Le code (`entities/wingPods.ts`) le fait **tourner librement à 360°**
  autour de l'axe X local ; la rotation sert à pousser vers l'arrière, le bas ou l'avant (freinage), le roulis
  utilisant une nacelle en haut et l'autre en bas. Flamme additive dessinée par le code.
- **Dimensions** : 1,12 × 0,63 × 1,97 m ; bbox x ±0,56 ; y de −0,32 à +0,32 ; z de −1,06 à +0,91 ; 4 206 triangles.
  Longueur de nacelle 2,0 m, rayon du corps 0,28.
- **Silhouette** : nacelle de révolution : **nez arrondi** (ogive courte) à z = +0,95, corps droit de rayon 0,28, **arrière
  qui converge** vers la tuyère à z = −1,05 ; **entrée d'air sombre** (empreinte cylindrique rayon 0,125) dans le nez, avec
  fond dark ; **trois stries annulaires** peu profondes (lignes de panneau) ; **tuyère creuse** dark (alésage rayon 0,22,
  rebord rayon 0,25) et **disque émissif bleu** thruster au fond ; **tourillon** : cylindre d'axe X, rayon 0,09, de
  x = −0,56 à +0,56, matériau dark ; **moyeux** hull (rayon 0,14, épaisseur 0,08) à x = ±0,50 ; **collier** dark
  (bague rayon 0,27–0,315, largeur 0,12) au droit de l'axe ; **deux ailettes stabilisatrices** en croix à 45° à l'arrière
  (plaques 0,74 × 0,28 × 0,03, dépassement ≈ 0,12 m).
- **Points d'attache** : **origine = centre de rotation** ; axe de pivot = X ; sortie de tuyère : centre du disque à
  **(0 ; 0 ; −1,05)**, rayon 0,22 (`CONFIG.ship.wingPods.nozzle`).
- **Contraintes géométriques dures** : tout point du modèle est à **≤ 1,08 m du pivot dans le plan YZ** (rim de tuyère
  1,079 ; ailettes 1,03) pour tourner librement dans la fenêtre d'aile (rayon libre 1,12) ; largeur hors tout 1,12 pour
  s'appuyer sur les deux paliers de la coque (x = 2,85 et 3,95 → ±0,55 autour de 3,4).
- **Acceptation** : taille ≈ 1,12 × 0,63 × 1,97 m (±3 %) ; preview : tourillon traversant visible des deux côtés, tuyère
  vers l'arrière, disque bleu ; **vérification géométrique** (distance maximale pivot → surface dans YZ) à joindre au rapport.

### 3.5 `hq_player` — quartier général du joueur

- **Rôle** : bâtiment principal de la base du joueur (sur Terra) : structure destructible (1 500 PV), rayon de
  collision 14, entrée vers +Z. Emplacement (est 0, nord 40).
- **Dimensions** : 22,40 × 19,57 (de −3 à 16,57) × 24,49 m (entrée et auvent compris) ; 3 980 triangles. Bloc central 22 × 22 × 9.
- **Silhouette** : **fondations** sombres 20 × 20 × 3 sous le sol ; **bloc central** 22 × 22 × 9 m à toit plat avec
  **parapet sombre** ; **bandes de fenêtres émissives** (deux rangées à 3,0 et 6,6 m de haut) sur les quatre façades, la
  façade avant scindée pour laisser l'entrée ; **entrée** face +Z : cadre sombre 5,6 × 4,6, porte, liserés bleus, **auvent**
  sur deux montants ; **tour de contrôle** au **coin avant droit** (6 × 6, haut 11,6 m) coiffée d'une **cabine vitrée**
  (glass), d'une toiture sombre avec liseré bleu, d'un mât (haut ~16,5 m) avec antenne et balise bleue ; **parabole
  fixe** sur la face avant de la tour ; **équipement de toit** : climatiseur, bouche, radôme sphérique clair, deuxième petite
  parabole, boîtes techniques, tuyauterie, local technique avec liseré ; **colonnes d'angle bleues** ; garde-corps
  (montants + rails) sur le pourtour du toit ; pilastres gris en saillie sur les façades.
- **Matériaux** : famille base « acier » (§2.2), radome clair, glass de cabine.
- **Acceptation** : bas à y = −3 ; hauteur du sommet de mât ≈ 16,5 m ; entrée lisible vers le spectateur en vue F ; tour
  en coin ; façade nocturne lumineuse (bandes émissives).

### 3.6 `pad` — pad d'atterrissage du joueur

- **Rôle** : plateforme d'atterrissage (rayon 25 m = `CONFIG.landing.padRadius`), réparation au contact ; structure
  600 PV. Emplacement (0, 0).
- **Dimensions** : 50,30 × 5,62 (y de −3 à +2,62 balises comprises) × 50,30 m ; 2 476 triangles.
- **Silhouette** : **disque** rayon 25, épaisseur 0,6 m, dessus à y = +0,3 ; **fondations** cylindriques sombres rayon
  24,4 de y = −3 à −0,3 ; **bande lumineuse bleue** sur le pourtour (anneau étroit) ; **marquages clairs** : anneau (r 21,2–22,0), un
  grand **H** central (deux barres de 5,5 m et une traverse), **4 chevrons** à 45° orientés vers le centre ; **8 balises**
  régulières à r = 23,8 (mât sombre 1,8 m + calotte sphérique émissive bleue).
- **Matériaux** : deck, dark, marking, blue_glow.
- **Acceptation** : cotes ±2 % ; bas y = −3 ; marquages nets en vue T ; 8 balises visibles ; modèle symétrique.

### 3.7 `hangar` — hangar du joueur

- **Rôle** : bâtiment de la base joueur (hangar ; 800 PV, rayon 12). Emplacement (−45, 30). Façade et porte vers +Z.
- **Dimensions** : 20,48 × 13,24 (de −3 à +10,24) × 16,27 m ; 3 766 triangles.
- **Silhouette** : **demi-cylindre** d'axe Z (arche de rayon 10 m dans le plan XY, profondeur 16 m, hauteur 10 m) posé
  sur le sol, lissé ; **fondations** 18 × 14 × 3 ; **socle sombre** en saillie en pied de coque ; **trois nervures**
  d'arche sombres saillantes (arcs de demi-cercle, tube 0,16) aux profondeurs −4,5 ; 0 ; +4,5 ; **grande porte en façade** :
  cadre sombre (montants 0,7 et linteau, ouverture 12 × 7,2), panneau de porte 10,6 × 6,5, **quatre bandes verticales
  bleues** et une horizontale ; **petites fenêtres émissives** (3 par flanc, 2 en façade) ; **liseré lumineux** sur la ligne de faîte.
- **Acceptation** : arche propre sans facettes visibles ; porte nettement lisible de face ; liseré de faîte bleu ; bas y = −3.

### 3.8 `hq_enemy` — quartier général ennemi (Kharon)

- **Rôle** : cible finale du joueur (3 000 PV, rayon 16), entrée vers +Z, éclairage nocturne hostile.
- **Dimensions** : 29,00 × 24,05 (de −3 à +21,05) × 29,65 m ; 5 730 triangles.
- **Silhouette** : **bastion** : socle massif 28,6 × 28,6 × 3 sous le sol avec liseré rouille ; **frustum octogonal** de
  28 m à la base à 17 m au sommet (z = 8), **meurtrières** (fentes de 3 × 1,7 m sur les 4 faces principales, fond rouge
  émissif visible) ; **4 collarbes** horizontaux (deux rouille, deux rouge émissif) ; plaques rouille inclinées
  parallèles aux pans ; **bouches d'aération** rouille sur les 4 côtés du socle ; **4 contreforts d'angle** à 45° débordant
  (sommet rouge émissif, capiteau, lumignon sphérique rouge) ; **portail** en façade : corps rouille 7 × 5 × 6,5 avec
  porte encochée, linteau, deux bandes et une bande de linteau rouges ; **conduites** sur les flancs de façade ;
  sur le toit, **4 mini-tourelles octogonales** d'angle avec anneau rouge, greebles rouille, conduits ;
  **tour centrale élancée** octogonale (de z = 6 à 17,5) avec anneau rouge ; **couronne** : plateforme circulaire
  rouille, **8 antennes radiales** à bout rouge sphérique et **mât central** à pointe rouge (sommet à y ≈ 21).
- **Matériaux** : famille Kharon (§2.3).
- **Acceptation** : cotes ±10 % ; bas y = −3 ; silhouette en pyramide tronquée + tour + couronne d'antennes ; rouge
  émissif franc aux meurtrières, collarbes, contreforts et antennes.

### 3.9 `turret_base` — socle de tourelle (joueur)

- **Rôle** : partie fixe d'une tourelle anti-vaisseaux (jusqu'à 6 emplacements autour de la base, 200 PV, rayon 4).
  Le code place la **tête 4,0 m au-dessus du pied** (`HEAD_HEIGHT = 4` dans `src/turrets.ts`).
- **Dimensions** : 4,10 × **4,00** × 4,10 m (hauteur **exacte**, sommet de la couronne à y = 4,00) ; 5 242 triangles.
- **Silhouette** : plinthe disque 4 m, 0,3 d'épaisseur, jupe sombre ; **6 boulons d'ancrage** ; **4 goussets radiaux**
  (renforts au sol) aux azimuts 45/135/225/315° entre plinthe et fût ; **conduits** sombres verticaux entre les goussets ;
  **fût conique blindé** de rayon 1,6 à 1,2 sur 2,75 m ; **deux ceintures d'armure** sombres dont l'une avec **liseré bleu** ;
  **quatre panneaux d'armure** en saillie sur le fût ; **lanterne de statut bleue** en saillie face avant (+Z), avec bras et
  capot ; **couronne de rotation** de y = 3,05 à 4,00 : col sombre avec liseré, anneau sombre à **12 dents** (denture),
  disque supérieur gris clair avec liseré bleu.
- **Matériaux** : famille « clair » (§2.2).
- **Acceptation** : sommet exactement à y = 4,00 (±0,02) ; diamètre ~4 m ; pied à y = 0 ; lanterne bleue côté +Z.

### 3.10 `turret_head` — tête de tourelle (joueur)

- **Rôle** : partie mobile de la tourelle, en **fichier séparé** : le code la fait pivoter en lacet (autour de Y) et en
  tangage, orientée vers la cible. Elle est posée sur le socle à 4,0 m.
- **Dimensions** : 2,66 × 2,40 × 5,35 m ; bbox z de −1,85 à **+3,50** (bouches des canons) ; y de 0 à 2,40 ; 1 574 triangles.
- **Silhouette** : **anneau de lacet** sombre (rayon 1,05, hauteur 0,25, liseré bleu) à la base ; **corps principal**
  boîte 2,2 × 2,0 × 1,2 avec toit, **mantelet** avant 1,7 × 0,55 × 1,05 et **glacis incliné** à 30° avec liseré bleu ;
  **deux canons flak parallèles** (x = ±0,55, axe à y = 0,85), bouche sombre élargie à z = +3,5 (rayon 0,15), tube de
  rayon 0,085 ; **culasses** (brevets) sur le mantelet et **récupérateurs** (tubes fins au-dessus des canons) ;
  **viseur** sur le toit (mât, boîtier, lentille bleue émissive) du côté +X ; **antenne filaire** arrière ; **boucliers
  latéraux** : plaques inclinées de 8° avec liseré bleu ; réserve de munitions, trappe ronde, deux évents à l'arrière, boulons
  de toit.
- **Points d'attache** : **origine = centre de rotation** (axe de lacet vertical passant par l'origine) ; axe des canons
  vers +Z ; **bouches à z = +3,5** (point de départ des tirs).
- **Matériaux** : famille « clair ».
- **Acceptation** : deux canons bien parallèles, plus longs que tout le reste (vue R), bouches à +3,5 ; anneau de base plat
  et centré à l'origine ; rien sous y = 0.

### 3.11 `turret_base_enemy` — socle de tourelle ennemie

- **Rôle** : même contrat que `turret_base`, version Kharon. Hauteur **exacte 4,00**, diamètre 4,00 ; 2 040 triangles.
- **Silhouette** : **plinthe octogonale** (demi-côté 1,98) avec liseré rouille ; **8 boulons rouille** ; **fût en frustum
  octogonal** (demi-côté 1,62 → 1,25, de y = 0,3 à 3,05) ; **4 plaques rouille** saillantes (aux azimuts 0/90/180/270°)
  surmontées d'un **auvent** rouille ; **4 contreforts anguleux** à 45° avec embout rouge ; **lanterne rouge** face
  avant ; **8 évents rouges émissifs** à y = 0,75 ; **couronne anguleuse** (col, anneau rouille, **8 dents**, disque supérieur
  octogonal) avec liseré rouge.
- **Matériaux** : famille Kharon. **Acceptation** : octogonal et anguleux (aucun cylindre lisse) ; sommet y = 4,00.

### 3.12 `turret_head_enemy` — tête de tourelle ennemie

- **Rôle** : même contrat que `turret_head`, version Kharon. Pivot à l'origine ; canons vers +Z, **bouches à z = +3,5**.
- **Dimensions** : 2,61 × 2,40 × 5,37 m (z de −1,87 à +3,50) ; 1 628 triangles.
- **Silhouette** : anneau octogonal rouille ; **corps à contour polygonal** de huit côtés (extrudé de y = 0,25 à 1,45) et **toit
  à pans coupés** ; **bec avant** incliné de 25° rouille avec **fente rouge émissive** (œil de visée) ; **deux canons**
  « anguleux » : bouche carrée rouille + collier octogonal + tube de rayon 0,08, culasses octogonales, récupérateurs
  rouille ; **boucliers latéraux** inclinés de 10° à bord rouille ; **lampes rouges** sur les flancs ; plaques
  rouille et réservoir sur l'arrière ; **tambours de munitions** latéraux ; **évents rouges** à l'arrière ; barre rouge
  de statut sur le toit ; échappements ; boulons.
- **Acceptation** : même gabarit que la tête joueur (3 × 2 × 5), mais anguleux, sombre, avec rouge émissif au bec.

### 3.13 `deposit_iron` — gisement de fer

- **Rôle** : gisement de minerai de fer sur Mineria (rendu par `entities/deposit.ts` : modèle cloné, orienté +Y = normale
  du terrain, rotation aléatoire stable autour de Y, **échelle 0,5 + 0,5 × quantité/quantité max**). Doit se repérer de
  loin (vol à ~300 m).
- **Dimensions** : 8,10 × 4,97 × 6,84 m (de y = −1 à +3,97) ; 1 950 triangles. **Origine au sol, enfoncé de 1 m** (bas à y = −1).
- **Silhouette** : amas de **roches métalliques rouille anguleuses** : une masse centrale en dalle biseautée (3,8 × 3,0 × 3,4),
  six dalles plus petites inclinées autour, sept galets aplatis à facettes (icosphères lissées en facettes) qui comblent les
  vides ; **veines sombres** : sept barres épaisses peu saillantes, plantées dans les roches.
- **Matériaux** : ironRock (0.45, 0.28, 0.18) m 0.85 r 0.55 ; veins (0.16, 0.10, 0.07) m 0.6 r 0.7.
- **Acceptation** : lisible de loin (contraste veines/roche), masse compacte, pas de bord de plan visible.

### 3.14 `deposit_crystal` — gisement de cristal

- **Rôle** : même contrat que le fer. **Dimensions** : 6,86 × 5,75 × 5,96 m (de y = −1 à +4,75) ; 1 692 triangles.
- **Silhouette** : **14 cristaux hexagonaux** (prisme à six pans + pointe conique), un grand central (rayon 0,55, hauteur 3 +
  pointe 1), une couronne moyenne inclinée de 13–24° vers l'extérieur, cinq éclats petits en bordure, plantés dans un
  **socle rocheux sombre** aplati (six galets étalés à facettes).
- **Matériaux** : crystal (0.35, 0.85, 1.0) rug. 0.12 **alpha 0,78** (translucide) émissif (0.2, 0.6, 0.9) ; rock
  (0.16, 0.17, 0.22) r 0.9.
- **Acceptation** : cristaux translucides cyan lumineux, silhouette « bouquet » ; socle sombre qui ne dépasse pas.

### 3.15 `deposit_plasma` — gisement de plasma (rare)

- **Rôle** : même contrat ; l'**émissif du matériau plasmaCore pulse** au rendu (le code clone le matériau pour ce
  gisement et module l'intensité ~ 1,5 + sin(3t)) : le modèle doit donc garder les cœurs dans un matériau **distinct** nommé « plasmaCore ».
- **Dimensions** : 7,51 × 4,97 × 6,19 m (de y = −1 à +3,97) ; 1 908 triangles.
- **Silhouette** : formation de roches **sombres** : bloc central angularisé, trois dalles autour, six galets ; **quatre
  éclats pointus** très inclinés qui émergent ; **cinq cœurs sphériques émissifs magenta** (rayons 0,28–0,45) **suspendus aux
  interstices extérieurs, bien saillants** pour être visibles depuis l'extérieur.
- **Matériaux** : plasmaRock (0.12, 0.10, 0.14) m 0.35 r 0.65 ; **plasmaCore** (0.25, 0.04, 0.20) r 0.3 émissif (1.0, 0.15, 0.8).
- **Acceptation** : cœurs magenta bien visibles de tous côtés ; roche très sombre pour le contraste.

### 3.16 `loot_container` — conteneur de butin

- **Rôle** : butin lâché par les ennemis détruits (crédits, cristal, plasma) ; ramassé par aspiration (portée
  `lootPickupRange` 10 m). **Pivot au centre** de la caisse.
- **Dimensions** : 1,80 × 1,10 × 1,04 m en tout (corps 1,6 × 1,0 × 1,0 + poignées) ; 888 triangles. Longueur le long de X.
- **Silhouette** : caisse gris acier (shell) ; **renforts sombres** sur les 12 arêtes (4 montants, 8 barres, section 0,12) ;
  **deux ceintures émissives jaune-orange** (balise lumineuse) à ±0,17 m ; **poignée** (deux supports + barre) sur chacune
  des faces courtes (x = ±0,8) ; **gyrophare** émissif au centre du toit.
- **Matériaux** : shell (0.30, 0.32, 0.36) m 0.6 r 0.55 ; renfort (0.13, 0.14, 0.16) m 0.8 ; bande (0.90, 0.55, 0.10) émissif
  (1.8, 1.1, 0.2) ; poignee (0.50, 0.52, 0.55) m 0.9 ; gyro (0.95, 0.60, 0.12) émissif (1.8, 1.1, 0.2).
- **Acceptation** : repérable de loin grâce aux bandes oranges ; proportions 1,6 × 1,0 × 1,0.

### 3.17 `enemy_fighter` — chasseur ennemi

- **Rôle** : ennemi de base (40 PV, rayon de collision 3 m, escorte des récolteurs et des convois, raids). Nez +Z. Doit
  se distinguer du vaisseau joueur.
- **Dimensions** : 6,62 × 1,92 × 7,03 m (viser 7 × 2 × 7) ; y de −0,58 à +1,35 ; z de −3,52 à +3,50 ; 3 456 triangles.
- **Silhouette** : fuselage en **section chinée anguleuse** (six points) en loft de 21 sections, **nez très pointu** (largeur
  0,12 m à la pointe), corps maximal ~3 m de large à mi-longueur ; **verrière dais rouge émissif** noyée dans le dos ;
  **ailes en flèche** avec **saumons en griffe** (levée verticale penchée de 14° vers l'extérieur) et anhédral de 8°,
  liseré rouge émissif près du saumon, plaque rouille ; **deux canons** à l'emplanture avec boîtier, tuyau sombre long
  et bouche rouille débordant vers l'avant (x = ±1,2) ; **deux canards** (petites lames avant, léger dièdre) ;
  **un seul réacteur** central (nacelle + tuyère creuse + disque rouge émissif) ; **dérive dorsale** inclinée de 14° avec liseré
  rouge ; **deux quilles ventrales** arrière ; **prises d'air** latérales sombres ; évents, plaques de rouille (dos, flancs,
  nez), rainures de panneau.
- **Matériaux** : famille Kharon. **Acceptation** : vue T en flèche agressive avec griffes ; un seul feu de tuyère
  rouge à l'arrière ; contraste net avec le joueur.

### 3.18 `enemy_harvester` — récolteur ennemi

- **Rôle** : utilitaire de minage ennemi (120 PV, rayon 6 m, soute 20). Nez +Z. **Sert aussi, agrandi ×1,8, de cargo de
  convoi provisoire** (voir §5). Pivot au centre, pieds fixes (le modèle est posé à y_bas = −3).
- **Dimensions** : 12,00 × 6,00 × 13,90 m ; y de −3 à +3 ; z de −6,9 à +7,0 ; 5 978 triangles.
- **Silhouette** : **corps cargo trapu** biseauté (6,2 × 4,0 × 10 m) ; **nez sensoriel** plus petit en bloc avec **visière
  rouge émissive** et cadre rouille, capteurs latéraux ; **foreuse ventrale** : maître-cylindre rayon 1,05 + **foret à anneaux** (profil
  en révolution, pointe vers l'avant à z = +7,0, anneaux de coupe sombres) ; **deux conteneurs latéraux** rouille
  (2,4 × 5,6 × 2,5, x ±4,7) avec nervures sombres, balise rouge, bande rouge, **montants** de liaison ;
  **4 pieds d'atterrissage fixes** (cuisse biseautée, piston, sabot cylindrique rayon 0,8 dont le bas est à y = −3) ;
  **2 réacteurs** arrière (x = ±1,75) avec tuyères creuses et disques rouges ; sur le dos : **4 trappes de soute**, plaques,
  **deux conduits** rouille, **mât** de balise (haut y = +3) avec balise rouge, **deux réservoirs** à l'arrière ; liserés
  émissifs rouges sur les flancs.
- **Matériaux** : famille Kharon. **Acceptation** : massif, « camion » volant, foret saillant visible de face, pieds à y = −3.

### 3.19 `missile` — missile air-sol du joueur

- **Rôle** : (a) missile de la batterie de base ; (b) missiles du joueur (visibles par paire sous les ailes via
  `missilePylons.ts` à l'échelle 0,8, un pylône se vide au tir puis se recharge) ; (c) projectile orienté par le code.
- **Dimensions** : 0,52 × 0,46 × **2,50 m** (longueur exacte : nez z = +1,25, bout de tuyère z = −1,25) ; pivot au centre ;
  722 triangles (≤ 800).
- **Silhouette** : **ogive** de nez effilée ; corps cylindrique de rayon 0,095 ; **anneau bleu émissif** en ceinture
  avant (y sculta −0,55) ; **groupe moteur** : collerette, tuyère sombre, **disque orange émissif**, bec sombre évidé ;
  **quatre ailerons en croix** à l'arrière (0,035 × 0,42 × 0,30) ; **quatre alettes de guidage** en X près du nez.
- **Matériaux** : § 2.4. **Acceptation** : 2,5 m ±0,05 ; nez vers +Z ; tuyère orange à l'arrière ; croix d'ailerons nette en vue F.

### 3.20 `missile_battery` — batterie de missiles

- **Rôle** : défense achetable de la base (niveaux 1–2, 300 PV, rayon 5, portée 1 500 m) ; emplacement (70, 45). Tire des
  missiles du modèle `missile` (pool de 8 clones) ; le code oriente les missiles, pas la batterie.
- **Dimensions** : 6,00 × 3,42 × 4,93 m ; pied à y = 0 ; 4 310 triangles. Orientation : avant vers +Z.
- **Silhouette** : **plateforme blindée** 6 × 4 (socle sombre 0,3, dalle claire 5,5 × 3,5), quatre **piliers d'angle** sombres,
  **pare-éclats** sur trois côtés (arrière et flancs, pas la face avant) avec liseré bleu arrière ; **massif d'emplanture**
  + essieu ; **banc de 6 tubes** (grille 3 × 2, rayon 0,30, longueur 3,4) **inclinés à 45° vers l'avant et le haut**, bouches
  noires, berceau sombre dessous ; **radar de conduite de tir** sur un mât au coin arrière gauche : mât, dôme
  sphérique aplati, panneau radar incliné de 20° avec liseré bleu.
- **Acceptation** : 6 tubes lisibles de profil avec bouches noires ; inclinaison nette 45° ; radar visible.

### 3.21 `shield_generator` — générateur de bouclier

- **Rôle** : bâtiment de défense (niveaux 1–3, 300 PV, rayon 4) qui alimente le dôme de bouclier de rayon 120 m (le dôme
  est dessiné par le code, pas par ce modèle) ; emplacement (−25, 55).
- **Dimensions** : 5,82 × 8,04 × 5,04 m ; 4 176 triangles.
- **Silhouette** : **socle hexagonal** à deux marches (rayons 2,89 puis 2,43) avec liseré bleu et six **contrevents** radiaux ;
  **colonne octogonale** légèrement conique (rayon 1,05 → 0,85) avec quatre **goussets** verticaux ; **trois anneaux émissifs bleus**
  (rayon 1,18, hauteur 0,16) aux hauteurs 1,6 ; 3,1 ; 4,6 avec **colliers** sombres dessous ; **chapiteau** conique sombre,
  **couronne** avec liseré ; **sphère émettrice** bleue émissive (rayon 0,72, centre y ≈ 7,2) sur un petit support avec bague
  d'orbite, entourée de **deux arceaux méridiens** sombres. Sommet y ≈ 8,0.
- **Acceptation** : colonne lumineuse reconnaissable de loin ; sphère bleue en haut ; hauteur ≈ 8 m.

### 3.22 `radar_base` — tour radar (socle)

- **Rôle** : tour du radar de base (niveaux 1–2, 250 PV, rayon 4) ; emplacement (30, 75). La **parabole est un modèle séparé**
  monté au sommet.
- **Dimensions** : 4,50 × **10,00** × 4,50 m ; la plateforme du sommet a son **dessus à y = 10,00 exactement** ; 5 678 triangles.
- **Silhouette** : **tour treillis** : quatre montants d'angle en tubes légèrement convergents (demi-largeur 1,8 au sol → 1,1
  au sommet) sur plinthes sombres avec boulons ; **trois paliers horizontaux** (y = 2,7 ; 5,15 ; 7,6) ; **contreventements en
  croix** entre paliers ; **plateforme** 3,2 × 3,2 × 0,25 à y = 9,75–10,00 avec dessous sombre et **liserés bleus** ; bandeau bleu
  à mi-hauteur ; **jambes de force** sous les angles de la plateforme ; gaine technique et deux boîtiers de jonction
  (un avec voyant bleu).
- **Attache** : le code ajoute le modèle `radar_dish` à la position **(0 ; 10 ; 0)** du socle ; rien ne doit dépasser y = 10,00.
- **Acceptation** : dessus de plateforme à 10,00 ± 0,02 ; plate, dégagée, centrée.

### 3.23 `radar_dish` — parabole radar (pièce tournante)

- **Rôle** : parabole tournante du radar, **fichier séparé** : le code la fait tourner autour de Y à 1,2 rad/s tant que le
  radar vit. Pivot sur l'axe vertical, base à y = 0.
- **Dimensions** : 6,06 × 5,90 × 2,96 m (x ±3,03, y de 0 à 5,90, z de −0,73 à +2,23) ; 4 020 triangles. Parabole d'environ
  **6 m de diamètre**, ouverture vers **+Z** et **relevée de 20°** (inclinée vers le ciel).
- **Silhouette** : **socle fixe** disque sombre (rayon 0,72) avec liseré bleu et six boulons ; **colonne tournante** claire
  (rayon 0,3, haut 1,0) avec liseré ; **traverse** et **fourche** à deux bras inclinés (−9°) portant l'axe horizontal
  (cylindre d'axe X) au moyeu dorsal de la parabole à (0 ; 2,61 ; 0,22) ; **parabole** : coque de révolution **concave** (profil
  polaire à −1, bord à 0 pour r = 3, dos à −1,12), **jante torique sombre** de rayon 2,98, **moyeu dorsal** et **rayons en tubes**
  suivant la courbure du dos, **cornet** d'alimentation conique au foyer avec pointe bleue émissive et **quatre haubans**
  fins reliant le bord au cornet.
- **Contrainte** : le bord bas de la parabole reste au-dessus du sol (y > 0) à tous les angles de rotation ; les bras de
  fourche restent **derrière** la face avant concave.
- **Acceptation** : parabole nettement concave regardant vers +Z en vue F, relevée en R ; pivot centré à l'origine (le modèle
  tourne sur place sans balayage latéral).

### 3.24 `refinery` — raffinerie

- **Rôle** : bâtiment économique (niveaux 1–2, 400 PV, rayon 9, bonus de revente +15/+30 %) ; emplacement (−70, −10).
- **Dimensions** : 16,12 × 12,00 × 10,12 m ; pied à y = 0 ; 5 638 triangles.
- **Silhouette** : **dalle** sombre 16 × 10 × 0,25 avec rebords ; **bâtiment de contrôle** (5,5 × 4,5 × 5) à l'arrière gauche,
  toit sombre, **liserés** bleus, **bandeau de fenêtres** bleues, portes, évent ; **cuve A** (rayon 2,2, hauteur 6,5, toit
  conique, socle sombre, deux bandes, liseré, **échelle** à barreaux sur la face avant) ; **cuve B** plus petite (rayon 1,7, hauteur 5,5) ;
  **cheminée** (rayon 0,55, sommet à y = 12,0) avec couronne sombre, liseré et quatre haubans ; **tuyauteries** inter-cuves avec
  brides et deux pompes (voyant bleu).
- **Acceptation** : deux cuves + cheminée haute lisibles en R ; hauteur max = cheminée 12,0 ; empreinte 16 × 10.

### 3.25 `repair_drone` — drone de réparation

- **Rôle** : drone volant autonome (1 à 2 par base ; `entities/repairDrone.ts`) qui orbite autour de sa baie
  (emplacement (−55, −45)) et rejoint les cibles à réparer. **Pivot au centre.**
- **Dimensions** : 1,26 × 0,44 × 1,67 m (x ±0,63, y de −0,26 à +0,18, z de −0,63 à +1,04) ; 1 368 triangles (≤ 1 500).
  Envergure rotors ~1,26–1,58.
- **Silhouette** : **fuselage** central 0,44 × 0,24 × 0,52 avec toit sombre et liserés bleus (face et flancs), **capteur**
  sphérique sous le ventre avec voyant ; **quatre bras en X** à 45° (boîtier gris, nacelle moteur sombre, **anneau de rotor**
  torique, pales plates) ; **bras de réparation** orienté **vers l'avant (+Z)** : support, bras 1, articulation, bras 2 incliné
  de −15°, tête, **faisceau conique bleu** émissif au bout.
- **Acceptation** : lisible comme quadricoptère, bras de réparation net vers +Z ; poids de la preview ≤ 1 500 tris.

### 3.26 `crate` — caisse décorative (modèle de test de chaîne)

- **Rôle** : modèle de validation du pipeline (smoke test J0) ; **pas dans la liste `MODELS`**, non chargé par le jeu. À conserver
  pour tester la chaîne `.sculta → .glb → preview`.
- **Dimensions** : 2,04 × 2,02 × 2,04 m ; 292 triangles ; pied à y = 0.
- **Silhouette** : cube de bois (2 m) avec **12 barres d'acier** en renfort sur les arêtes, débordant de 2 cm pour éviter le
  z-fighting. Matériaux wood (0.55, 0.38, 0.20) r 0.85 ; steel (0.35, 0.36, 0.38) m 0.8 r 0.4.
- **Acceptation** : cube parfait posé sur y = 0, barres d'acier visibles sur les 12 arêtes.

---

## 4. Obligations de licence (CC BY 4.0 et GPL-3.0)

- **S-32 Kite** de **madashstudio** (https://madashstudio.itch.io/kite-starfighter), licence **Creative Commons
  Attribution 4.0** : le vaisseau du joueur est une **œuvre dérivée** remodélisée avec sculta d'après les images de
  référence du Kite. Modifications déclarées : géométrie refaite entièrement, **sans inscriptions ni décor de gueule de
  requin**, couleurs du jeu.
- **Crédit obligatoire, visible en jeu** : le texte exact « Vaisseau d'après le S-32 Kite de madashstudio (CC BY 4.0) »
  est affiché **en permanence en bas de l'écran** (élément fixe de la page d'accueil du jeu) **et** dans le **menu pause**
  (`src/ui/pause.ts`). Les deux emplacements sont conservés dans toute reconstruction ; supprimer l'un des deux est une
  régression de licence.
- `assets/reference/kite/CREDITS.md` consigne la source, la licence, les modifications et la liste des images ; il est
  conservé dans le dépôt. Les images de référence ne sont **pas** servies par le jeu (elles restent hors de `public/`).
- **sculta-3d** est sous **GPL-3.0** : devDependency exclusivement, jamais importé depuis `src/` (§1.2). Les `.glb`
  générés sont des données et ne portent pas la licence du compilateur.
- Tout nouveau modèle dérivé d'une œuvre tierce (images fournies par le joueur incluses) doit : (1) être déclaré dans
  `DECISIONS.md` avec sa licence, (2) avoir un fichier de crédits à côté de ses références, (3) afficher son crédit à côté
  de celui du Kite si la licence l'exige. Les images **générées** fournies par le joueur pour les nouveaux ennemis ne
  nécessitent pas de crédit, mais leur provenance est consignée.

---

## 5. Modèles prévus mais pas encore faits

Ces modèles **n'existent pas** dans `assets/sculta/` ; ils sont à créer. Pour chacun : ajouter son nom à la liste `MODELS`,
et brancher le code seulement après validation de la preview.

1. **Cargo de convoi dédié (`convoy_cargo`)**. Aujourd'hui, `src/convoys.ts` affiche `enemy_harvester` agrandi par
   `CONFIG.enemy.convoy.modelScale` = 1,8 (« modèle provisoire »). Le convoi de plasma (2 cargos + 2 escortes, 360 PV, rayon 9,
   120 m/s dans l'espace, 60 m/s dans l'air, départ de Mineria vers Kharon) mérite son propre modèle.
   Exigences : famille Kharon ; **~21,6 × 10,8 × 25 m** (= récolteur × 1,8, pour garder le rayon de collision 9 et les
   marqueurs) ; nez +Z, pivot au centre ; silhouette de **cargo lourd** distincte du récolteur : longue soute modulaire,
   conteneurs de plasma visibles (cœurs magenta émissifs par fenêtres de soute, repris du gisement de plasma), blindage
   frontal, **2 à 4 réacteurs** arrière rouges, pas de foreuse ; **pas de pieds** (il ne se pose pas, il croise dans l'espace) ;
   rayon de collision ≤ 9. Référence visuelle : à fournir par le joueur ; à défaut, partir du récolteur et s'en éloigner.
   Dépend de : rien côté code (substitution du nom + suppression du facteur d'échelle).
2. **Nouveaux types d'ennemis** : le **joueur fournira ses propres images de base, générées** (images de référence du
   même genre que les vues Kite). Procédure : déposer les images dans `assets/reference/<nom>/` avec un fichier de
   crédits ; suivre la boucle §1.5 ; respecter la famille Kharon (§2.3) ; fournir cotes cibles et rayon de collision
   dans un nouveau champ de `CONFIG.enemy`. Les types précis (chasseur lourd, intercepteur, bombardier, drone) sont
   **non arrêtés** : ne rien inventer avant les images. Chaque type exige un modèle + une preview validée avant tout code d'IA.
3. **Modules visibles du vaisseau par niveau d'amélioration** (prévus dans `claude.md` §4.3 et au jalon J5 : nacelles de
   moteur supplémentaires, canons, soutes) : **non réalisés** ; les niveaux d'amélioration n'ont aujourd'hui pas
   de rendu sur le vaisseau. À traiter comme extension des pièces **optionnelles** : un modèle `ship_module_<nom>` par
   module, attachable au vaisseau à des points d'attache à définir dans `CONFIG.ship`. Cotes et emplacements à arrêter
   avant de modéliser ; ne pas modifier la coque `player_ship` pour les héberger.
4. **Reprises mineures connues** : verrière du vaisseau « trop haute et étroite » (PROGRESS.md) ; flammes et nacelles : le code
   dessine les flammes, les modèles ne portent que les disques émissifs.

---

## 6. Découpage en tickets

Convention : un ticket = un ou plusieurs fichiers autorisés (`.sculta`, `.glb`, preview PNG), tests visuels par preview,
rapport de l'agent (15 lignes). Les identifiants ci-dessous sont **propres à cette reconstruction** (préfixe S5).
Effort : S (petit, < 1 h IA), M, L. « Dép. » = dépendances.

### 6.1 Tickets

| ID | Contenu | Fichiers | Dép. | Effort |
|---|---|---|---|---|
| S5-T00 | **Pipeline** : devDependency `sculta-3d` épinglée, `tools/build-assets.ts`, `docs/sculta-spec.md` (via la commande de spec), vérif du repère par export, scripts `assets`/`check` | `tools/build-assets.ts`, `docs/sculta-spec.md`, `tools/worker_system.md` (section Assets) | aucune | M (Claude seul) |
| S5-T01 | Caisse de test + smoke test chaîne (`crate`) | `crate.sculta` | T00 | S |
| S5-T02 | Coque joueur, 1re passe (volume + dimensions) | `player_ship.sculta` | T00 | M |
| S5-T03 | Coque joueur fidèle à Kite : boucle références Kite, 2e passe, rainures, canons, dérives, quilles | `player_ship.sculta` | T02, images Kite | L |
| S5-T04 | Train : jambe avant + jambe principale | `player_gear_nose.sculta`, `player_gear_main.sculta` | T03 (ancrages) | M |
| S5-T05 | Nacelle basculante (cotes dures : rayon 1,08, tuyère à −1,05) | `player_wing_pod.sculta` | T03 | M |
| S5-T06 | Fenêtres d'aile + cadres + paliers dans la coque, accordés à la nacelle | `player_ship.sculta` | T05 | L |
| S5-T07 | Base joueur : QG, pad, hangar | `hq_player`, `pad`, `hangar` | T00 | M |
| S5-T08 | QG ennemi | `hq_enemy.sculta` | T00 | M |
| S5-T09 | Gisements (fer, cristal, plasma ; plasmaCore séparé) | `deposit_*.sculta` | T00 | M |
| S5-T10 | Conteneur de butin | `loot_container.sculta` | T00 | S |
| S5-T11 | Chasseur et récolteur ennemis | `enemy_fighter`, `enemy_harvester` | T00 | L |
| S5-T12 | Tourelles joueur : socle + tête | `turret_base`, `turret_head` | T00 | M |
| S5-T13 | Tourelles ennemies : socle + tête | `turret_base_enemy`, `turret_head_enemy` | T12 (gabarit) | M |
| S5-T14 | Missile + batterie de missiles + générateur de bouclier | `missile`, `missile_battery`, `shield_generator` | T00 | M |
| S5-T15 | Radar (socle + parabole), raffinerie, drone de réparation | `radar_base`, `radar_dish`, `refinery`, `repair_drone` | T00 | L |
| S5-T16 | Crédit Kite : texte en bas de page et dans la pause | `index.html`, `src/ui/pause.ts` (hors scope sculta) | aucune | S |
| S5-T17 | Cargo de convoi dédié | `convoy_cargo.sculta`, `src/models.ts`, `src/convoys.ts` | T11 (famille), images joueur | L |
| S5-T18 | Nouveaux types d'ennemis (un ticket par type) | `enemy_<type>.sculta`, `CONFIG.enemy` | images du joueur | L chacun |
| S5-T19 | Modules visibles du vaisseau par niveau | `ship_module_*.sculta`, `CONFIG.ship` | T03, décision de cotes | L |

### 6.2 Dépendances entre assets et code

- **Nacelles** : le code (`entities/wingPods.ts`, `CONFIG.ship.wingPods`) dépend des **cotes exactes** du modèle
  (origine = pivot, tuyère à (0 ; 0 ; −1,05) rayon 0,22) et de la coque (fenêtre centrée sur (±3,4 ; −0,03 ; −0,08)).
  Ordre imposé : **T05 (nacelle) avant T06 (fenêtre de coque)**, puis seulement le code de rotation et de flamme.
  Toute modification de rayon de giration impose de retoucher la fenêtre et inversement.
- **Train** (`entities/landingGear.ts`, `CONFIG.ship.gear`) : dépend des **ancrages de la coque** (T03) et de la
  hauteur de jambe 1,20 m (T04) ; `CONFIG.landing.gearHeight` = 0,55 + 1,20 ; changer l'une des deux impose de changer l'autre.
- **Moteurs** (`entities/engineFx.ts`, `CONFIG.ship.engines`) : dépendent de la position des tuyères de la coque (±0,48 ; 0 ; −4,30).
- **Missiles sous aile** (`missilePylons.ts`) : points (±2,1 ; −0,95 ; +0,30) à vérifier sur la coque (sous l'aile, entre le
  fuselage et la fenêtre) ; dépend de `missile` (T14) et de la coque (T03).
- **Tourelles** (`turrets.ts`) : dépendent du gabarit : socle **4,00 m exact**, tête à bouches z = +3,5, pivot à l'origine.
  T12 avant T13 ; le code d'entité tourelle attend les deux.
- **Radar** (`baseBuildings.ts`) : dépend de la plateforme à y = 10,00 de `radar_base` et du pivot de `radar_dish` à l'axe Y.
- **Gisements** (`entities/deposit.ts`) : dépendent du matériau « plasmaCore » séparé (pulsation) et du bas à y = −1.
- **Bâtiments** (`entities/base.ts`) : rayons de collision 14 (QG), 12 (hangar), 25 (pad), 16 (QG ennemi) : les emprises
  des modèles doivent rester cohérentes avec ces valeurs ; **fondations à −3 m** nécessaires au placement sur terrain aplani.
- **Convoi** : `convoys.ts` substitue au récolteur agrandi un nouveau modèle (T17) : changement de nom + retrait du
  facteur d'échelle dans `CONFIG.enemy.convoy`.

### 6.3 Ordre de priorité par jalon

| Jalon | Contenu assets | Tickets | Remarque |
|---|---|---|---|
| J0 | Pipeline + smoke test | T00, T01 | Bloquant pour tout le reste ; Claude seul |
| J1 | Vaisseau joueur (volume) | T02 | Premier modèle utilisé en jeu |
| J3 | Train d'atterrissage | T04 (dépend d'ancrages de T03/T02) | Montée en qualité de la coque : T03 |
| J4 | Base joueur, QG ennemi | T07, T08 | Fondations à −3 ; éclairage nocturne dépend des bandes émissives |
| J5 | Gisements ; (modules vaisseau, jamais faits) | T09 ; T19 optionnel | Lisibilité à 300 m ; plasma pulsant |
| J6 | Butin | T10 | Petit |
| J7 | Ennemis | T11 | Rayons 3 m et 6 m |
| J8 | Tourelles | T12 puis T13 | Gabarit identique joueur/ennemi |
| J9 | Défenses et économie | T14, T15 | Radar, missile, batterie, bouclier, raffinerie, drone |
| J11 | Nacelles, fenêtres d'aile, coque finale, crédit, cargo de convoi | T05 → T06, T03 (retouches), T16, T17 | Boucle Kite complète ; T16 est une obligation de licence |
| Après J11 | Nouveaux ennemis, modules de vaisseau | T18, T19 | Selon les images du joueur |

Chemin critique pour une reconstruction rapide : **T00 → T02 → T03 → (T05 → T06) → T04** pour le vaisseau ; les autres
tickets sont indépendants entre eux (hors T13 sur T12 et T17 sur T11) et se parallélisent par famille de style
(joueur / Kharon / défense).

### 6.4 Définition de « terminé » commune à tous les tickets d'asset

- `bun run assets` (ou le build ciblé du ticket) réussit sans erreur ; la taille jeu affichée respecte la fiche.
- La preview a été **ouverte et jugée** ; le rapport résume les itérations (≥ 2 ; 4 pour le vaisseau).
- Pour les pièces à contrat strict (train, nacelle, tourelle, radar, missile) : valeurs exactes vérifiées (bas des roues
  −1,20 ; rayon de giration ≤ 1,08 ; sommet de socle 4,00 ; dessus de plateforme 10,00 ; longueur de missile 2,50).
- `bun run check` (lint, types, tests) passe ; aucun fichier hors périmètre n'a été touché ; aucun import de `sculta-3d`
  dans `src/`.
- Le modèle est ajouté à `MODELS` (`src/models.ts`) s'il doit être préchargé par le jeu.

### 6.5 Fichiers générés de référence

Les 26 previews existent actuellement dans `public/models/previews/` (même nom que le modèle, `.png`) ; elles servent de
référence visuelle pour valider une reconstruction (comparer silhouettes et couleurs), mais **ne sont pas** une source :
elles sont régénérées à chaque build.
