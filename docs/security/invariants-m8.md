# Conformité aux invariants (§4) — état M8, 2026-12-16

Chaque invariant, son mécanisme et le test bloquant en CI qui le prouve. « CI » = exécuté à chaque
pull request et sur `main` (jobs quality, database, e2e).

| ID | Mécanisme | Test(s) bloquant(s) | État |
|---|---|---|---|
| INV-01 Le client ne peut pas activer un abonnement | Seule `fn_confirm_payment` écrit `subscriptions` ; aucun grant client | T-03 (pgTAP 00), pgTAP 08, e2e T-04 (cookie forgé) | ✅ |
| INV-02 Aucun contenu VIP hors serveur | `/api/tips` après contrôle ; `private, no-store` | T-05 (canari : build + HTML servi), T-04, T-19 | ✅ |
| INV-03 Aucun numéro en clair | HMAC ; filtres de journaux ; colonnes `bytea` | T-20 (pgTAP 15, scan des données et des journaux après e2e et charge), T-14 | ✅ (M8) |
| INV-04 Un paiement traité au plus une fois | PK `order_id`, `FOR UPDATE`, états terminaux, dédoublonnage webhook | T-01 (pgTAP 08, Deno), k6 webhook 50/s + contrôle SQL d'une seule activation | ✅ |
| INV-05 Montant confirmé = montant attendu | Relecture Fapshi puis comparaison au prix | T-02, T-09 (pgTAP 08) | ✅ |
| INV-06 Tip publié immuable | Triggers `BEFORE UPDATE/DELETE` | T-07 (pgTAP 04) | ✅ |
| INV-07 Écriture admin journalisée, audit en ajout seul | Fonctions `admin_*` + trigger | T-11, T-12 (pgTAP 06, 12) | ✅ |
| INV-08 RLS + FORCE partout, aucun grant client | Migration de verrouillage, droits par défaut | T-03 (boucle sur le catalogue, pgTAP 00 et 14 pour les fonctions M8) | ✅ |
| INV-09 Secrets jamais côté client | Variables serveur ; `env.ts` hors du point d'entrée commun | T-21 (scan du bundle : noms, motifs et valeurs de la CI), gitleaks | ✅ (M8) |
| INV-10 Argent en entiers | Types `integer`, règle ESLint | pgTAP 01 (types des colonnes), lint | ✅ |
| INV-11 Une commission par paiement confirmé | `payment_order_id UNIQUE`, création dans `fn_confirm_payment` | T-10, T-11 (pgTAP 10, 11) | ✅ |
| INV-12 Un parrain à vie, pas d'auto-parrainage | PK `referrals`, contrôle dans la fonction | T-10 (pgTAP 10) | ✅ |
| INV-13 Deux appareils actifs au maximum | `fn_create_session` verrouille et révoque le plus ancien | T-06 (pgTAP 09) | ✅ |
| INV-14 Admin : rôle + MFA (aal2) | Garde centrale + proxy + revérification SQL | T-12, T-13 (tests d'actions, pgTAP 06) | ✅ (voir I-1, I-2 dans la revue M8) |
| INV-15 Chaque lecture VIP revérifie en base | Pas de confiance dans le JWT seul | T-19, `content/handlers.test.ts` | ✅ |

Tests du §12 : T-01 à T-21 existent tous et tournent en CI (T-20 et T-21 ajoutés en M8).
Limites : voir `attack-review-m8.md`, section 9.
