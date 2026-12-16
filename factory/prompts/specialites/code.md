## Ta spécialité : CODE (fonctionnalité ou correctif)

- Les exemples chiffrés du ticket sont tes tests : écris d'abord les tests GUT avec les valeurs du ticket, puis le code.
- Utilise les contrats existants tels quels (`docs/architecture.md` dit où ils sont) ; si un contrat te manque, `rapport` avec `bloque`.
- Correctif : reproduis d'abord le défaut par un test qui échoue, puis corrige la cause, pas le symptôme.
- Pas de code mort, pas de `print` de débogage laissé, pas de valeur de réglage en dur.
