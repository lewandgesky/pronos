# Runbook : webhook Fapshi perdu

**Symptôme** : un abonné dit avoir payé (message de confirmation Mobile Money reçu) mais son accès
VIP n'est pas actif ; ou l'alerte `webhook_stuck` / `webhook_errors` (docs/runbooks/alerts.md).

Fapshi **ne renvoie jamais** un webhook perdu (Q-44). Trois filets rattrapent un paiement :

1. **La page d'attente** `/pay/return?order=…` fait relire le statut chez Fapshi toutes les 15 s
   tant qu'elle est ouverte (`payment-verify`).
2. **`reconcile-payments`** relit chaque heure (minute 17) les commandes en attente ou expirées
   depuis moins de 7 jours dont la transaction Fapshi est connue.
3. **À la main** (ci-dessous).

## Rattraper à la main

1. Retrouver la commande : dans l'admin, paiements, filtrer par date et montant (aucun numéro n'est
   stocké en clair : demander à l'abonné l'heure et le montant, ou l'identifiant de commande affiché
   sur sa page).
2. Faire relire le statut : rouvrir `https://<app>/pay/return?order=<identifiant>` dans un
   navigateur. Si Fapshi répond « SUCCESSFUL », la commande passe confirmée et l'accès s'active
   (sur l'appareil de l'abonné : récupération par numéro si la page d'origine a été fermée).
3. Si la commande reste en attente : vérifier la transaction sur le tableau de bord Fapshi
   (référence = l'identifiant de commande, champ `externalId`). Si Fapshi la montre réussie mais que
   la relecture échoue, voir `payment-incident.md`.

## Vérifier ensuite

- `select * from public.fn_ops_health();` : `webhookUnprocessed` et `pendingStale` à 0.
- Aucun double traitement possible : `fn_confirm_payment` est idempotente (INV-04, T-01).
