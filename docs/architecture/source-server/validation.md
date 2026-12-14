# S12 · Validation et gains attendus

[Sommaire](README.md) · La validation doit démontrer l’autonomie réelle des
Sources et rendre visible son coût. Les mesures de départ décrivent le dépôt
au 14 décembre 2026, révision `772f051a1`. Les critères ci-dessous portent
sur la cible à construire.

## Point de départ

| Périmètre | Code sous `src` | Tests | Total avec les autres fichiers |
| --- | ---: | ---: | ---: |
| `ulvia-provider-server` | 32 126 | 21 964 | 54 586 |
| `ulvia-cli` | 6 714 | 9 351 | 16 385 |
| `cms-edge-server` | 3 689 | 4 240 | 8 096 |
| `ulvia-client` | 1 125 | 1 029 | 2 191 |
| `sandbox-worker` | 720 | 1 138 | 1 892 |
| **Ensemble de `packages/runtimes`** | **44 374** | **37 722** | **83 150** |
| Surface `ulvia-provider` en supplément | 5 887 | 14 531 | 20 796 |

Compter les lignes physiques, vides comprises, des fichiers suivis en
`.ts`, `.js`, `.mjs`, `.json`, `.html`, `.css` et `.md`. Les **38 013 lignes**
sous `src` du runtime Provider et de sa surface incluent du code à transférer.
Après Content puis après retrait, comparer avec cette même méthode et
`git diff --numstat -M`. Séparer déplacements, suppressions, ajouts, tests
et artefacts. Aucune réduction nette en pourcentage n’est présumée.

Les 25 descriptions officielles contiennent 374 déclarations directes de
capacités, avant résolution de l’héritage. On compte 181 lectures et
193 commandes, dont 92 `none`, 68 `natural` et 33 `keyed`. Pour chacune
des 92 premières, vérifier le traitement d’une réponse perdue avant de
permettre toute reprise. Ces nombres ne mesurent pas le trafic en production.

## Comportement observé du SDK avant le chantier

Le 14 décembre 2026, sur `772f051a1`, un essai en mémoire avec la
[Source Notes](../../../packages/platform/sdk/tests/sources/support.ts) a
confirmé que `export` seul compile. Deux ID identiques, une redéclaration
héritée et deux routes GET qui se chevauchent sont refusés. Conserver ces
contrôles lors de l’ajout des [interfaces](interfaces.md).

Dans le même essai, ajouter séparément `data`, `backup` ou `implements` à
l’objet JavaScript n’a changé ni le [manifeste](../../../packages/platform/sdk/src/sources/compile/snapshot.ts)
ni son empreinte. Un `requires` avec `interfaceId` a été refusé. Les exemples
du dossier décrivent le SDK cible.

## Matrice minimale de qualification

