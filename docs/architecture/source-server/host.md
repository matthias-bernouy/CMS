# S1 · Source Server et composition des Sources

[Sommaire](README.md) · Pouvoir ajouter une Source sans écrire un serveur,
une image Docker ou une branche de la CLI pour elle.

## Répartition du code

| Propriétaire | Responsabilité |
| --- | --- |
| Feature | Déclare les capacités, les services attendus, les traitements par défaut et ses [modèles](models.md). Garde ses règles métier et ses interfaces, dont `ContentRepository`. |
| `@bernouy/ulvia-sources` | Définit le format, l’admission, les empreintes, la compatibilité et la résolution des sélections. |
| `@bernouy/ulvia-sdk` | Compile et type les modèles, les [interfaces](interfaces.md) et leurs fonctions. Réutilise `defineFeature`, `defineSource`, `implementSource` et `createSource`. |
| `packages/surfaces/source-host` | Expose le récepteur HTTP générique, les rapports authentifiés, les flux, l’annulation et les erreurs. Son entrée principale ne charge aucune feature officielle. |
| Entrées `./official` et `./build` de la surface | La première importe chaque implémentation officielle. La seconde produit les artefacts vérifiés. |
| `packages/runtimes/source-server` | Lit la configuration, choisit les adaptateurs, injecte les services, ouvre les ports réseau et arrête proprement les traitements. Active le rôle [Gateway](gateway.md) sur les seuls hôtes désignés. |

## Déclarer une Source dans le SDK

Le [SDK actuel](../../../packages/platform/sdk/src/exports/index.ts) conserve
`defineSource`, `defineCapability`, `capabilitiesFor` et `defineEvent`. La
proposition ajoute `defineModel`, `defineInterface` et `implementInterface`.
Exemple abrégé pour `acme/videos` dont les métadonnées utilisent Database
et dont les vidéos résident dans un stockage propriétaire.

```ts
const videos = defineSource({
    ...videoDefinition,
    data: { models: { videos: videoModel } },
    capabilities: [exportVideo],
    backup: {
        version: 1,
        capture: captureVideos,
        export: exportBackupVideos,
        restore: restoreVideos,
        release: releaseVideos,
    },
})
```

`videoDefinition` regroupe l’identité, la connexion et les dépendances
déclarées. Le SDK déduit des [modèles](models.md) les appels Database.
Le champ `backup` est le raccourci de [`implements`](interfaces.md) pour les
quatre fonctions de [sauvegarde](backups.md). Si Files conserve déjà les
vidéos, retirer ce bloc. L’export métier reste disponible dans les deux cas.

## Ajouter une Source officielle

La feature reste l’unique définition métier. La surface reprend le principe de
[l’inventaire explicite actuel](../../../packages/surfaces/ulvia-provider/src/capabilities/features/inventory.ts).
Exemple abrégé de l’entrée officielle avec deux définitions natives.

```ts
import { implementSource } from "@bernouy/ulvia-sdk"
import { contentSource } from "./content"
import { filesSource } from "./files"

export const officialBindings = [
    implementSource(contentSource),
    implementSource(filesSource),
] as const
```

Une Source standard reçoit le client de données et les appels autorisés.
Seule une ressource supplémentaire, par exemple un stockage de fichiers,
demande un adaptateur concret. Les contrats parents sans implémentation
restent descriptifs. Aucun `defineSourceModule` ni registre d’imports généré.

## Du build à l’arrêt

1. **Compiler.** `compileSources` puis `createSourceInventoryArtifact`
   produisent les métadonnées et les empreintes. Le build n’ouvre aucun
   service. Le catalogue ne fournit jamais du code à exécuter.
2. **Charger.** `loadSources` vérifie tout l’inventaire livré avant le filtrage
   local. Aucun schéma Zod n’est recompilé au démarrage. Les imports restent
   sans effet externe.
3. **Sélectionner.** Croiser le code pris en charge, les rôles locaux,
   l’installation approuvée et la [sélection du site](activation.md).
   Une dépendance distante ne démarre rien localement.
4. **Monter.** Préparer une seule fois les services de chaque montage, puis
   appeler `createSource`. Lier les fonctions métier et d’interface aux
   mêmes services. Vérifier leur correspondance avec le manifeste. Réutiliser
   le moteur de validation, d’autorisation, d’exécution et d’idempotence.
   Isoler instance, site, compte, installation, version, empreinte et génération.
5. **Servir et fermer.** Borner les montages et chargements en attente.
   Regrouper les ouvertures concurrentes. Libérer les ressources à l’échec.
   Au retrait, arrêter les admissions, vider les flux et céder les tâches.

## Critères d’acceptation

- Un hôte Content seul n’ouvre ni connexion MongoDB, ni stockage Files,
  ni travailleur Agents. Une Source inactive ne reçoit ni secret ni route.
- Une incohérence entre code et artefact bloque le chargement. Les types
  empêchent de monter Content avec les seuls services de Files.
- Deux demandes simultanées créent un seul jeu de services pour A. Une
  demande de B en crée un autre. Un montage échoué peut être repris.
- Un flux interrompu libère ses ressources une fois, y compris pendant
  l’arrêt du processus.
