# S9 · Commandes, travaux de fond et reprise

[Sommaire](README.md) · Une réponse perdue ne permet pas de déduire qu’une
commande a échoué. Les réplicas doivent retrouver la même décision après
un redémarrage, même si le premier processus a disparu.

## Contrat d’exécution

| Déclaration | Comportement |
| --- | --- |
| `query` | Fournir les seules méthodes de lecture métier. Contrôler aussi les appels enfants et Database. Toute relance éventuelle est explicite et bornée. |
| `command` avec `natural` | La feature démontre qu’une nouvelle application de la même intention conserve le même effet métier. |
| `command` avec `keyed` | Le demandeur conserve une clé stable. Le runtime exige un adaptateur durable partagé avant de monter la capacité. |
| `command` avec `none` | Après envoi sans résultat certain, réconcilier l’effet avant toute nouvelle tentative. |
| Opération asynchrone | Enregistrer l’intention et fournir un identifiant durable. Réautoriser à la prise en charge et à la reprise. |

Aucun transport ne rejoue automatiquement une commande. Une nouvelle
tentative peut avoir un autre identifiant de requête et une nouvelle preuve
de transport. La clé métier reste identique.

## Empêcher les boucles à l’exécution

La Gateway rattache chaque appel enfant à sa requête d’origine. Le contexte
vérifié conserve la chaîne des appels et l’échéance restante, même si le
réplica ou la Gateway change. L’appelant ne peut pas réinitialiser cette chaîne.

- Refuser avant envoi le retour vers une même capacité déjà active sur la
  branche courante, pour le même site et la même installation. Distinguer
  les [capacités homonymes](interfaces.md) par contrat déclarant. Deux alias
  métier d’une capacité héritée désignent toujours la même capacité.
  Deux lectures successives terminées restent permises.
- Borner la profondeur et le nombre total d’appels descendants d’une même
  requête, branches parallèles comprises. Ces bornes s’appliquent séparément
  à chaque requête, sans compteur temporel partagé entre requêtes.
- Conserver le lien de causalité dans les événements et les tâches différées.
  Une reprise sur un autre travailleur ne doit pas réamorcer une boucle.
  Un refus pour boucle met fin à la branche sans relance automatique.

## Même commande reçue par deux réplicas

1. Authentifier et autoriser avant de consulter un reçu. Distinguer
   instance, site, autorité stable, propriétaire, capacité et principal.
   Préserver les coordonnées durables des API métier. Pour les interfaces,
   inclure le type de contrat et l’ID d’interface dans les reçus, les tâches
   et le journal. Deux `export` distincts ne partagent jamais un résultat,
   même avec une clé d’idempotence identique. Exclure le réplica,
   la version d’image et la clé de transport de l’identité de commande.
2. Réserver la clé de façon atomique et comparer l’empreinte de l’entrée.
   Une même clé avec une autre entrée dans le même périmètre est un conflit.
   Une exécution en cours interdit le second effet.
3. Pour une mutation atomique Database, valider le reçu et les données
   ensemble. En cas de réponse perdue, retrouver le résultat autorisé.
   Pour plusieurs étapes, conserver une identité par étape et un journal
   de progression. Un reçu local ne clôt pas une opération distribuée.
4. Pour SMTP ou un autre service externe, persister l’intention avant l’envoi.
   Transmettre une clé stable si le destinataire la prend en charge.
   Si le résultat demeure inconnu, suspendre la reprise automatique.
5. Conserver les résultats autorisés pendant la fenêtre de reprise déclarée.
   Éviter tout secret ou jeton de délégation réutilisable dans le journal.
   Une autorisation révoquée interdit aussi la restitution d’un ancien résultat.

## Tâches, verrous et échéances

Réutiliser [SystemJobs](../../../packages/features/system-jobs/src/core/jobs.ts)
et les [opérations durables du SDK](../../../packages/platform/sdk/src/interfaces/runtime.ts).
Les rattacher à un stockage accessible à tous les réplicas du même périmètre.
Éviter de créer une seconde file ou un reçu imbriqué pour la même opération.

- Un travailleur réserve une tâche, renouvelle son droit temporaire et prouve
  sa génération lors de chaque validation durable. Un ancien détenteur ne
  peut plus écrire après réattribution, même s’il reprend tardivement.
- Un arrêt cesse les nouvelles prises en charge. La reprise vérifie droits,
  origine, sélection, version et étapes déjà exécutées. Elle distingue une
  tâche interrompue avant l’envoi d’un résultat externe incertain.
- Pour [Backups](backups.md), identifier une échéance par instance,
  planification et instant prévu. Trois travailleurs peuvent observer
  l’échéance, un seul la réserve. Le coordinateur conserve un reçu par
  opération, installation, jeu de données et étape. Après panne, vérifier
  le point de capture et les droits avant de reprendre sur un autre réplica.
  Le participant exécute la fonction demandée sans travailleur permanent dédié.
- Préférer une révision attendue dans l’écriture puis, si nécessaire, un
  [verrou ciblé](../../../packages/features/content/src/application/default-implementation/mongo/repositories/siteBlocPublication/lock.ts).
  Les API générales `sdk.jobs`, `sdk.locks`, `sdk.cache` et `sdk.scheduler`
  ne sont pas un prérequis.

## Critères d’acceptation

- Arrêter A après validation mais avant réponse. Rejouer sur B avec la même
  clé. Retrouver un résultat unique. Refuser une autre entrée et tout accès
  au reçu d’un autre site ou principal.
- Opposer deux modifications de même révision. Une seule réussit. Simuler
  un ancien travailleur après expiration de son droit et refuser sa validation.
- Interrompre un envoi SMTP après acceptation distante. Afficher l’incertitude
  et vérifier l’absence de renvoi automatique.
