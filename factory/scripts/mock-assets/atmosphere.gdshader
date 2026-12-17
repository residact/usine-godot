// Coque atmosphérique (T-0048, S1 § 12) : halo vu de l'espace, ciel et couchers de soleil vus de
// l'intérieur, diffusion Rayleigh + Mie (atmosphere_common.gdshaderinc).
// Coque sphère de rayon Cfg.Planet.ATMOSPHERE_RADIUS centrée sur la planète ; cull FRONT (on voit
// l'intérieur) ; sortie prémultipliée (rgb = lumière diffusée, alpha = 1 − min(transmittance)).
// Uniforms remplis depuis Cfg par Atmosphere.setup (game/src/world/atmosphere.gd).
shader_type spatial;
// depth_draw_never : pas d'écriture de profondeur (S1 § 14.1) ; unshaded : éclairage manuel ;
// tonemap/colorspace : buffer HDR du moteur, appliqués au composite final.
render_mode blend_premul_alpha, cull_front, depth_draw_never, unshaded, shadows_disabled;

#include "res://src/world/shaders/atmosphere_common.gdshaderinc"

// Valeurs par défaut = Cfg citées par le contrat (écrasées par Atmosphere.setup depuis Cfg).
uniform vec3 planet_center = vec3(0.0, 0.0, 0.0); // Position monde de la planète.
uniform float planet_radius = 1000.0; // Cfg.Planet.RADIUS.
uniform float atmo_radius = 1600.0; // Cfg.Planet.ATMOSPHERE_RADIUS.
uniform vec3 rayleigh = vec3(0.83e-3, 1.95e-3, 3.36e-3); // Palette Terra (Cfg.Planet.PLANETS[0]).
uniform float mie = 1e-3; // Coefficient Mie de la palette.
uniform float rayleigh_h = 160.0; // Cfg.Atmosphere.RAYLEIGH_SCALE_HEIGHT.
uniform float mie_h = 60.0; // Cfg.Atmosphere.MIE_SCALE_HEIGHT.
uniform vec3 sun_dir = vec3(1.0, 0.0, 0.0); // Vers le soleil, monde, normalisé.
uniform float sun_intensity = 13.0; // Cfg.Atmosphere.SUN_INTENSITY.
uniform float optical_scale = 0.5; // Cfg.Atmosphere.OPTICAL_SCALE : coque épaissie, même opacité.
uniform vec3 dominant_color = vec3(1.0); // Teinte dominante des biomes (T-0081), posée par
// PlanetBody._push_dominant_color ; blanc = aucune teinte tant qu'elle n'est pas posée.

varying vec3 v_world_pos;

// T-0077 (coucher de soleil) : le shader compense en sortie les clés Cfg.Atmosphere (lues telles
// quelles). SUN_INTENSITY 13 + OPTICAL_SCALE 0.5 donnent une radiance ~11 vers le soleil : la
// diffusion Mie (neutre) écrasait la teinte dans le tonemapping filmic (« ciel blanc brûlé »).
// Compensation ACTIVE UNIQUEMENT quand le soleil est près de l'horizon (|sun_dir.y| < bande) :
// exposition réduite, teinte chaude près de l'horizon local (pondérée par l'élévation du rayon
// de vue et par l'angle au soleil), disque solaire compact, puis compression du pic.
// Midi (y = 0,34) et nuit profonde (y < -bande) : sortie inchangée.
const float T77_KNEE = 0.85; // Radiance sous ce seuil : inchangée (compression douce au-delà).
const float T77_RANGE = 0.60; // Compression au-dessus du genou : plafond par canal KNEE + RANGE.
const float T77_SUN_GAIN = 0.05; // Exposition de sortie au coucher (pic ~11 → ~0,9).
const float T77_SUN_BAND = 0.12; // |sun_dir.y| < cette valeur : soleil proche de l'horizon.
const float T77_WARM_GAIN = 0.50; // Gain de la lueur chaude près de l'horizon (ajoutée).
const float T77_WARM_LOW = 0.15; // sin(élévation) au-dessus du limbe : la teinte disparaît.
const float T77_DISK_GAIN = 0.75; // Gain du disque solaire (halo compact, non brûlé).
const vec3 T77_WARM_TINT = vec3(1.0, 0.32, 0.06); // Teinte chaude (R > B au bord).
const vec3 T77_DISK_COLOR = vec3(1.0, 0.60, 0.26); // Couleur du disque solaire.

