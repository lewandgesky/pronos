# Revue d'attaque M8 — 2026-12-16

Revue faite **sur le code** (lecture et tests automatisés), pas un test d'intrusion contre un
environnement déployé : il n'y a pas encore de production ni de préproduction (M9). La dernière
section dit honnêtement ce qui n'a pas pu être vérifié.

## 1. Autorisation de chaque route

### Application publique (`apps/web`, BFF)

| Route | Qui peut l'appeler | Contrôle | Test |
|---|---|---|---|
| `GET /api/sections`, `GET /api/track-record` | Tout le monde | Données publiques, aucune donnée VIP ni personnelle | e2e lecture publique |
| `GET /api/tips?section=` | Tout le monde (gratuit) ; session active (VIP) | VIP : session revérifiée en base à chaque lecture (expiration, révocation, bannissement), 402/401/403 sans contenu, `private, no-store` | T-04, T-19, e2e paiement |
| `POST /api/payments` | Tout le monde | CSRF (Origin + en-tête), zod, 16 Ko, 5/min par IP, 3/min par numéro | T-14, `http.test.ts`, e2e sécurité |
| `GET /api/payments/{id}/status` | Détenteur de l'identifiant de commande | UUID v4 (122 bits, non énumérable), 30/min par IP, vérification Fapshi au plus 1 fois / 15 s | `handlers.test.ts` |
| `GET /api/me` | Session | Cookie de session signé + contrôle en base | `session/handlers.test.ts` |
| `POST /api/me/devices/{id}/revoke` | Session | CSRF ; la fonction SQL ne révoque qu'un appareil **du même numéro** (pas d'IDOR) | pgTAP 09 |
| `POST /api/recover/start`, `/verify` | Tout le monde | CSRF, zod, 10/h par IP et 3/h par numéro, 5 essais par défi, même réponse que le numéro soit abonné ou non | T-14, `session/handlers.test.ts` |
| `POST /api/push/subscribe`, `/unsubscribe` | Session | CSRF, liste blanche des services push (pas de SSRF) | pgTAP 12, tests push |
| `POST /api/push/dispatch` | pg_cron uniquement | `Bearer PUSH_DISPATCH_SECRET`, comparaison en temps constant | tests push |
| `GET /api/ops/health` | Job d'alerte uniquement | `Bearer OPS_HEALTH_SECRET` (32+ caractères), comptes seulement | `ops/health.test.ts` |

### Edge Functions (Supabase)

| Fonction | Appelant | Contrôle |
|---|---|---|
| `payment-create`, `payment-verify` | BFF | Clé service en temps constant ; CORS fermé (aucun en-tête CORS) |
| `payment-webhook` | Fapshi | Secret `x-wh-secret` en temps constant ; le corps n'est jamais cru, le statut est relu chez Fapshi |
| `reconcile-payments` | pg_cron | `RECONCILE_SECRET` (32+ caractères) |

### Admin (`apps/admin`)

Toutes les pages et actions passent par le proxy (session, aal2, inactivité 30 min) **et** par la
garde centrale des actions (rôle + aal2, revérifiés à chaque appel) ; chaque fonction `admin_*`
revérifie le rôle en base et écrit l'audit (T-11, T-12, T-13). Les Server Actions de Next.js
refusent une origine différente de l'hôte. L'admin n'est jamais exposé publiquement pour les démos.

## 2. IDOR et énumération

- Les identifiants exposés sont des UUID v4 (commandes, appareils, sections par slug public).
- Révocation d'appareil, abonnement push, `/api/me` : toujours limités au numéro de la session.
- La page `/pay/return?order=…` et l'API de statut donnent accès à la session **une seule fois**
  (`claimed_at`) : connaître l'identifiant après coup ne donne rien (récupération par numéro).
  `Referrer-Policy: strict-origin-when-cross-origin` empêche l'URL de partir vers un autre site.
- Récupération : même réponse **et même délai** que le numéro soit abonné ou non (le code
  WhatsApp part après la réponse, avec `after()`) ; limites par IP et par numéro.

## 3. Limites de débit

Table `rate_limits` (fenêtre fixe, atomique) : paiement 5/min/IP et 3/min/numéro, statut 30/min/IP,
vérification Fapshi 1/15 s/commande, récupération 3/h/numéro. Connexion admin : verrouillage après 5
échecs.

