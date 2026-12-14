# S3 · Modèles de données, SDK et manifestes

[Sommaire](README.md) · L’auteur décrit ses données une fois. Le SDK en déduit
les types, les opérations autorisées, les métadonnées publiées et les dépendances.
Un modèle de stockage est distinct d’une Collection CMS et du schéma HTTP
d’une capacité.

## Exemple d’une extension de Page

Extraits de deux features différentes. Le premier modèle simplifie Page pour
illustrer le contrat. Le second sert aux tests, sans déplacer le SEO de Content.

```ts
const pages = defineModel({
    version: 1,
    schema: z.strictObject({
        id: z.string(),
        path: z.string(),
        title: z.string(),
        revision: z.number().int(),
    }),
    key: "id",
    operations: ["findOne", "find", "insertOne", "updateOne", "deleteOne"],
    indexes: [{ id: "page-path", keys: { path: 1 }, unique: true }],
    references: { page: { key: "id", cardinality: "one-to-one" } },
})

const metadata = defineModel({
    version: 1,
    schema: z.strictObject({ pageId: z.string(), description: z.string() }),
    key: "pageId",
    operations: ["findOne", "insertOne", "deleteOne"],
    relation: {
        target: { sourceId: "ulvia/cms.content", model: "pages", reference: "page", modelVersion: 1 },
        field: "pageId",
        onDelete: "restrict",
    },
})
```

Content déclare `data: { models: { pages } }`. L’extension déclare
`data: { models: { metadata } }`. Chaque service reçoit un client limité à
ses modèles. L’autocomplétion et les types suivent les champs, les filtres,
les projections et les opérations disponibles dans le contexte d’appel.
Une `query` ne reçoit que les lectures autorisées, même si le modèle admet
des écritures. Database vérifie également cette restriction à l’exécution.

## Ce que contient le manifeste

Le SDK ajoute à la [description Source](../../../packages/platform/sources/src/interfaces/SourceRelease.ts)
une section facultative `data`. Son champ `format` vaut `ulvia-source-data/v1`.
Chaque entrée de `models` porte une version, un schéma fermé, une clé, les
opérations, index, références exposées et relations déclarées. Les noms physiques,
secrets, données, URI et programmes de migration restent privés.

## Deux cibles pour `requires`

Le format [par API](../../../packages/platform/sources/src/interfaces/SourceRelease.ts)
conserve une entrée par capacité. Exemple proposé pour une lecture générée.

```json
{
  "sourceId": "ulvia/database",
  "capabilityId": "documents.findOne",
  "versionRange": "^1.0.0",
  "optional": false
}
```

La variante [par interface](interfaces.md) cible un `interfaceId` et liste
les `capabilities`. Une entrée doit désigner exactement un type de cible.
Le SDK pourrait accepter aussi `capabilities: ["documents.findOne"]` côté
API, puis produire le format individuel ci-dessus sans perdre `optional`.
Ce regroupement et la syntaxe des dépendances facultatives restent à valider.

| Déclaration | Conséquence |
| --- | --- |
| Simple utilisation du SDK | Aucun `requires` automatique vers Database ou Backups. |
| Modèle persistant | Générer les couples API/capacité nécessaires aux opérations permises. |
| Relation | Résoudre la référence exposée et le droit de rattachement. Lire la Page demande une capacité de Content distincte. |
| Stockage | Déclarer [`backup`](host.md) pour les ressources propres. Database et Files couvrent déjà les données qui leur sont confiées. |
| `requires` par interface | L’appelant déclare les opérations demandées. Résoudre chaque installation autorisée au moment de l’appel. |
| Appel métier | L’auteur déclare la capacité, sa plage et la délégation. L’héritage d’API reste porté par `extends`. |

Fusionner les exigences identiques d’une même cible et refuser les contradictions
avant de lier le code. L’[activation](activation.md) vérifie versions, modèles
et cycles. Aucune analyse du corps JavaScript des fonctions n’est nécessaire.

## Critères d’acceptation

- Figer les déclarations avant toute opération asynchrone. Refuser un champ
  inconnu, une clé absente, un index incohérent ou un type non représentable.
  Préserver dates, identifiants et entiers sans perte de précision.
- Modifier un modèle ou une interface change l’empreinte Source. Exclure les détails
  de stockage de la [projection privée d’API](../../../packages/platform/sources/src/core/execution/projection.ts).
  Une Source inchangée sans nouveaux champs garde ses octets canoniques.
- Vérifier le trajet SDK → CLI → Authoring → Repository → installation →
  chargement pour les modèles, les interfaces et les deux formes de `requires`.
  Le contrôle doit détecter une section perdue, altérée ou incompatible
  avec le code livré. Livrer les lecteurs avant les publications.
