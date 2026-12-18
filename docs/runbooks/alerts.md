# Runbook : alertes

L'action GitHub « Ops alerts » lit `GET /api/ops/health` toutes les 15 minutes. Si une alerte est
levée, le run échoue et **GitHub envoie un e-mail** au propriétaire du dépôt (vérifier dans
GitHub → Settings → Notifications → Actions que les échecs sont bien notifiés). La réponse du run
donne les codes ci-dessous et des comptes, jamais de donnée personnelle.

Mise en place (au déploiement, M9) : variable `OPS_HEALTH_SECRET` (32+ caractères) dans l'app web,
et les secrets GitHub `OPS_HEALTH_URL` (`https://<app>/api/ops/health`) et `OPS_HEALTH_SECRET`.
Tant qu'ils manquent, le job ne surveille rien et le dit.

| Code | Seuil | Que faire |
|---|---|---|
| `expire_job_stuck` | Une commande en attente depuis plus de TTL + 30 min | pg_cron arrêté ? `select * from cron.job_run_details order by start_time desc limit 20;` |
| `fapshi_unreachable` | 3 commandes ou plus sans transaction Fapshi après 10 min (24 h) | `fapshi-down.md` |
| `webhook_errors` | Un webhook en erreur dans les 24 h | `webhook-lost.md` |
| `webhook_stuck` | Un webhook reçu non traité depuis 10 min | `webhook-lost.md` |
| `payment_anomalies` | Une anomalie de paiement dans les 24 h | `payment-incident.md` |
| `payment_failure_rate` | Plus de 30 % de refus, sur au moins 10 paiements décidés en 24 h | `payment-incident.md` |
| `database_unreachable` | La base ne répond pas | Statut Supabase, puis journaux |

Les erreurs 5xx de l'application sont surveillées par l'hébergeur (Vercel, M9) : à brancher au
déploiement. Les commandes abandonnées qui expirent ne comptent pas comme des échecs.
