# S4 · Source Database, MongoDB et extensions 1–1

[Sommaire](README.md) · `ulvia/database` décrit l’API. La Source
`ulvia/database.mongodb` l’implémente dans Source Server. Son pilote dialogue
avec le moteur `mongod` exploité séparément.

La définition MongoDB combine `extends` pour l’API `ulvia/database` et
[`backup` dans le SDK](host.md) pour ses captures. Backups l’appelle
par la même interface que Files. Database n’a besoin d’aucune dépendance
vers Backups pour servir les lectures et les écritures.

Chaque instance CMS, y compris Control, garde sa propre base métier. Plusieurs
bases peuvent utiliser le même Replica Set. Aucune collection métier n’est
partagée entre instances. Les modèles liés utilisent la même cible Database.

## Ce que voit l’auteur

```ts
const page = await database.pages.findOne(
    { path: "/contact" },
    { projection: { id: 1, revision: 1 } },
)

const result = await database.pages.updateOne(
    { id: pageId, revision: expectedRevision },
    { $set: { title: newTitle }, $inc: { revision: 1 } },
)
```

Ces extraits illustrent les primitives de stockage. Content conserve les
règles de changement de route, de redirection et de publication. Si aucun
document ne correspond au filtre, Content traite l’absence ou le conflit
de révision selon la commande demandée.

| Opération | Garantie attendue |
| --- | --- |
| `findOne`, `find`, `countDocuments` | Filtres et projections typés, tri stable départagé par clé unique, pages par curseur, limites de temps et d’octets. |
| `insertOne`, `insertMany` | Validation des documents, volume et nombre d’éléments bornés. |
| `updateOne`, `updateMany`, `deleteOne` | Conditions atomiques. Pour les modifications multiples, ensemble explicite et borné de clés. Identité et liens protégés. |
| Lot (`batch`, nom proposé) | Une invocation, résultats corrélés à chaque opération, échecs partiels explicites. Aucune promesse de lecture simultanée. |
| `atomic` | Opérations préparées dans une seule base pour un seul propriétaire. Toutes les préconditions réussissent ou l’ensemble est annulé. |

Database déduit instance, site, propriétaire et modèles de l’appel vérifié.
Elle valide chaque opération, même en lot. Elle choisit les collections
physiques et rejette les noms libres, chemins hors modèle, opérateurs non
pris en charge et commandes MongoDB arbitraires. Le pilote conserve
l’exécution, les index et l’optimisation des requêtes.

## Transaction locale explicite

```ts
const ops = database.operations
await database.atomic([
    ops.orders.insertOne(order),
    ops.stock.updateOne(
        { id: sku, available: { $gte: quantity } },
        { $inc: { available: -quantity } },
        { requireMatch: true },
    ),
], { commandId })
```

Les deux modèles appartiennent ici à la même Source. Le SDK prépare des
descripteurs sans lancer de requête. Database reçoit un appel et valide le
reçu de commande avec les écritures. Un stock insuffisant annule aussi la
création de commande. Aucune session ne sort de Database. Aucun appel
métier distant dans la transaction. Edge et Gateway n’ouvrent aucune transaction.

## Intégrité d’une extension de Page

Une page peut avoir zéro ou une fiche **par type d’extension**. Une fiche a
exactement une page dans le même site. La clé cible est stable et non réutilisable.
L’extension possède sa collection. La première version exclut les chaînes,
les cascades et les relations entre instances.

1. À la création de la page, Database crée dans la même transaction un état
   privé par site, propriétaire stable, modèle et clé cible. Il indique si la
   page accepte les liens et combien existent.
2. Autoriser le rattachement avant de révéler l’existence de la cible.
   Dans la transaction, vérifier les préconditions, incrémenter l’état
   ouvert et insérer sous contrainte unique. Si une condition dépend de la
   révision de la cible, ses modifications actualisent aussi cet état.
   Le retrait supprime la fiche exacte et décrémente une seule fois.
3. Avec `onDelete: restrict`, la suppression de la page exige zéro lien et
   ferme ce même état. Les deux opérations concurrentes écrivent ainsi le même
   document, y compris lorsque la [lecture transactionnelle est ancienne](https://www.mongodb.com/docs/manual/core/transactions-production-consideration/).
4. Une désactivation conserve la protection. Une mise à jour de l’extension
   ne change pas la contrainte d’unicité. À la restauration, rapprocher les
   cibles, les liens réels et les compteurs.

## Critères d’acceptation

- Lire dix routes en un appel Database. Refuser les accès à un autre site
  ou propriétaire. Une opération non autorisée annule tout le lot atomique.
- Opposer deux rattachements, un rattachement à une suppression et une
  élection du primaire à une validation. Après [reprise](execution.md),
  aucun doublon, orphelin ou compteur erroné.
- Refuser avant écriture une garantie transactionnelle indisponible.
  Préparer les données existantes par [migration explicite](cutover.md).
