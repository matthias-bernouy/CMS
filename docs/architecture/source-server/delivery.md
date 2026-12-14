# Plan de réalisation et orchestration

[Sommaire](README.md) · Le lancement des agents et l’implémentation attendent
la validation des treize fiches et de ce plan. La proposition précise la place
de la Gateway par rapport au [plan antérieur](../../development/source-refactor.md).
Les obligations de migration et de reprise restent applicables.

## Choix de syntaxe du SDK à valider

Les [interfaces](interfaces.md) réutilisent le moteur de capacités. Les
exemples illustrent la syntaxe proposée. L’étape 0 doit fixer les points
suivants avant de répartir les travaux sur les contrats.

| Sujet | Décision attendue |
| --- | --- |
| Déclaration et appel | Confirmer `defineInterface`, `implementInterface` et `sdk.interfaces.list`. Définir comment une Source traite les interfaces de son parent sans double enregistrement. |
| [Dépendances](models.md) | Décider si le SDK accepte aussi une liste `capabilities` pour les appels métier et comment exprimer `optional` sans modifier les manifestes existants. |
| [Sauvegardes](backups.md) | Fixer les paramètres et résultats typés des quatre fonctions et la manière de déclarer la version d’archive dans la forme explicite. |
| [Modèles](database.md) | Fixer le point d’injection du client typé, le nom de l’opération par lots et la déclaration des [migrations de modèles](cutover.md). |

## Organisation

Trois agents travaillent dans des worktrees isolés. Le responsable
d’intégration tient la branche commune, les exports partagés, l’inventaire
officiel, le graphe de build, les dépendances et le fichier de verrouillage.
Il attribue les fichiers à chaque agent, stabilise les interfaces avant les
travaux qui en dépendent et arbitre les modifications communes.

Chaque lot livre le code, les tests, les refus vérifiés et les limites encore
connues. Le responsable réunit les changements sur la même base et rejoue
le parcours d’intégration avant de lancer les lots dépendants.

| Étape | Agent A | Agent B | Agent C | Preuve commune |
| --- | --- | --- | --- | --- |
| 0 | Propriétaires, stockages et secrets | Mesures du Provider | Jeux de données A et B, pannes reproductibles | Inventaire [S10](migration.md), contrats de [S13](interfaces.md) et objectifs de performance [S12](validation.md). |
| 1a | Langage Source, modèles, `implements`, `requires` et `backup` dans le SDK | Montage par contrat sur le moteur de capacités S1 | Gateway et identités S2 | Deux Sources de test en mTLS. Vérifier les empreintes, les refus de doublons et l’absence de comptage de quotas entre Sources de confiance. |
| 1b | Admission, sélection et droits par cible | Source vidéo tierce avec deux `export` | Découverte, signature et autorisation par interface | Appeler deux participants séparément. Isoler les deux exports. Refuser une cible substituée, un appel après révocation et une seconde sélection d’Emailer. |
| 2 | Database, index, liens et participation aux sauvegardes | Routage, commandes et tâches S5/S9 | CLI, images, configuration et récupération hors ligne | Amorçage S8, bases séparées, saturation, boucles, reprise par contrat et élection du primaire. |
| 3 | Email Templates et parcours CMS/SDK de sauvegarde | Content et extension de test | Coordinateur Backups S6 | Déplacer Content, publier et restaurer A avec le participant externe pendant que B écrit. |
| 4a | Services de contrôle | Diagnostics | Tests d’accès et de révocation | Redémarrage sans dépendance circulaire. |
| 4b | Comptes, secrets et Files avec `backup` | Catalogue et Authoring | Tests des fichiers et des sauvegardes | Jetons, publications et générations des fichiers préservés. |
| 4c | Events, Forms et Workflows | LLM, Sandbox avec `backup` et Agents | Reprise, boucles asynchrones, disques et budgets métier | Toutes les lignes de S10 disposent d’une preuve ou d’une justification de retrait. |
| 5 | Bascule et retour arrière S11 | Comparaison des performances | Audit des consommateurs et retrait de `ulvia backup` | Récupération sans Control, répétition sur copie, retrait du Provider et qualification finale. |

L’intégrateur prépare les contrats techniques d’amorçage dès l’étape 1a,
raccorde le premier démarrage en 2 et termine leur migration en 4a.
Les preuves de 1b précèdent l’intégration de Database et de Backups. Le
retrait de la commande publique attend les [essais de récupération](cutover.md).
Les étapes intermédiaires utilisent les anciennes références uniquement
pour les comparaisons et les conversions explicites. Un lot partiel ne
doit jamais ouvrir un nouveau chemin d’écriture en production.

## Ajouter, modifier, retirer

| Action | Périmètre |
| --- | --- |
| Ajouter | `packages/surfaces/source-host`, `packages/runtimes/source-server`, `packages/features/database`, `packages/features/backups`, interface `ulvia/backup-participant`, tests distribués et contrats de maintenance versionnés. |
| Modifier | SDK, langage Source, Gateway, Repository, Authoring, Edge, Control, CLI, bootstrap officiel, images, reçus de distribution, documentation et règles de dépendances existantes. |
| Réutiliser | Récepteur SDK, exécuteurs par défaut, rapports, façades métier, travaux durables, caches, protections existantes et point de retour à froid de `upgrade`. |
| Retirer après remplacement | [`ProviderInstanceHost`](../../../packages/runtimes/ulvia-provider-server/src/runtime/instances/composition/ProviderInstanceHost.ts), [`createProviderStores`](../../../packages/runtimes/ulvia-provider-server/src/runtime/stores/providerStores.ts), [`UlviaProviderFeatureServices`](../../../packages/surfaces/ulvia-provider/src/ports/index.ts), appels directs entre propriétaires, preuves locales et montage agrégé. |
| Retirer en dernier | Exécutable `ulvia-provider-server`, surface `ulvia-provider`, image Provider et anciens chemins de production sans consommateur. Conserver les identifiants persistés et les preuves de compatibilité. |

Le périmètre initial exclut la sélection multiple d’une API métier, la
Gateway sur chaque nœud, un nouveau moteur de requêtes, les collections
partagées entre instances, les transactions distribuées, les cascades, un
opérateur Kubernetes et de nouvelles interdictions statiques sur les Sources.

## Validation des changements

Suivre la [boucle du dépôt](../../../AGENTS.md). Installer les dépendances
figées dans chaque nouveau worktree, relever `bun run check` avant les
changements, exécuter les tests ciblés et relire le résultat de
`bun run format` après les modifications JS/TS. Contrôler `git diff --check`.

Exécuter `bun run verify` sur la cible intégrée avec Compose, Chromium et TLS.
Choisir les scénarios réels via `bun run perf --list`. Après revue et commit
des sources, construire la version exacte puis exécuter
`bun run validate-upgrade --version <version>`. Conserver la preuve liée aux
images, au catalogue et au reçu. Toute reconstruction impose une nouvelle
qualification. Aucune publication ou mise en production implicite.
