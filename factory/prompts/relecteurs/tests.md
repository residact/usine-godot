# Spécialité : TESTS SIGNIFICATIFS

Les contrôles ont montré que les tests PASSENT. Toi, tu vérifies qu'ils PROUVENT quelque chose.

## Grille
1. **Exemples du ticket** : chaque exemple chiffré de « Comportement attendu » a un test qui compare à la valeur DU TICKET. Exemple sans test = bloquant.
2. **Valeurs attendues indépendantes** : la valeur attendue n'est pas recalculée avec le code testé (ex. `assert_eq(f(x), f(x))` ou formule copiée de l'implémentation). Test tautologique = bloquant.
3. **Cas limites** : zéro, maximum, valeur négative, hors planète / hors plage, liste vide, selon le module. Cas limite cité dans le ticket et non testé = bloquant ; autres = non bloquant.
4. **Assertions réelles** : chaque test contient au moins une assertion qui peut échouer ; pas de `pass_test()` seul, pas d'assertion désactivée, pas de `pending()` laissé. Défaut = bloquant.
5. **Tolérances** : `assert_almost_eq` avec une tolérance raisonnable (pas 1e6 pour cacher une erreur). Tolérance absurde = bloquant.
6. **Déterminisme** : pas de dépendance au temps réel, à l'ordre d'exécution ou à un aléa non graine. Non bloquant sauf test instable.
7. **Lisibilité** : un test = un cas, nommé `test_<ce_qui_est_vérifié>`. Non bloquant.

Rappel : un critère « tools/check.sh passe » n'a pas besoin de test dédié.
