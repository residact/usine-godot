# 07 — Correspondances Three.js / navigateur → Godot 4.8

Les specs S1 à S5 parlent de Three.js, du navigateur et de TypeScript. Cette table dit quoi utiliser à la place.
Règle : **les valeurs, formules, comportements et critères des specs restent la référence**. Seul le « comment » change.
Doute sur un nom Godot → outil `godot_api`.

---

## 1. Langage, outils, tests

| Spec (avant) | Godot (maintenant) | Note |
|---|---|---|
| TypeScript strict | GDScript typé statiquement | `02-stack-godot.md` § 3 |
| `src/config.ts`, `CONFIG.ship.maxSpeedSpace` | `src/core/cfg.gd`, `Cfg.Ship.MAX_SPEED_SPACE` | camelCase → UPPER_SNAKE_CASE ; sous-bloc → classe imbriquée (`Cfg.Ship.Engines.FLAME_MAX`) |
| `src/types.ts` | `src/core/types/*.gd` (une classe `RefCounted` par type), enums dans `src/core/ids.gd` | |
| `export function f()` d'un module `sim/` | `static func f() -> T` dans une classe `class_name XxxSim extends RefCounted` | |
| `Vector3` mutable passé en `out` | `Vector3` est une valeur en GDScript : on la RENVOIE. `out` seulement pour les objets (`ShipState`, `PackedArray`) | Pas d'allocation : `Vector3` ne compte pas |
| `Quaternion.multiply`, `slerp` | `q * dq`, `q.slerp(q2, t)`, `q.normalized()` | Post-multiplication = rotation locale |
| `MathUtils.clamp`, `lerp` | `clampf`, `lerpf`, `MathSim.clamp_swapped` (bornes échangées, spec S2 § 0.2) | |
| `Math.random()` | `RandomNumberGenerator` avec `seed` | Toujours une graine : déterminisme |
| `mulberry32(seed)` | `MathSim.mulberry32(state)` (même algorithme, entiers 32 bits masqués `& 0xFFFFFFFF`) | Tests de déterminisme |
| `simplex-noise` `createNoise3D` | `FastNoiseLite` (`TYPE_SIMPLEX`, `fractal_type = FRACTAL_NONE`, `frequency = 1`), seed = graine | Valeurs différentes : re-régler les stats de biomes |
| `bun test`, `bun:test` | GUT 9.7 : `extends GutTest`, `test_*()`, `assert_almost_eq` | `tests/unit/`, `tests/integration/` |
| happy-dom (faux DOM) | Test d'intégration GUT sur le `Control` réel (`add_child_autofree`) | |
| `bun run check` | `tools/check.sh` | |
| Biome | gdlint + gdformat (gdtoolkit 4.8.0) | |
| `any`, `@ts-ignore` | `Variant` pour éviter un type, `@warning_ignore` : interdits | |
| `dispose()` | `queue_free()` du nœud ; un `RefCounted` se libère seul. Couper les signaux connectés à un autoload dans `_exit_tree` | |
| `import.meta.env.DEV` | `OS.is_debug_build()` | |
| `window.__debug` | `DebugHook.register_command(nom, callable)` + scénarios JSON | `src/debug/debug_commands.gd` |

## 2. Boucle, entrées, temps

| Spec (avant) | Godot (maintenant) |
|---|---|
| `requestAnimationFrame`, `FixedLoop` (pas fixe 1/60, 5 pas max) | `_physics_process(delta)` à 60 ticks/s, `max_physics_steps_per_frame = 5` |
| Interpolation du rendu (`lerp` position, `slerp` orientation, `alpha`) | `physics/common/physics_interpolation = true` ; caméra : `get_global_transform_interpolated()` |
| `snapView()` / `resetInterpolation()` | `reset_physics_interpolation()` sur le nœud déplacé |
| `world.time += dt` | Membre `time` dans `main.gd`, avancé dans `_physics_process` |
| `KeyboardEvent.code` (`KeyW`) | Action de l'InputMap avec `physical_keycode` (`thrust_forward`) |
| `keydown` / `pressed(code)` (front) | `event.is_action_pressed("gear")` dans `ShipInput.feed_event` ; `event.is_echo()` ignoré |
| `isDown(code)` | État tenu par `ShipInput` (mis à jour par `feed_event`), ou `Input.is_action_pressed` dans un nœud |
| Pointer lock, `requestPointerLock()` | `Input.mouse_mode = Input.MOUSE_MODE_CAPTURED` |
| `movementX/Y` de la souris | `InputEventMouseMotion.relative` (pixels) |
| Perte du pointer lock → pause | `NOTIFICATION_APPLICATION_FOCUS_OUT` → pause |
| `blur` de la fenêtre → tout à zéro | Même notification → `ShipInput.reset()` |
| `preventDefault`, `contextmenu` | Sans objet (application de bureau) |

## 3. Rendu

