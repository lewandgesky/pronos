# Questions à envoyer au support MoneyFusion

Contexte à donner : application d'abonnement (PWA) au Cameroun, paiement par Mobile Money (MTN et
Orange), montants de 600 et 2 000 FCFA, intégration via l'« API de paiement » (Web API) décrite sur
docs.moneyfusion.net. Le serveur qui appelle l'API a une IP fixe, que nous déclarerons.

Chaque réponse lève un `TODO(doc)` du code (`relay/src/provider/moneyfusion.ts`). Sans ces réponses,
le connecteur réel ne doit pas passer en production (blueprint §9 : ne jamais deviner l'API).

## Montants et frais (le plus important)

1. Dans la réponse de `GET https://pay.moneyfusion.net/paiementNotif/{token}`, le champ `Montant`
   est-il le montant payé par le client (ex. 600), ou ce montant moins les `frais` ? Les deux
   exemples de la documentation (Montant 200 / frais 5, puis Montant 194 / frais 6) ne permettent
   pas de trancher.
2. Les frais sont-ils payés par le client (en plus de 600) ou déduits de ce que nous recevons ?
3. Y a-t-il un montant minimum ou maximum par transaction ?

## Pays, devise, opérateurs

4. Le Cameroun est-il pris en charge en XAF, avec MTN Mobile Money et Orange Money ?
5. La devise se règle-t-elle au niveau du compte ? Aucun champ de devise n'est documenté.
6. Quelles valeurs peut prendre le champ `moyen` (la documentation ne montre que `orange` et `card`) ?

## Format des champs

7. Format attendu de `numeroSend` pour un numéro camerounais : `677123456` (9 chiffres),
   `237677123456`, ou `+237677123456` ?
8. `nomclient` est obligatoire, mais nous ne collectons pas de nom (le numéro est l'identité).
   Une valeur générique (par exemple « Abonné ») est-elle acceptée ?
9. Format attendu de `article` : `[{"abonnement": 600}]` convient-il ?
10. L'URL de création est-elle bien le « lien API » propre à notre application dans le tableau de
    bord ? Faut-il en plus un en-tête d'authentification (clé, jeton) ?

## Webhook

11. Les notifications envoyées à `webhook_url` sont-elles signées (en-tête, secret partagé) ?
    Sinon, depuis quelles IP partent-elles ?
12. Quelle réponse HTTP attendez-vous, et y a-t-il des nouvelles tentatives si notre serveur ne
    répond pas (combien, à quel rythme) ?
13. Les événements `payin.session.completed` et `payin.session.cancelled` sont-ils garantis, ou
    seulement possibles ?

## Test

14. Existe-t-il un mode test (sandbox) ou des numéros de test pour valider l'intégration sans
    paiement réel ? Sinon, quelle procédure recommandez-vous (petit montant réel, remboursement) ?
15. Comment se passe un remboursement (API ou manuel depuis le tableau de bord) ?
