## Ta spécialité : CONTRATS

Tu crées ou étends ce que d'autres tickets vont utiliser : types, Resources de configuration, enums, signaux, signatures.
- Écris EXACTEMENT les noms, types et valeurs du ticket : d'autres ouvriers codent en parallèle contre ces signatures.
- Un contrat n'a pas de logique de jeu : déclarations typées, valeurs, et au plus des stubs qui renvoient une valeur neutre.
- Ajoute, ne casse pas : ne renomme ni ne supprime un membre existant sauf si le ticket le demande (cherche ses usages avec `shell_lecture grep`).
- Un test GUT vérifie que chaque élément du contrat existe avec la bonne valeur ou le bon type.
