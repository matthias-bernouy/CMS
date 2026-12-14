# S7 · Déploiement, Docker et CLI

[Sommaire](README.md) · La CLI pilote les conteneurs de la machine locale.
Chaque autre machine se configure indépendamment. Aucun `join`, gestionnaire
de flotte, `build source` ou `stack export` n’est nécessaire.

## Trois déploiements à prendre en charge

| Contexte | Configuration |
| --- | --- |
| VPS | Caddy facultatif, un conteneur Edge, un conteneur Source Server regroupant la Gateway et les Sources actives, un MongoDB séparé en Replica Set à un membre. |
| Plusieurs machines | Edge sur les points d’entrée, Gateway sur les hôtes désignés, groupes de Sources indépendants et MongoDB externe. |
| Infrastructure externe | Mêmes images et contrats de configuration, sondes et maintenance. Fournir un exemple Kubernetes testé avec secrets, volumes et [Services sans IP virtuelle](https://kubernetes.io/docs/concepts/services-networking/service/#headless-services). |

Chaque groupe correspond à un conteneur de l’image Source Server. Déployer
une nouvelle instance CMS ne crée aucun processus. Une mise à jour de Content
redémarre son groupe uniquement si les autres images restent compatibles.

## Exemple de configuration d’une machine Content

```yaml
edge:
  count: 0
gateway:
  origin: https://gateway.internal.example:8443
trust:
  caFile: /etc/ulvia/ca.crt
sourceServers:
  - name: publishing
    sources: [ulvia/cms.content]
    identity:
      certFile: /run/secrets/publishing/tls.crt
      keyFile: /run/secrets/publishing/tls.key
```

Cette machine reçoit sa propre identité et l’adresse de la Gateway. Elle
n’a besoin d’aucun secret MongoDB. La CLI génère les alias DNS du réseau
Compose local. Hors de celui-ci, l’opérateur assure le DNS et la connectivité.

`trust.caFile` sert à vérifier les certificats mTLS. L’opérateur désigne
séparément les [installations de confiance](gateway.md) auprès de la Gateway.
Une installation sans désignation explicite reste soumise aux règles des tiers.

## Comportement des commandes

| Commande | Résultat attendu |
| --- | --- |
| `ulvia configure` | Décrire l’état souhaité sans changer Docker. Choisir l’entrée publique, les groupes, le rôle ou l’adresse de Gateway, la confiance et les secrets utiles. Un Edge par défaut pour une entrée publique, zéro sinon. Conserver la limite actuelle de 16. |
| `ulvia configure --show` | Comparer état souhaité, état appliqué et dépendances distantes. Masquer les secrets. |
| `ulvia apply --version <version>` | À la première installation, vérifier les images et les identités puis préparer les services locaux. Réappliquer sans changement est sans effet. Une migration passe par la maintenance protégée. |
| `start`, `stop`, `status`, `logs` | Utiliser l’état appliqué. Distinguer processus vivant, Source inactive, version non prise en charge, site non sélectionné, dépendance indisponible et certificat expiré. |
| `upgrade --plan`, `upgrade` | Afficher les groupes touchés, les interruptions et les migrations. Reprendre la même opération après panne. |
| `release`, `push`, `pull` | Conserver les modèles, les interfaces et les dépendances. Publier une description n’active ni un service ni une installation. |

La configuration propose une émission locale des certificats ou des fichiers
gérés par l’opérateur. Automatiser le renouvellement local, surveiller la
rotation externe et traiter séparément le HTTPS public et le mTLS privé.

## Retrait de la commande publique `ulvia backup`

La [commande actuelle](../../../packages/runtimes/ulvia-cli/src/runtime/maintenance/backup/command.ts)
traite l’installation locale. Dans la cible, l’administration CMS et le SDK
pilotent les sauvegardes par instance via [Backups](backups.md). La CLI
d’un hôte Content ne peut pas capturer à elle seule les données distantes.

Retirer `create`, `verify` et `restore` de la commande publique, de l’aide et
des guides une fois les parcours de remplacement vérifiés. Conserver le
[point de retour à froid de `upgrade`](../../../packages/runtimes/ulvia-cli/src/runtime/maintenance/upgrade.ts)
et un moyen de vérifier et restaurer hors ligne les archives prises en charge,
même si Control ne démarre plus. Voir la [bascule](cutover.md).

## Raccordement de Database

Sur les seuls rôles concernés, choisir MongoDB local ou un Replica Set
existant. Fournir au pilote son [URI de connexion](https://www.mongodb.com/docs/drivers/node/current/connect/connection-targets/)
intacte via un secret. Accepter le format SRV ou une liste de membres.
Sélectionner ensuite la base approuvée. Remplacer la
[réécriture actuelle de l’URI](../../../packages/runtimes/ulvia-provider-server/src/runtime/stores/storageRoots.ts).
Réutiliser des pools bornés par identité compatible. Séparer exploitation,
préparation des bases et maintenance.

## Critères d’acceptation

- Appliquer deux fois la même configuration, redémarrer sans accès au
  catalogue externe, renouveler les certificats puis déplacer Content.
- Vérifier le fonctionnement sans Edge local et sans accès au socket
  Docker depuis les applications. Une seule autorité pilote chaque service.
- Vérifier l’absence de `ulvia backup` dans la CLI cible et restaurer sur
  une installation neuve sans dépendre de l’ancienne Source Backups.
- Lire par défaut sur le primaire et confirmer les écritures durables à la
  majorité. Le pilote gère les élections. Les nombres de réplicas Database
  et de membres MongoDB restent indépendants. Tester une élection à trois
  membres. Un membre seul n’assure aucune redondance.
