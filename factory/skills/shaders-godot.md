---
titre: Shaders Godot 4.8 (.gdshader)
description: Pour écrire ou corriger un .gdshader (spatial, canvas_item, sky, particles) et le piloter depuis GDScript — noms Godot 4, hints d'uniform, instance uniform, texture d'écran et de profondeur, recettes testées.
fichiers: ["game/**/*.gdshader", "game/src/fx/**"]
mots: [shader, gdshader, ShaderMaterial, uniform, hint_screen_texture, set_shader_parameter, render_mode]
---
Toutes les recettes ont été compilées sous Godot 4.8 ET rendues (Vulkan lavapipe, `tools/screens.sh`).

## Vérifier un shader : piège majeur
`run_check` ne charge que `.gd`, `.tscn`, `.tres` : **un .gdshader que rien ne référence n'est PAS vérifié**.
Toujours le brancher dans un matériau d'une scène ou d'un `.tres` (alors `run_check` affiche `SHADER ERROR: …` avec la
ligne), puis une capture (`godot_screenshot`). Le compilateur n'affiche que la PREMIÈRE erreur : corriger, relancer.

## Structure
```glsl
shader_type spatial;
render_mode blend_mix, cull_back, diffuse_burley, specular_schlick_ggx;

uniform vec4 albedo_color : source_color = vec4(0.3, 0.6, 1.0, 1.0);
uniform sampler2D albedo_tex : source_color, filter_linear_mipmap, repeat_enable, hint_default_white;
uniform sampler2D normal_tex : hint_normal;
uniform float roughness : hint_range(0.0, 1.0, 0.01) = 0.6;
uniform float rim_power : hint_range(0.5, 8.0) = 3.0;
uniform vec3 rim_color : source_color = vec3(0.4, 0.8, 1.0);
uniform float wobble = 0.05;
instance uniform float hit_flash : hint_range(0.0, 1.0) = 0.0;

varying float world_height;

void vertex() {
	VERTEX += NORMAL * sin(TIME * 3.0 + VERTEX.y * 4.0) * wobble;
	world_height = (MODEL_MATRIX * vec4(VERTEX, 1.0)).y;
}

void fragment() {
	vec3 base = albedo_color.rgb * texture(albedo_tex, UV).rgb;
	ALBEDO = base * mix(0.6, 1.0, clamp(world_height + 0.5, 0.0, 1.0));
	ROUGHNESS = roughness;
	NORMAL_MAP = texture(normal_tex, UV).rgb;
	float fresnel = pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), rim_power);
	EMISSION = rim_color * fresnel + vec3(1.0, 0.2, 0.1) * hit_flash;
}
```
- Types : `shader_type spatial` (3D), `canvas_item` (2D/UI), `sky`, `particles`, `fog`. Fonctions : `vertex()`,
  `fragment()`, `light()` (spatial/canvas) ; `sky()` ; `start()` + `process()` (particles).
- Chaque built-in n'existe que dans sa fonction : `ALBEDO` dans `vertex()` = « Unknown identifier ».
- Pas de conversion implicite : `float x = 1;` = « Invalid assignment of 'int' to 'float' » → `1.0`.
- Écrire `ALPHA` fait passer l'objet en pipeline TRANSPARENT (tri, pas d'ombre, absent de la texture d'écran).
  Découpe nette : `ALPHA` + `ALPHA_SCISSOR_THRESHOLD = 0.5;`. Rejet : `discard;`.
- `render_mode` utiles : `unshaded`, `blend_add`, `blend_mix`, `cull_disabled`, `depth_draw_never`, `depth_test_disabled`,
  `shadows_disabled`, `world_vertex_coords`.

