# AGENTS.md — App Pronostics Football VIP

## Mission

Construire une PWA d'abonnement solide, sécurisée et testée.
Source de vérité technique : docs/BLUEPRINT.md. Produit et business : cahier des charges v3.0.
En cas de doute ou d'ambiguïté : demander. Ne jamais inventer.

## Stack

pnpm monorepo, TypeScript strict, Next.js (App Router), Supabase (Postgres, Edge Functions, pgTAP),
Node LTS + TypeScript pour relay/, zod, Vitest, Playwright. Aucune dépendance sans justification
(docs/DEPENDENCIES.md).

## Commandes (à maintenir à jour)

pnpm pilote via corepack : `corepack pnpm <cmd>` si `pnpm` n'est pas dans le PATH.

| Commande                 | Rôle                                                     |
| ------------------------ | -------------------------------------------------------- |
| `pnpm install`           | Installer (lockfile figé en CI : `--frozen-lockfile`)    |
| `pnpm lint`              | ESLint (typescript-eslint strict, règles INV-10)         |
| `pnpm typecheck`         | `tsc` strict sur packages/ et relay/                     |
| `pnpm format:check`      | Prettier                                                 |
| `pnpm test`              | Vitest (unitaires)                                       |
| `pnpm db:start`          | Supabase local (Docker requis)                           |
| `pnpm db:reset`          | Rejoue toutes les migrations depuis zéro + seed          |
| `pnpm db:test`           | pgTAP (`supabase/tests/`)                                |
| `pnpm db:lint`           | Lint SQL Supabase                                        |
| `pnpm relay:dev`         | Relais en local (Node exécute le TypeScript directement) |
| `pnpm e2e`, `pnpm build` | À partir de M1                                           |

## Règles non négociables (BLUEPRINT §4, INV-01 à INV-15)

- Seul fn_confirm_payment écrit subscriptions et commissions. Le client ne s'active jamais.
- Aucun contenu VIP dans le code, le HTML statique ou un cache public.
- RLS + FORCE sur toutes les tables, aucun grant à anon/authenticated, service_role jamais côté client.
- Aucun numéro en clair (HMAC), aucun secret ni JWT dans les logs.
- Argent en entiers XAF ; dates en timestamptz UTC ; affichage Africa/Douala.
- Tips publiés en lecture seule ; toute action admin auditée (rôle + MFA).

## Méthode

1. Lire les sections concernées (§4, §6, §7, §8 et le milestone du §14).
2. Annoncer un plan court et les questions ; attendre la réponse si une décision manque (§15.3).
3. Tests d'abord, puis migration, fonction, API, interface. Une tranche verticale par PR.
4. Lancer lint, typecheck, test, db:test avant de dire « terminé ».
5. Conclure : écarts, hypothèses, points à valider.

## Interdits

Désactiver la RLS ; modifier une migration appliquée ; deviner une API tierce (marquer TODO(doc)) ;
contourner un test ; ajouter une dépendance sans justification ; coder une chaîne d'interface en dur.

## Conventions

Code, tables, commits en anglais (commits conventionnels). Interface via i18n FR/EN.
Validation zod à chaque frontière. Schémas partagés dans packages/shared.
Décisions ouvertes : appliquer les défauts du BLUEPRINT §16, isolés dans des réglages.

## Notes d'implémentation

- Imports TypeScript avec extension `.ts` (`erasableSyntaxOnly`) : Node 24 exécute le code sans build.
  Pas d'`enum` ni de `namespace` TypeScript.
- Nouvelle table dans `public` : `enable` + `force row level security` + `revoke all ... from anon,
authenticated` dans la même migration. T-03 (`supabase/tests/00_access_lockdown.test.sql`) échoue sinon.
- Questions ouvertes remontées pendant la construction : docs/OPEN_QUESTIONS.md.