| Spec (avant) | Godot (maintenant) |
|---|---|
| `WebGLRenderer`, ACES, pixel ratio ≤ 2 | Forward+ Vulkan ; `Environment.tonemap_mode = TONE_MAPPER_ACES` |
| `logarithmicDepthBuffer`, chunks `logdepthbuf_*` | **Rien** : profondeur inversée de Godot (near 0,5 / far 60000). Tout test « chunks logdepthbuf » est supprimé |
| `PerspectiveCamera(70, near 0.5, far 60000)` | `Camera3D` : `fov = 70`, `near = 0.5`, `far = 60000` |
| `Scene`, `Group`, `Object3D` | `Node3D` |
| `Mesh`, `BufferGeometry` | `MeshInstance3D` + `ArrayMesh` (ou `SphereMesh`, `QuadMesh`, `CylinderMesh`) |
| `InstancedMesh` | `MultiMeshInstance3D` + `MultiMesh` (`use_colors`, `use_custom_data`, `instance_count`, `visible_instance_count`) |
| Attribut d'instance (direction, graine) | `MultiMesh.set_instance_custom_data(i, Color)` → `INSTANCE_CUSTOM` dans le shader |
| `ShaderMaterial` + GLSL `?raw` | `ShaderMaterial` + fichier `.gdshader` (`shader_type spatial;`), `preload("res://…gdshader")` |
| `uniform` mis à jour (`material.uniforms.uX.value`) | `material.set_shader_parameter("u_x", v)` ; uniform global si partagé (`RenderingServer.global_shader_parameter_set`) |
| `#include <common>`, GLSL partagé | `#include "res://src/world/shaders/atmosphere_common.gdshaderinc"` |
| `transparent`, `depthWrite: false`, `AdditiveBlending` | `render_mode blend_add, depth_draw_never, unshaded;` |
| `DoubleSide`, `BackSide` | `render_mode cull_disabled;`, `cull_front;` |
| `renderOrder` | `material.render_priority` (−128..127) ; transparents triés par distance |
| `frustumCulled = false` | `GeometryInstance3D.extra_cull_margin` ou `custom_aabb` |
| `tonemapping_fragment`, `colorspace_fragment` | Automatiques (Godot applique tonemap et sRGB). Couleurs d'uniform : `source_color` |
| `vertexColors` | `COLOR` dans le shader ; terrain voxel : couleur calculée dans le fragment (biome) |
| `MeshStandardMaterial` | `StandardMaterial3D` (`roughness`, `metallic`) |
| `DirectionalLight` (couleur du soleil) | `DirectionalLight3D` (`light_color`, `light_energy`) |
| `PointLight` | `OmniLight3D` (`omni_range`, `light_energy`) |
| Lumière ambiante | `Environment.ambient_light_color`, `ambient_light_energy` |
| Dôme du ciel lointain (additif, test de profondeur) | `Sky` + `ShaderMaterial` en `shader_type sky;` |
| Points (étoiles) | `ArrayMesh` `PRIMITIVE_POINTS` + `render_mode unshaded;` + `POINT_SIZE` |
| Texture de profondeur (absente) | `uniform sampler2D depth_tex : hint_depth_texture;` (atmosphère, océan, perspective aérienne) |
| 2ᵉ scène + `viewport`/`scissor` (scanner) | `SubViewport` (`own_world_3d = true`) + `SubViewportContainer` |
| `GLTFLoader`, cache `assets.ts`, clones | Import `.glb` par Godot ; `preload(...)` puis `instantiate()` ; LOD générés à l'import |
| Rotation des modèles au chargement | Interdite : modèles écrits nez vers −Z |
| Couleurs HSL (`setHSL`) | Conversion HSL → RGB écrite dans `MathSim.hsl_to_rgb` (Godot donne HSV, pas HSL : ne pas confondre) |

## 4. Terrain et planètes (S1)

| Spec (avant) | Godot (maintenant) |
|---|---|
| Cube-sphère, quadtree, `splitTo`, hystérésis | `VoxelLodTerrain` : `lod_count`, `lod_distance`, `view_distance` (clés ajoutées à `Cfg.Lod`) |
| Web Worker de terrain, pool de 4 workers, priorité | Threads internes de Voxel Tools. Calcul lourd hors Voxel Tools : `WorkerThreadPool.add_task` |
| Chunks 33 × 33, jupes, « jamais de trou » | `VoxelMesherTransvoxel` (cellules de transition entre LOD) |
| `heightAt` utilisé par le worker | `VoxelGeneratorGraph` construit en code : SDF = distance au centre − (R + relief). Même formule que `ReliefSim` |
| `heightAt`, `surfaceRadius`, `normalAt` (sim) | `ReliefSim` (pur, inchangé) : collisions de la sim, placement, ligne de vue |
| Couleur de sommet par biome | Biome calculé dans `terrain.gdshader` (hauteur = distance au centre − R, pente = normale vs radiale, latitude) |
| 6 uploads de chunks par image max | Géré par Voxel Tools (`Cfg.Lod.MAX_UPLOADS_PER_FRAME` inutilisé) |
| Collisions terrain (sim) | Sim : `ReliefSim`. Jolt : collisions générées par `VoxelLodTerrain.generate_collisions` autour du `VoxelViewer` |
| Océan = enfant de chaque chunk, `aHeight` | Sphère `r = 1000` par planète ; profondeur d'eau par la texture de profondeur |
| `PlanetRenderer.ready`, `readyCount` | `VoxelLodTerrain.is_area_meshed(aabb, lod)` → commande `terrain_ready` |

