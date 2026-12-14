# S6 · Sauvegarde et restauration par instance

[Sommaire](README.md) · `ulvia/cms.backups` reste une Source facultative.
Depuis l’administration CMS ou le SDK, chaque instance choisit sa destination,
sa fréquence, sa rétention et les personnes habilitées à restaurer.
La planification exige une destination et des clés de récupération. Les
autres Sources fonctionnent même si Backups est absent.

## Qui sauvegarde quoi

| Propriétaire | Contribution attendue |
| --- | --- |
| Installations et services techniques | Inventaire à révision fixe des sites, installations, sélections, comptes, versions et propriétaires de données, y compris les modules désactivés. |
| Database MongoDB | Bases concernées, modèles, index, correspondances, données et relations. |
| Files | Générations immuables des fichiers, tailles et empreintes. |
| Sandbox ou Source externe | Disques, vidéos ou autres ressources durables hors Database et Files. |
| Source utilisant uniquement Database ou Files | Aucune fonction de sauvegarde à fournir. Les propriétaires du stockage couvrent déjà ses données. |
| Backups | Politique, coordination, chiffrement, contrôles d’intégrité, rétention et manifeste final. Journal durable de la capture hors du périmètre figé. |

## Comment Backups appelle un participant

Database, Files, Sandbox et les tiers qui gèrent leur stockage utilisent
le même [champ `backup` du SDK](host.md). Backups déclare dans ses `requires`
les capacités de [`ulvia/backup-participant`](interfaces.md) et la lecture
de l’inventaire. Il découvre les installations autorisées dans chaque instance.

`backup.version` identifie le format de l’archive du participant. Il évolue
indépendamment des versions de la Source, de l’interface et des modèles.
Enregistrer le format de chaque contribution et le vérifier à la restauration.

Pour chaque installation, Backups appelle une capacité de l’interface via
la Gateway. Le runtime destinataire exécute la fonction locale associée.
Les participants n’ont besoin d’aucun `requires` vers Backups ni d’un
mécanisme de scrutation périodique ou de long polling.

| Opération | Responsabilité du participant |
| --- | --- |
| `capture` | Sous suspension, réserver une version cohérente et renvoyer une référence durable, bornée et liée à cette sauvegarde. |
| `export` | Lire la version réservée en flux par parties vérifiables. Reprendre un transfert sans relire la version courante. |
| `restore` | Vérifier le format et reconstruire les ressources dans l’espace de préparation indiqué par l’opération autorisée. |
| `release` | Libérer les réservations après transfert vérifié ou abandon. Une répétition reste sans effet supplémentaire. |

Une contribution couvre un jeu de données. Cinq réplicas partageant les
mêmes vidéos produisent une seule contribution. Des disques distincts doivent
tous figurer dans l’inventaire. Inclure les commandes, intentions, files
d’attente et états de remise. Conserver les clés de récupération séparément.

## Sauvegarder A pendant que B écrit

1. **Préparer.** Comparer l’inventaire attendu aux participants autorisés
   et disponibles. Vérifier la destination et les droits. Si une ressource
   requise est déjà inaccessible, échouer avant suspension. Une Source
   désactivée conserve ses données et ne retrouve aucun droit implicitement.
2. **Suspendre A.** Étendre la [barrière d’écriture](../../../packages/features/repository/src/site-upgrades/interfaces.ts)
   à tous les sites de A, aux changements de sélection, à Database, aux
   fichiers et aux travaux de fond. Attendre la fin des mutations engagées.
   Revalider l’inventaire. Maintenir les lectures sans effet et les seules
   écritures techniques nécessaires à la capture.
3. **Capturer.** Obtenir les vues cohérentes et réserver les générations
   pendant la même pause. Si des écritures externes échappent à la barrière,
   exiger du participant une garantie de cohérence. À défaut de vue stable,
   terminer une copie isolée sous suspension ou abandonner dans le délai prévu.
4. **Rouvrir A.** Enregistrer durablement les points de capture avant de
   relâcher la barrière. Exporter ensuite les parties chiffrées avec reprise bornée.
   Une [vue MongoDB expirée](https://www.mongodb.com/docs/manual/reference/read-concern-snapshot/)
   invalide toute tentative qui en dépend encore. Ne jamais mélanger deux instants.
5. **Vérifier.** Comparer les contributions reçues à l’inventaire initial.
   Publier le manifeste authentifié en dernier. Libérer les réservations.
   Appliquer la rétention sans supprimer la dernière sauvegarde vérifiée.

Les appels de coordination passent toujours par la Gateway. Le transfert
direct de gros volumes vers la destination reste une option à évaluer avec
des droits temporaires limités à une seule contribution. Aucun secret
général de la destination ne doit parvenir au participant.

## Restaurer après la perte du serveur

Depuis Control ou le [dispositif de récupération hors ligne](deployment.md),
vérifier la cible, les permissions, le manifeste, les clés et la compatibilité
de chaque format. Restaurer dans une base de préparation et des espaces
isolés, en bloquant les effets externes. Comparer les versions, les
enregistrements, les liens, les fichiers et les reçus avant toute bascule.

Avant remplacement, présenter le point restauré et les écritures postérieures
concernées. Réconcilier les droits avec l’autorité actuelle. Retirer aux
anciens processus leur droit d’écriture, basculer la génération de stockage
de A, purger les caches et vérifier les accès avant reprise. Un ancien secret
révoqué ne redevient jamais valide. Examiner les effets externes incertains.

## Critères d’acceptation

- Supprimer un fichier pendant le transfert. Restaurer la génération capturée
  et les liens d’une extension désactivée. B reste accessible en écriture.
- Arrêter le coordinateur à chaque phase. Le journal permet la reprise ou
  l’abandon propre avec libération de la barrière. Une contribution manquante
  interdit le statut complet.
- Refuser une partie altérée, une mauvaise instance ou une clé absente avant
  bascule. Aucun renvoi automatique d’email ou de paiement.
- Tester séparément le [retour à froid de l’installation](cutover.md).
