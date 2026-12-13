export const servicesMessages = {
    "RECOVERY_REQUIRED": [
        "Inspect this workspace before recovery. Do not repeat an execution whose outcome is unknown.",
        "Inspectez cet espace avant sa récupération. Ne répétez pas une exécution dont le résultat est incertain.",
    ],
    "RESULT_EXPIRED": [
        "The retained output expired. Inspect current state; this execution will not run again.",
        "Le résultat conservé a expiré. Inspectez l’état actuel ; cette exécution ne sera pas rejouée.",
    ],
    "execution.quota": [
        "This instance has reached an execution or storage limit. Inspect its allocation and retained resources.",
        "Cette instance a atteint une limite d’exécution ou de stockage. Vérifiez son allocation et ses ressources conservées.",
    ],
    "BUSY": [
        "This resource is busy. Wait for the current operation to finish.",
        "Cette ressource est occupée. Attendez la fin de l’opération en cours.",
    ],
    "STALE_TARGET": [
        "This resource changed. Read its current revision before acting.",
        "Cette ressource a changé. Relisez sa révision actuelle avant d’agir.",
    ],
    "monitoring.capacity": [
        "The monitoring collector has reached its bounded capacity. Retry later and check coverage.",
        "Le collecteur de supervision a atteint sa capacité. Réessayez plus tard et vérifiez la couverture.",
    ],
    "BATCH_CONFLICT": [
        "This metric batch ID was already used with different data.",
        "Cet identifiant de lot de métriques a déjà été utilisé avec des données différentes.",
    ],
    "PROVIDER_SHUTTING_DOWN": [
        "The Provider is restarting. Retry this operation when it is available again.",
        "Le Provider redémarre. Réessayez cette opération lorsqu’il est de nouveau disponible.",
    ],
    "IDEMPOTENCY_KEY_REQUIRED": [
        "This operation requires an idempotency key so interrupted requests can be retried safely.",
        "Cette opération nécessite une clé d’idempotence pour pouvoir reprendre une demande interrompue.",
    ],
    "REJECTED": [
        "The Repository refused this request. Check namespace ownership, the current revision and the submitted data.",
        "Le Repository a refusé cette demande. Vérifiez la propriété du namespace, sa révision actuelle et les données envoyées.",
    ],
    "TOKEN_LIMIT": [
        "This account has reached its personal access token limit. Revoke an unused token before creating another.",
        "Ce compte a atteint sa limite de jetons personnels. Révoquez un jeton inutilisé avant d’en créer un autre.",
    ],
    "ALREADY_EXISTS": [
        "A secret with this name already exists in this namespace.",
        "Un secret portant ce nom existe déjà dans cet espace.",
    ],
    "VERSION_CONFLICT": [
        "This secret changed since it was loaded. Reload its metadata before retrying.",
        "Ce secret a été modifié depuis son chargement. Rechargez ses métadonnées avant de réessayer.",
    ],
    "EMAIL_DISABLED": [
        "Email delivery is disabled for this instance.",
        "L’envoi d’e-mails est désactivé pour cette instance.",
    ],
    "QUOTA_EXCEEDED": [
        "This namespace has exceeded its storage quota. Free some space before retrying.",
        "Le quota de stockage de cet espace est dépassé. Libérez de l’espace avant de réessayer.",
    ],
    "SIZE_MISMATCH": [
        "The received data does not match the announced size. Restart the upload.",
        "La taille des données reçues ne correspond pas à la taille annoncée. Recommencez le téléversement.",
    ],
    "UPLOAD_NOT_READY": [
        "The upload is not ready to complete. Check that all file data has been sent.",
        "Le téléversement n’est pas prêt à être finalisé. Vérifiez que l’envoi du fichier est terminé.",
    ],
    "RANGE_NOT_SATISFIABLE": [
        "The requested byte range is not available for this file.",
        "La plage d’octets demandée n’est pas disponible pour ce fichier.",
    ],
    "BROWSER_CAPABILITIES_APPROVAL_REQUIRED": [
        "This collection requires browser permissions that must be approved before continuing.",
        "Cette collection demande des autorisations navigateur qui doivent être approuvées avant de continuer.",
    ],
    "CATALOGUE_TOO_LARGE": [
        "The collection catalogue exceeds the supported limit. Reduce the consulted sources.",
        "Le catalogue de collections dépasse la limite prise en charge. Réduisez les sources consultées.",
    ],
    "IDEMPOTENCY_CONFLICT": [
        "This operation key has already been used for a different request.",
        "Cette clé d’opération a déjà été utilisée avec une demande différente.",
    ],
    "INVALID_SELECTION": [
        "The selected contract and Provider cannot be used for this operation.",
        "La sélection du contrat et du provider n’est pas valide.",
    ],
    "INVALID_STATE": [
        "The current installation state does not allow this operation.",
        "L’état actuel de cette installation ne permet pas cette opération.",
    ],
    "RELEASE_MISMATCH": [
        "The available release does not match the expected release. Refresh the catalogue and recreate the plan.",
        "La release disponible ne correspond pas à la release attendue. Actualisez le catalogue et recréez le plan.",
    ],
    "UPGRADE_IN_PROGRESS": [
        "An upgrade is already in progress. Wait until it finishes before continuing.",
        "Une mise à jour est déjà en cours. Attendez sa fin avant de continuer.",
    ],
    "ENTRY_CONFLICT": [
        "A log entry with this identifier already exists with different content.",
        "Une entrée de journal portant cet identifiant existe déjà avec un contenu différent.",
    ],
    "INVALID_CURSOR": [
        "The pagination cursor is invalid or does not match this search. Restart the search.",
        "Le curseur de pagination est invalide ou ne correspond pas à cette recherche. Relancez la recherche.",
    ],
    "INSTANCE_UNAVAILABLE": [
        "The CMS instance associated with this connection is unavailable.",
        "L’instance CMS associée à cette connexion est indisponible.",
    ],
    "OPERATION_FAILED": [
        "The operation failed. Check its state before deciding to run it again.",
        "L’opération a échoué. Consultez son état avant de décider de la relancer.",
    ],
    "OPERATION_HANDLER_UNAVAILABLE": [
        "The handler required for this operation is no longer available.",
        "Le traitement nécessaire à cette opération n’est plus disponible.",
    ],
    DEFINITION_CONFLICT: [
        "This definition already exists with different content.",
        "Cette définition existe déjà avec un contenu différent.",
    ],
    SCHEMA_VERSION_CONFLICT: [
        "This resource version already has a different schema. Publish a new version.",
        "Cette version de ressource possède déjà un autre schéma. Publiez une nouvelle version.",
    ],
    DEFINITION_RETIRED: [
        "This definition has been disabled for new work.",
        "Cette définition est désactivée pour les nouveaux traitements.",
    ],
    DEFINITION_IN_USE: [
        "This definition still has active consumers.",
        "Cette définition possède encore des consommateurs actifs.",
    ],
    PUBLICATION_CONFLICT: [
        "This occurrence was already accepted with different data.",
        "Cette occurrence a déjà été acceptée avec des données différentes.",
    ],
    SUBSCRIPTION_CONFLICT: [
        "This subscription identity is already reserved.",
        "Cet identifiant d’abonnement est déjà réservé.",
    ],
    CAPACITY_EXCEEDED: [
        "This event or subscription exceeds the delivery size limit. Reduce its data size.",
        "Cet événement ou abonnement dépasse la taille limite de livraison. Réduisez la taille de ses données.",
    ],
    INVALID_DEFINITION: [
        "The workflow is incompatible. Read its diagnostic path and correct the configuration.",
        "Le workflow est incompatible. Consultez le chemin du diagnostic et corrigez sa configuration.",
    ],
    TRIGGER_CONFLICT: [
        "This trigger identity is already used by another configuration.",
        "Cet identifiant de déclencheur est déjà utilisé par une autre configuration.",
    ],
    RUN_CONFLICT: [
        "This run identity already belongs to another execution.",
        "Cet identifiant appartient déjà à une autre exécution.",
    ],
    DELIVERY_CONFLICT: [
        "This delivery identity was already accepted with different content.",
        "Cette livraison a déjà été acceptée avec un contenu différent.",
    ],
    VALUE_TOO_LARGE: [
        "This workflow value exceeds the retained JSON limit.",
        "Cette valeur de workflow dépasse la limite JSON conservée.",
    ],
} as const;
