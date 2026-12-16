# 01 — Vision et gameplay (état final visé, version Godot)

Ce document décrit le jeu **tel qu'il doit être à la fin** : c'est le jeu d'origine (Three.js, 16/12/2026), refait
avec Godot 4.8. Le gameplay ne change pas. Seule la plateforme change : application de bureau Linux au lieu du
navigateur. Les valeurs détaillées, les formules et les critères sont dans `specs/S1` à `specs/S5`.
Ici : la vue d'ensemble que le pilote garde en tête pour découper le travail.

**Interdit** : inventer du gameplay. Une idée nouvelle passe par l'humain, puis par DECISIONS.md.

---

## 1. Pitch

« Trois Planètes » est un jeu d'action, d'exploration et d'économie en 3D, à la troisième personne, en
application de bureau Linux (Godot 4.8, Vulkan). Le joueur pilote un vaisseau entre trois petites planètes entièrement modélisées. Il passe de l'espace au
sol **sans écran de chargement**. Il mine, vend, améliore son vaisseau, fortifie sa base et affronte une faction
ennemie qui a sa propre économie. Il gagne en détruisant le QG ennemi.

Ambiance visuelle : style « No Man's Sky » pour les commandes et la caméra, ATH holographique cyan, ciel lointain avec
une nébuleuse et un trou noir supermassif.

---

## 2. Le monde

### 2.1 Les trois planètes

Les trois planètes sont fixes, sans orbite ni rotation, et ont un rayon de 1000 m. Le relief va de −120 m à +180 m
autour du niveau de la mer. L'air monte jusqu'à 600 m d'altitude, et la coque d'atmosphère visible jusqu'à 1600 m du
centre.

| Planète | Rôle | Position (m) | Gravité de surface | Ambiance |
|---|---|---|---|---|
| A, **Terra** | Base du joueur | (0, 0, 0) | 9 m/s² | Tempérée : océans bleus, plaines vertes, montagnes enneigées, ciel bleu |
| B, **Kharon** | Base ennemie | (16000, 0, 0) | 11 m/s² | Volcanique : roche sombre, mers vert acide, ciel orangé |
| C, **Mineria** | Ressources | (9000, 0, 6000) | 7 m/s² | Minérale : plateaux ocre, lagons turquoise, ciel violet pâle |

