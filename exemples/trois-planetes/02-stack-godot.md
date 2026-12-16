# 02 — Stack Godot, réglages, règles de code

Ce fichier est la loi pour tout code du jeu. Un relecteur rejette un ticket qui viole une règle du § 3, § 4 ou § 5.

---

## 1. Stack et versions épinglées

| Domaine | Outil | Version | Où | Remarque |
|---|---|---|---|---|
| Moteur | **Godot** | 4.8-stable | `.bin/godot` | Forward+ (Vulkan), bureau Linux |
| Langage | **GDScript typé** | (Godot 4.8) | `game/src/` | Pas de C#. Avertissements = erreurs (§ 3) |
| Physique | **Jolt Physics** | intégré à Godot 4.8 | `project.godot` | 60 ticks/s, interpolation physique 3D |
| Planètes | **Voxel Tools** (Zylann, GDExtension) | 1.7x | `game/addons/zylann.voxel` | `VoxelLodTerrain` + `VoxelMesherTransvoxel` + `VoxelGeneratorGraph` |
| Banc d'essai | **Terrain3D** | 1.1.0 | `game/addons/terrain_3d` | Seulement `game/src/testbed/` (terrain plat) |
| IA | **LimboAI** (GDExtension) | 1.9.0 | `game/addons/limboai` | `LimboHSM`, `BehaviorTree`, `BTPlayer` |
| Navigation | **Recast** via `NavigationServer3D` | intégré à Godot | — | Navmesh cuit au runtime sur les plateaux des bases |
| Effets | **Effekseer for Godot 4** | 1.80.5.1 | `game/addons/effekseer` | `EffekseerEmitter3D` ; éditeur 1.80.8 dans `.bin/effekseer/` |
| Matériaux | **Material Maker** | 1.8 | `.bin/material_maker/` | Textures PNG dans `game/assets/materials/` |
| Modèles | **sculta-3d** | 0.4.7 | `factory/node_modules` | Scripts `.sculta` → `.glb`. Hors du jeu (GPL-3.0) |
| Optimisation | **gltfpack** (meshoptimizer) | 1.3 | `.bin/gltfpack` | Après sculta, avant import |
| Tests | **GUT** | 9.7.1 | `game/addons/gut` | `game/tests/unit/`, `game/tests/integration/` |
| Lint | **gdtoolkit** (gdlint, gdformat) | 4.8.0 | `.venv/bin/` | Lancé par `tools/check.sh` |
| Outil MCP | **godot-mcp** (Coding-Solo) | 0.1.1 | `factory/node_modules` | Lancer, lire le debug, créer des scènes |
| Captures | Xvfb + Vulkan logiciel (lavapipe) | — | `.bin/Xvfb` | Lent : apparence seulement, jamais les FPS |

**Dépendances autorisées : seulement celles de ce tableau.** Ajouter un addon = décision humaine + entrée dans `DECISIONS.md`.
Changer une version = modifier `tools/versions.env` + entrée dans `DECISIONS.md`.

---

## 2. Réglages du projet (`game/project.godot`, fichier réservé)

| Réglage | Valeur | Pourquoi |
|---|---|---|
| `physics/3d/physics_engine` | `"Jolt Physics"` | Décision 2 |
| `physics/common/physics_ticks_per_second` | 60 | Pas fixe de la spec S2 (1/60 s) |
| `physics/common/max_physics_steps_per_frame` | 5 | Anti-spirale (S2 § 2 : 5 pas max) |
| `physics/common/physics_interpolation` | `true` | Remplace l'interpolation maison (décor qui tremble) |
| `rendering/renderer/rendering_method` | `"forward_plus"` | Vulkan |
| Caméra principale | `fov` 70, `near` 0,5, `far` 60000 | Profondeur inversée de Godot : pas de logdepthbuf |
| Tonemap (`Environment`) | ACES | Comme l'original |
| `application/run/main_scene` | `"res://src/main.tscn"` | — |
| Autoloads | `Events`, `DebugHook` | Voir `03-architecture-godot.md` § 3 |
| InputMap | actions du § 2.1, sur **touches physiques** | AZERTY = QWERTY |
| `debug/gdscript/warnings/*` | voir § 3.1 | Avertissements = erreurs |

### 2.1 Actions de l'InputMap (noms exacts)

