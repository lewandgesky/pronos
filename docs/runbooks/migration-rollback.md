# Runbook : retour arrière d'une migration

Règle du projet : **on ne modifie jamais une migration appliquée** et on ne « défait » pas en
production. Un retour arrière est une **nouvelle migration** qui corrige.

1. **Avant toute migration en production** : l'action « Deploy Supabase » montre d'abord la liste
   des migrations en attente (essai à blanc). Vérifier qu'elle passe en CI (migrations rejouées de
   zéro + pgTAP).
2. **Si une migration casse la production** :
   1. Mettre l'application en maintenance si des données risquent d'être abîmées (M9).
   2. Écrire une migration corrective (`supabase/migrations/<horodatage>_fix_<sujet>.sql`) qui
      remet l'état attendu : `create or replace function` pour une fonction, `alter table` pour une
      colonne ; ne jamais supprimer une colonne qui contient des données sans export préalable.
   3. Ajouter le test pgTAP qui aurait détecté le problème.
   4. Pull request, CI verte, puis « Deploy Supabase » avec « Apply ».
3. **Si des données ont été perdues** : restauration ponctuelle de Supabase (sauvegarde quotidienne
   de la plateforme, Dashboard → Database → Backups), ou export hebdomadaire hors plateforme
   (`backup-restore.md`).
4. Noter l'incident (date, cause, correctif) dans `docs/OPEN_QUESTIONS.md` ou le journal d'incidents.
