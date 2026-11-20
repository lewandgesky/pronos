# Envoyer le code de récupération par WhatsApp

La page `/recover` envoie un code à 6 chiffres sur le WhatsApp du numéro abonné (O-05, Q-20).
L'envoi passe par l'API WhatsApp Cloud de Meta. Tant que ce runbook n'est pas fait,
`RECOVERY_PROOF=none` et la page répond « pas encore disponible ».

## À faire une fois (Meta)

1. Créer un compte Meta Business, puis une application de type « Business » sur
   developers.facebook.com avec le produit WhatsApp.
2. Ajouter un numéro expéditeur dédié (pas un numéro déjà utilisé dans l'app WhatsApp) et le
   vérifier. Noter son **Phone number ID**.
3. Dans WhatsApp Manager, créer un modèle :
   - catégorie **Authentication**, type de code **Copier le code** ;
   - nom `recovery_code` (minuscules et `_` uniquement) ;
   - langue **Français** (ajouter Anglais si voulu) ;
   - durée de validité du code : 10 minutes (celle de l'app).
   Attendre l'approbation (le texte d'un modèle d'authentification est imposé par Meta).
4. Créer un utilisateur système avec la permission `whatsapp_business_messaging` et générer un
   **jeton permanent**. Ne jamais le coller dans le dépôt ni dans un chat.

## Configuration du serveur web

```
RECOVERY_PROOF=whatsapp
WHATSAPP_PHONE_NUMBER_ID=<Phone number ID>
WHATSAPP_ACCESS_TOKEN=<jeton permanent>
WHATSAPP_TEMPLATE_NAME=recovery_code
WHATSAPP_TEMPLATE_LANG=fr
WHATSAPP_API_VERSION=v26.0
```

Le serveur refuse de démarrer si l'un des trois premiers manque.

## Vérifier

Avec un numéro abonné de test : `/recover`, saisir le numéro, recevoir le message WhatsApp,
saisir le code. En cas d'échec d'envoi, la page répond quand même normalement (pour ne pas
révéler qui est abonné) ; le journal serveur affiche
`[recovery] code not sent for challenge … (statut HTTP)`, sans le numéro ni le code.
