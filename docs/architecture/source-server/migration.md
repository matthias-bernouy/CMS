# S10 · Migration des 23 implémentations officielles

[Sommaire](README.md) · L’[inventaire actuel](../../../packages/surfaces/ulvia-provider/src/capabilities/features/inventory.ts)
contient 25 descriptions dont 23 implémentations. Chaque ligne ci-dessous
correspond à une responsabilité à extraire et à un résultat à démontrer.
Les regroupements indiquent l’ordre de travail. L’opérateur reste libre de
répartir les Sources sur les machines de son choix.

## Premières extractions

| Source | Travail à isoler | Preuve de sortie |
| --- | --- | --- |
| `ulvia/cms.email-templates` | Remplacer l’[initialisation directe des modèles de compte](../../../packages/runtimes/ulvia-provider-server/src/runtime/instances/system/execution/sources/target.ts) par une opération idempotente du propriétaire. | Reprendre une création interrompue, publier puis rendre la version attendue sans doublon ni démarrage de Content. |
| `ulvia/cms.content` | Conserver `ContentRepository`, la validation, les routes, les blocs, les contributions, les captures, les ressources navigateur et l’indexation. Remplacer les accès directs aux autres propriétaires. | Publier et renommer une page, protéger son brouillon, relire ses liens et sa greffe après déplacement. Invalider les deux Edges. |

Si Content exige un nouveau serveur, une seconde liste de modules ou une
branche dédiée de la CLI, corriger la composition avant de généraliser.

## Administration et identités techniques

| Source | Travail à isoler | Preuve de sortie |
| --- | --- | --- |
| `ulvia/cms.installations` | Conserver les plans, droits, Collections et opérations en cours. Exposer l’inventaire à révision fixe et les droits par interface. Recenser les appels Provider restants. | Garder une cible par API métier, approuver plusieurs participants et reprendre sans élargir les droits. |
| `ulvia/cms.hosting` | Garder les instances, domaines, zones et transitions dans le périmètre de Control. | Deux créations concurrentes réservent une seule instance. Un site ordinaire ne peut pas réclamer un domaine pour autrui. |
| `ulvia/provider.routing` | Résoudre un domaine sous identité technique et fournir les révisions d’instance et de ressources. | Refuser un domaine inconnu ou désactivé malgré un cache chaud. |
| `ulvia/provider.tls` | Isoler la permission de certificat public et les sondes d’entrée. | Refuser une émission pour une destination non approuvée. Le contrôle TLS public reste indépendant du mTLS privé. |
| `ulvia/provider.connections` | Recenser les consommateurs de l’appairage et préparer leur conversion explicite. | Reconnecter les installations prises en charge. Bloquer le retrait si un consommateur externe dépend encore de cette API. |

## Comptes, secrets et actifs

| Source | Travail à isoler | Preuve de sortie |
| --- | --- | --- |
| `ulvia/cms.access` | Conserver comptes, sessions, jetons personnels et associations. Appeler Templates, Emailer et Events sous l’identité prévue. | Révoquer une session sur un réplica et constater le refus au suivant. Tester la réinitialisation de mot de passe. |
| `ulvia/cms.secrets` | Isoler les espaces de noms, clés et reçus de rotation. | Refuser un ancien droit avant lecture du reçu. Aucun secret en clair dans les journaux. |
| `ulvia/cms.files` | Séparer métadonnées, générations immuables, signatures, téléversements et dérivés. Déclarer `backup` pour les fichiers. | Reprendre un transfert, rendre un fichier privé, contrôler les accès et restaurer la génération réservée malgré son remplacement. |
| `ulvia/cms.emailer.smtp` | Récupérer la configuration et les secrets SMTP au seul endroit autorisé. Conserver les reçus d’envoi. | Une acceptation suivie d’une panne reste incertaine sans renvoi aveugle. |

## Automatisation et catalogue

| Source | Travail à isoler | Preuve de sortie |
| --- | --- | --- |
| `ulvia/cms.events` | Conserver déclarations, initiateurs, abonnements, destinataires et remises en cours. | Reprendre une remise vers la version approuvée sans attribuer de droits à la charge utile. |
| `ulvia/cms.forms` | Enregistrer soumission, initiateur et intention de publication avant remise à Events. | Rejouer après interruption sans deuxième soumission ni perte de l’événement. |
| `ulvia/cms.workflows` | Conserver plans publiés, déclencheurs, droits, étapes et reprises. | Révoquer l’administrateur pendant une attente. Suspendre une étape externe incertaine. |
| `ulvia/repository` | Séparer catalogue, droits de publication, actifs et versions immuables. | Publier et relire le même manifeste avec modèles. Un échec de transfert ne rend rien de partiel visible. |
| `ulvia/cms.authoring` | Conserver les préparations, les connexions au Repository et le suivi de publication. | Préparer, reprendre et publier avec les empreintes exactes, sans envoyer un jeton à une autre origine. |

## Diagnostics et exécution facultative

| Source | Travail à isoler | Preuve de sortie |
| --- | --- | --- |
| `ulvia/cms.observability` | Séparer journaux applicatifs et diagnostics d’amorçage. | Une panne du collecteur ne provoque ni récursion ni blocage de Database. |
| `ulvia/cms.monitoring` | Agréger mesures et processus autorisés dans Control. | Distinguer plusieurs réplicas et retirer les observations périmées. |
| `ulvia/cluster.logs` | Garder les journaux techniques sous autorité opérateur. | Un administrateur de site ne peut pas lire les journaux d’une autre instance. |
| `ulvia/llm` | Isoler accès aux modèles, médias, budgets et inférences. | Une inférence incertaine ne déclenche pas automatiquement un second appel payant. |
| `ulvia/sandbox` | Préserver disques, environnements, numéros de séquence et droits des travailleurs spécialisés. Déclarer `backup` pour les ressources propres. | Restaurer les disques attendus, reprendre un espace de travail après panne et refuser un ancien exécutant. |
| `ulvia/agents` | Conserver conversations, historique, budgets et appels autorisés vers LLM et Sandbox. | Annuler puis reprendre une exécution sans réutiliser une délégation expirée. |
| `ulvia/agents.operator` | Garder les diagnostics d’exploitation dans un périmètre distinct. | Un compte CMS ordinaire ne peut pas accéder aux conversations réservées à l’opérateur. |

## Critères d’acceptation

Pour chaque ligne, relever les accès à MongoDB, appels directs, secrets, tâches,
ressources, consommateurs et données à sauvegarder. Distinguer les données
couvertes par Database ou Files, les ressources à reconstruire et celles qui
exigent un [participant](interfaces.md). Démontrer le parcours autorisé, le
refus inter-instance, le redémarrage et la restauration applicable.

`ulvia/cms.emailer` et `ulvia/provider.cms-instances` restent descriptives.
La nouvelle API `ulvia/database`, son implémentation `ulvia/database.mongodb`
et `ulvia/cms.backups` s’ajoutent au périmètre. `ulvia/backup-participant`
est une interface technique. La greffe SEO et une Source externe de vidéos
servent aux essais.
Aucune des 23 lignes ne justifie à elle seule une nouvelle image.
