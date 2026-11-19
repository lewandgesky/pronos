# Pronostics — PWA d'abonnement

Spécification : [docs/BLUEPRINT.md](docs/BLUEPRINT.md). Règles pour agents : [AGENTS.md](AGENTS.md).

## État

| Milestone           | État                                                         |
| ------------------- | ------------------------------------------------------------ |
| M0 Fondations       | Commité sur main ; CI à confirmer sur GitHub                 |
| M1 Lecture publique | Branche m1-public-reading ; e2e et Lighthouse verts en local |
| M2 à M9             | À faire                                                      |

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

- `packages/shared` : schémas zod, types, interface `PaymentProvider`, validation d'environnement
- `packages/config` : tsconfig de base
- `relay/` : service de paiement (squelette M0 : `/healthz`, `MockPaymentProvider`, logger expurgé)
- `supabase/migrations` : schéma complet du §6 avec RLS forcée partout
- `supabase/tests` : pgTAP (T-03 verrouillage, règles de schéma)
- `apps/web` : PWA Next.js (hubs, sections, offres, réglages, service worker)
- `packages/ui` : design tokens relevés sur les captures et icônes SVG

Sans Docker, l'app tourne sur un contenu en mémoire : créer `apps/web/.env.local` avec `CONTENT_SOURCE=memory`.
