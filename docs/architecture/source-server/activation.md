# S8 · Amorçage, installation et activation

[Sommaire](README.md) · Pouvoir démarrer une installation vide, puis
redémarrer une installation existante dans un ordre quelconque. Les
opérations autorisées dépendent de preuves distinctes.

## Les états à distinguer

| État | Qui décide | Ce que cela permet |
| --- | --- | --- |
| Publiée | Repository | Lire une description immuable, ses capacités et ses dépendances. |
| Disponible dans l’image | Build vérifié | Attester la présence de l’implémentation exacte. |
| Activée localement | Opérateur | Autoriser ce processus à préparer la Source et à répondre aux sondes authentifiées. |
| Installée et approuvée | Instance | Associer version, empreinte, compte, origine et identités techniques à une installation du site. |
| Sélectionnée | Site | Choisir une seule installation pour une API et ses capacités héritées. Les interfaces fournies ne créent aucune sélection supplémentaire. |
| Prête | Hôte et Gateway | Admettre un appel autorisé si les modèles sont appliqués et qu’un réplica compatible est disponible. |

Un rapport de santé expiré retire le réplica du routage. Il ne modifie
aucune sélection. Une désactivation interdit les nouveaux appels, conserve
les données, les reçus et les protections de référence.

## Qui démarre en premier

1. **Infrastructure.** Charger les identités privées, la confiance et les
   origines initiales. Ouvrir les ports techniques de Hosting, Routing,
   TLS et Installations avec leurs seuls droits d’amorçage.
2. **Contrôle.** Réserver Control une fois. Hosting garde les instances et
   les domaines, Routing résout les noms, TLS autorise les certificats publics,
   Installations pilote les sélections et Access gère les comptes.
   Control reste une instance CMS. Aucun programme Core à déployer.
3. **Stockage.** Installer Database à partir du catalogue livré, vérifier le
   pilote et préparer la base de Control. Appliquer les modèles nécessaires
   avant de créer le premier administrateur sous autorité limitée.
4. **Sites.** Créer chaque instance par une opération durable. Préparer les
   installations puis valider le plan complet avant de publier sa sélection.
   Garder Registry explicite, Forms installée mais initialement non sélectionnée
   et les services Agents facultatifs, conformément aux
   [plans de départ](../../../packages/runtimes/ulvia-provider-server/src/runtime/instances/system/execution/SystemBootstrap.ts).
5. **Ouverture.** Accepter les capacités dont les dépendances sont prêtes.
   Le DNS public et l’émission HTTPS ont leur propre état. Une indisponibilité
   du certificat public ne rend pas les tâches internes impossibles.

## Éviter les dépendances circulaires

- **Trouver Database.** Réserver aux rôles techniques les lectures minimales
  des domaines, installations, sélections, identités, preuves et registres de
  coordination. Inventorier les collections, propriétaires et droits exacts.
  Aucune lecture des collections métier par ces ports. Edge n’accède pas à MongoDB.
- **Vérifier Access.** Utiliser l’identité technique autorisée pour la
  vérification de l’acteur. Ne jamais déclencher récursivement la même
  vérification d’appartenance. Conserver l’origine de la demande.
- **Journaliser.** La [politique actuelle](../../../packages/surfaces/ulvia-provider/src/capabilities/features/sources/definitions.ts)
  ajoute une dépendance facultative aux logs. Si Observability utilise Database,
  ne pas injecter le chemin inverse. Garder les diagnostics d’amorçage hors
  de cette boucle. L’audit durable obligatoire reste exigé.
- **Sauvegarder.** Backups déclare les opérations de l’interface et appelle
  les participants autorisés via la Gateway. Aucun participant, Database
  comprise, ne dépend de Backups. L’absence de Backups laisse les Sources
  opérationnelles. Exclure les appels récursifs du coordinateur à lui-même.

## Changer une sélection

Comparer la révision attendue, les installations, les dépendances obligatoires
et facultatives présentes, les refus et les références de modèles. Rejeter
une cible ambiguë, une version incompatible ou un [cycle entre Sources](../../../packages/platform/sources/src/runtime/core/selections/dependencies.ts).
Pour chaque [interface](interfaces.md), intégrer au plan les cibles concrètes
et leurs capacités, avec des limites de taille. Séparer ces références des
alias métier. Vérifier chaque dépendance ainsi résolue dans le graphe.
Étendre la [revue des droits](../../../packages/platform/sources/src/runtime/core/selections/authority.ts)
à toute nouvelle cible. Ce contrôle complète la [détection des boucles à l’exécution](execution.md).
Préparer les changements puis publier le plan par écriture conditionnelle.
Une révision concurrente impose une nouvelle évaluation.

## Découvrir les installations autorisées

Extrait proposé pour Backups, une fois le plan activé. Chaque résultat désigne
une installation précise, indépendamment du nombre de ses [réplicas](replicas.md).

```ts
const participants = await sdk.interfaces.list(backupParticipant)
```

Cette liste est bornée et filtrée selon les droits de l’appelant. La comparer
à l’[inventaire requis](backups.md) avant de suspendre les mutations. La
Gateway revérifie la sélection et les droits de chaque appel. Une capacité
visible par l’interface ne devient pas accessible via l’API métier.

## Critères d’acceptation

- Démarrer hors ligne avec les artefacts officiels fournis, interrompre la
  création de Control, puis reprendre sans second administrateur ni seconde clé.
- Redémarrer en ordre inversé. Réutiliser les approbations exactes. Tout état
  obligatoire manquant exige une reprise explicite, sans réparation silencieuse.
- Activer Content sur A uniquement. Un rapport valide de B ne suffit jamais
  à y autoriser Content. Deux changements concurrents ne se remplacent pas.
