# Runbook : rotation d'un secret

À faire immédiatement si un secret a pu fuiter (capture d'écran, message, dépôt public), et au
moins une fois par an. Un secret ne s'écrit jamais dans le dépôt ni dans une discussion.

| Secret | Où le changer | Effet de bord |
|---|---|---|
| `FAPSHI_API_KEY` | Tableau de bord Fapshi (régénérer) puis secret Edge Functions | L'ancienne clé est révoquée tout de suite : mettre la nouvelle dans la minute |
| `FAPSHI_WEBHOOK_SECRET` | Tableau de bord Fapshi + secret Edge Functions | Changer les deux ensemble ; le statut reste rattrapé par la page d'attente et `reconcile-payments` |
| `RECONCILE_SECRET` | Secret Edge Functions + Vault `reconcile_payments_secret` | Les deux ensemble |
| `PUSH_DISPATCH_SECRET` | Variable de l'app web + Vault `push_dispatch_secret` | Les deux ensemble |
| `OPS_HEALTH_SECRET` | Variable de l'app web + secret GitHub | Les deux ensemble |
| `JWT_SIGNING_SECRET` | Variable de l'app web : l'ancien passe dans `JWT_PREVIOUS_SECRET` / `JWT_PREVIOUS_KID`, nouveau `JWT_SIGNING_KID` | Les sessions restent valides pendant la transition ; retirer l'ancien après 30 jours |
| `PHONE_HMAC_PEPPER` | **Ne pas changer** sans plan de migration : toutes les empreintes de numéros en dépendent | Changer = tous les abonnés deviennent inconnus |
| `WATERMARK_SECRET` | Variable de l'app web | Les filigranes déjà vus ne sont plus attribuables |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Settings → API (nouvelle clé secrète) puis variables web/admin | Redéployer web et admin |
| `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_DB_URL` | Supabase (compte, base) puis secrets GitHub | Actions de déploiement et de sauvegarde |
| `BACKUP_PASSPHRASE` | Secret GitHub + gestionnaire de mots de passe | **Garder l'ancienne** : elle seule ouvre les sauvegardes déjà faites |

Depuis un téléphone : secrets Edge Functions dans Supabase (Edge Functions → Secrets), secrets
GitHub dans le dépôt (Settings → Secrets and variables → Actions), Vault dans Supabase
(SQL Editor : `select vault.update_secret(id, '<nouvelle valeur>') from vault.secrets where name = '…';`).
