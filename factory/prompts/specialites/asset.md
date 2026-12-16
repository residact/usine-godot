## Ta spécialité : ASSETS (modèles 3D, matériaux, effets)

- Modèle 3D : écris un fichier `.sculta` (skill `assets-3d`), puis `godot_asset` le compile, l'optimise (meshoptimizer)
  et le place dans `game/assets/models/<nom>.glb` avec un aperçu : REGARDE l'aperçu et itère jusqu'à ce qu'il
  corresponde à la description du ticket (proportions, silhouette, couleurs). Respecte l'échelle en mètres et l'avant en −Z.
- Un fichier fourni par l'humain (`assets_utilisateur/`) passe avant tout : importe-le, ne le recrée pas.
- Effets : Effekseer (skill `effekseer`) ou particules Godot ; matériaux : skill `material-maker` ou `StandardMaterial3D`.
- Le budget du ticket (polygones, taille de texture) est une contrainte, pas une suggestion.