| Action | Touche physique (QWERTY) | AZERTY | Action | Touche physique | AZERTY |
|---|---|---|---|---|---|
| `thrust_forward` | W | Z | `boost` | Shift gauche | Maj |
| `thrust_back` | S | S | `interact` | F | F |
| `roll_left` | A | Q | `gear` | G | G |
| `roll_right` | D | D | `flight_assist` | V | V |
| `yaw_left` | Q | A | `base_menu` | B | B |
| `yaw_right` | E | E | `missile` | R + clic droit | R |
| `strafe_left` | Flèche gauche | idem | `minimap` | M (position QWERTY) | , |
| `strafe_right` | Flèche droite | idem | `pause` | Échap | Échap |
| `lift_up` | Espace | idem | `fire` | clic gauche | — |
| `lift_down` | Ctrl gauche | idem | | | |

Chaque touche est enregistrée avec `physical_keycode` (jamais `keycode`). Les touches physiques sont dans `Cfg.Keys` (constantes `Key`, ex. `Cfg.Keys.THRUST_FORWARD = KEY_W`). L'InputMap de `project.godot`
reprend exactement ces touches, en `physical_keycode`, sous les noms d'action ci-dessus.

---

## 3. Règles de code GDScript (non négociables)

1. **Typage statique partout.** Chaque variable, paramètre, retour et constante a un type.
   `var speed: float = 0.0` ou `var speed := 0.0` (inféré, autorisé si le type est évident). Retour `-> void` explicite.
2. **Aucun nombre magique de gameplay.** Toute valeur vient de `Cfg` : `Cfg.Ship.MAX_SPEED_SPACE`.
   Seul un ticket `contrat` modifie `game/src/core/cfg.gd` (fichier existant, classes internes : `03-architecture-godot.md` § 6.4). Tolérés en dur : 0, 1, 2, 0.5, PI, TAU, et les constantes
   purement visuelles listées par la spec (annexe A de S3) déclarées en `const` en tête du fichier.
3. **`game/src/sim/` est pur.** Classes `extends RefCounted` avec `class_name`. Interdit dans `sim/` : `Node`, `get_tree()`,
   `Input`, `RenderingServer`, `PhysicsServer3D`, `Engine`, `OS`, signaux d'autoload. Autorisé : `Vector3`, `Basis`,
   `Quaternion`, `Transform3D`, `Color`, maths globales, `FastNoiseLite`, `RandomNumberGenerator`, `Cfg`, `Ids`, autres classes de `sim/`.
4. **Aucune allocation par frame dans les boucles chaudes** (`_physics_process`, `_process`, fonctions `step_*` de `sim/`).
   Pas de `Array`/`Dictionary`/`PackedArray` neufs, pas de `new()`. Variables temporaires en membres, réutilisées.
   Pools à capacité fixe (projectiles, impacts, explosions). `Vector3`, `Quaternion` et `float` sont des valeurs : autorisés.
5. **`delta` partout.** Tout mouvement est multiplié par `delta`. La sim reçoit `dt` en paramètre. Jamais de valeur par frame.
6. **300 lignes au maximum par fichier.** Exception : `game/src/core/cfg.gd`. Au-delà : découper (helpers, style, sous-module).
7. **Signaux typés.** `signal player_destroyed(cause: Ids.DamageCause)`. Connexion : `Events.player_destroyed.connect(_on_player_destroyed)`.
   Émission : `Events.player_destroyed.emit(cause)`. Un signal est ajouté à `events.gd` par un ticket `contrat` AVANT d'être émis.
