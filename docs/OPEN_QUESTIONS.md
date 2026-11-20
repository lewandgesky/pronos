# Questions ouvertes remontées pendant la construction

Complète le §16 du blueprint. Chaque point a un défaut provisoire ; rien n'est tranché sans validation.

| ID | Sujet | Question | Défaut provisoire | Bloque |
|---|---|---|---|---|
| Q-01 | §7.4 parrainage | Deux paiements du même numéro confirmés en parallèle, sans ligne `referrals` existante : `FOR UPDATE` ne verrouille rien. | `insert into referrals ... on conflict do nothing`, puis `select ... for update` | M3/M5 |
| Q-02 | §7.2 étape 3 | Montant différent sur un paiement déjà `expired` : rester `expired` ou repasser `pending` ? | **Tranché le 2026-11-20** : reste `expired`, anomalie `amount_mismatch` journalisée, alerte, traitement manuel | Résolu |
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
| Q-14 | M3 MoneyFusion | La doc publique ne précise pas : `Montant` avec ou sans frais (INV-05), format de `numeroSend` au Cameroun, XAF et MTN, signature et nouvelles tentatives du webhook, sandbox. Chaque point est un `TODO(doc)` dans `relay/src/provider/moneyfusion.ts`. | Questions prêtes dans `docs/moneyfusion-questions.md` ; connecteur réel interdit en production avant réponse | Production |
| Q-15 | M3 pays | Numéros acceptés. | **Tranché le 2026-11-20** : Cameroun seulement, mobiles +237 6XXXXXXXX | Résolu |
| Q-16 | M3 anomalies | Le §7.2 demande de « journaliser l'anomalie » sans nommer de table. | Nouvelle table `payment_anomalies` (RLS forcée), lue par les alertes en M8 | Non |
| Q-17 | M3 secret MoneyFusion | La doc officielle ne parle pas de clé d'API : le secret est le « lien API » propre à l'application (+ IP déclarée). | Variable `MONEYFUSION_API_URL` au lieu de `MONEYFUSION_API_KEY` (§5) | Non |
| Q-18 | M3 webhook relais | Le relais répond 200 au prestataire avant de revérifier ; s'il plante entre les deux, l'événement est rattrapé par les répétitions du prestataire et par `reconcile-payments` (M8). Les notifications « pending » ne sont pas transmises à Supabase. | Tel quel | Non |
| Q-19 | M3 Edge Functions | `payment-create` et `payment-webhook` désactivent la vérification JWT de Supabase : la première exige la clé serveur (comparée en temps constant), la seconde la signature HMAC du relais. | Tel quel | Non |
| Q-20 | M4 preuve de récupération (O-05) | Canal du code à 6 chiffres. | **Tranché le 2026-11-20** : WhatsApp, via l'API WhatsApp Cloud de Meta (modèle « authentication » avec bouton copier). Reste à créer : compte WhatsApp Business, numéro expéditeur, modèle approuvé, jeton permanent. Sans eux, `RECOVERY_PROOF=none` (503) | Production |
| Q-21 | M4 JWT | Jetons de session HS256 signés à la main (Web Crypto) plutôt que `jose` : un seul algorithme, `kid` obligatoire, rotation par la paire `JWT_PREVIOUS_*`. | Tel quel | Non |
| Q-22 | M4 cookie | Cookie `__Host-session` (httpOnly, Secure, SameSite=Lax, 90 jours glissants, réémis après 1 jour). Le JWT ne fait que désigner la session : la base décide (révoquée, bannie, expirée). | Tel quel | Non |
| Q-23 | M4 réclamation de session | La première consultation du statut d'un paiement confirmé ouvre la session de l'appareil ; les suivantes répondent `claimed` et renvoient vers `/recover`. Un lien de retour partagé ne donne donc l'accès qu'une fois. | Tel quel | Non |
