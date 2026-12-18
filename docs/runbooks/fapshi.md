# Runbook : brancher Fapshi (paiement Mobile Money)

**Quand** : une fois pour la sandbox (tests), une fois pour la production. Source : la documentation
officielle (docs.fapshi.com, lue le 2026-12-15). Décisions : `docs/OPEN_QUESTIONS.md` Q-43 à Q-47.

## Comment ça marche

1. L'abonné choisit une offre et saisit son numéro MTN ou Orange.
2. L'app crée la commande, puis l'Edge Function `payment-create` appelle Fapshi en paiement
   direct (`POST /direct-pay`) : la demande de paiement arrive sur son téléphone.
3. L'abonné valide avec son code secret Mobile Money. La page `/pay/return` attend.
4. Fapshi appelle `payment-webhook` (secret `x-wh-secret`). La fonction relit le statut chez Fapshi
   (`GET /payment-status/{transId}`) et confirme la commande. Si le webhook se perd (Fapshi ne le
   renvoie jamais), la page d'attente fait vérifier le statut par `payment-verify` toutes les 15 s.

## 1. Sandbox (tests, sans argent réel)

1. Sur le tableau de bord Fapshi, créer un **service** de test et noter son `apiuser` et son
   `apikey` (la clé n'est affichée qu'une fois).
2. Dans le service, renseigner l'**URL du webhook** :
   `https://<ref-projet>.supabase.co/functions/v1/payment-webhook`
3. Définir un **secret de webhook** de 32 caractères ou plus (par exemple la sortie de
   `openssl rand -hex 32`). Le tableau de bord ne permet pas de revoir un secret déjà défini : le
   noter dans le gestionnaire de mots de passe.
4. Donner les secrets aux Edge Functions. **Depuis un téléphone** : tableau de bord Supabase →
   Edge Functions → Secrets, ajouter `PAYMENT_PROVIDER=fapshi`, `FAPSHI_ENV=sandbox`,
   `FAPSHI_API_USER`, `FAPSHI_API_KEY`, `FAPSHI_WEBHOOK_SECRET`. **Depuis un ordinateur**
   (PowerShell, dans le dossier `pronostics`) :

   ```powershell
   supabase secrets set PAYMENT_PROVIDER=fapshi FAPSHI_ENV=sandbox
   ```

   ```powershell
   supabase secrets set FAPSHI_API_USER=<apiuser> FAPSHI_API_KEY=<apikey> FAPSHI_WEBHOOK_SECRET=<secret>
   ```

5. Déployer les fonctions. **Depuis un téléphone** : GitHub → Actions → « Deploy Supabase » →
   Run workflow (cocher « Apply » ; il faut les secrets `SUPABASE_ACCESS_TOKEN` et
   `SUPABASE_DB_PASSWORD` dans le dépôt). **Depuis un ordinateur** :

   ```powershell
   supabase functions deploy payment-create payment-webhook payment-verify reconcile-payments
   ```

6. Tester avec les numéros de test officiels :
   - réussite : 670000000, 670000002, 650000000 (MTN) ; 690000000, 690000002, 656000000 (Orange) ;
   - échec : 670000001, 670000003, 650000001 (MTN) ; 690000001, 690000003, 656000001 (Orange).

## 2. Production

1. Faire **activer le compte** Fapshi (personne résidente au Cameroun, pièces demandées par Fapshi).
2. Créer un **service live** et récupérer ses clés.
3. Demander à Fapshi d'**activer le paiement direct** (désactivé par défaut en live).
4. Reprendre les étapes 2 à 5 de la sandbox avec `FAPSHI_ENV=live` et les clés live.
   `PAYMENT_PROVIDER=mock` est refusé quand `FAPSHI_ENV=live`.
5. Liste blanche d'IP : facultative chez Fapshi, et les Edge Functions n'ont pas d'IP fixe. Ne pas
   l'activer.

## Frais

Fapshi garde 3 % : sur 600 FCFA, 582 FCFA arrivent sur le compte. Le prix payé reste 600 (contrôle
INV-05) ; le net est enregistré dans `payments.net_amount_xaf` et sert au calcul des commissions des
créateurs (pourcentages). Les forfaits des ambassadeurs ne changent pas.

## En cas de problème

- **Paiement validé mais commande restée « en attente »** : rouvrir la page `/pay/return?order=…`
  (elle fait vérifier le statut chez Fapshi), ou renvoyer le webhook depuis le tableau de bord Fapshi.
- **`provider_unavailable` à la création** : clés invalides, paiement direct non activé en live, ou
  Fapshi indisponible. Vérifier les secrets (`supabase secrets list`, noms seulement).
- **Rotation de la clé** : générer une nouvelle clé sur le tableau de bord (l'ancienne est révoquée
  aussitôt), puis `supabase secrets set FAPSHI_API_KEY=…`.

## « IPv6 is not supported on your current network » pendant Deploy Supabase

GitHub joint la base par le pooler IPv4, dont l'adresse est lue avec `SUPABASE_ACCESS_TOKEN`. Un
jeton à droits limités doit avoir « Database pooling config : Read » et, pour déployer les fonctions,
« Edge Functions : Write ». Recréer le jeton avec ces droits, puis remplacer le secret GitHub.