8. **`@export` seulement si utile** (réglage visible dans l'éditeur). Les valeurs de jeu restent dans `Cfg`.
9. **Noms** : identifiants en anglais, `snake_case` (fonctions, variables, fichiers), `PascalCase` (`class_name`), `UPPER_CASE` (constantes).
   Un fichier `foo_bar.gd` a `class_name FooBar` (sauf autoloads et scripts de scène sans `class_name`).
10. **Commentaires en français**, courts. Commentaire de doc `##` sur chaque membre public (fonction, signal, variable exportée).
11. **Cas limites protégés** : `Vector3.ZERO.normalized()` (renvoie zéro : tester `length_squared() > 1e-12`),
    `acos(clampf(x, -1.0, 1.0))`, divisions par zéro, `Quaternion` renormalisé.
12. **Stubs** : `push_error("TODO T-NNNN")` puis une valeur de retour typée neutre. L'ouvrier remplace le corps, jamais la signature.
13. **Interdits pour faire passer la vérification** : `@warning_ignore`, `Variant` pour éviter un type, désactiver ou affaiblir un test,
    `assert(true)`, toucher un fichier réservé (`03-architecture-godot.md` § 6.1).
14. **Scènes** : `.tscn` créées par godot-mcp ou construites en code (`Node.new()` + `add_child`). Jamais de `.tscn` complexe écrite à la main.
    Les arbres de comportement LimboAI sont construits en code. Pas de `.tres` d'arbre écrit à la main.
15. **Ressources** : `preload()` pour ce qui est connu à l'écriture ; `load()` seulement dans le préchargement de `core/assets.gd`.
16. **Unités** : mètres, secondes, radians. Degrés seulement dans `Cfg` quand le nom finit par `_DEG`, convertis par `deg_to_rad()`.
17. **Précision** : flottants simples. Suffisant : le système fait moins de 25 km.

### 3.1 Avertissements GDScript traités comme erreurs

`tools/check.sh` échoue si un de ces avertissements apparaît : `untyped_declaration`, `unsafe_method_access`,
`unsafe_property_access`, `unsafe_call_argument`, `unsafe_cast`, `unused_variable`, `shadowed_variable`,
`shadowed_global_identifier`, `return_value_discarded` (hors `connect`), `integer_division`, `narrowing_conversion`.
`unused_parameter` est ignoré (les stubs ont des paramètres inutilisés).

### 3.2 Noms de classes interdits (déjà pris par Godot ou un addon)

Ne jamais déclarer `class_name` avec : `Environment`, `World`, `Input`, `Camera`, `Sky`, `Engine`, `Time`, `Timer`,
`Marker`, `Resource`, `Object`, `Node`, `Mesh`, `Light`, `Joint`, `Shape`, `Path`, `Area`, `Physics`, `Navigation`,
`Terrain3D`, `BehaviorTree`, `Blackboard`, et aucun nom de classe interne de `Cfg` (`Ship`, `Planet`, `Enemy`…).
Équivalents utilisés dans ce projet : `FlightEnv` (ex `Environment` de S2),
`GameWorld`, `ShipInput`, `ChaseCamera`, `SkyModel` (ex `sky.ts`). Doute → outil `godot_api` (la classe existe-t-elle ?).

---

## 4. API Godot 3 interdites et leur équivalent Godot 4

`tools/check.sh` cherche ces motifs. Un seul trouvé = échec.

| # | Interdit (Godot 3) | Obligatoire (Godot 4.8) |
|---|---|---|
| 1 | `yield(obj, "sig")` | `await obj.sig` |
| 2 | `export var x` | `@export var x: T` |
| 3 | `onready var x = $N` | `@onready var x: T = $N` |
| 4 | `tool` (en tête) | `@tool` |
| 5 | `KinematicBody` | `CharacterBody3D` |
| 6 | `Spatial` | `Node3D` |
| 7 | `scene.instance()` | `scene.instantiate()` |
| 8 | `rand_range(a, b)` | `randf_range(a, b)` (ou `RandomNumberGenerator`) |
| 9 | `connect("sig", obj, "m")` | `sig.connect(obj.m)` |
| 10 | `emit_signal("sig", a)` | `sig.emit(a)` |
| 11 | `var x setget set_x` | `var x: T: set = _set_x, get = _get_x` |
| 12 | `PoolVector3Array`, `PoolStringArray`… | `PackedVector3Array`, `PackedStringArray`… |
| 13 | `.translation` | `.position` |
| 14 | `deg2rad()`, `rad2deg()` | `deg_to_rad()`, `rad_to_deg()` |
| 15 | `stepify()` | `snapped()` |
| 16 | `range_lerp()` | `remap()` |
| 17 | `linear_interpolate()` | `lerp()` |
| 18 | `Quat`, `Transform` | `Quaternion`, `Transform3D` |
| 19 | `MeshInstance`, `Camera`, `Particles` | `MeshInstance3D`, `Camera3D`, `GPUParticles3D` |
| 20 | `RigidBody`, `StaticBody`, `Area`, `CollisionShape` | `RigidBody3D`, `StaticBody3D`, `Area3D`, `CollisionShape3D` |
| 21 | `Position3D` | `Marker3D` |
| 22 | `ImmediateGeometry` | `ImmediateMesh` |
| 23 | `VisualServer`, `Physics` (serveur) | `RenderingServer`, `PhysicsServer3D` |
| 24 | `OS.get_ticks_msec()` | `Time.get_ticks_msec()` |
| 25 | `File.new()` | `FileAccess.open(path, FileAccess.READ)` |
| 26 | `Directory.new()` | `DirAccess.open(path)` |
| 27 | `funcref(obj, "m")` | `Callable(obj, "m")` ou `obj.m` |
| 28 | `JSON.parse(t).result` | `JSON.parse_string(t)` ou `JSON.new().parse(t)` |
| 29 | `.empty()` | `.is_empty()` |
| 30 | `change_scene("…")` | `change_scene_to_file("…")` |
| 31 | `add_central_force()` | `apply_central_force()` |
| 32 | `apply_impulse(offset, impulse)` | `apply_impulse(impulse, position)` (ordre inversé) |
| 33 | `move_and_slide(vel, up)` | `velocity = vel` ; `up_direction = up` ; `move_and_slide()` |
| 34 | `Engine.editor_hint` | `Engine.is_editor_hint()` |
| 35 | `.xform(v)` / `.xform_inv(v)` | `t * v` / `v * t` |
| 36 | `get_world()` | `get_world_3d()` |
| 37 | `is_a_parent_of()` | `is_ancestor_of()` |
| 38 | `BUTTON_LEFT`, `scancode` | `MOUSE_BUTTON_LEFT`, `physical_keycode` |
| 39 | `Tween.new()` + `add_child` | `create_tween()` |
| 40 | `str2var()`, `var2str()` | `str_to_var()`, `var_to_str()` |
| 41 | `set_shader_param()` | `set_shader_parameter()` |
| 42 | `.function()` (appel du parent) | `super.function()` ; `_init().(a)` → `super(a)` |
| 43 | `OS.window_size` | `get_window().size` |
| 44 | `master`, `puppet`, `remote` | `@rpc` |
| 45 | Shader : `hint_color` | `source_color` |
| 46 | Shader : `WORLD_MATRIX`, `CAMERA_MATRIX` | `MODEL_MATRIX`, `INV_VIEW_MATRIX` |
| 47 | Shader : `SCREEN_TEXTURE`, `DEPTH_TEXTURE` | `uniform sampler2D t : hint_screen_texture;` / `hint_depth_texture` |
| 48 | Shader : `NORMALMAP`, `TRANSMISSION` | `NORMAL_MAP`, `BACKLIGHT` |

**Règle** : en cas de doute sur une classe, une méthode, une propriété ou une constante, utiliser l'outil `godot_api`.
Il lit la doc de l'API de Godot 4.8 et des addons (`.cache/godot-api/`). Ne jamais deviner.

---

## 5. Repères et conventions 3D (Godot)

| Sujet | Convention |
|---|---|
| Repère du jeu | +Y haut, **avant = −Z**, droite = +X (repère standard de Godot) |
| Modèles `.glb` | Écrits directement dans ce repère : nez, canon, entrée de bâtiment vers **−Z**. Aucune rotation au chargement |
| Repère sculta | Z sculta = haut. Export : sculta (x, y, z) → glTF (x, z, −y). Donc **nez = +Y sculta**, haut = +Z sculta, droite = +X |
| Roulis | Positif = aile gauche qui monte (comme l'original) |
| Pivots | Vaisseaux au centre de masse ; bâtiments posés à y = 0 ; pièces mobiles : pivot à l'origine |
| Pièces mobiles | Modèles séparés : tête de tourelle, parabole radar, jambes de train, nacelles |
| Planètes | Coordonnées locales au centre de la planète, sans rotation |
| Repère tangent local | Est / nord / haut au point du site, pour placer les bâtiments |
| Conversion depuis les specs | Les specs disent « +Z avant, −X droite ». Pour Godot : **z → −z et x → −x** sur toutes les cotes de vaisseau (rotation de 180° autour de Y) |

---

## 6. Licences

- **Vaisseau du joueur** : œuvre dérivée du S-32 Kite de madashstudio (CC BY 4.0). Le texte « Vaisseau d'après le S-32 Kite
  de madashstudio (CC BY 4.0) » est affiché en permanence en bas de l'écran et dans le menu pause.
- **sculta-3d** (GPL-3.0) : outil de build seulement. Le jeu n'embarque que les `.glb` produits.
- **Effets Effekseer d'exemple** : CC-0, dans `game/assets/effects/effekseer/`.
- **Addons** : licences dans `game/addons/*/`. On ne les modifie pas.
- **Ne pas recréer les assets d'un jeu existant.** Les inspirations (No Man's Sky, Elite, Star Citizen) concernent les mécaniques.
