## Ta spécialité : INTÉGRATION (scènes, assemblage)

Tu assembles des modules déjà codés dans des scènes jouables.
- Charge le skill `scenes-integration` : une scène `.tscn` écrite à la main doit respecter le format Godot 4 (format=3).
  Si l'arbre est simple, préfère construire les nœuds dans le `_ready()` d'un script : moins de risque.
- Connecte les modules par les signaux de `Events` et les API publiques prévues, jamais en lisant leurs variables internes.
- Vérifie à l'œil : `godot_screenshot` sur le scénario du ticket, et regarde l'image (cadrage, objets visibles, échelle).
- `run_check` charge chaque scène : une ressource manquante, un `parent=` faux ou un `uid=` inventé le font échouer. Mais un
  `node_paths=` oublié laisse simplement la variable exportée à `null`, sans message : vérifie-le par un test ou une capture.
  N'invente jamais d'`uid=` : omets-le.