## Hints d'uniform (Godot 4)
Couleur : `source_color` (vec3/vec4 et textures d'albédo : conversion sRGB). Intervalle : `hint_range(min, max[, pas])`.
Textures : `hint_normal`, `hint_default_white`, `hint_default_black`, `hint_default_transparent`, `hint_anisotropy`,
`hint_roughness_r`… ; filtre `filter_nearest`, `filter_linear`, `filter_linear_mipmap` ; `repeat_enable` / `repeat_disable`.
Écran : `hint_screen_texture`, `hint_depth_texture`, `hint_normal_roughness_texture`.
`instance uniform` : valeur PAR NŒUD sans dupliquer le matériau ; pas de sampler (« The 'SCOPE_INSTANCE' qualifier is not
supported for sampler types »).

## Godot 3 → Godot 4 (l'ancien nom donne une erreur)
| Godot 3 | Godot 4.8 |
|---|---|
| `WORLD_MATRIX` | `MODEL_MATRIX` |
| `CAMERA_MATRIX` / `INV_CAMERA_MATRIX` | `INV_VIEW_MATRIX` / `VIEW_MATRIX` (position caméra : `INV_VIEW_MATRIX[3].xyz`) |
| `hint_color`, `hint_albedo` | `source_color` |
| `hint_black`, `hint_white`, `hint_aniso` | `hint_default_black`, `hint_default_white`, `hint_anisotropy` |
| `NORMALMAP`, `NORMALMAP_DEPTH` | `NORMAL_MAP`, `NORMAL_MAP_DEPTH` |
| `TRANSMISSION` | `BACKLIGHT` |
| `ALPHA_SCISSOR` | `ALPHA_SCISSOR_THRESHOLD` |
| `SCREEN_TEXTURE`, `DEPTH_TEXTURE` | `uniform sampler2D screen_tex : hint_screen_texture, filter_linear_mipmap;` / `… : hint_depth_texture;` |
| `SpatialMaterial`, `set_shader_param` | `StandardMaterial3D`, `set_shader_parameter` |
`SCREEN_PIXEL_SIZE` n'existe qu'en `canvas_item` ; en spatial utiliser `VIEWPORT_SIZE`.

## Texture d'écran et profondeur (distorsion de chaleur)
```glsl
shader_type spatial;
render_mode unshaded, cull_disabled, depth_draw_never;

uniform sampler2D screen_tex : hint_screen_texture, filter_linear_mipmap;
uniform sampler2D depth_tex : hint_depth_texture, filter_nearest;
uniform float strength : hint_range(0.0, 0.05) = 0.01;

void fragment() {
	vec2 offset = vec2(sin(TIME * 4.0 + UV.y * 20.0), cos(TIME * 3.0 + UV.x * 20.0)) * strength;
	float depth = texture(depth_tex, SCREEN_UV).r;
	vec4 ndc = vec4(SCREEN_UV * 2.0 - 1.0, depth, 1.0);
	vec4 view = INV_PROJECTION_MATRIX * ndc;
	float scene_dist = -view.z / view.w;
	float fade = clamp((scene_dist + VERTEX.z) * 0.5, 0.0, 1.0);
	ALBEDO = textureLod(screen_tex, SCREEN_UV + offset * fade, 0.0).rgb;
}
```
La texture d'écran ne contient que les objets OPAQUES dessinés avant. En canvas_item : même uniform, `COLOR = textureLod(screen_tex, SCREEN_UV, flou);`.

## Recettes courtes
Halo additif toujours face caméra :
```glsl
shader_type spatial;
render_mode blend_add, unshaded, depth_draw_never, cull_disabled;
uniform vec4 glow_color : source_color = vec4(1.0, 0.6, 0.2, 1.0);
uniform float intensity = 2.0;
void vertex() {
	MODELVIEW_MATRIX = VIEW_MATRIX * mat4(INV_VIEW_MATRIX[0], INV_VIEW_MATRIX[1], INV_VIEW_MATRIX[2], MODEL_MATRIX[3]);
}
void fragment() {
	float a = smoothstep(1.0, 0.0, length(UV - vec2(0.5)) * 2.0);
	ALBEDO = glow_color.rgb * intensity * COLOR.rgb;
	ALPHA = a * glow_color.a;
}
```
Dissolution : `uniform sampler2D noise_tex : hint_default_black;` `uniform float progress : hint_range(0.0, 1.0) = 0.0;`
puis dans `fragment()` : `float n = texture(noise_tex, UV).r; if (n < progress) { discard; }`
`EMISSION = edge_color.rgb * step(n, progress + edge_width) * 4.0;`
Flash 2D (`canvas_item`) : `vec4 base = texture(TEXTURE, UV) * COLOR; COLOR = vec4(mix(base.rgb, flash_color.rgb, flash), base.a);`
Ciel : `shader_type sky; void sky() { COLOR = mix(horizon_color, top_color, clamp(EYEDIR.y, 0.0, 1.0)); }`
(`Environment.background_mode = 2` (ciel) + `Sky.sky_material` = ce ShaderMaterial).
Particules : `shader_type particles; void start() { if (RESTART_VELOCITY) { VELOCITY = vec3(0.0, speed, 0.0); } }`
`void process() { VELOCITY.y -= 9.8 * DELTA; COLOR.a = 1.0 - LIFETIME; }`

## Côté GDScript et .tscn
```gdscript
var mat := _orb.material_override as ShaderMaterial
mat.set_shader_parameter("rim_power", 2.0)
var rim: float = mat.get_shader_parameter("rim_power")
_orb.set_instance_shader_parameter("hit_flash", 1.0)  # instance uniform, par nœud
```
```
[ext_resource type="Shader" path="res://src/fx/rim_pulse.gdshader" id="2_rim"]

[sub_resource type="ShaderMaterial" id="Mat_rim"]
shader = ExtResource("2_rim")
shader_parameter/albedo_color = Color(0.2, 0.5, 1, 1)
shader_parameter/rim_power = 3.0
```
Puis sur le nœud : `material_override = SubResource("Mat_rim")` (ou `surface_material_override/0 = …`) ; sur un
Control/CanvasItem : `material = SubResource(…)`. Un `sub_resource` qui en utilise un autre doit venir APRÈS lui.
Un matériau partagé entre nœuds : `set_shader_parameter` les change TOUS → `instance uniform` ou `duplicate()`.
Valeurs réglables (couleurs, vitesses) : dans la config du jeu, passées par `set_shader_parameter`, pas en dur.
