# Sources indépendantes dans Ulvia

**Projet de spécifications à valider · 14 décembre 2026 · référence `772f051a1`**

Une équipe doit pouvoir développer Content sur un seul ordinateur, le déplacer sur
une machine dédiée, puis passer à vingt réplicas sans changer son code métier,
réinstaller les sites ou créer une image Docker par Source.

## Architecture proposée

```text
Requête publique   Navigateur → Edge → Gateway → Content
Lecture imbriquée  Content → client SDK → Gateway → Database → MongoDB
Sauvegarde         Backups → Gateway → chaque participant autorisé
```

Deux images applicatives suffisent. Edge gère l’entrée publique. Une même image
Source Server exécute les Sources choisies et, sur les hôtes de confiance désignés,
le rôle de Gateway privée. Les deux passages par la Gateway sont intentionnels.
Son coût et sa disponibilité font partie des essais. MongoDB tourne séparément.

**Entre Sources de confiance, aucun quota d’appels par minute.** La Gateway
et les réplicas limitent le travail simultané et l’attente. Chaque chaîne
d’appels est protégée contre les boucles et la multiplication des appels enfants.

## Ce que déclare l’auteur d’une Source

| Dans `defineSource` | Usage |
| --- | --- |
| [`capabilities`](host.md) | Déclarer les capacités métier. Les interfaces réutilisent leur moteur et gardent leurs propres noms et droits. |
| [`data.models`](models.md) | Décrire données, index et relations 1–1. Le SDK en déduit un client typé et les dépendances Database. |
| [`backup`](backups.md) | Fournir `capture`, `export`, `restore` et `release` uniquement pour un stockage propre. Database, Files, Sandbox et les tiers utilisent le même mécanisme. |
| [`implements`](interfaces.md) | Déclarer les interfaces techniques fournies. Le SDK traduit `backup` en implémentation de `ulvia/backup-participant`. |
| `extends` et `requires` | Conserver une sélection unique par API métier. Étendre `requires` pour appeler les opérations d’une interface sur chaque installation autorisée. |

La Source facultative Backups orchestre les sauvegardes par instance depuis
l’administration CMS ou le SDK. Le [retrait de `ulvia backup`](deployment.md)
préserve la récupération hors ligne et le point de retour des mises à niveau.

## Dossier de validation

Les fiches décrivent la cible. Les exemples d’API et de configuration sont des
propositions. Pour l’existant, consulter [le modèle Source](../sources.md) et
[le journal de migration](../../development/source-refactor.md).

Pour une première lecture, suivre [la déclaration d’une Page](models.md),
[son écriture](database.md), [le choix du serveur](replicas.md) et
[sa restauration](backups.md). Pour examiner le sort d’une Source existante,
aller directement à la [matrice de migration](migration.md).

| Fiche | Décision à valider |
| --- | --- |
| [S1 · Source Server](host.md) | Une feature et une entrée d’inventaire suffisent pour ajouter une Source standard. |
| [S2 · Gateway et mTLS](gateway.md) | Une Gateway interne commune autorise les appels. Chaque destinataire vérifie le pair et l’invocation. |
| [S3 · SDK et manifestes](models.md) | Une déclaration produit les types, les modèles publiés et les dépendances techniques. |
| [S4 · Database et extensions](database.md) | MongoDB uniquement, une base par instance et au plus une fiche par cible et type d’extension. |
| [S5 · Répartition de charge](replicas.md) | Plusieurs réplicas par installation, mixtes par défaut, spécialisés sur demande. |
| [S6 · Sauvegarde et restauration](backups.md) | Backups coordonne les participants sans connaître les tiers à l’avance. Seule l’instance capturée suspend ses mutations. |
| [S7 · Déploiement et CLI](deployment.md) | Chaque machine se configure indépendamment, avec ou sans Edge. |
| [S8 · Amorçage et activation](activation.md) | Créer Control, installer, sélectionner, préparer les données et redémarrer sans dépendance circulaire. |
| [S9 · Commandes et tâches](execution.md) | Couper les boucles, retrouver un résultat après panne et empêcher un ancien travailleur de valider une écriture. |
| [S10 · Migration des 23 implémentations](migration.md) | Identifier pour chaque Source ce qu’elle reprend du Provider et la preuve de son autonomie. |
| [S11 · Bascule et retour arrière](cutover.md) | Déplacer une Source, migrer un modèle et remplacer le Provider avec des garanties distinctes. |
| [S12 · Validation et gains](validation.md) | Vérifier les pannes, l’isolation, les performances et la réduction réelle de code. |
| [S13 · Interfaces, capacités et droits](interfaces.md) | Distinguer l’export métier d’une vidéo de son export de sauvegarde, même si les deux s’appellent `export`. |

## Parcours décisif

1. Créer deux instances A et B ayant chacune une page `/contact`. Installer
   l’extension de démonstration sur A. Refuser un doublon et tout accès à B.
2. Isoler Content, publier sur un réplica puis l’arrêter. Retrouver la révision
   publiée depuis un autre réplica derrière un second Edge.
3. Ajouter à A une Source vidéo externe sans modifier Backups. Sauvegarder A
   pendant que B écrit. Perdre le serveur de A, restaurer fichiers, vidéos
   et liens, puis reprendre sans renvoyer les emails déjà traités.
4. Rejouer le parcours avec les Sources regroupées dans un seul conteneur.

## Choix encore proposés pour la première version

- Héberger la Gateway sur des Source Servers désignés. Reporter les appels
  directs entre Sources jusqu’à la mesure du coût du relais.
- Comparer deux réplicas disponibles à chaque appel et garder le tourniquet
  comme référence de performance.
- Gérer localement un Replica Set à un membre. Vérifier la haute disponibilité
  sur trois membres externes.
- Proposer Backups à la création d’une instance. Attendre la configuration
  d’une destination et des clés de récupération avant la première exécution.
- Mesurer le coût du transfert des archives avant de décider si les gros
  volumes peuvent être envoyés directement à la destination.

Les [choix de syntaxe du SDK](delivery.md) restent à valider avant le premier lot.
La première interface prévue concerne la sauvegarde. Des interfaces de
monitoring, de diagnostic, de migration ou d’export générique restent des
pistes. La sélection multiple d’une API métier est reportée.

Le [plan de réalisation](delivery.md) répartit le chantier entre trois agents
et un responsable d’intégration. Le lancement attend la validation du dossier
complet. La publication et la mise en production restent séparées.
