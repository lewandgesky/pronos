# Runbook : créer le premier super admin

**Quand** : une seule fois par environnement (local, staging, production), juste après le premier
déploiement. Les admins suivants se gèrent depuis l'espace admin (module prévu au cahier des
charges). Il n'existe **aucune route publique** de création d'admin (M2, INV-14).

## Prérequis

- Accès au projet Supabase de l'environnement (URL et clé `service_role`, depuis le tableau de bord
  Supabase > Project Settings > API). Ne jamais coller la clé dans un fichier versionné.
- Un poste de confiance avec Node 24 et le dépôt installé (`corepack pnpm install`).
- L'adresse e-mail du futur super admin et une application d'authentification sur son téléphone
  (Google Authenticator, Authy…).

## Étapes (PowerShell)

1. Ouvrir un terminal dans `apps/admin`.
2. Renseigner les variables pour cette session uniquement :

   ```powershell
   $env:SUPABASE_URL = "https://<projet>.supabase.co"
   $env:SUPABASE_SERVICE_ROLE_KEY = "<clé service_role>"
   $env:ADMIN_BOOTSTRAP_PASSWORD = "<mot de passe de 16 caractères ou plus>"
   ```

3. Lancer le script :

   ```powershell
   node scripts/create-super-admin.mjs admin@exemple.com
   ```

   Le script refuse de s'exécuter si un super admin existe déjà. Il crée l'utilisateur, lui donne
   le rôle `super_admin` et écrit une ligne dans `admin_audit_log` (sans l'e-mail).

4. Effacer les variables :

   ```powershell
   Remove-Item Env:ADMIN_BOOTSTRAP_PASSWORD, Env:SUPABASE_SERVICE_ROLE_KEY
   ```

5. Transmettre le mot de passe au super admin par un canal sûr (pas par e-mail en clair).
6. Le super admin se connecte sur `admin.tonapp.app` : il est envoyé vers l'enrôlement TOTP
   (QR code), scanne, saisit le code, puis accède aux pronostics. Sans TOTP, aucune action admin
   n'est possible (aal2 exigé partout).

## Vérification

- Dans Supabase > Table editor > `admin_users` : une ligne `super_admin`.
- Dans `admin_audit_log` : une ligne `admin_user.bootstrap_super_admin`.
- Connexion admin : après le mot de passe, la page « Double authentification » s'affiche.

## En cas de problème

- « a super admin already exists » : normal si déjà fait. Pour remplacer un super admin perdu,
  procédure d'urgence à écrire en M8 (runbooks), avec deux personnes.
- « cannot create the auth user » : e-mail déjà utilisé, ou inscription refusée par la config.
  Vérifier dans Supabase > Authentication > Users.
