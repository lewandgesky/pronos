# Dépendances (ADR-11)

Chaque dépendance a une justification écrite. Versions verrouillées par `pnpm-lock.yaml`.

| Paquet | Où | Pourquoi |
|---|---|---|
| `zod` | shared, relay | Validation à chaque frontière (ADR-13), imposée par le blueprint |
| `typescript` (~6.0) | dev | Mode strict (ADR-01). Fixé en 6.0 : typescript-eslint ne supporte pas encore TypeScript 7 (peer `<6.1`) |
| `@types/node` (^24) | dev | Types alignés sur Node 24 LTS (runtime du relais) |
| `vitest` | dev | Tests unitaires, outil recommandé au §12 |
| `eslint`, `@eslint/js`, `typescript-eslint` | dev | Lint typé strict, interdiction de `any` et des flottants pour l'argent (INV-10) |
| `prettier` | dev | Format vérifié en CI (§13) |

## Ajoutées en M1 (apps/web, packages/ui)

| Paquet | Où | Pourquoi |
|---|---|---|
| `next`, `react`, `react-dom` | web | BFF et PWA imposés par l'ADR-02 et le §5 |
| `@supabase/supabase-js` | web (serveur uniquement) | Accès base avec la clé service_role côté serveur (§5) |
| `serwist`, `@serwist/turbopack` | web | Service worker par une bibliothèque maintenue (§11), compatible avec Turbopack (build par défaut de Next 16) |
| `esbuild` | web | Requis par `@serwist/turbopack` pour compiler le service worker |
| `@playwright/test` | web (dev) | Tests e2e, outil recommandé au §12 |
| `@lhci/cli` | web (dev) | T-16 : Lighthouse mobile ≥ 90 et budgets bloquants en CI |
| `@types/react`, `@types/react-dom`, `react` | dev | Types et JSX pour `packages/ui` |

Choix validés le 2026-11-19 : i18n maison (pas de `next-intl`), icônes SVG maison (pas de `lucide-react`).

## Ajoutées en M2 (apps/admin)

| Paquet | Où | Pourquoi |
|---|---|---|
| `next`, `react`, `react-dom`, `@supabase/supabase-js`, `zod` | admin | Mêmes justifications que pour web (BFF admin, §8.3) |
| `@supabase/ssr` | admin | Session Supabase Auth en cookies httpOnly côté serveur, rafraîchie par le proxy Next (validé le 2026-11-20) |

Aucune bibliothèque d'UI ni d'authentification supplémentaire : l'aperçu réutilise `TipCard` de `packages/ui`.

## Ajoutées en M3 (relay)

| Paquet | Où | Pourquoi |
|---|---|---|
| `fastify` | relay | Recommandé par le prompt M3 ; corps brut pour la signature, limite de taille, tests par `inject` |

File d'attente et correspondance référence/commande du relais : `node:sqlite`, intégré à Node 24 (aucune dépendance).

## Volontairement absent

- **Pas de `tsx`/`ts-node`** : Node 24 exécute le TypeScript « effaçable » nativement.
- **Pas de paquet npm `supabase`** : la CLI s'installe à part (Scoop sur Windows, `supabase/setup-cli` en CI),
  ce qui évite un script `postinstall` qui télécharge un binaire.

## Outils hors dépôt

| Outil | Pourquoi |
|---|---|
| Supabase CLI + Docker | `db:start`, `db:reset`, `db:test` (pgTAP) |
| gitleaks | Scan de secrets en CI (§10) |

## M4

Aucune dépendance ajoutée : les JWT de session sont signés et vérifiés avec Web Crypto (HS256), sans `jose`.

## M7

Aucune dépendance ajoutée : le chiffrement des messages Web Push (RFC 8291, aes128gcm) et la
signature VAPID (RFC 8292, ES256) sont faits avec Web Crypto, sans `web-push`. Le chiffrement
reproduit octet par octet l'exemple de l'annexe A de la RFC 8291 (`apps/web/src/server/push/webpush.test.ts`).
