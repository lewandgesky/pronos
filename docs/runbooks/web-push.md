# Web Push (M7) : mise en service et test sur un vrai Android

Le push ne se valide pas en CI : il faut un vrai téléphone. Ce runbook se suit une fois par
environnement (staging, puis production), puis à chaque changement touchant les notifications.

## 1. Mise en service

1. Générer la paire VAPID, **une seule fois par environnement** : la changer invalide tous les
   abonnements des navigateurs.

   ```powershell
   node scripts/generate-vapid-keys.mjs
   ```

2. Variables du serveur web (Vercel, jamais `NEXT_PUBLIC_`) :
   - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (sortie du script) ;
   - `VAPID_SUBJECT` : contact de l'expéditeur, `mailto:...` ou `https://...` (RFC 8292) ;
   - `PUSH_DISPATCH_SECRET` : 32 caractères aléatoires au moins.

   Les quatre vont ensemble : le serveur refuse de démarrer s'il en manque une.

3. Secrets de la base (Supabase Vault), lus par la tâche pg_cron `push-dispatch` :

   ```sql
   select vault.create_secret('https://<app>/api/push/dispatch', 'push_dispatch_url');
   select vault.create_secret('<même valeur que PUSH_DISPATCH_SECRET>', 'push_dispatch_secret');
   ```

4. Vérifier les tâches : `select jobname, schedule from cron.job;` doit lister `push-dispatch`
   (`* * * * *`) et `expiry-reminders` (`0 16 * * *`, soit 17:00 à Douala).

## 2. Test manuel sur Android (critère de fin de M7)

Matériel : un téléphone Android avec Chrome à jour, un numéro abonné de test (paiement mock en
staging), l'accès admin (éditeur ou super admin).

| # | Action | Résultat attendu |
|---|---|---|
| 1 | Sur le téléphone, ouvrir l'app, payer (mock) pour obtenir une session | Accès VIP ouvert |
| 2 | Réglages > Notifications > « Activer les notifications », accepter | « Les notifications sont activées sur cet appareil. » |
| 3 | En base : `select platform, locale, created_at from push_subscriptions order by created_at desc limit 1;` | Une ligne `android`, aucune donnée de numéro lisible |
| 4 | Admin > Notifications : titre et texte FR/EN, audience « Tous », « Envoyer maintenant » | Notification reçue en moins de 2 minutes, téléphone verrouillé compris |
| 5 | Toucher la notification | L'app s'ouvre sur la page choisie |
| 6 | Admin > Pronostics : cocher « Notifier les abonnés à la publication » sur un brouillon VIP, publier | Notification « Nouveau prono » avec le nom de la section seulement (aucun pronostic) |
| 7 | Envoyer avec l'audience « Sans abonnement actif » | Rien n'arrive sur le téléphone abonné |
| 8 | Réglages Android > Notifications de Chrome : bloquer le site, puis renvoyer « Tous » | Historique admin : 1 échec ; l'endpoint reste (bloquer n'est pas un 410) |
| 9 | Désinstaller Chrome ou effacer ses données, renvoyer « Tous » | Historique admin : « 1 appareil retiré » (réponse 404/410 du service de push) |
| 10 | Rappels : régler l'expiration de l'abonné test à J+2 (`update subscriptions set expires_at = ...`) puis attendre 17:00 Douala (ou exécuter `select public.fn_queue_expiry_reminders();`) | Notification « Votre accès VIP se termine dans 2 jours » |

Noter la date, le modèle du téléphone, la version d'Android et de Chrome, et le résultat de
chaque ligne dans `docs/runbooks/web-push-results.md`.

## 3. iPhone

Le push n'existe sur iOS que pour une PWA installée (iOS 16.4 et plus). Réglages > Notifications
affiche le guide « Partager > Sur l'écran d'accueil » tant que l'app est ouverte dans Safari.

## 4. Diagnostic

- Rien n'arrive : `select id, sent_at, delivery from notifications order by created_at desc limit 5;`
  `sent_at` vide = la tâche `push-dispatch` ne tourne pas (Vault, URL, secret) ;
  `delivery.failed` > 0 = refus du service de push (clés VAPID changées, sujet invalide).
- Les journaux du serveur ne contiennent que des compteurs (`push <id> sent=.. failed=.. purged=..`),
  jamais un endpoint, une clé ni un numéro (INV-03).
