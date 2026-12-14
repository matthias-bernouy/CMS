# S2 · Gateway privée, identités et mTLS

[Sommaire](README.md) · La Gateway est un rôle technique de Source Server.
L’opérateur l’active indépendamment des Sources. Un site ne sélectionne
jamais la Gateway comme Source. Les `requires` désignent les services visés.
Un ou plusieurs processus servent l’origine privée commune. Les traitements
internes peuvent fonctionner sans Edge public.

## Qui détient quoi

| Rôle | Identité et accès nécessaires |
| --- | --- |
| Edge | Clé privée individuelle, certificat, confiance publique, accès limité au routage. Gère le domaine, les alias, les cookies, la CSP, les sessions via Access et le cache public. |
| Gateway | Identité mTLS, lecture technique des décisions courantes, émission des preuves d’invocation et journal des commandes. |
| Source métier | Identité du processus, justificatifs propres à son installation et à ses appels sortants, clés publiques de vérification. |
| Database | En plus, identifiants MongoDB des bases autorisées. Les droits de préparation et de maintenance restent séparés. |
| Backups | Accès aux destinations de sauvegarde autorisées. Les clés de récupération restent disponibles indépendamment de l’instance. |

Un processus regroupé partage ses secrets en mémoire. Isoler les rôles de
confiance différents dans des processus distincts. La clé privée de la racine
de certification reste hors des applications.

## Une connexion, plusieurs appels

Le client vérifie la chaîne de confiance et le nom de service attendu. Le
serveur exige un certificat client valide et contrôle le rôle du pair. Chaque
réplica possède sa propre clé. Le certificat peut porter le nom commun du
service et un identifiant individuel de réplica. Un certificat Files signé
par la même autorité ne donne aucun droit réservé à Edge.

[TLS 1.3](https://www.rfc-editor.org/rfc/rfc8446.html) gère les clés de session
et le chiffrement. Ulvia configure les [identités attendues](https://www.rfc-editor.org/rfc/rfc9525.html#section-6),
isole les connexions par destination, identité locale et génération de confiance,
puis vérifie les droits à chaque appel. Une rotation accepte temporairement
les deux chaînes approuvées. Une révocation invalide le pair concerné dès
l’appel suivant, même sur une connexion persistante.

## Exemple d’une lecture de Content

1. Edge obtient le site et la révision de la ressource pour le domaine demandé.
   La Gateway vérifie l’acteur via Access et autorise la capacité de Content.
2. Content utilise le [client Gateway](../../../packages/platform/gateway/src/invocation/sources/http/client/network.ts)
   pour joindre Database. Il précise s’il agit comme Source ou par délégation.
   Une délégation expirée ne devient jamais un appel machine.
3. La Gateway contrôle l’instance, le site, la sélection, la version, les
   dépendances et les droits. Elle [choisit un réplica](replicas.md)
   puis revérifie les droits après résolution DNS et lecture des clés.
4. Database voit la Gateway comme pair TLS. L’invocation signée lui transmet
   l’origine Content, l’acteur, la cible, le compte, l’installation, la capacité,
   la liaison HTTP, l’expiration et la génération. Database contrôle ces
   éléments et les droits courants avant toute lecture.
5. Propager les échéances et annulations. Pour une commande, journaliser le
   départ et l’issue selon les [règles de reprise](execution.md).

## Appels d’interface

Conserver la [vérification par API](../../../packages/platform/gateway/src/invocation/sources/core/authorization.ts).
Pour une [interface](interfaces.md), signer aussi le type de contrat, son ID,
sa version, son empreinte et la capacité ciblée. Les deux pairs revérifient le
`requires`, l’installation, la liaison et les droits à chaque étape et reprise.
Refuser une interface absente ou substituée sans essayer l’API métier.

## Appels privilégiés

Remplacer la [preuve locale au processus](../../../packages/runtimes/ulvia-provider-server/src/runtime/gateway/native/sources/authority/accepted.ts)
par une décision signée à usage unique, liée en plus à l’identifiant de
requête et à l’empreinte de l’entrée. Seuls les émetteurs de confiance ont
la clé privée de signature. Tous les réplicas partagent le registre de
consommation atomique. Conserver des justificatifs distincts pour les deux
sens d’appel. Une nouvelle tentative reçoit une preuve neuve et retrouve
le même reçu métier.

## Appels entre Sources de confiance

La Gateway vérifie que les installations de départ et de destination sont
explicitement reconnues de confiance par l’opérateur. Un certificat valide,
une adresse privée ou un champ fourni par l’appelant ne suffit pas. La
confiance ne dispense d’aucun contrôle d’autorisation ou de délégation.

Entre ces Sources, **aucun quota d’appels ou d’octets cumulés par période**,
y compris pour Database. Ces échanges ne consomment ni le quota de
l’installation ni celui du site. Supprimer pour eux les deux écritures
MongoDB du [compteur actuel](../../../packages/runtimes/ulvia-provider-server/src/runtime/gateway/native/sources/authority/budget.ts).
Collecter les métriques de façon asynchrone. Conserver l’audit durable
des commandes et les reçus d’idempotence.

Les limites de l’entrée publique, les quotas configurés pour les Sources
non fiables et les règles métier (envois d’emails, dépenses LLM) restent
applicables à leur périmètre. Un relais de confiance ne permet pas de les
contourner. Tous les appels restent soumis aux protections contre la
[saturation](replicas.md) et les [boucles](execution.md).

## Critères d’acceptation

- Refuser un mauvais nom DNS, un pair sans certificat, une origine usurpée,
  un corps modifié et une preuve déjà consommée ailleurs.
- Révoquer après résolution DNS, sur connexion ouverte et avant reprise.
  Aucun refus ne retourne de résultat protégé ni ne modifie les données métier.
- Perdre la Gateway fait échouer les appels dépendants dans leur délai.
  Aucun appel ne contourne alors la Gateway pour joindre directement Database.
