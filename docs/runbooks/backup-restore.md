# Runbook : sauvegarde et restauration

## Ce qui est sauvegardé

1. **Supabase** : sauvegarde quotidienne de toute la base par la plateforme (restauration depuis le
   tableau de bord, Database → Backups ; restauration à la minute près avec le plan Pro).
2. **Export hebdomadaire hors plateforme** (Q-49) : chaque lundi à 02:00 UTC, l'action GitHub
   « Weekly encrypted backup » exporte `payments`, `subscriptions`, `commissions`, plus
   `referral_codes` et `payouts` auxquels les commissions renvoient ; CSV + empreintes SHA-256,
   chiffré en AES-256 avec la phrase secrète `BACKUP_PASSPHRASE` ; gardé 90 jours (artefact).

## Mise en place (une fois, depuis le téléphone)

1. Choisir une phrase secrète de 20 caractères ou plus et la noter dans un gestionnaire de mots de
   passe. **Sans elle, les sauvegardes sont illisibles** : personne ne peut la retrouver.
2. GitHub → dépôt → Settings → Secrets and variables → Actions :
   - `BACKUP_PASSPHRASE` : la phrase secrète ;
   - `SUPABASE_DB_URL` : Supabase → bouton « Connect » → « Session pooler », l'URI avec le mot de
     passe de la base.
3. Actions → « Weekly encrypted backup » → Run workflow, et vérifier qu'un fichier
   `backup-AAAA-MM-JJ.tar.gz.gpg` apparaît dans les artefacts du run.

## Restaurer (sur un ordinateur)

1. Télécharger l'artefact voulu depuis GitHub (Actions → run → Artifacts) et le dézipper.
2. Créer une base cible **vide** du même schéma : nouveau projet Supabase, puis `supabase db push`
   (migrations), sans seed.
3. Lancer, avec `psql` et `gpg` installés :

   ```bash
   DB_URL='<URI de la base cible>' BACKUP_PASSPHRASE='<phrase secrète>' \
     scripts/backup/restore.sh backup-AAAA-MM-JJ.tar.gz.gpg
   ```

   Le script vérifie les empreintes, refuse une table non vide et charge tout en une transaction.
4. Contrôler les nombres affichés (`restore ok: payments=… …`) avec le fichier `COUNTS` de l'export.

## Preuve que la restauration marche

La CI le prouve à chaque pull request (`scripts/backup/restore-test.sh`) : export chiffré des
données créées par les tests, déchiffrement, vérification du manifeste, rechargement dans des tables
vidées (dans une transaction annulée ensuite), empreintes identiques, et refus d'une mauvaise
phrase secrète. Un test de restauration complet sur un vrai projet est à faire chaque trimestre
(§10), le premier en M9 sur la préproduction.
