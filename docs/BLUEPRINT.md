# Blueprint d'ingénierie — App Pronostics Football VIP

> Spécification de construction destinée aux agents IA : fondations solides, invariants testables, livraison par tranches.

| | |
|---|---|
| Version | 1.0 |
| Date | 2026-10-07 |
| Complète | Cahier des charges v3.0 (produit, business, admin). Ce blueprint dit COMMENT construire, le cahier des charges dit QUOI et POURQUOI |
| Public | Agents IA de code (Claude Code ou équivalent) et développeur humain qui les pilote |
| Fichier jumeau | `blueprint_ingenierie_pronostics_v1.pdf` (même contenu) |

---

## 0. Mode d'emploi

> **Amendement du 2026-12-15 — prestataire de paiement.** MoneyFusion et le relais à IP fixe (§9) sont remplacés par **Fapshi en paiement direct** (`direct-pay` : la demande Mobile Money arrive sur le téléphone, sans page de paiement). Les Edge Functions appellent Fapshi directement (`payment-create`, `payment-webhook` protégé par le secret `x-wh-secret`, `payment-verify` appelé pendant le sondage du statut, car Fapshi ne renvoie pas les webhooks). Le corps du webhook n'est jamais cru : le statut est relu chez Fapshi (INV-05). Fapshi garde 3 % : le montant payé reste comparé au prix de l'offre, le net reçu est stocké (`payments.net_amount_xaf`) et **les pourcentages des créateurs s'appliquent au net** ; les forfaits ambassadeurs sont inchangés. Toutes les mentions de MoneyFusion, du relais, de `RELAY_SHARED_SECRET` et de `MONEYFUSION_API_KEY` ci-dessous sont caduques ; voir `docs/OPEN_QUESTIONS.md` (Q-43 à Q-47) et `docs/runbooks/fapshi.md`.

Ce document est la **source de vérité technique**. Il remplace l'improvisation : l'agent IA construit ce qui est écrit ici, dans l'ordre indiqué, avec les tests indiqués. Les mots **DOIT**, **NE DOIT PAS** et **DEVRAIT** ont le sens des normes RFC (obligatoire, interdit, recommandé).

- **Priorité en cas de conflit** : Blueprint pour la technique, cahier des charges v3.0 pour le produit et le business. Si un point n'est couvert nulle part ou reste ambigu, l'agent **s'arrête et pose la question** (§15) au lieu d'inventer.
- **Pourquoi cette méthode** : le vibe coding produit du code qui marche en démo mais sans fondations. Le vibe engineering inverse l'ordre : règles et invariants d'abord, base de données qui les impose, tests qui les gardent, puis seulement l'interface.
- **Mise en place** : (1) créer le dépôt, (2) copier ce fichier dans `docs/BLUEPRINT.md`, (3) copier l'Annexe A à la racine sous le nom `AGENTS.md` (ou `CLAUDE.md`), (4) donner **une tranche à la fois** à l'agent avec le modèle de l'Annexe B (milestones M0 à M9, §14).
- **Code et documentation** : identifiants, tables, colonnes, commits et commentaires de code en anglais ; interface en français et anglais (i18n) ; ce document en français.

## 1. Le produit en une page

PWA de pronostics football (et basket) par abonnement. L'utilisateur arrive depuis TikTok, parcourt les sections gratuites, paie par Mobile Money (MTN MoMo, Orange Money via MoneyFusion) et débloque les sections VIP. Il n'y a pas de compte : **le numéro de téléphone est l'identité, le paiement est l'inscription**. Un administrateur publie les tips et règle les résultats depuis un espace dédié.

| Dans le périmètre V1 | Hors périmètre V1 (phase 2 ou jamais) |
|---|---|
| Hub Free / VIP / Package / Réglages ; sections pilotées par les données | Publication Play Store / App Store |
| Tips simples et combinés (plusieurs matchs), football et basketball | Publicité, comptes e-mail, chat ou communauté |
| Paiement MoneyFusion via relais IP fixe, renouvellement manuel | Paiement par carte, autres sports, parrainage niveau 2 (jamais) |
| Accès VIP par session d'appareil (2 max), filigrane, récupération de compte | Versements de commissions automatisés (phase 2) |
| Parrainage 1 niveau : codes créateurs et ambassadeurs, commissions | Portail créateur, fallback WhatsApp (phase 2) |
| Espace admin : tips, résultats, abonnés, paiements, codes, notifications | Lecture hors-ligne des tips VIP (décision §16, O-08) |
| Web Push, rappels d'expiration, track record public | |

## 2. Écrans et navigation (d'après les captures de référence)

Barre de navigation basse à 4 onglets : **Free**, **VIP**, **Package** (offres et paiement), **Réglages** (icône engrenage). Chaque onglet Free et VIP affiche une liste de cartes blanches arrondies (icône de chaque côté, libellé centré) sur fond terrain de football. Les icônes Free sont vertes, les icônes VIP dorées, l'onglet actif est vert olive. En-tête : titre de l'app.

| Onglet | Carte (slug) | Type |
|---|---|---|
| Free | Favorite Tips (`favorite-tips`), Football Tips (`football-tips`), Favorite Combo Tips (`favorite-combo-tips`), +20 Odds Tips (`odds-20-tips`) | Liste de tips |
| Free | Basketball Tips (`basketball-tips`), Over/Under Tips (`over-under-tips`), Single Match (`single-match`) | Liste de tips |
| Free | Privacy Policy (`privacy-policy`) | Page statique |
| VIP | Special VIP (`special-vip`), +50 Odds VIP (`odds-50-vip`), +10 Odds VIP (`odds-10-vip`), Correct Score VIP (`correct-score-vip`) | Liste de tips |
| VIP | HT/FT VIP (`htft-vip`), Handicap VIP (`handicap-vip`), Basketball VIP (`basketball-vip`), Over/Under VIP (`over-under-vip`) | Liste de tips |
| VIP | Une 9e carte est partiellement visible sous Over/Under VIP : libellé inconnu, créer `vip-extra-1` inactive (§16, O-07) | À confirmer |

### Routes de l'application utilisateur

| Route | Rôle |
|---|---|
| `/` et `/vip` | Hubs Free et VIP (cartes lues depuis la table `sections`, jamais codées en dur). Carte VIP sans accès : ouvre le paywall |
| `/s/[slug]` | Liste des tips d'une section ; pour `kind = page`, affiche la page statique |
| `/package` | Offres (hebdo 600 FCFA, mensuel 2 000 FCFA, mensuel mis en avant), champ code promo, saisie du numéro, paiement |
| `/pay/return` | Retour MoneyFusion : interroge le statut de la commande jusqu'à confirmation, puis crée la session |
| `/settings` | Langue FR/EN, notifications, mon abonnement (expiration), mes appareils (révoquer), récupérer l'accès, installer l'app, pages légales, contact support |
| `/c/[code]` | Lien créateur : pose le cookie d'attribution puis redirige vers `/` |
| `/recover` | Récupération d'accès par preuve de possession du numéro |

