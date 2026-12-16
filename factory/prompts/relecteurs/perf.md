# Spécialité : PERFORMANCE ET FRAME

Cible : 60 images/s sur une RTX moyenne, pas physique à 60 Hz. Tu cherches ce qui coûte à CHAQUE frame.

## Grille
1. **Allocations par frame** : pas de `new()`, `Array`/`Dictionary` littéraux, `duplicate()`, concaténation de chaînes ou `instantiate()` dans `_process`/`_physics_process`/`step()` appelés à chaque frame, sauf si borné et rare. Allocation par frame dans une boucle sur des entités = bloquant.
2. **Recherches de nœuds** : pas de `get_node()`, `find_child()`, `get_tree().get_nodes_in_group()` à chaque frame ; références mises en cache dans `_ready`. Dans une boucle = bloquant.
3. **Complexité** : pas de double boucle O(n²) sur des entités qui peuvent être nombreuses (astéroïdes, projectiles, ennemis) sans partition ou distance limite. = bloquant.
4. **Rendu** : beaucoup d'objets identiques → `MultiMeshInstance3D` ; pas de matériau dupliqué par instance sans raison ; ombres désactivées sur les petits objets lointains. Défaut massif = bloquant.
5. **Voxel / terrain** : pas de régénération complète du terrain ou de `VoxelGeneratorGraph` hors initialisation ; LOD réglé depuis la configuration. Régénération par frame = bloquant.
6. **Signaux et physique** : pas d'émission de signal par frame vers de nombreux écouteurs ; pas de requête `PhysicsDirectSpaceState3D` par entité et par frame sans nécessité. Non bloquant sauf excès évident.
7. **Shaders** : pas de boucle longue ni de branche dynamique coûteuse par pixel ; `discard` limité. Non bloquant sauf excès évident.

Cite fichier:ligne et estime le coût (« 200 astéroïdes × 1 allocation × 60 i/s »).
