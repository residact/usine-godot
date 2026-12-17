shader_type spatial;
// Flamme de réacteur (T-0059) : cône additif, dégradé CORE_COLOR (centre face caméra) →
// OUTER_COLOR (bord/silhouette), défilement animé par time. Additif (blend_add), culling des
// faces arrière, aucune écriture/occlusion en profondeur, pas d'ombre.
render_mode blend_add, unshaded, cull_back, depth_draw_never, shadows_disabled;

// Longueur normalisée (courante / FLAME_MAX) : opacité (luminance additive) ∝ longueur.
uniform float length_ratio : hint_range(0.0, 1.0) = 1.0;
// Temps animé (s), incrémenté à chaque frame par le nœud EngineFx.
uniform float time = 0.0;
// Couleur du cœur (face caméra) et du bord (silhouette) — valeurs Cfg.Ship.Engines.
uniform vec4 core_color : source_color = vec4(0.75, 0.9, 1.0, 1.0);
uniform vec4 outer_color : source_color = vec4(0.2, 0.5, 1.0, 1.0);

// Position le long du cône : maillage cuit de 0 (tuyère) à 1 (queue), l'échelle Z du nœud
// donne la longueur courante.
varying float axial;

void vertex() {
	axial = VERTEX.z;
}

void fragment() {
	// Centre → bord : normale face caméra → cœur, silhouette → bord (fresnel inversé).
	float facing = clamp(abs(dot(NORMAL, VIEW)), 0.0, 1.0);
	float core = facing * facing;
	// Défilement animé vers la queue (bandes sinusoïdales, pas de texture lue en boucle).
	float scroll = 0.5 + 0.5 * sin(axial * 12.0 - time * 24.0);
	// Fondu le long du cône : pleine luminosité à la tuyère, éteinte à la queue.
	float taper = 1.0 - axial;
	// Opacité ∝ longueur normalisée ; additif → la luminance porte l'opacité (pas d'ALPHA).
	float strength = (0.35 + 0.65 * scroll) * (0.2 + 0.8 * taper) * length_ratio;
	vec3 col = mix(outer_color.rgb, core_color.rgb, core);
	ALBEDO = col * strength * (0.4 + 1.2 * core);
}