**Point d'attention (hébergement)** : l'IP vient de `X-Forwarded-For`. C'est sûr derrière Vercel,
qui écrase cet en-tête ; derrière un autre proxy, il faudrait le configurer pareil. À vérifier en
M9 sur l'hébergeur retenu.

## 4. Rejeu de webhook

Clé de dédoublonnage `transId:statut`, `fn_confirm_payment` idempotente (clé primaire, `FOR UPDATE`,
états terminaux), montant comparé au prix (INV-05). T-01 (rejeu ×10) en pgTAP, et en charge :
50 rejeux/s pendant 1 min, une seule activation vérifiée en SQL. Le secret Fapshi est statique
(pas de signature) : un attaquant qui le connaîtrait ne pourrait que **faire relire** un statut
chez Fapshi, jamais imposer un résultat.

## 5. Cookies

Session `__Host-session` : `HttpOnly`, `Secure`, `SameSite=Lax`, chemin `/`, signée (JWT HS256 avec
rotation de clé), revérifiée en base. Admin : cookies Supabase SSR + cookie d'activité `HttpOnly`,
`Secure`, `SameSite=Strict`. Aucun cookie lisible par JavaScript ne porte d'information sensible.

## 6. XSS et en-têtes

- CSP par requête avec nonce et `strict-dynamic`, sans `unsafe-inline` ni `unsafe-eval` en
  production ; `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`,
  `form-action 'self'` (e2e : aucune violation dans la console, nonce différent à chaque page).
- HSTS 2 ans, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, COOP.
- Aucun `dangerouslySetInnerHTML` (le script d'installation PWA est un fichier statique chargé avec
  le nonce) ; aucune analyse de tip rendue en HTML.
- CSRF : Origin + en-tête `x-requested-with` obligatoire sur toutes les mutations du navigateur.

## 7. Anomalies trouvées et corrigées pendant M8

| Anomalie | Correctif |
|---|---|
| T-20 et T-21 n'existaient pas (exigés par le §12) | Ajoutés (pgTAP 15, scan des données et des journaux, scan du bundle) |
| Le schéma des variables serveur (noms seulement, aucune valeur) partait dans le bundle client | `env.ts` sorti du point d'entrée commun (`@pronostics/shared/env`) |
| Styles en ligne incompatibles avec une CSP stricte | Remplacés par des classes |
| Script d'installation PWA en `dangerouslySetInnerHTML` (interdit §10) | Fichier statique avec nonce |
| Mutations protégées par l'Origin seul | En-tête personnalisé exigé en plus |
| Récupération : l'envoi du code allongeait la réponse pour un abonné (énumération par le temps) | Code envoyé après la réponse (`after()`), test unitaire |
| Tests pgTAP dépendant de l'ordre des lignes, test cron en erreur de syntaxe, seed sans anciens pronos | Corrigés (CI entièrement verte depuis le 2026-12-16) |

## 8. Suites de la revue M2 (2026-11)

| Point | Statut |
|---|---|
| B-1 critères M2 jamais prouvés en CI | **Levé** : pgTAP et e2e tournent et passent en CI |
| I-1 confiance dans le niveau MFA transmis en paramètre | Ouvert, accepté : les fonctions `admin_*` ne sont exécutables que par `service_role`, détenu par les seuls serveurs ; à reprendre si un autre appelant apparaît |
| I-2 pas de limite sur le code TOTP | Ouvert : Supabase Auth limite les vérifications MFA côté plateforme ; à confirmer sur le projet réel (M9) |
| I-3 verrouillage de connexion admin non atomique | Ouvert, faible : une course permet au pire un ou deux essais de plus |
| I-4 pg_cron sous `postgres` face à FORCE RLS | **Levé** : jobs vérifiés en CI (T-18, cron M8) |
| I-5 audit du bootstrap non atomique | Ouvert, faible : procédure manuelle unique (runbook create-super-admin) |

## 9. Ce qui n'a pas pu être vérifié

- Rien n'est déployé : en-têtes, HSTS et limites n'ont pas été observés derrière l'hébergeur réel.
- Aucun test d'intrusion dynamique (scanner, fuzzing) : revue de code et tests automatisés seulement.
- Erreurs 5xx : l'alerte dépend des journaux de l'hébergeur (Vercel, M9).
- Fapshi réel : seule la simulation est testée ; la sandbox reste à essayer (Q-47).
- MFA et limites de Supabase Auth sur le projet réel (I-2).
- Les marqueurs du navigateur intégré de TikTok restent à confirmer sur un vrai téléphone.