Chaque planète a des terres, des mers (écume, vagues, reflets), une atmosphère à diffusion Rayleigh + Mie (halo vu de
l'espace, ciel bleu et couchers de soleil vus du sol), une couche de nuages et une texture procédurale du terrain.

### 2.2 Le reste du système

- **Soleil** : il tourne autour du système en 20 minutes. Il crée des jours, des nuits et des couchers de soleil.
  Les bases s'éclairent la nuit.
- **Astéroïdes** : une ceinture inclinée autour de Mineria (320 rochers de 4 à 34 m) et un champ épars dans le
  système (110 rochers de 8 à 60 m). On peut les miner, ils sont destructibles et ils infligent des dégâts de
  collision.
- **Géante gazeuse Tempestas** : rayon 4 km, à environ 21 km de Terra. On peut l'explorer mais elle n'a pas de sol.
  Sa gravité est forte et attire le joueur à partir d'environ 15 km. Le gaz freine sans plafonner la vitesse, et la
  pression abîme la coque progressivement avec la profondeur.
- **Ciel lointain**, inaccessible : une nébuleuse colorée et un trou noir supermassif. Le trou noir a une ombre, un
  disque d'accrétion, un anneau de photons et un effet de lentille, et il a « aspiré » les étoiles autour de lui.

---

## 3. Boucle de jeu

1. Le joueur apparaît posé sur sa base, sur Terra. À la première partie, un briefing en 3 messages s'affiche.
2. Il décolle, vole vers Mineria ou la ceinture d'astéroïdes, et mine au rayon extracteur en maintenant F. Il peut le
   faire posé ou en vol stationnaire au-dessus d'un gisement.
3. Il rentre, se pose sur le pad, et ouvre le menu de base avec B. Il y vend sa cargaison, améliore son vaisseau
   (6 améliorations, 3 niveaux chacune) et construit ou améliore ses défenses.
4. L'ennemi (Kharon) envoie des **récolteurs escortés** miner sur Mineria et des **convois de plasma** par l'espace.
   Chaque livraison fait monter sa **menace** (niveaux 1 à 5) : plus de chasseurs, plus résistants, et des **raids**
   contre la base du joueur.
5. Le joueur intercepte les récolteurs et les convois pour freiner l'ennemi et récupérer leur cargaison. Les butins
   sont aspirés automatiquement dans un rayon de 400 m.
6. **Victoire** : détruire le QG ennemi de Kharon, protégé par 8 tourelles. Un écran de victoire s'affiche avec les
   statistiques, et on peut continuer à jouer.
7. **Mort** : explosion, caméra figée 3 s, puis réapparition sur le pad avec la soute vidée. Les crédits et les
   améliorations sont conservés.
8. **Sauvegarde automatique** dans `user://save.json` : crédits, améliorations, défenses, progression ennemie.

---

## 4. Le vaisseau et le vol

Le vaisseau est dérivé du **S-32 Kite** de madashstudio (CC BY 4.0). Le crédit « Vaisseau d'après le S-32 Kite de
madashstudio (CC BY 4.0) » doit être affiché en permanence en bas de l'écran et dans le menu pause. Il mesure 8,7 × 12,5 × 2,85 m. Il a un train tricycle animé, deux nacelles
orientables sur 360° logées dans une fenêtre au milieu de chaque aile, deux réacteurs principaux avec des flammes, et
deux missiles visibles sous les ailes.

### 4.1 Commandes (actions de l'InputMap sur touches physiques : AZERTY = QWERTY)

| Action | Touche (AZERTY) |
|---|---|
| Tangage / lacet | Souris (souris capturée `Input.MOUSE_MODE_CAPTURED`, manche virtuel, viseur flottant) |
| Poussée / freinage | Z / S |
| Roulis | Q / D |
| Lacet clavier | A / E |
| Monter / descendre | Espace / Ctrl gauche |
| Translation latérale | Flèches gauche / droite |
| Turbo (dans le vide seulement) | Maj gauche |
| Tir laser / missile | Clic gauche / R ou clic droit |
| Miner, interagir | F (maintenu) |
| Train, assistance de vol, menu de base, minicarte, pause | G, V, B, M, Échap |

### 4.2 Physique

La physique est **newtonienne, avec une assistance de vol** (FA) qu'on active ou coupe avec V. Elle a deux régimes :

- **Dans l'air** : la vitesse est limitée à 80 m/s en survol (sous environ 220 m) et remonte progressivement vers
  350 m/s en haute atmosphère. L'air freine au-dessus de cette limite, que l'assistance soit active ou non. Pas de
  turbo. L'assistance annule la dérive, compense la gravité (vol stationnaire possible), suit l'horizon, garde une
  hauteur au-dessus du sol et limite la vitesse de descente.
- **Dans le vide** : inertie pure, et la vitesse suit le nez quand on pousse. Croisière à 350 m/s, turbo ×4
  (jusqu'à 1400 m/s) pendant 5 s, recharge en 8 s.
- **Gravité sommée** de toutes les planètes, renforcée ×3 hors atmosphère pour permettre l'effet de fronde.
- **Freinage intelligent** (S avec l'assistance) : la force s'oppose toujours à la vitesse réelle, jusqu'à l'arrêt.
  Les propulseurs s'orientent selon cette force. Vaisseau retourné, le réacteur principal s'ajoute aux nacelles et
  le freinage est 1,8 fois plus fort.
- **Rentrée atmosphérique** : la coque accumule une charge thermique selon la vitesse, la pente et la profondeur.
  Alertes « SURCHAUFFE » puis « COQUE EN FUSION », puis désintégration. Plasma sur le fuselage, lueur et
  tremblement. Il faut entrer en rasant, sous environ 800 m/s.
- **Atterrissage** : train sorti, moins de 6 m/s, moins de 25° d'inclinaison. Un contact raté abîme le vaisseau. Au
  sol au-delà de 10 m/s, il explose. L'eau est mortelle à grande vitesse.

---

## 5. Économie et base

- **Ressources** : fer (10 cr), cristal (25 cr), plasma (60 cr). 60 + 32 + 14 gisements sur Mineria, partagés avec
  les récolteurs ennemis. Les gisements épuisés réapparaissent.
- **Améliorations du vaisseau** : coque, moteur, soute, arme, bouclier, foreuse, chacune de 0 à 3. Elles sont visibles
  sur le vaisseau.
- **Base du joueur** sur Terra : QG, pad, hangar, emplacements fixes. Défenses achetables : tourelles (2 offertes,
  6 maximum) et leur niveau, batterie de missiles sol-air, dôme de bouclier (shader Fresnel avec ondulations
  d'impact), radar (portée des marqueurs, alerte de raid), drones de réparation, raffinerie (+15 % puis +30 % sur la
  vente). Un QG détruit coupe les services jusqu'à ce qu'on paie sa réparation.

---

## 6. Ennemis

- **Chasseurs** : patrouille, escorte, poursuite, attaque par passes de mitraillage, raid, fuite, retour. Lasers
  verts. Ceux du joueur sont rouges.
- **Récolteurs** : cycle départ → voyage → choix d'un gisement → atterrissage → minage → retour → livraison, ou fuite
  s'ils sont attaqués. Ils lâchent leur cargaison quand ils sont détruits.
- **Convois de plasma** : 2 cargos lourds escortés par 2 chasseurs, de Mineria vers Kharon par l'espace. Le premier
  part à 2 min 30, puis un toutes les 5 min.
- **Tourelles** : 8 autour du QG ennemi. Elles ont une visée prédictive et vérifient la ligne de vue sur le relief.
  Elles réapparaissent tant que le QG est debout. Celles du joueur fonctionnent de la même façon.
- **Menace** de 1 à 5, calculée sur le total livré (0, 400, 1000, 2000, 3500) : nombre de chasseurs, bonus de PV et
  de dégâts, raids toutes les 6 à 3 min de 3 à 6 chasseurs.

---

## 7. Combat

- **Lasers** : traits lumineux épais, visibles de loin. Ils partent vers le viseur flottant, avec un débattement de
  20° autour du nez et une assistance d'interception.
- **Missiles** : verrouillage en 1,2 s dans un cône de 10°, 6 munitions rechargées sur le pad. Largage, allumage,
  flamme et fumée. Sans verrou, ils partent en ligne droite.
- **Explosions** : flash, boule de feu, onde de choc, débris et fumée.
- **Indicateurs** : point d'interception et trajectoire prédite des ennemis proches, réticule de verrouillage.

---

## 8. Interface

- **ATH holographique** à plat : verre teinté, lueur cyan, lignes de balayage, coins biseautés. Il a 4 panneaux
  (VOL avec une jauge de vitesse circulaire, SYSTÈMES, OPÉRATIONS, NAVIGATION). Il recule légèrement quand on
  accélère. Sous 30 % de coque, il passe au rouge avec des parasites. Une jauge CHALEUR apparaît pendant les
  rentrées.
- **Viseur flottant** façon No Man's Sky, plus un marqueur de vecteur vitesse.
- **Scanner 3D** en bas au centre : disque elliptique dans le repère du vaisseau, contacts reliés au plan par des
  tiges.
- **Minicarte 2D** (M), **marqueurs** (losange, nom et distance) des bases, des planètes et des ennemis selon la
  portée du radar.
- **Messages** et alertes, **menu de base** à 5 onglets, **pause**, **écran de victoire**.
- **Audio** entièrement procédural (`AudioStreamGenerator`) : moteur, vent selon la densité de l'air, tirs, explosions,
  alertes. Aucun fichier audio.

---

## 9. Ce qui change avec Godot (et seulement ça)

| Avant (navigateur) | Maintenant (Godot) |
|---|---|
| Page web, pointer lock | Fenêtre de bureau, souris capturée. Pause aussi quand la fenêtre perd le focus |
| Échap non transmis sous pointer lock | Échap marche toujours. La perte de focus met aussi en pause |
| Stockage local du navigateur | `user://save.json` |
| Recharger la page pour une nouvelle partie | Recharger la scène principale |
| Terrain en chunks maison | Voxel Tools (même relief, mêmes chiffres) |

Tout le reste (valeurs, comportements, ressenti) est identique à l'original.