## 5. Physique, IA, navigation, effets

| Spec (avant) | Godot (maintenant) |
|---|---|
| Intégration du vol maison (position += v dt) | Sim pure inchangée ; en jeu, Jolt intègre la position (`RigidBody3D`, `custom_integrator = true`, `_integrate_forces`) |
| Contact sol/eau maison | Inchangé (`LandingSim`). Jolt : bâtiments, astéroïdes, maillage du terrain en filet de sécurité |
| Machine à états des IA (`thinkFighter`, `switch(state)`) | Règles pures (`FighterAiSim`) + `LimboHSM` (un `LimboState` par état, `add_transition(a, b, &"evt")`, `dispatch(&"evt")`) |
| Séquence d'actions (passe de mitraillage, cycle de minage) | `BehaviorTree` construit en code (`BTSequence`, `BTSelector`, tâches `extends BTAction`), joué par `BTPlayer` ou `BTState` |
| Déplacement des drones | `NavigationAgent3D` sur une `NavigationRegion3D` cuite au runtime (`bake_navigation_mesh(true)`) |
| Effets d'impact, d'explosion (shaders, pools) | `EffekseerEmitter3D` en pool (`effect`, `play()`, `stop()`, `color`, `speed`, `scale`). Repli : `GPUParticles3D` |
| Traits de laser (InstancedMesh + shader) | `MultiMeshInstance3D` + `laser.gdshader` (inchangé dans l'idée : billboard axial) |
| `PointLight` pour les explosions | Pool de 4 `OmniLight3D` |

## 6. Interface, audio, sauvegarde

| Spec (avant) | Godot (maintenant) |
|---|---|
| DOM, `div`, CSS | `Control` : `PanelContainer`, `VBoxContainer`, `Label`, `TextureProgressBar` |
| Feuille de style (`hudStyle`) | `Theme` (`src/ui/hud_theme.gd`) + `StyleBoxFlat` (coins coupés : `corner_detail`, bordures) |
| `backdrop-filter`, lignes de balayage, lueur | `holo_panel.gdshader` (`shader_type canvas_item;`, `hint_screen_texture` pour le flou) |
| `perspective`, `translateZ` (recul de l'ATH) | `scale` et `position` du conteneur racine de l'ATH |
| `z-index` (menu au-dessus de l'ATH) | `CanvasLayer.layer` ou ordre des enfants |
| Canvas 2D (minicarte, indicateurs SVG) | `Control._draw()` : `draw_circle`, `draw_line`, `draw_polygon`, `draw_string` ; `queue_redraw()` |
| Projection écran des marqueurs | `Camera3D.unproject_position(p)`, `Camera3D.is_position_behind(p)` |
| `pointer-events: none` | `mouse_filter = Control.MOUSE_FILTER_IGNORE` |
| Écriture du DOM seulement si la valeur change | `Label.text` écrit seulement si la chaîne change (cache) |
| WebAudio (oscillateurs, filtres, bruit) | `AudioStreamGenerator` + `AudioStreamGeneratorPlayback.push_frame()` ; voix synthétisées en GDScript (`synth_voices.gd`) |
| `AudioContext` absent → no-op | Pas de lecteur audio → no-op (tests) |
| `DynamicsCompressor` (limiteur) | `AudioEffectLimiter` (ou `AudioEffectCompressor`) sur le bus Master |
| `localStorage` (`trois-planetes/save`) | `user://save.json` via `FileAccess` (chemin injectable pour les tests) |
| `JSON.parse` / `JSON.stringify` | `JSON.parse_string()` / `JSON.stringify()` |
| Recharger la page (nouvelle partie) | `get_tree().reload_current_scene()` |
| `index.html` (crédit en bas de page) | `Label` dans `Ui/Credit` |

## 7. Captures et outils

| Spec (avant) | Godot (maintenant) |
|---|---|
| Playwright + Chromium + SwiftShader | Xvfb + Vulkan logiciel (lavapipe) + `DebugHook` |
| `tools/screens.ts`, port dédié | Scénarios `scenarios/*.json`, lancés par l'usine (`docs/usine/`) |
| Erreur de console = échec | `push_error` ou erreur de script = échec ; code de sortie non nul |
| Lecture du DOM dans un scénario | `expect` sur une commande de debug (`last_message`, `cargo_total`…) |
| `bun run assets` (sculta → `public/models/`) | Outil de build de l'usine : sculta → `.glb` → gltfpack → `game/assets/models/` |
| `public/models/previews/*.png` | `game/assets/models/previews/*.png` (preview 4 vues de sculta) |
