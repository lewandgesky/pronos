# Tests de charge (k6, M8)

Objectifs validés le 2026-12-16 (Q-48, profil « pic TikTok »). Ils tournent dans la CI (job
`load`), sur la stack locale (Supabase local, web en build de production, Fapshi simulé) : jamais
contre Fapshi, ni la sandbox ni la production.

| Script        | Charge                                                             | Objectif                                          |
| ------------- | ------------------------------------------------------------------ | ------------------------------------------------- |
| `tips.js`     | `GET /api/tips` (section gratuite, cache), 200 req/s pendant 2 min | p95 < 300 ms, erreurs < 0,1 %                     |
| `payments.js` | `POST /api/payments`, 20 créations/s pendant 1 min                 | p95 < 800 ms, erreurs < 0,1 %                     |
| `webhook.js`  | webhook Fapshi rejoué 50 fois/s pendant 1 min sur une commande     | p95 < 500 ms, aucune erreur, une seule activation |

Les machines de la CI (2 cœurs) sont plus modestes que la production : un objectif tenu en CI le
sera a fortiori sur Vercel et Supabase Pro. Avant une vidéo TikTok, relancer `tips.js` contre la
préproduction (runbook M9).
