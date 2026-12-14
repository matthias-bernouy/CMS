# S5 · Répartition de charge et cohérence

[Sommaire](README.md) · Une même installation de Content peut passer de trois
à vingt processus sans réinstallation. N’importe quel réplica habilité peut
recevoir la requête suivante. Aucune affinité de session n’est nécessaire.

## Identités et découverte

| Élément | Durée de vie |
| --- | --- |
| Installation du site | Identité stable, compte, origine approuvée, version et empreinte exactes de la Source sélectionnée. |
| Déploiement | Génération d’autorité et groupes de capacités approuvés. Une génération retirée ne peut plus valider d’écriture. |
| Réplica | Identifiant et clé individuels, image, groupe, état et rapport authentifié à durée limitée. |
| Connexion | Adresse validée, nom de service attendu, identités des pairs et génération de confiance. |

Le [format actuel](../../../packages/platform/sources/src/runtime/interfaces/SourceState.ts)
associe un runtime et une observation à une installation. Versionner les
rapports et les signatures concernés. Migrer explicitement l’état existant.
Une panne individuelle ne désactive pas l’installation.

## Choix d’un réplica par la Gateway

Pour un [appel d’interface](interfaces.md), fixer d’abord l’installation
destinataire. Plusieurs participants à une sauvegarde possèdent chacun
leurs propres réplicas. Un autre participant ne peut pas remplacer une cible en panne.

1. Résoudre l’origine approuvée. Pour `ulvia/cms.content`, le
   [nom interne](../../../packages/platform/sources/src/core/hostname.ts)
   est `cms--dcontent.ulvia.cluster`. Valider la réponse DNS entière,
   dédupliquer les candidats et conserver le nom pour HTTP et TLS.
2. Contrôler version, empreinte, compte, génération et rôle. Écarter les
   rapports expirés, les processus en retrait et les cibles injoignables.
   L’ajout d’une IP ne vaut jamais approbation.
3. Filtrer par capacité et `behavior.effect`. Sur plusieurs cibles équivalentes,
   en tirer deux et choisir celle avec le moins d’appels en cours sur cette
   Gateway. Compter les flux jusqu’à leur fin ou annulation.
4. Appeler l’adresse vérifiée. Borner connexions, concurrence et attente.
   Rafraîchir le DNS selon sa durée de validité ou une période configurée.
   Réintégrer une cible après contrôle de reprise. Une erreur métier ne
   dégrade pas sa santé.
5. Sans cible admissible, signaler l’indisponibilité de la capacité.
   Le choix d’une autre cible pour l’appel suivant ne rejoue jamais la
   [commande en cours](execution.md).

Si l’infrastructure publie une IP virtuelle unique, elle distribue les
connexions. Chaque groupe doit alors avoir une destination compatible avec
son rôle. Le choix individuel par Ulvia demande des adresses de réplicas.

## Protection contre la saturation

- La Gateway et chaque réplica bornent les appels simultanés, les connexions,
  la taille de la file et le temps d’attente. Une requête expirée quitte
  la file sans démarrer. Libérer les ressources à la fin du flux ou à l’annulation.
- Réserver de la capacité aux appels imbriqués. Les requêtes Content en
  attente de Database ne doivent pas occuper toutes les connexions qui
  permettraient à Database de répondre.
- Si toutes les cibles admissibles sont saturées et la file pleine, refuser
  avant exécution. Reprendre dès qu’une place se libère. Une saturation
  temporaire ne déclenche aucun rejeu automatique de commande.
- Conserver les limites par opération sur la taille des messages, la
  pagination, les lots et les pools MongoDB. Dimensionner ces protections
  à partir des [essais de charge](validation.md).

## Lecture, écriture et cache

Les groupes mixtes sont la valeur par défaut. On peut séparer le rendu,
l’édition et les captures sans changer la feature. Le récepteur vérifie
également son groupe. Une `query` ne peut pas produire une mutation métier
via un appel enfant. Une `command` peut effectuer des lectures.

Cette séparation est indépendante du choix du primaire MongoDB. Une lecture
publique après publication doit pouvoir prouver la révision demandée.
Avancer la révision partagée avant de confirmer l’écriture. Chaque Edge
revérifie domaine, instance et révision avant de servir son cache, y compris
en cas de succès du cache. Écarter les remplissages périmés en cours.

Borner entrées, octets et chargements en attente. Inclure site, variante
et révision dans les clés. Exclure les réponses privées. La perte d’un cache
local ne doit changer aucun résultat métier. Aucun Redis obligatoire.

## Critères d’acceptation

- Arrêter tous les réplicas d’écriture. Les requêtes de lecture autorisées
  continuent et les mutations échouent sans changer de groupe.
- Publier sur un réplica puis le perdre. Deux Edges déjà chauds retrouvent la
  nouvelle révision malgré une ancienne lecture encore en cours.
- Comparer la stratégie proposée au tourniquet avec 3, 5, 10 et 20 réplicas,
  dont un lent. Vérifier le retrait, un DNS périmé et la fin des flux.
