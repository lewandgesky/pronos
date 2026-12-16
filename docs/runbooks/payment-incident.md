# Runbook : incident de paiement

Pour : montant différent, double prélèvement signalé, alertes `payment_anomalies` ou
`payment_failure_rate`, abonné qui a payé sans accès.

1. **Ne rien modifier à la main dans `payments` ou `subscriptions`** : seules `fn_confirm_payment`
   et les fonctions `admin_*` écrivent (INV-01), et elles journalisent.
2. **Anomalies** : `select kind, count(*) from public.payment_anomalies where created_at > now() - interval '24 hours' group by 1;`
   - `amount_mismatch` : Fapshi annonce un autre montant que le prix de l'offre ; la commande reste
     en attente (INV-05). Comparer sur le tableau de bord Fapshi ; rembourser hors application si le
     client a payé le mauvais montant.
   - `late_confirmation` : paiement validé après expiration ; il a quand même été activé. Normal
     en petit nombre.
   - `reference_mismatch` / `unknown_order` : transaction qui ne correspond à aucune commande ou à
     une autre ; ne jamais forcer. Vérifier côté Fapshi.
   - `invalid_state` : confirmation reçue pour une commande déjà échouée ou annulée ; vérifier
     chez Fapshi si l'argent a été pris.
   - `refund_after_payout` : remboursement d'un paiement dont la commission était déjà versée ;
     régler avec le créateur hors application.
3. **Taux d'échec élevé** (`payment_failure_rate`, plus de 30 % de refus sur au moins 10 paiements
   en 24 h) : souvent un opérateur (MTN ou Orange) en difficulté. Vérifier avec Fapshi ; prévenir
   les abonnés.
4. **Payé sans accès** : `webhook-lost.md`.
5. **Double paiement** : deux commandes distinctes ont été payées (une commande ne peut être
   confirmée qu'une fois, INV-04) ; la seconde a prolongé l'abonnement. Remboursement éventuel hors
   application, à tracer dans l'admin.
6. Après l'incident : relancer « Ops alerts » (Actions → Run workflow) pour vérifier que tout est
   revenu au vert.