| Essai | Résultat requis |
| --- | --- |
| Ajouter une Source standard | Aucun nouveau runtime, aucune image dédiée, aucune liste supplémentaire dans la CLI. |
| Contrats du SDK | Vérifier types, modèles, interfaces, empreintes et dépendances jusqu’au montage. À format égal, `backup` et son équivalent explicite produisent le même contrat. Refuser les fonctions manquantes, supplémentaires ou incompatibles. |
| Collisions au build | Refuser un doublon métier ou hérité, un doublon interne à une interface, la même interface fournie deux fois et les routes HTTP ambiguës. Tester aussi le cumul du raccourci et de la forme explicite. |
| Capacités homonymes | Appeler `export` dans une API et deux interfaces sur la même installation. Inverser les déclarations. Chaque appel garde sa fonction et son schéma. Aucun accès croisé, aucune route publique implicite. |
| Reprise et isolement | Utiliser la même clé pour deux commandes homonymes de contrats distincts. Vérifier les reçus, les journaux et la détection des boucles. Ne jamais restituer le résultat de l’autre contrat. |
| Dépendances | Refuser une exigence sans cible ou portant à la fois `sourceId` et `interfaceId`. La découverte ne permet ni l’appel d’une capacité non déclarée ni le contournement d’un refus. |
| Sélection et interfaces | Refuser deux Emailers pour le même site. Autoriser Database, Files et une Source externe sur la même interface. Vérifier leur fonctionnement en l’absence de Backups. |
| Droits par cible | Après découverte, refuser une cible substituée, une autorisation révoquée ou un `restore` avec le seul droit de capture. Aucun effet sur les données. |
| Instance vide puis peuplée | Redémarrage hors ligne, même sélection et mêmes comptes. Aucune reconstruction implicite. |
| Site A contre site B | Zéro mutation étrangère, aucun accès au reçu ou au fichier de B. |
| Révocation et délégation | Refus après DNS, sur connexion réutilisée et avant reprise, même après changement de réplica. |
| Trafic de confiance | À capacité disponible, dépasser sur une minute les anciens plafonds de 120 appels par installation et de 1 000 par site, ainsi que les anciens volumes cumulés. Aucun refus lié à ces seuils, aucune écriture dans `cms_source_capability_usage` pour ces appels. |
| Confiance et limites métier | Vérifier qu’un tiers ne peut pas se déclarer de confiance. Les limites publiques, les quotas des tiers et les budgets métier restent effectifs via un intermédiaire de confiance. |
| Saturation puis reprise | Saturer les réplicas et remplir la file. Refuser le travail excédentaire avant exécution, libérer les places après annulation et reprendre dès qu’une place est disponible. Tester Content en attente de Database. |
| Boucles et appels parallèles | Interrompre un cycle entre capacités sur plusieurs réplicas et une boucle via des événements. Borner une arborescence d’appels parallèles sans bloquer deux lectures successives légitimes. |
| Publication puis perte d’un réplica | Nouvelle révision visible sur deux Edges, aucun contenu privé servi depuis un cache partagé. |
| Dix routes et liste paginée | Un appel groupé à Database pour les dix routes. Volume chargé borné, ordre stable, aucun appel par ligne. |
| Concurrence et élection MongoDB | Zéro extension en double ou orpheline. Aucun résultat incertain transformé en succès. |
| Sauvegarde avec panne et restauration | Déclencher depuis le CMS puis le SDK. B reste accessible en écriture. Restaurer les données, fichiers et vidéos de A sans le serveur initial. Vérifier les effets déjà exécutés. |
| Couverture d’une sauvegarde | Perdre un réplica pendant l’export puis reprendre la même génération sans doublon. Une contribution obligatoire manquante ou expirée interdit le statut complet. |
| Exploitation hors ligne | Tester le retrait de la commande publique `ulvia backup`, la récupération sans Control et le retour à froid de `upgrade` avec les archives prises en charge. |
| Mise à niveau depuis le prédécesseur | Retour complet avant ouverture, reprise après ouverture, nouvelle vérification sans image Provider dans la cible. |

Réutiliser les tests de [montage](../../../packages/surfaces/ulvia-provider/tests/execution/sources/mounting.test.ts),
[d’amorçage](../../../tests/integration/gateway/source-startup/),
[de concurrence](../../../packages/features/content/tests/application/mongo/references/concurrency.test.ts)
et de [reçus](../../../packages/runtimes/ulvia-provider-server/tests/stores/keyed/execution.test.ts).
Compléter par de vrais processus à identités distinctes sans affinité de session,
deux Edges et un Replica Set à trois membres. Une simulation seule ne qualifie
ni la perte de machine ni une élection.

## Mesurer avant de généraliser

À données, matériel et charge identiques, comparer le Provider de référence,
les Sources regroupées et le déploiement séparé. Rejouer à froid puis à chaud
une page publique, dix routes, une liste, une publication, une greffe et une
sauvegarde sous charge. Mesurer aussi la saturation du relais privé.

- Par requête, compter appels Gateway, contrôles d’autorité, appels Database,
  opérations MongoDB, documents examinés et octets par liaison. Pour une
  sauvegarde, distinguer la coordination du transfert effectif des données.
- Par scénario, relever débit, erreurs, p50, p95, p99, CPU, mémoire, connexions,
  files d’attente, durée de suspension des mutations et temps de reprise.
- Fixer les objectifs de performance sur les mesures initiales. Documenter
  tout dépassement et le corriger avant extension à d’autres Sources.
  Les parcours nouveaux ont leur propre référence.
- Examiner d’abord le nombre d’allers-retours, les lectures de contrôle et
  les volumes. Réexaminer la Gateway distribuée si le relais reste le facteur
  limitant après ces optimisations.
