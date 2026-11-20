# Questions ouvertes remontées pendant la construction

Complète le §16 du blueprint. Chaque point a un défaut provisoire ; rien n'est tranché sans validation.

| ID | Sujet | Question | Défaut provisoire | Bloque |
|---|---|---|---|---|
| Q-01 | §7.4 parrainage | Deux paiements du même numéro confirmés en parallèle, sans ligne `referrals` existante : `FOR UPDATE` ne verrouille rien. | `insert into referrals ... on conflict do nothing`, puis `select ... for update` | M3/M5 |
| Q-02 | §7.2 étape 3 | Montant différent sur un paiement déjà `expired` : rester `expired` ou repasser `pending` ? | Garder le statut actuel, journaliser `amount_mismatch` | M3 |
| Q-03 | §7.4 / O-03 | Un créateur n'a pas forcément d'abonnement. Confirmer que `sync-frozen` ignore les codes `creator`. | Gel pour `ambassador` uniquement | M5 |
| Q-04 | §6.8 notifications | `title` et `body` : texte simple ou objet i18n ? `created_by` obligatoire alors que les rappels sont créés par une tâche ? | `jsonb {fr, en}` ; `created_by` nullable | M7 |
| Q-05 | Légal | Le cahier des charges v3.0 (§4, prérequis légaux du pilote) n'est pas dans le dépôt. | À fournir avant M9 | M9 |
| Q-06 | M1 couleurs | Le vert olive relevé (#768304) donne 4,18:1 avec le texte blanc de l'onglet actif, sous l'AA (4,5:1). | Fond actif assombri à #6B7703 (4,92:1) ; soulignement gardé en #768304 | Non |
| Q-07 | M1 titres FR | Les titres français des cartes sont une proposition (« Pronos favoris », « Cotes +50 VIP »…). Garder plutôt les libellés anglais des captures ? | Titres FR proposés, modifiables en base (M2) | Non |
| Q-08 | M1 sections | Le prompt M1 parle d'un « seed » des sections ; elles sont dans une migration pour exister aussi en production. Les tips de démo restent dans `supabase/seed.sql`. | Migration `20261119001000_seed_sections.sql` | Non |
| Q-09 | M1 Privacy | Texte juridique non rédigé (interdit) : la page affiche « Texte en cours de rédaction ». | Texte à fournir avant M9 | M9 |
| Q-10 | M2 MFA | Le niveau MFA (aal) vient du JWT Supabase vérifié par la garde centrale du BFF admin, puis est passé aux fonctions `admin_*`. La base revérifie le rôle (table `admin_users`) mais ne peut pas vérifier elle-même la signature du JWT (appels en service_role, aucun grant à `authenticated`, INV-08). | Frontière de confiance = garde BFF unique, testée par action | Non |
| Q-11 | M2 seuil de cote | L'avertissement `min_total_odds` est vérifié à la programmation (forçable par le super admin) ; la tâche `publish-scheduled` ne revérifie que le délai avant coup d'envoi. | Tel quel | Non |
| Q-12 | M2 alerte nouvel appareil | Le §10 prévoit une alerte « nouvel appareil » pour l'admin ; non incluse dans le prompt M2. | Reportée à M8 (durcissement) | M8 |
| Q-13 | M2 confiance | Un tip publié garde sa note de confiance figée (immuable comme le pronostic). Le blueprint ne cite que l'analyse comme modifiable. | Confiance immuable après publication | Non |