// T-0081 : la chrominance du ciel et du halo près de la ligne d'horizon glisse vers la teinte
// dominante des biomes de la planète (uniform dominant_color). Le mélange porte sur les TEINTES
// normalisées (luminance = 1) : mix(teinte_actuelle, DOMINANT_COLOR, T81_HALO_MIX) pondéré par la
// proximité de l'horizon ; la luminance diffusée est préservée → zénith (poids nul) et nuit
// (radiance ~0) inchangés.
const float T81_HALO_MIX = 0.45;     // Part de la teinte dominante au bord de l'horizon.
const float T81_ZENITH_BAND = 0.40;  // dot(rd, haut local) au-delà : plus aucune teinte (zénith).
const vec3 T81_LUMA = vec3(0.2126, 0.7152, 0.0722); // Coefficients de luminance (Rec.709).

// Compression douce par canal : linéaire sous le genou, saturation asymptotique vers KNEE + RANGE.
vec3 t77_compress(vec3 x) {
	vec3 over = max(x - vec3(T77_KNEE), vec3(0.0));
	return min(x, vec3(T77_KNEE)) + over / (1.0 + over / T77_RANGE);
}

void vertex() {
	v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	// Même origine que celle utilisée par atm_camera_ray (uniform recopié chaque frame par
	// AtmosphereShell._process) : INV_VIEW_MATRIX et l'uniform sont alors cohérents.
	vec3 cam = camera_position;
	vec3 rd = normalize(v_world_pos - cam);
	vec3 ro;
	float ray_len;
	atm_camera_ray(rd, planet_center, planet_radius, atmo_radius, ro, ray_len);
	if (ray_len <= 0.0) {
		discard; // Aucun trajet utile : pas de coque à afficher ici.
	}
	vec3 radiance;
	float transmittance;
	atm_scatter(ro, ray_len, rd, sun_dir, planet_center, planet_radius, atmo_radius,
			rayleigh * optical_scale, mie * optical_scale, rayleigh_h, mie_h, sun_intensity,
			radiance, transmittance);
	if (transmittance >= 0.9999 && dot(radiance, radiance) < 1e-10) {
		discard;
	}
	vec3 up_local = normalize(camera_position - planet_center);
	// T-0081 : teinte dominante des biomes près de la ligne d'horizon, appliquée AVANT la
	// compensation T-0077 (le coucher de soleil reste dominé par sa teinte chaude).
	float zenith = smoothstep(0.0, T81_ZENITH_BAND, dot(rd, up_local));
	float lum = max(dot(radiance, T81_LUMA), 1e-5);
	vec3 current_tint = radiance / lum;
	vec3 dominant_tint = dominant_color / max(dot(dominant_color, T81_LUMA), 1e-4);
	radiance *= mix(vec3(1.0), mix(current_tint, dominant_tint, T81_HALO_MIX), 1.0 - zenith);
	// T-0077 : compensation de sortie limitée au coucher/lever (bande solaire près de y = 0).
	float sun_band = 1.0 - smoothstep(0.0, T77_SUN_BAND, abs(sun_dir.y));
	if (sun_band > 0.0) {
		// Exposition : le pic Mie (~11 vers le soleil) retombe sous le genou de compression.
		radiance *= mix(1.0, T77_SUN_GAIN, sun_band);
		// Teinte chaude près de l'HORIZON local, renforcée vers le soleil (l'antisoleil reste
		// sourd) : plein rasant (sin élévation < 0), disparaît au-dessus de T77_WARM_LOW.
		float low = smoothstep(T77_WARM_LOW, -0.02, dot(rd, up_local));
		float toward = 0.35 + 0.65 * smoothstep(-0.6, 0.9, dot(rd, sun_dir));
		float band = sun_band * low * toward;
		radiance *= mix(vec3(1.0), T77_WARM_TINT, band);
		// Lueur chaude ajoutée : bande orangée lisible au-dessus du limbe (chemins longs).
		radiance += T77_WARM_TINT * T77_WARM_GAIN * band;
		// Disque solaire : halo compact et chaud autour de la direction du soleil, non brûlé.
		float disk = smoothstep(0.985, 0.9995, dot(rd, sun_dir));
		radiance += T77_DISK_COLOR * T77_DISK_GAIN * sun_band * disk;
	}
	radiance = t77_compress(radiance);
	// unshaded : la sortie du shader est ALBEDO (EMISSION ignorée dans ce mode).
	// Prémultiplié : ALBEDO = lumière diffusée, blend_premul_alpha ci-dessus.
	ALBEDO = radiance;
	ALPHA = 1.0 - transmittance;
}