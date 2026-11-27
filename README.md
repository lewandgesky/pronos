# Pronostics — PWA d'abonnement

Spécification : [docs/BLUEPRINT.md](docs/BLUEPRINT.md). Règles pour agents : [AGENTS.md](AGENTS.md).

## État

| Milestone           | État                                                                                                      |
| ------------------- | --------------------------------------------------------------------------------------------------------- |
| M0 Fondations       | Commité sur main ; CI à confirmer sur GitHub                                                              |
| M1 Lecture publique | Branche m1-public-reading ; e2e et Lighthouse verts en local                                              |
| M2 Admin et tips    | Branche m2-admin-tips ; SQL et unitaires verts, auth réelle à vérifier                                    |
| M3 Paiement         | Branche m3-payment ; SQL, unitaires et relais verts, parcours complet à vérifier avec Docker              |
| M4 Accès VIP        | Branche m4-vip-access ; sessions, appareils, filigrane, récupération par WhatsApp (compte Meta à créer)   |
| M5 Parrainage       | Branche m5-referral ; T-10 et T-01 complet verts (SQL local), lien /c/CODE, admin codes et versements     |
| M6 Résultats        | Branche m6-results ; T-08 et track record verts (SQL local), écran À régler, page Nos résultats           |
| M7 Notifications    | Branche m7-notifications ; SQL et unitaires verts ; push à tester sur Android (docs/runbooks/web-push.md) |
| M8 et M9            | À faire                                                                                                   |

## Démarrer

Prérequis : Node 24 LTS, Docker, [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started).

```powershell
corepack pnpm install
corepack pnpm lint; corepack pnpm typecheck; corepack pnpm test
corepack pnpm db:start
corepack pnpm db:reset
corepack pnpm db:test
```

## Arborescence

- `packages/shared` : schémas zod (contenu public et admin), i18n, formats, `PaymentProvider`
- `packages/ui` : design tokens relevés sur les captures, icônes SVG, carte de tip partagée
- `packages/config` : tsconfig de base
- `apps/web` : PWA Next.js (hubs, sections, offres, réglages, service worker)
- `apps/admin` : espace admin Next.js (connexion + TOTP, pronostics, saisie en lot, règlement des résultats, codes de parrainage, commissions et versements)
- `relay/` : service de paiement (squelette M0 : `/healthz`, `MockPaymentProvider`, logger expurgé)
- `supabase/migrations` : schéma du §6, RLS forcée, cycle de vie des tips, fonctions `admin_*`
- `supabase/tests` : pgTAP (verrouillage, règles, tips, résultats, audit, cron)

## Sans Docker (aperçu local)

- Web : `apps/web/.env.local` avec `CONTENT_SOURCE=memory`, puis build et start.
- Admin : `apps/admin/.env.development.local` avec `ADMIN_DEV_MODE=super_admin` (ou `editor`,
  `support`), puis `corepack pnpm --filter @pronostics/admin dev`. Admin fictif et base en mémoire,
  refusés hors `next dev`. La vraie connexion et les vraies règles se testent avec Supabase.

Premier super admin : [docs/runbooks/create-super-admin.md](docs/runbooks/create-super-admin.md).
