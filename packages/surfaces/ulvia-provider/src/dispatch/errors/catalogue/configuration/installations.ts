export const installationMessages = {
    IN_USE: [
        "This resource is still used or its usage inventory is incomplete. Review the blocking references before uninstalling it.",
        "Cette ressource est encore utilisée ou son inventaire d’utilisation est incomplet. Consultez les références bloquantes avant de la désinstaller.",
    ],
    "collection.installation.dependency_missing": [
        "Collection {collectionId} requires {dependencyCollectionId} to be installed.",
        "La collection {collectionId} nécessite l’installation de {dependencyCollectionId}.",
    ],
    "collection.installation.dependency_version_mismatch": [
        "Collection {collectionId} requires {dependencyCollectionId} {versionRange}; installed version: {installedVersion}.",
        "La collection {collectionId} nécessite {dependencyCollectionId} {versionRange} ; version installée : {installedVersion}.",
    ],
    "collection.installation.dependency_not_exported": [
        "Collection {dependencyCollectionId} does not export {resourceKind} resource {resourceId}. Correct the import before retrying.",
        "La collection {dependencyCollectionId} n’exporte pas la ressource {resourceKind} {resourceId}. Corrigez l’import avant de réessayer.",
    ],
    "collection.installation.dependency_resource_missing": [
        "Collection {dependencyCollectionId} does not contain {resourceKind} resource {resourceId}. Correct the import before retrying.",
        "La collection {dependencyCollectionId} ne contient pas la ressource {resourceKind} {resourceId}. Corrigez l’import avant de réessayer.",
    ],
    "collection.installation.dependency_cycle": [
        "Collection {collectionId} participates in a dependency cycle. Correct the dependency graph before retrying.",
        "La collection {collectionId} participe à un cycle de dépendances. Corrigez les dépendances avant de réessayer.",
    ],
    "collection.installation.resource_collision": [
        "Resource {resourceId} already belongs to an installed collection. Correct the resource identity.",
        "La ressource {resourceId} appartient déjà à une collection installée. Corrigez son identifiant.",
    ],
    "collection.installation.resource_invalid": [
        "The proposed collection resources are incompatible. Correct their references or types before retrying.",
        "Les ressources proposées sont incompatibles. Corrigez leurs références ou leurs types avant de réessayer.",
    ],
    "collection.installation.revision_changed": [
        "The collection installation revision changed. Read the current installation state before retrying.",
        "La révision des collections installées a changé. Relisez leur état avant de réessayer.",
    ],
    "collection.installation.already_installed": [
        "Collection {collectionId} is already installed. Use the reviewed collection upgrade workflow.",
        "La collection {collectionId} est déjà installée. Utilisez le parcours de mise à jour des collections.",
    ],
    "collection.installation.duplicate_collection": [
        "The installation request contains duplicate collection identities. Supply each collection once.",
        "La demande d’installation contient des collections en double. Fournissez chaque collection une seule fois.",
    ],
} as const;
