# S13 · Interfaces, capacités et droits d’appel

[Sommaire](README.md) · Une interface est un contrat versionné composé de
capacités. Une Source vidéo peut proposer deux opérations nommées `export`.
L’une livre la vidéo demandée, l’autre exporte une capture réservée à Backups.
Le contrat demandé détermine quelle fonction exécuter et quels droits vérifier.

## Trois déclarations, trois rôles

| Déclaration | Effet attendu |
| --- | --- |
| `extends` | Hériter d’une seule API parente. Pour le site, la Source sélectionnée répond aussi sous les identités de ses ancêtres. |
| `implements` | Fournir les capacités d’une ou plusieurs interfaces dans leurs espaces de noms respectifs. Une interface ne crée aucun alias métier. |
| `requires` | Déclarer les appels sortants vers une API ou une interface, les versions compatibles et les capacités demandées. Chaque appel reste soumis aux droits accordés. |

Conserver le [refus des ascendances ambiguës](../../../packages/platform/sources/src/runtime/core/selections/resolution.ts)
et des [doubles sélections](../../../packages/platform/sources/src/runtime/core/selections/parse.ts).
Un seul Emailer par site, plusieurs participants aux sauvegardes.

## Définir le contrat et fournir son implémentation

Syntaxe proposée pour le SDK. Le contrat commun définit les schémas, les
erreurs, les accès, les comportements et les liaisons de ses capacités.
Dans cet exemple, `exportSnapshot` et `exportVideo` déclarent chacun l’ID `export`.

```ts
const backupParticipant = defineInterface({
    interfaceId: "ulvia/backup-participant",
    version: "1.0.0",
    capabilities: [capture, exportSnapshot, restore, release],
})

const videos = defineSource({
    ...videoDefinition,
    data: { models: { videos: videoModel } },
    capabilities: [exportVideo],
    implements: [
        implementInterface(backupParticipant, {
            capture: captureVideos,
            export: exportBackupVideos,
            restore: restoreVideos,
            release: releaseVideos,
        }),
    ],
})
```

Le [raccourci `backup`](host.md) produit la même implémentation à format
d’archive égal. Le manifeste identifie chaque interface par son ID, sa version
et son empreinte. Les fonctions restent locales. Le passage de la version
d’archive à la forme explicite reste à préciser.

## Règles de collision

Un seul moteur exécute les capacités. La [liaison du SDK](../../../packages/platform/sdk/src/sources/compile/link.ts)
doit résoudre chaque fonction dans son contrat. Le contrôle des droits et les
[reçus d’idempotence](execution.md) conservent cette distinction.

| Cas | Résultat requis |
| --- | --- |
| `export` métier et `export` de sauvegarde sur Videos | Résoudre séparément `(api, acme/videos, export)` et `(interface, ulvia/backup-participant, export)` sur la même installation. |
| Deux interfaces différentes déclarent `export` | Autoriser les deux appels qualifiés. Aucun choix selon l’ordre des déclarations. |
| Doublon dans une API, dans sa [lignée](../../../packages/platform/sources/src/core/admission/lineage.ts) ou dans une interface | Refuser dès la validation du contrat. |
| Même interface fournie deux fois, y compris par `backup` et `implements` | Refuser au build, même avec deux versions différentes. |
| Fonction manquante, en trop ou incompatible | Refuser la liaison entre le contrat et le code. |
| [Routes HTTP qui se chevauchent](../../../packages/platform/sources/src/language/core/bindings/compileContractBindings.ts) sur un même point d’entrée | Refuser les routes ambiguës, même si les noms des contrats diffèrent. Aucune exposition métier automatique. |

## Autoriser l’appelant

Backups déclare dans ses `requires` les capacités de l’interface. Aucun
participant ne déclare de dépendance inverse. Exemple proposé pour une entrée.

```json
{
  "interfaceId": "ulvia/backup-participant",
  "versionRange": "^1.0.0",
  "capabilities": ["capture", "export", "restore", "release"]
}
```

1. **Préparer.** À l’[activation](activation.md), approuver les cibles et
   capacités compatibles dans le périmètre du site après contrôle des cycles.
2. **Découvrir.** Le SDK retourne les installations visibles pour l’appelant.
   Une référence découverte ne donne aucun droit de l’appeler.
3. **Appeler.** La [Gateway](gateway.md) contrôle chaque installation visée,
   le type de contrat, son ID et la capacité. Les droits des deux `export`
   sont indépendants dans les deux sens.
4. **Exécuter.** Le destinataire revérifie ces coordonnées avant l’exécution
   et à la reprise. Aucun repli sur une capacité homonyme après refus.

## Critères d’acceptation

- Monter deux participants dont une Source externe sans modifier Backups.
  Ses cinq réplicas produisent une seule contribution pour les données partagées.
- Un droit sur `capture` ne permet ni `restore` ni une capacité métier de
  la cible. Refuser une autre instance, une version incompatible ou une
  installation substituée avant tout effet.
- Comparer les cibles autorisées à l’[inventaire à sauvegarder](backups.md).
  Une contribution obligatoire inaccessible interdit le statut complet.
