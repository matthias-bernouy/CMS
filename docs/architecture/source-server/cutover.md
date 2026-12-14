# S11 · Migrations, bascule et retrait du Provider

[Sommaire](README.md) · Les trois opérations ci-dessous ont des périmètres
d’arrêt différents. Chaque opération possède un identifiant, une révision
de départ, des étapes persistées et une preuve de fin.

## 1. Déplacer une Source

1. Préparer le groupe cible en attente avec le même compte, la même version
   et les accès nécessaires. Vérifier certificat, empreinte et état réel.
2. Fermer les nouvelles admissions sur l’ancien groupe. Laisser finir les
   flux et reprendre les tâches qui peuvent l’être.
3. Pour un transfert exclusif, retirer l’autorité d’écriture de l’ancienne
   génération avant d’ouvrir la suivante. Vérifier ce retrait au moment
   de chaque validation durable.
4. Mettre à jour la découverte, contrôler les accès, retirer les anciennes
   clés et fermer les connexions. Une adresse DNS périmée ne restitue aucun droit.

Ajouter un réplica compatible dans un même groupe ne transfère pas la
propriété des données et ne justifie aucune migration de base.

## 2. Faire évoluer les modèles d’un site

Comparer la déclaration admise, le modèle appliqué et les données observées.
Préparer le plan avant de changer la sélection. Seule l’identité de maintenance
prépare les structures. Le démarrage ordinaire ne crée ni ne corrige un modèle.

| Évolution | Traitement |
| --- | --- |
| Nouveau modèle ou index non unique | Préparer, mesurer sur les données existantes et vérifier le résultat. |
| Contrainte unique ou greffe | Détecter les doublons et orphelins. Préparer les états de référence pour les cibles existantes et vérifier les comptes. |
| Type, clé, champ obligatoire ou propriétaire modifié | Exiger une conversion versionnée livrée avec le code, exécutée par lots et reprenable. Suspendre les mutations incompatibles. |
| Retrait d’un modèle ou d’une clé exposée | Inventorier consommateurs, données retenues et sauvegardes. Refuser un retrait non résolu. |
| Changement compatible | Préserver l’identité de stockage et les historiques. Autoriser la coexistence des images testées. |

Un échec de préparation laisse la sélection précédente en vigueur. Si les
données ne sont déjà plus compatibles, maintenir le périmètre en maintenance
jusqu’à reprise ou restauration vérifiée.

## 3. Remplacer le Provider

À la révision `772f051a1`, la [politique exécutée](../../../infra/releases/validation/policy.ts)
et le [parcours natif](../../../packages/runtimes/ulvia-cli/tests/stack/maintenance/upgrade/system.journey.test.ts)
visent 1.0.27 → 1.0.28. Le [guide de migration](../../development/source-migration.md)
décrit 1.0.28 → 1.0.29. Avant qualification, identifier le prédécesseur réellement
publié et aligner ces trois éléments. Cette spécification ne fixe aucun numéro de sortie.

1. Inventorier les [propriétaires](migration.md), sélections et consommateurs.
   Traiter les opérations inachevées. Refuser les installations externes
   sans conversion approuvée et les versions incompatibles.
2. Répéter sur une copie. Mesurer arrêt, capture, conversion et restauration.
   Prouver l’arrêt ou la perte d’autorité de **tous** les écrivains, y compris
   ceux des autres machines. Un verrou local de CLI ne suffit pas.
3. Vérifier un point de retour à froid couvrant registres, MongoDB, fichiers,
   configuration, clés récupérables et anciennes images. Protéger les bases
   étrangères à Ulvia sur une infrastructure partagée.
4. Si nécessaire, répéter la [conversion du serveur MongoDB autonome](https://www.mongodb.com/docs/manual/tutorial/convert-standalone-to-replica-set/).
   Migrer droits, modèles, politiques d’origine, rapports et approbations
   sans réécrire les versions publiées ni perdre les reçus durables. Vérifier
   que les nouveaux lecteurs comprennent les [interfaces](interfaces.md)
   avant d’activer les nouvelles versions. Examiner les droits par cible.
5. Ouvrir en préparation. Vérifier comptes, sélections, domaines, publications,
   fichiers, liens, tâches et clés. Journaliser l’ouverture aux mutations.
   Aucun double chemin d’écriture ni repli automatique vers le Provider.

## Retour arrière et preuve de retrait

**Avant l’ouverture**, restaurer ensemble le point à froid et les anciennes
images en cas d’échec. **Après l’ouverture**, reprendre le journal et conserver
les écritures acceptées. Un retour à un état antérieur exige la réconciliation
des mutations et effets externes intervenus depuis.

Supprimer un ancien chemin après migration de ses clients et transfert de ses
tests. Préserver les lecteurs historiques strictement nécessaires à la reprise
hors ligne. Avant de retirer [`ulvia backup`](deployment.md), restaurer une
archive prise en charge sans Control disponible et reproduire le retour à
froid de `upgrade`. Refaire une installation neuve et une migration complète sans
l’ancien exécutable. Interrompre chaque transition durable et vérifier que
deux propriétaires concurrents ne peuvent jamais valider la même mutation.
