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

## Volontairement absent

- **Pas de `tsx`/`ts-node`** : Node 24 exécute le TypeScript « effaçable » nativement.
- **Pas de framework HTTP pour le relais** : `node:http` suffit pour 3 routes (§9).
- **Pas de paquet npm `supabase`** : la CLI s'installe à part (Scoop sur Windows, `supabase/setup-cli` en CI),
  ce qui évite un script `postinstall` qui télécharge un binaire.

## Outils hors dépôt

| Outil | Pourquoi |
|---|---|
| Supabase CLI + Docker | `db:start`, `db:reset`, `db:test` (pgTAP) |
| gitleaks | Scan de secrets en CI (§10) |