**Règles d'interface**

- L'aperçu flouté d'un tip VIP verrouillé utilise un **faux contenu généré côté client**, jamais le vrai texte flouté par CSS (INV-02).
- Couleurs et rayons : valeurs indicatives lues sur les captures (vert Free, or VIP, vert olive actif, bleu nuit pour Privacy). L'agent DOIT extraire les valeurs exactes à la pipette et les poser dans des design tokens (`packages/ui`), jamais en dur dans les composants.
- Fond terrain : image WebP optimisée (60 Ko maximum) ou dégradé CSS ; pas de photo lourde (utilisateurs à données limitées).
- Le titre de la capture contient « Betting ». Nom d'affichage à trancher (§16, O-06) ; l'agent utilise une clé i18n `app.title`, pas de chaîne en dur.

## 3. Décisions d'architecture (ADR)

| ID | Décision | Raison et conséquence |
|---|---|---|
| ADR-01 | Monorepo pnpm, TypeScript en mode strict, aucun `any` | Schémas et types partagés entre web, admin, fonctions et relais |
| ADR-02 | Le navigateur ne parle qu'à Next.js (BFF). Les Edge Functions sont appelées côté serveur ; CORS fermé. Supabase en RLS refus par défaut | Jeton jamais lisible par JavaScript (cookie httpOnly), surface d'attaque réduite, défense en profondeur |
| ADR-03 | La base de données est la source de vérité : CHECK, FK, UNIQUE, triggers, fonctions transactionnelles pour tout ce qui touche l'argent ou l'accès | Un bug applicatif ne peut pas corrompre l'état ; les invariants survivent au code |
| ADR-04 | Identité = HMAC-SHA256(numéro E.164 normalisé, pepper secret). Aucun numéro en clair en base | sha256 simple est inversible (peu de numéros possibles) ; le pepper vit hors base |
| ADR-05 | Paiement derrière une interface `PaymentProvider`. MoneyFusion est une implémentation, un `MockPaymentProvider` sert au dev et à la CI | Bascule possible vers un autre agrégateur ; tests sans réseau |
| ADR-06 | Tips en lecture seule après publication ; annulation motivée au lieu de suppression | Confiance, track record honnête, traçabilité |
| ADR-07 | Argent en entiers XAF ; dates en `timestamptz` UTC ; affichage en `Africa/Douala` | Aucune erreur d'arrondi ni de fuseau |
| ADR-08 | Session = JWT en cookie httpOnly + ligne `device_sessions` vérifiée à chaque requête | Révocation immédiate, limite d'appareils, pas de jeton partageable en clair |
| ADR-09 | Sections pilotées par la table `sections` | Ajouter ou réordonner une carte sans déploiement |
| ADR-10 | i18n FR/EN dès M1 ; aucune chaîne d'interface en dur | Évite une réécriture douloureuse |
| ADR-11 | Aucune dépendance sans justification écrite ; versions verrouillées par lockfile ; versions LTS | Moins de dette, moins de failles |
| ADR-12 | Migrations SQL versionnées uniquement ; une migration appliquée ne se modifie jamais | Schéma reproductible, aucune retouche manuelle de la production |
| ADR-13 | Validation zod à chaque frontière (entrée API, webhook, variables d'environnement) | Données non fiables rejetées dès l'entrée |

## 4. Invariants non négociables

Chaque invariant est garanti par un mécanisme précis **et** couvert par un test bloquant en CI (matrice §12). Un invariant qui n'a pas de test n'existe pas.

| ID | Règle | Garantie |
|---|---|---|
| INV-01 | Le client ne peut jamais activer ni prolonger un abonnement | Seule `fn_confirm_payment` écrit `subscriptions` ; aucun grant client |
| INV-02 | Aucun contenu VIP dans le code, le HTML statique, le bundle ou un cache public | Servi par `/api/tips` après contrôle serveur ; test canari sur les artefacts de build |
| INV-03 | Aucun numéro en clair en base, logs ou payloads stockés | HMAC ; le relais retire le numéro des événements ; filtre de logs |
| INV-04 | Un paiement est traité au plus une fois | `order_id` PK, `SELECT FOR UPDATE`, états terminaux |
| INV-05 | Le montant confirmé par le prestataire égale le montant attendu | `verifyPayment` puis comparaison avant activation |
| INV-06 | Un tip publié n'est ni supprimable ni modifiable (pronostic, cotes, équipes, horaire) | Triggers `BEFORE UPDATE/DELETE` sur `tips` et `tip_legs` |
| INV-07 | Toute écriture admin est journalisée ; le journal est en ajout seul | Fonctions `admin_*` écrivent l'audit ; trigger bloque UPDATE/DELETE |
| INV-08 | RLS activée et `FORCE` sur toutes les tables de `public`, aucun grant à `anon` ni `authenticated` | Test pgTAP qui boucle sur le catalogue |
| INV-09 | `service_role`, pepper, clés API ne quittent jamais le serveur | Variables serveur uniquement ; scan du bundle et gitleaks en CI |
| INV-10 | Argent en entiers, jamais en flottants | Types `integer`, règle ESLint, revue |
| INV-11 | Une commission naît d'un paiement confirmé, une seule par paiement | `payment_order_id UNIQUE`, création dans `fn_confirm_payment` |
| INV-12 | Un numéro n'a qu'un seul parrain à vie ; pas d'auto-parrainage | PK de `referrals` ; contrôle dans la fonction |
| INV-13 | Deux sessions d'appareil actives au maximum par abonné | `fn_create_session` verrouille et révoque la plus ancienne |
| INV-14 | Toute action admin exige rôle et MFA (aal2) | Garde centralisée, jamais répétée à la main |
| INV-15 | Chaque lecture VIP revérifie en base expiration, révocation et bannissement | Pas de confiance dans le JWT seul |

## 5. Dépôt, environnements et secrets

```
pronostics/
  apps/web/            PWA utilisateur (Next.js App Router)      tonapp.app
  apps/admin/          Espace admin (Next.js)                    admin.tonapp.app
  packages/shared/     Schémas zod, types, constantes (plans, règles)
  packages/ui/         Composants et design tokens
  packages/config/     tsconfig, eslint, prettier
  supabase/migrations/ Migrations SQL (source de vérité du schéma)
  supabase/functions/  Edge Functions (un dossier par fonction)
  supabase/tests/      Tests pgTAP (RLS, triggers, fonctions)
  supabase/seed.sql    Données de dev uniquement (aucun vrai contenu VIP)
  relay/               Service VPS (Node LTS + TypeScript) : paiement et webhooks
  docs/                BLUEPRINT.md, ADR/, runbooks/
  AGENTS.md            Règles pour agents IA (Annexe A)
  .github/workflows/   CI
```

| Environnement | Supabase | Paiement | Usage |
|---|---|---|---|
| local | `supabase start` (Docker) | `MockPaymentProvider` | Développement et CI |
| staging | Projet séparé | MoneyFusion sandbox | Recette, tests e2e, répétition de charge |
| production | Projet Pro | MoneyFusion production | Déploiement après validation manuelle |

| Secret | Où il vit | Usage |
|---|---|---|
| `PHONE_HMAC_PEPPER` | Serveur web et Edge Functions | Identité des abonnés (HMAC) |
| `JWT_SIGNING_SECRET` | Serveur web et Edge Functions | Signature des sessions (en-tête `kid` pour la rotation) |
| `WATERMARK_SECRET` | Serveur web et Edge Functions | Code de filigrane |
| `RELAY_SHARED_SECRET` | Edge Functions et relais | Signature des appels entre eux |
| `MONEYFUSION_API_KEY` | Relais uniquement | Appels à l'API de paiement |
| `SUPABASE_SERVICE_ROLE_KEY` | Serveur web et Edge Functions, jamais le relais | Accès base côté serveur |
| `VAPID_PRIVATE_KEY` | Serveur web | Web Push |

Chaque application valide ses variables d'environnement avec zod au démarrage et refuse de démarrer si une valeur manque. Un fichier `.env.example` sans secret est versionné.

## 6. Schéma de base de données

Les blocs suivants sont à copier dans des migrations, **dans cet ordre** (ordre de dépendance). Les noms de colonnes et contraintes font foi.

> Implémentation : `supabase/migrations/` (M0). Les blocs ci-dessous restent la référence.

### 6.1 Types et offres

```sql
create extension if not exists pgcrypto;
create type plan_code as enum ('weekly', 'monthly');
create type payment_status as enum ('pending','confirmed','failed','expired','refunded');
create type tier as enum ('free', 'vip');
create type tip_status as enum ('draft', 'scheduled', 'published', 'cancelled');
create type result_status as enum ('pending', 'won', 'lost', 'void');
create type commission_status as enum ('pending','available','frozen','paid','void');
create table plans (
  code          plan_code primary key,
  price_xaf     integer not null check (price_xaf > 0),
  duration_days integer not null check (duration_days > 0),
  plan_weeks    integer not null check (plan_weeks > 0),
  active        boolean not null default true
);
insert into plans values ('weekly', 600, 7, 1, true), ('monthly', 2000, 30, 4, true);
```

### 6.2 Parrainage

```sql
create table referral_codes (
  code               text primary key check (code ~ '^[A-Z0-9]{3,20}$'),
  owner_name         text not null,
  kind               text not null check (kind in ('creator','ambassador')),
  owner_phone_hash   bytea check (owner_phone_hash is null or octet_length(owner_phone_hash) = 32),
  payout_contact_enc bytea,                -- chiffré applicativement, jamais en clair
  first_pct          numeric(5,2),         -- creator : % du 1er paiement
  renewal_pct        numeric(5,2),         -- creator : % par semaine renouvelée
  first_flat_weekly_xaf   integer,         -- ambassador
  first_flat_monthly_xaf  integer,
  renewal_flat_weekly_xaf integer,
  cap_weeks          smallint not null check (cap_weeks > 0),
  active             boolean not null default true,
  created_at         timestamptz not null default now(),
  check ( (kind = 'creator' and first_pct is not null and renewal_pct is not null)
       or (kind = 'ambassador' and first_flat_weekly_xaf is not null
           and first_flat_monthly_xaf is not null and renewal_flat_weekly_xaf is not null) )
);
create table referrals (
  referred_phone_hash bytea primary key check (octet_length(referred_phone_hash) = 32),
  referrer_code       text not null references referral_codes(code),
  weeks_credited      smallint not null default 0 check (weeks_credited >= 0),
  created_at          timestamptz not null default now()
);  -- PK = un numéro, un seul parrain à vie (INV-12)
create table payouts (
  id           uuid primary key default gen_random_uuid(),
  code         text not null references referral_codes(code),
  amount_xaf   integer not null check (amount_xaf > 0),
  status       text not null default 'requested' check (status in ('requested','paid','failed')),
  provider_ref text,
  created_by   uuid not null,
  created_at   timestamptz not null default now(),
  paid_at      timestamptz
);
```

### 6.3 Abonnements et paiements

```sql
create table subscriptions (
  phone_hash bytea primary key check (octet_length(phone_hash) = 32),
  expires_at timestamptz not null,
  banned_at  timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);  -- pas de colonne status : actif = banned_at is null and now() < expires_at + grâce
create table payments (
  order_id     uuid primary key default gen_random_uuid(),   -- clé d'idempotence
  phone_hash   bytea not null check (octet_length(phone_hash) = 32),
  plan         plan_code not null references plans(code),
  amount_xaf   integer not null check (amount_xaf > 0),      -- figé à la création
  ref_code     text references referral_codes(code),
  status       payment_status not null default 'pending',
  provider     text not null default 'moneyfusion',
  provider_ref text,
  claimed_at   timestamptz,    -- 1re récupération de session ; ensuite : récupération de compte
  confirmed_at timestamptz,
  created_at   timestamptz not null default now(),
  unique (provider, provider_ref)
);
create index on payments (phone_hash, created_at desc);
create index on payments (status, created_at) where status = 'pending';
create table webhook_events (
  id           bigint generated always as identity primary key,
  provider     text not null,
  dedupe_key   text not null,
  payload      jsonb not null,          -- SANS numéro de téléphone (le relais le retire)
  received_at  timestamptz not null default now(),
  processed_at timestamptz,
  error        text,
  unique (provider, dedupe_key)
);
```

### 6.4 Commissions

```sql
create table commissions (
  id               uuid primary key default gen_random_uuid(),
  payment_order_id uuid not null unique references payments(order_id),   -- INV-11
  code             text not null references referral_codes(code),
  amount_xaf       integer not null check (amount_xaf >= 0),
  weeks            smallint not null check (weeks > 0),
  status           commission_status not null default 'pending',
  available_at     timestamptz not null,
  payout_id        uuid references payouts(id),
  created_at       timestamptz not null default now(),
  check (status <> 'paid' or payout_id is not null)
);
```

### 6.5 Contenu : sections, tips, matchs

```sql
create table sections (
  slug           text primary key check (slug ~ '^[a-z0-9-]+$'),
  tier           tier not null,
  kind           text not null default 'tips' check (kind in ('tips','page')),
  title          jsonb not null,                 -- {"fr": "...", "en": "..."}
  icon           text not null,
  sort_order     integer not null default 0,
  min_total_odds numeric(7,2),                   -- ex. 50 pour « +50 Odds VIP »
  active         boolean not null default true
);
create table tips (                              -- un « ticket » : 1 match ou un combiné
  id               uuid primary key default gen_random_uuid(),
  section_slug     text not null references sections(slug),
  status           tip_status not null default 'draft',
  publish_at       timestamptz,
  published_at     timestamptz,
  confidence       smallint check (confidence between 1 and 5),
  analysis         text,
  result           result_status not null default 'pending',   -- dérivé des matchs (§7.5)
  cancelled_reason text,
  created_by       uuid not null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (status <> 'cancelled' or cancelled_reason is not null),
  check (status <> 'scheduled' or publish_at is not null),
  check (status <> 'published' or published_at is not null)
);
create index on tips (section_slug, status, published_at desc);
create table tip_legs (                          -- un match (leg) d'un ticket
  id          uuid primary key default gen_random_uuid(),
  tip_id      uuid not null references tips(id) on delete restrict,
  position    smallint not null check (position > 0),
  sport       text not null check (sport in ('football','basketball')),
  competition text not null,
  home        text not null,
  away        text not null,
  kickoff_at  timestamptz not null,
  market      text not null check (market in ('1x2','double_chance','over_under','btts',
                                              'correct_score','htft','handicap','other')),
  pick        text not null,
  odds        numeric(7,3) not null check (odds > 1),
  result      result_status not null default 'pending',
  final_score text,
  unique (tip_id, position)
);
```

### 6.6 Sessions, administration, audit

```sql
create table device_sessions (
  id           uuid primary key default gen_random_uuid(),
  phone_hash   bytea not null references subscriptions(phone_hash),
  label        text,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at   timestamptz
);
create index on device_sessions (phone_hash) where revoked_at is null;
create table admin_users (
  user_id    uuid primary key references auth.users(id) on delete restrict,
  role       text not null check (role in ('super_admin','editor','support')),
  created_at timestamptz not null default now()
);
create table admin_audit_log (
  id          bigint generated always as identity primary key,
  admin_id    uuid not null,
  action      text not null,
  entity      text not null,
  entity_id   text,
  before_data jsonb,
  after_data  jsonb,
  ip          inet,
  at          timestamptz not null default now()
);  -- trigger BEFORE UPDATE OR DELETE : raise exception (INV-07)
```

### 6.7 Verrouillage d'accès (à répéter pour chaque table)

```sql
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter table payments enable row level security;
alter table payments force row level security;
revoke all on payments from anon, authenticated;
-- Aucune policy : seul le serveur (service_role) y accède. La CI vérifie qu'aucune table n'est oubliée.
```

### 6.8 Autres tables et réglages

| Table | Contenu |
|---|---|
| `push_subscriptions` | `id`, `phone_hash`, `endpoint` (unique), `keys`, `platform`, `created_at` |
| `notifications` | `id`, `kind`, `title`, `body`, `audience`, `scheduled_at`, `sent_at`, `created_by` |
| `rate_limits` | `key`, `window_start`, `hits` ; fonction atomique `rate_limit_hit(key, limit, window)` |
| `settings` | `key` (PK), `value` (jsonb), clés ci-dessous |
| Vue `creator_stats` | Par code : filleuls actifs, chiffre d'affaires généré, commissions par statut |
| Vue `track_record` | Taux de réussite 7 jours, 30 jours, global, calculé sur les tips réglés |

| Clé `settings` | Défaut | Rôle |
|---|---|---|
| `grace_hours` | 12 | Accès conservé après expiration (§16, O-04) |
| `commission_retention_days` | 7 | Délai avant qu'une commission devienne disponible |
| `min_payout_xaf` | 3000 | Seuil de versement |
| `max_devices` | 2 | Sessions d'appareil actives par abonné |
| `kickoff_buffer_minutes` | 5 | Délai minimal entre publication et premier coup d'envoi |
| `pending_payment_ttl_minutes` | 30 | Après ce délai, un paiement en attente passe à expiré |
| `maintenance`, `banner` | false, null | Mode maintenance et annonce |
| `content_version` | 0 | Compteur incrémenté à chaque publication ou annulation (invalidation de cache) |

## 7. Règles métier

### 7.1 Cycle de vie d'un paiement

| De | Vers | Condition |
|---|---|---|
| pending | confirmed | Webhook reçu puis statut vérifié auprès du prestataire, montant identique |
| pending | failed | Le prestataire indique un échec |
| pending | expired | Plus de `pending_payment_ttl_minutes` sans confirmation (tâche planifiée) |
| expired | confirmed | Confirmation tardive du prestataire : l'argent est reçu, on active et on journalise `late_confirmation` |
| confirmed | refunded | Action admin avec motif ; les commissions liées passent à `void` |

### 7.2 Confirmation d'un paiement : `fn_confirm_payment`

Fonction SQL unique, `SECURITY DEFINER`, **une seule transaction** (tout ou rien). Aucun autre chemin de code n'a le droit d'écrire `subscriptions` ni `commissions`.

1. Verrouiller la ligne : `SELECT ... FROM payments WHERE order_id = $1 FOR UPDATE`.
2. Si le statut est déjà `confirmed` : ne rien faire, retourner `already_processed` (idempotence, INV-04).
3. Si le montant vérifié diffère de `amount_xaf` : laisser `pending`, journaliser l'anomalie, retourner `amount_mismatch` (INV-05) et déclencher une alerte.
4. Marquer `confirmed`, renseigner `confirmed_at` et `provider_ref`.
5. Mettre à jour l'abonnement : `nouvelle_expiration = max(now(), expiration_actuelle) + duration_days`. Payer avant l'expiration ajoute donc la durée sans perte.
6. Appliquer le parrainage et créer la commission (§7.4) dans la même transaction.
7. Retourner `confirmed`. Les effets de bord (notification, bump de `content_version` non concerné) se font après le commit.

### 7.3 Abonnement actif

Un abonné a accès si `banned_at is null` et `now() < expires_at + grace_hours`. Aucune colonne de statut stockée : l'état se calcule toujours depuis `expires_at`. Un bannissement coupe l'accès immédiatement.

### 7.4 Parrainage et commissions

- **Choix du parrain** : si `referrals` contient déjà le numéro, c'est ce parrain (le code du paiement est ignoré). Sinon, si le paiement porte un `ref_code` actif dont `owner_phone_hash` n'est pas le numéro payeur, créer la ligne `referrals`. Sinon, aucune commission.
- **Semaines créditables** : `restant = cap_weeks - weeks_credited` ; si `restant <= 0`, aucune commission. `w = min(plan_weeks, restant)`.
- **Créateur** : premier paiement (`weeks_credited = 0`) `floor(montant × first_pct/100 × w/plan_weeks)` ; renouvellements `floor(montant × renewal_pct/100 × w/plan_weeks)`.
- **Ambassadeur** : premier paiement forfait (`first_flat_weekly_xaf` ou `first_flat_monthly_xaf` selon l'offre) × `w/plan_weeks`, arrondi à l'inférieur ; renouvellements `renewal_flat_weekly_xaf × w`.
- Verrouiller la ligne `referrals` (`FOR UPDATE`), insérer la commission en `pending` avec `available_at = confirmed_at + commission_retention_days`, puis `weeks_credited += w`.
- **Statuts** : `pending` devient `available` à l'échéance (tâche horaire) ; `frozen` tant que le parrain concerné n'a pas d'abonnement actif (§16, O-03) et revient à son état normal à la réactivation ; `void` si le paiement est remboursé ; `paid` quand le versement est marqué payé.
- **Versement** : possible si la somme des commissions `available` d'un code atteint `min_payout_xaf`. Création du versement et rattachement des commissions dans une seule transaction.

| Cas (créateur : 25 % puis 10 %, plafond 6 ; ambassadeur : 150/600 puis 100, plafond 8) | Commission |
|---|---|
| Créateur, hebdo 600, premier paiement | 150 FCFA |
| Créateur, hebdo 600, renouvellement | 60 FCFA |
| Créateur, mensuel 2 000, premier paiement (w = 4) | 500 FCFA |
| Créateur, mensuel renouvelé juste après (restant 2, w = 2) | 100 FCFA |
| Ambassadeur, hebdo, premier paiement / renouvellement | 150 FCFA / 100 FCFA |
| Ambassadeur, mensuel, premier paiement / renouvellement (w = 4) | 600 FCFA / 400 FCFA |

### 7.5 Tips, matchs et résultats

| État | Transitions autorisées | Modifiable ? |
|---|---|---|
| draft | scheduled, published, suppression | Tout |
| scheduled | published (tâche à la minute), draft | Tout |
| published | cancelled (motif obligatoire) | Seulement `analysis` (tracé dans l'audit). Jamais pronostic, cotes, équipes, horaire (INV-06) |
| cancelled | aucune | Non |

- **Publication** : refuser si zéro match, si un coup d'envoi est antérieur à `now() + kickoff_buffer_minutes`, ou si la section est de type `page`. Si la cote totale (produit des cotes) est inférieure à `min_total_odds` de la section, avertissement bloquant, forçable par le super admin (§16, O-11).
- **Effets** : incrémenter `content_version`, invalider le cache par tag, envoyer la notification si la case est cochée.
- **Règlement** : l'admin règle chaque match (won, lost, void, score) après son coup d'envoi. Résultat du ticket, recalculé par trigger : un match perdu donne **lost** ; sinon, si tous les matchs sont void, **void** ; sinon, s'il reste un match en attente, **pending** ; sinon **won** (les matchs void sont ignorés).
- **Correction d'un résultat déjà réglé** : autorisée avec motif obligatoire et trace d'audit.
- Un brouillon est supprimable ; la suppression ne s'applique qu'à `draft` (trigger sur DELETE).

### 7.6 Sessions et filigrane

- Après confirmation, la page `/pay/return` interroge le statut. Au premier `confirmed` non réclamé (`claimed_at is null`), le serveur crée la session et pose le cookie. Les appels suivants avec la même commande ne recréent rien : il faut alors passer par la récupération de compte.
- `fn_create_session` verrouille l'abonné ; s'il a déjà `max_devices` sessions actives, la plus ancienne est révoquée.
- JWT : claims `sid` (id de session), `wm` (code de filigrane), `iat`, `exp` (90 jours glissants). La vérité reste en base : à chaque appel protégé, vérifier signature, session non révoquée, abonné non banni, expiration + grâce. Mettre à jour `last_seen_at` au plus une fois par 10 minutes.
- Filigrane : `wm = base32(HMAC(WATERMARK_SECRET, sid))[0:8]`, affiché en texte discret répété en diagonale sur chaque tip. Il dissuade, il n'empêche pas.
- Cookie : `__Host-` préfixe, `httpOnly`, `Secure`, `SameSite=Lax`.

### 7.7 Tâches planifiées

| Tâche | Fréquence | Rôle |
|---|---|---|
| `publish-scheduled` | Chaque minute | Publie les tips programmés échus, incrémente `content_version` |
| `expire-pending-payments` | 15 min | pending → expired après le TTL |
| `release-commissions` | Horaire | pending → available après la rétention |
| `sync-frozen` | Quotidienne | Gèle ou dégèle selon l'abonnement des parrains concernés |
| `expiry-reminders` | Quotidienne, 17:00 Africa/Douala | Rappels J-2 et J-0 (push) |
| `reconcile-payments` | Quotidienne | Signale les paiements pending anciens ; compare avec le prestataire si son API le permet |
| `cleanup` | Hebdomadaire | Purge les sessions révoquées anciennes et les événements traités |

## 8. Contrats d'API

Toute route a un **schéma zod d'entrée et de sortie** dans `packages/shared`, un test d'autorisation et des erreurs normalisées (`{ error: { code, message } }`, sans fuite d'information interne).

### 8.1 Routes publiques (BFF Next.js)

| Route | Accès | Entrée → sortie | Limite |
|---|---|---|---|
| `GET /api/sections` | Public | → sections actives (titres i18n, icône, tier, verrouillé ou non) | Cache 60 s |
| `GET /api/tips?section=` | Session si VIP | slug → tips publiés (matchs, cote totale, résultat, `wm`). VIP sans accès : 402 `{ locked, plans }` sans aucun contenu | 60/min par session |
| `POST /api/payments` | Public | `{ phone, plan, promoCode? }` → `{ orderId, paymentUrl }` | 5/min par IP, 3/min par numéro |
| `GET /api/payments/{id}/status` | orderId secret | → `{ status }` ; au 1er `confirmed` non réclamé, crée la session | 30/min par IP |
| `POST /api/recover/start` | Public | `{ phone }` → `{ challengeId }` | 3/heure par numéro |
| `POST /api/recover/verify` | Challenge | `{ challengeId, proof }` → pose le cookie | 5/heure |
| `GET /api/me` | Session | → `{ expiresAt, plan, devices[] }` | |
| `POST /api/me/devices/{id}/revoke` | Session | → 204 | |
| `POST /api/push/subscribe` | Session | `{ subscription }` → 204 | |
| `GET /api/track-record` | Public | → taux 7 j, 30 j, global, derniers résultats | Cache 5 min |
| `GET /c/{code}` | Public | Pose le cookie `ref` (httpOnly, 30 jours) puis redirige vers `/`. Code inconnu : ignoré en silence | |

### 8.2 Webhook (Edge Function, hors BFF)

| Route | Accès | Entrée → sortie |
|---|---|---|
| `POST /functions/payment-webhook` | Signature HMAC du relais, horodatage de moins de 5 min | `{ orderId, providerRef, status, amountXaf }` (sans numéro) → stocke dans `webhook_events` (clé de dédoublonnage), appelle `fn_confirm_payment`, répond 200 même pour un rejeu |

### 8.3 Espace admin (BFF `apps/admin`, Supabase Auth + MFA)

| Module | Actions | Rôles |
|---|---|---|
| Tips | Créer, éditer un brouillon, programmer, publier, annuler (motif), dupliquer, saisie en lot, régler un match | super_admin, editor |
| Sections | Titres, icône, ordre, activation, seuil de cote | super_admin |
| Abonnés | Rechercher (HMAC du numéro saisi), offrir des jours (motif), révoquer une session | super_admin, support |
| Abonnés (sensible) | Retirer des jours, bannir | super_admin |
| Paiements | Lister, re-vérifier auprès du prestataire, rembourser (journal) | super_admin (lecture : support) |
| Codes promo | Créer, modifier, activer ou désactiver | super_admin |
| Commissions et versements | Lister, créer un versement, le marquer payé | super_admin |
| Notifications | Envoyer, programmer, choisir l'audience | super_admin, editor |
| Paramètres | Prix des offres, grâce, maintenance, bannière | super_admin |
| Tableau de bord et audit | Indicateurs, journal d'audit | super_admin (support : indicateurs limités) |

Toute action admin passe par une fonction `admin_*` qui (1) vérifie rôle et MFA, (2) exécute, (3) écrit l'audit avec valeurs avant et après, dans la même transaction (INV-07, INV-14).

## 9. Service relais de paiement (VPS à IP fixe)

> **Caduc depuis le 2026-12-15** : remplacé par Fapshi en paiement direct, sans relais (voir l'amendement du §0).

```ts
export interface CreatePaymentInput {
  orderId: string;                    // notre clé d'idempotence
  amountXaf: number;                  // entier
  phone: string;                      // E.164, transmis au prestataire, jamais journalisé
  returnUrl: string;
  webhookUrl: string;
  metadata: Record<string, string>;   // ex. { refCode }
}
export interface PaymentProvider {
  createPayment(i: CreatePaymentInput): Promise<{ providerRef: string; paymentUrl: string }>;
  verifyPayment(providerRef: string): Promise<{
    status: 'pending' | 'confirmed' | 'failed';
    amountXaf: number;
  }>;
}
```

- **Appels Edge Function vers relais** : en-têtes `X-Timestamp` et `X-Signature = HMAC-SHA256(RELAY_SHARED_SECRET, timestamp + '.' + corps)`. Rejeter au-delà de 5 minutes, comparer en temps constant.
- **Webhook MoneyFusion vers relais** : répondre vite en 2xx après enregistrement. **Ne jamais croire le corps du webhook** : appeler `verifyPayment(providerRef)`, comparer montant et référence, puis transmettre à Supabase un événement signé **sans numéro de téléphone**.
- **Nouvelles tentatives** vers Supabase : 1 min, 5 min, 30 min, 2 h, puis alerte au-delà de 24 h. Le traitement est idempotent, un rejeu est sans effet.
- Endpoints du relais : création de paiement, réception du webhook, `GET /healthz`. Le relais ne détient ni `service_role` ni accès direct à la base.
- **API MoneyFusion** : l'agent DOIT implémenter d'après la documentation officielle et la sandbox. Il NE DOIT PAS deviner de noms de champs ; tout point incertain est marqué `TODO(doc)` et remonté (§15).
- `MockPaymentProvider` obligatoire dès M0 avec un simulateur : succès, échec, rejeu ×10, montant erroné, confirmation tardive, délai.
- Disponibilité : service géré par un superviseur de processus, redémarrage automatique, journaux structurés, VPS de secours ou image prête à redéployer.

## 10. Sécurité et confidentialité

| Domaine | Exigence |
|---|---|
| En-têtes | CSP stricte avec nonces, HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `frame-ancestors 'none'` (surtout l'admin) |
| Cookies et CSRF | Cookies httpOnly, Secure, SameSite=Lax ; toutes les mutations vérifient `Origin` et exigent un en-tête personnalisé |
| CORS | Edge Functions fermées aux navigateurs ; appels depuis les serveurs uniquement |
| Entrées | zod partout, taille maximale du corps (16 Ko par défaut), erreurs génériques |
| XSS | Pas de `dangerouslySetInnerHTML` ; le texte d'analyse est rendu en texte ou en Markdown assaini |
| Secrets | Jamais dans le dépôt ; `gitleaks` en CI ; procédure de rotation documentée |
| Journaux | JSON structuré avec identifiant de corrélation (`order_id`, `sid`) ; jamais de numéro, de JWT ni de secret |
| Rate limiting | Limites du §8 ; verrouillage temporaire de la connexion admin après 5 échecs |
| Admin | MFA obligatoire (aal2), session 8 h, déconnexion après 30 min d'inactivité, alerte nouvel appareil |
| Dépendances | `pnpm audit` bloquant au niveau élevé ou critique ; mises à jour automatiques via Renovate ou Dependabot |
| Sauvegardes | Sauvegardes quotidiennes Supabase ; export chiffré hebdomadaire hors plateforme de `payments`, `subscriptions`, `commissions` ; test de restauration trimestriel |
| Données personnelles | Minimisation ; durées de conservation à fixer avec le juriste (§16, O-12) ; numéros WhatsApp uniquement chiffrés et avec consentement |
| Abus | Liste de bannissement ; alertes sur nombre anormal de numéros par IP ou appareil ; bannissement manuel via l'admin |

## 11. PWA, performance, i18n, accessibilité

- **PWA** : manifeste complet (icônes maskable, `display: standalone`, couleur de thème), service worker avec une bibliothèque maintenue. Stratégie : coquille et assets statiques en cache d'abord ; `/api/*` en réseau uniquement ; **jamais** de réponse authentifiée dans le Cache Storage ; page « hors connexion » claire.
- **Installation** : invite native sur Android ; guide « Ajouter à l'écran d'accueil » sur iOS ; détection du navigateur intégré de TikTok (marqueurs du user-agent à vérifier sur appareil réel) avec bouton « Ouvrir dans le navigateur » qui conserve le code créateur dans l'URL.
- **Budgets** (mobile milieu de gamme, 4G) : LCP ≤ 2,5 s, CLS ≤ 0,1, JavaScript initial ≤ 170 Ko gzip pour `/`, score Lighthouse mobile ≥ 90. Une régression bloque la CI.
- **i18n** : français par défaut, anglais disponible, détection du navigateur puis choix dans Réglages ; messages en fichiers JSON ; formats `Intl` ; montants au format « 2 000 FCFA ».
- **Accessibilité** : cibles tactiles ≥ 44 px, contraste AA, libellés et focus visibles, jamais d'information portée par la couleur seule (gagné et perdu = icône et texte).
- **Notifications** : Web Push (VAPID) sur Android ; sur iOS uniquement si la PWA est installée (iOS 16.4 et plus). Rappels J-2 et J-0, notification de nouveau tip.

## 12. Stratégie de tests

Objectif : **100 % des invariants (§4) testés**, pas un pourcentage de couverture. Outils recommandés : Vitest (unitaire), pgTAP (base de données), Playwright (e2e), k6 (charge). Tous les tests marqués « bloquant » empêchent la fusion.

| ID | Test | Niveau | Invariant |
|---|---|---|---|
| T-01 | Rejeu du webhook ×10 : une seule activation, une seule commission | pgTAP + intégration | INV-01, 04, 11 |
| T-02 | Montant différent : reste pending, anomalie journalisée | Intégration | INV-05 |
| T-03 | `anon` et `authenticated` ne peuvent lire ni écrire aucune table de `public` ; RLS et FORCE actives partout | pgTAP | INV-01, 08 |
| T-04 | `/api/tips` : sans cookie 402 ; abonnement expiré (hors grâce) 402 ; session révoquée 401 ; banni 403 | Intégration | INV-15 |
| T-05 | Une chaîne canari du seed VIP est absente de tout artefact de build et du HTML servi | CI (grep) | INV-02 |
| T-06 | La 3e session révoque la plus ancienne | pgTAP | INV-13 |
| T-07 | Tip publié : DELETE refusé, UPDATE du pronostic ou des cotes refusé, annulation sans motif refusée | pgTAP | INV-06 |
| T-08 | Résultat de ticket : combiné avec un perdu = lost ; tous void = void ; un pending = pending ; sinon won | pgTAP | §7.5 |
| T-09 | Paiement avant expiration cumule la durée ; après expiration repart de maintenant | pgTAP | §7.2 |
| T-10 | Parrainage : second code ignoré, auto-parrainage refusé, plafond respecté, arrondis et exemples du §7.4 | pgTAP | INV-11, 12 |
| T-11 | Chaque fonction `admin_*` écrit une ligne d'audit ; le journal refuse UPDATE et DELETE | pgTAP | INV-07 |
| T-12 | Un éditeur reçoit 403 sur paiements, abonnés et paramètres ; un support ne peut pas bannir | Intégration | INV-14 |
| T-13 | Un administrateur sans MFA (aal1) est refusé partout | Intégration | INV-14 |
| T-14 | Dépassement de limite : 429 sur paiements, récupération, connexion admin | Intégration | §8 |
| T-15 | Parcours e2e : lien créateur, paiement mock, webhook, VIP débloqué, tip avec filigrane visible | Playwright | Ensemble |
| T-16 | Lighthouse mobile ≥ 90 ; coquille disponible hors-ligne | CI | §11 |
| T-17 | Heures de match affichées en Africa/Douala | Unitaire | ADR-07 |
| T-18 | Un tip programmé est publié en moins de 60 s et incrémente `content_version` | Intégration | §7.7 |
| T-19 | Le cache de `/api/tips` n'est jamais servi à un non-abonné | Intégration | INV-02 |
| T-20 | Aucun numéro en clair dans le schéma, les journaux de test ni `webhook_events` | CI (grep) | INV-03 |
| T-21 | Le bundle client ne contient aucun secret ni `service_role` | CI (grep) | INV-09 |

## 13. CI/CD et exploitation

| Étape | Contenu | Bloquant |
|---|---|---|
| Qualité | `lint`, `typecheck`, `prettier --check`, `gitleaks`, `pnpm audit` | Oui |
| Base de données | `supabase start`, migrations de zéro, `db:test` (pgTAP), vérification du seed | Oui |
| Tests | Unitaires, intégration, build, tests canari (T-05, T-20, T-21) | Oui |
| E2E | Playwright sur staging ou conteneurs (T-15, T-16) | Oui avant fusion sur `main` |
| Déploiement | Vercel automatique vers staging ; production après validation manuelle ; `supabase db push` en production par action manuelle | Oui |

- **Branches** : `main` protégée, pull request obligatoire, une tranche verticale par PR, commits au format conventionnel.
- **Observabilité** : journaux JSON avec identifiant de corrélation ; alertes e-mail sur relais injoignable (`/healthz`), webhooks en échec, paiements pending anciens, taux d'échec de paiement, erreurs 5xx.
- **Runbooks** (dossier `docs/runbooks/`) : webhook perdu, relais en panne, retour arrière d'une migration, rotation d'un secret, incident de paiement, sauvegarde et restauration.
- **Pic TikTok** : Supabase Pro et pool de connexions avant la vidéo, prévenir MoneyFusion 48 h avant, test de charge sur `/api/tips` (cache) et la création de paiement, surveillance renforcée pendant 48 h.

## 14. Plan de construction par tranches

Une tranche = un milestone = une ou plusieurs PR, terminée uniquement quand ses critères sont verts. On ne démarre pas la suivante avant.

| Milestone | Portée | Terminé quand |
|---|---|---|
| M0 Fondations | Monorepo, CI, lint, typecheck, variables validées, Supabase local, toutes les migrations du §6, RLS, `MockPaymentProvider` (squelette), `AGENTS.md` | CI verte sur PR vide ; T-03 passe ; `pnpm db:reset` reproductible |
| M1 Lecture publique | Sections seed, `GET /api/sections` et tips gratuits, hubs Free/VIP/Package/Réglages d'après les captures, i18n FR/EN, coquille PWA, design tokens | T-05, T-16, T-17 verts ; cartes lues depuis la base |
| M2 Admin et tips | Auth admin + MFA, rôles, audit, CRUD tips et matchs, programmation, publication, tâche `publish-scheduled` | T-07, T-08, T-11, T-12, T-13, T-18 verts ; publication mobile en moins de 30 s |
| M3 Paiement | Relais, mock et MoneyFusion sandbox, création de paiement, webhook, `fn_confirm_payment`, statut et réclamation | T-01, T-02, T-09 verts ; paiement mock de bout en bout |
| M4 Accès VIP | Sessions, cookie JWT, `GET /api/tips` VIP, paywall, filigrane, appareils, récupération de compte | T-04, T-06, T-15, T-19 verts |
| M5 Parrainage | `/c/[code]`, `referrals`, commissions, vues, admin codes et versements | T-10 vert ; exemples du §7.4 reproduits |
| M6 Résultats | Règlement des matchs, dérivation du ticket, track record public | T-08 vert ; page publique à jour automatiquement |
| M7 Notifications | Web Push, rappels J-2 et J-0, envoi admin | Push reçu sur Android réel ; rappels planifiés |
| M8 Durcissement | CSP, tests de charge, checklist pentest, sauvegardes et restauration, runbooks, alertes | Charge cible tenue (à fixer avec le trafic prévu) ; restauration testée |
| M9 Pilote | Lancement avec 1 créateur, surveillance 48 h | Prérequis légaux levés (cahier des charges §4) ; indicateurs relevés |

## 15. Règles pour l'agent IA

### 15.1 Toujours

- Lire `AGENTS.md`, les sections du blueprint concernées et le milestone avant d'écrire du code.
- Annoncer un plan court (fichiers, ordre) puis **écrire d'abord les tests** des invariants et règles concernés.
- Avancer en **tranches verticales** : migration, fonction, API, interface, test, dans cet ordre.
- Lancer `lint`, `typecheck`, `test`, `db:test` avant d'annoncer « terminé » ; corriger jusqu'au vert.
- Terminer chaque tranche par : écarts avec le blueprint, hypothèses prises, points à valider.

### 15.2 Jamais

- Désactiver la RLS, ajouter un grant à `anon` ou `authenticated`, ou utiliser `service_role` côté navigateur « pour que ça marche ».
- Mettre un contenu VIP dans le code, le seed public, le HTML statique ou un cache public.
- Écrire `subscriptions` ou `commissions` ailleurs que dans `fn_confirm_payment` et les fonctions `admin_*`.
- Manipuler de l'argent en flottant ; stocker ou journaliser un numéro de téléphone, un JWT ou un secret.
- Modifier une migration déjà appliquée (en créer une nouvelle) ou retoucher la base à la main.
- Deviner les champs d'une API tierce ; ajouter une dépendance sans justification ; contourner un test qui échoue (`skip`, suppression, assouplissement) au lieu de corriger la cause.
- Créer une route sans schéma zod ni test d'autorisation ; coder une chaîne d'interface en dur.

### 15.3 S'arrêter et demander

- Une règle métier est ambiguë ou deux sections se contredisent.
- Un paramètre légal ou financier est en jeu (prix, taux, textes juridiques, durées de conservation).
- Une dépendance nouvelle semble nécessaire, ou un changement touche l'architecture (ADR).
- La documentation d'une API tierce manque ou diffère de ce qui est observé.

### 15.4 Définition de terminé (chaque PR)

- Tests des invariants et règles touchés écrits et verts ; CI entièrement verte.
- Migration versionnée, RLS vérifiée, aucune table sans protection.
- Entrées validées par zod, erreurs normalisées, autorisations testées.
- Aucune chaîne en dur, aucun secret, aucun numéro dans les journaux.
- Budgets de performance respectés (§11) ; `docs/` mis à jour si une décision change.

## 16. Décisions ouvertes (défaut retenu pour construire)

L'agent applique le défaut ci-dessous tant que la décision n'est pas tranchée, en isolant le choix dans un réglage ou une constante pour pouvoir le changer sans refonte.

| ID | Question | Défaut retenu |
|---|---|---|
| O-01 | Nombre de semaines d'un pack mensuel pour les commissions | 4 (`plan_weeks`) |
| O-02 | Le premier paiement compte-t-il dans le plafond de semaines ? | Oui |
| O-03 | Le gel des commissions pour parrain inactif s'applique à qui ? | Ambassadeurs uniquement ; créateurs exemptés (couvert par contrat) |
| O-04 | Période de grâce après expiration | 12 h |
| O-05 | Preuve de possession du numéro pour la récupération | Interface `ProofProvider` ; OTP par WhatsApp ou SMS par défaut ; micro-paiement si MoneyFusion l'autorise |
| O-06 | Nom affiché de l'app (la capture contient « Betting ») | Clé i18n `app.title`, valeur provisoire « Favorite Tips » ; à valider avec le positionnement légal |
| O-07 | Libellé de la 9e carte VIP partiellement visible | Carte `vip-extra-1` inactive |
| O-08 | Lecture hors-ligne des tips VIP | Non en V1 (coquille hors-ligne seulement) ; écart assumé avec le cahier des charges v3.0 |
| O-09 | Sports en V1 | Football et basketball |
| O-10 | Langue par défaut | Français |
| O-11 | Seuil de cote minimum par section (+10, +20, +50) | Avertissement bloquant, forçable par le super admin |
| O-12 | Durées de conservation des données | À fixer avec le juriste ; aucune purge automatique avant décision |

## Annexe A. Modèle d'AGENTS.md

Voir `AGENTS.md` à la racine du dépôt.

## Annexe B. Modèle de prompt de tranche

```
Lis AGENTS.md puis docs/BLUEPRINT.md (sections 4, 6, 7, 8 et le milestone <Mx>).
Objectif : réaliser le milestone <Mx> — <titre>.
Procédure imposée :
1. Résume ta compréhension, liste les fichiers à créer ou modifier, pose tes questions.
2. Écris d'abord les tests concernés (<T-xx>) et constate qu'ils échouent.
3. Migration(s) SQL, puis fonctions ou Edge Functions, puis API BFF, puis interface.
4. Lance lint, typecheck, test, db:test, e2e. Corrige jusqu'au vert.
5. Termine par : écarts avec le blueprint, hypothèses prises, points à valider.
Périmètre : uniquement <Mx>. Ne touche pas aux milestones suivants.
Si une information manque ou si deux règles se contredisent : arrête-toi et demande.
```
