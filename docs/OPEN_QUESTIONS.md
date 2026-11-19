# Questions ouvertes remontées pendant la construction

Complète le §16 du blueprint. Chaque point a un défaut provisoire ; rien n'est tranché sans validation.

| ID | Sujet | Question | Défaut provisoire | Bloque |
|---|---|---|---|---|
| Q-01 | §7.4 parrainage | Deux paiements du même numéro confirmés en parallèle, sans ligne `referrals` existante : `FOR UPDATE` ne verrouille rien. | `insert into referrals ... on conflict do nothing`, puis `select ... for update` | M3/M5 |
| Q-02 | §7.2 étape 3 | Montant différent sur un paiement déjà `expired` : rester `expired` ou repasser `pending` ? | Garder le statut actuel, journaliser `amount_mismatch` | M3 |
| Q-03 | §7.4 / O-03 | Un créateur n'a pas forcément d'abonnement. Confirmer que `sync-frozen` ignore les codes `creator`. | Gel pour `ambassador` uniquement | M5 |
| Q-04 | §6.8 notifications | `title` et `body` : texte simple ou objet i18n ? `created_by` obligatoire alors que les rappels sont créés par une tâche ? | `jsonb {fr, en}` ; `created_by` nullable | M7 |
| Q-05 | Légal | Le cahier des charges v3.0 (§4, prérequis légaux du pilote) n'est pas dans le dépôt. | À fournir avant M9 | M9 |
