# Runbook : Fapshi indisponible

Remplace l'ancien « relais en panne » (le relais a été supprimé le 2026-12-15, Q-43, Q-52).

**Symptôme** : alerte `fapshi_unreachable` (au moins 3 commandes sans transaction Fapshi depuis
10 min), les clients voient « paiement indisponible », ou le statut ne bouge plus.

1. **Confirmer** : https://status.fapshi.com (s'il existe) ou le tableau de bord Fapshi ; essayer
   un paiement sandbox (numéro de test 670000000) depuis la préproduction.
2. **Cause chez nous ?**
   - Clés : `supabase secrets list` (noms seulement) ; une clé régénérée sur le tableau de bord
     révoque l'ancienne immédiatement → `rotation-secret.md`.
   - Paiement direct désactivé en live (Q-43) : Fapshi doit l'activer.
   - Journaux de `payment-create` dans Supabase (Edge Functions → Logs) : code HTTP renvoyé par
     Fapshi, jamais de numéro.
3. **Pendant la panne** : rien à faire côté données. Les commandes sans transaction expirent
   d'elles-mêmes (30 min) ; aucun argent n'a été prélevé pour elles. Prévenir les abonnés sur les
   réseaux si la panne dure.
4. **Après** : `reconcile-payments` rattrape les paiements validés pendant la panne dont la
   transaction est connue. Vérifier `fn_ops_health()`.
