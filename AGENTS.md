# Règles pour qui modifie l'usine (agent ou humain)

- **Le code décide, le modèle fait le travail ouvert.** Ordonnancement, phases, périmètre des fichiers, contrôles, fusion,
  tentatives, complétude de la conception : du code (`factory/src/`). Interroger, écrire, coder, juger un rendu : les agents.
- **Générique.** Rien de propre à un jeu dans `factory/` ni dans `template/` : un jeu vit dans son propre dépôt, avec son
  `usine.yaml`, ses `docs/`, ses `skills/` (prioritaires sur ceux de l'usine) et éventuellement ses prompts.
- TypeScript exécuté par `tsx` (pas de build). `cd factory && npx tsc --noEmit -p tsconfig.json` doit rester propre.
  `npx tsx scripts/mock-api.ts` sert l'interface sur des données factices (port 4899).
- Contrat HTTP serveur ↔ interface : `factory/API.md` (à mettre à jour avec toute route).
- État durable (pi-durable, SQLite `<jeu>/.usine/usine.sqlite`) : tout changement d'état passe par un commit ; une phase
  de run doit rester rejouable (un redémarrage la relance). Les messages aux agents ont un `requestId` stable.
- **Skills** (`factory/skills/*.md`) : chaque nom d'API cité est vérifié dans `.cache/godot-api/` et chaque extrait de
  code a tourné sous Godot 4.8 avec les avertissements en erreurs. Un skill faux coûte plus cher qu'aucun skill.
- **Gabarit** (`template/`) : `tools/check.sh` doit passer sur un jeu tout juste créé.
- L'usine commite dans les dépôts des jeux sous l'identité « Usine <usine@localhost> » ; jamais l'identité de l'humain.
