# Tour de contrôle, chatbot et routage

## Diagnostic

La reproduction sur `localhost:3000` a montré deux incidents publics et actifs dans PostgreSQL, une fermeture de segment T3 et une fermeture de station T1. « Est-ce que la ligne T3 circule actuellement ? », « Is T3 running right now? », « واش خدام الترام ٣ دابا؟ » et la question sur Dar Attouzani passaient par le support général sans appeler le registre des incidents. Sur le portail, « Quelles lignes sont à l’arrêt aujourd’hui ? » atteignait l’aide générale. Les traces enregistraient des appels NVIDIA réussis et le chat retrouvait le tarif du ticket dans le corpus. Le défaut se situait dans le routage des questions, avec un ancien outil de support qui lisait les bulletins et un calcul intermodal qui ignorait les fermetures.

## Flux corrigé

1. La tour de contrôle écrit les simulations dans `mobility_incidents` avec une révision et un historique, après contrôle du rôle admin.
2. Le chatbot et le planificateur relisent le même registre via `networkStatus()`. Le détail d’un incident publié passe par `readPublishedIncident()`. Les lectures PostgreSQL se font dans une transaction en lecture seule.
3. Le superviseur résout les cas directs en FR, EN et AR, y compris les chiffres arabes. Il peut aussi classer l’intention `etat_reseau` par NVIDIA, ce qui déclenche la lecture backend. Les filtres et les faits affichés viennent des identifiants canoniques et du registre. Les descriptions, états, dates et recommandations de trajet sont assemblés côté serveur.
4. Les réponses statutaires affichent les incidents publiés et indiquent une impossibilité de vérification en cas d’indisponibilité. Un ancien bulletin ne détermine plus le statut courant. Une question documentaire sur une ligne ou station peut recevoir un avertissement pertinent issu de ce registre.
5. Les moteurs Tramway–Busway et intermodal appliquent les mêmes règles de fermeture de ligne, de segment et de station et les mêmes surcoûts de retard. Le chat explique les fermetures évitées et signale l’absence de trajet lorsque le graphe ne fournit aucune alternative. Les affichages restent identifiés comme simulations.

## Déploiement

Le projet `casamove` sert le site et les API sur le port 3000. Au début de la vérification ses deux conteneurs étaient arrêtés. Ils ont été redémarrés, puis le service `app` a été reconstruit seul. Le service PostgreSQL, le réseau et le volume `casamove_postgres_data` sont réutilisés. Le nettoyage a retiré les conteneurs arrêtés, les réseaux vides et les images des anciens projets de vérification. Les volumes PostgreSQL ont été conservés. Les commandes de maintenance sont dans le [guide Docker](docker.md).

## Résultats

| Vérification | Résultat |
| --- | --- |
| Questions de statut | Les formulations françaises, anglaises et darija qui échouaient renvoient désormais l’incident T3. Une demande générale renvoie T1 et T3. Une question ciblée sur Dar Attouzani renvoie T3 uniquement |
| Avertissement proactif | Une demande d’horaires de T3 affiche la fermeture T3. Elle ne rend pas compte de la fermeture T1, hors périmètre de la question |
| Classification NVIDIA | La question « Puis-je encore monter à Dar Attouzani maintenant ? » a déclenché un appel réel à Nemotron, puis une lecture du registre. Le chat tarifaire a répondu avec la fiche `fares` et trois appels NVIDIA |
| Reroutage | Casa Port → Sidi Maarouf propose un détour et identifie la fermeture T3 évitée. Le calcul intermodal depuis Sidi Moumen rend compte de la fermeture T1 quand le départ est bloqué |
| Cycle de vie Chrome | Création de la simulation T2 nº 3 depuis la tour, réponses FR/EN/AR, trajet bloqué, mise à jour visible au prochain message, puis résolution et restauration du trajet sans redémarrage. La mutation d’un visiteur a reçu HTTP 401 |
| Régression | Build Docker et TypeScript réussis, 79 tests unitaires sans serveur et 9 tests NVIDIA réels réussis. La suite complète avec remise à zéro de la base de test n’a pas été lancée sur le déploiement principal |
| Ressources Docker | Sept conteneurs d’essai, quatre réseaux et neuf images nommées obsolètes retirés. Le projet `casamove` possède les deux seuls services CasaMove actifs. Les quatre anciens volumes de vérification restent disponibles |

Pour rejouer le scénario Chrome, définir `CASAMOVE_E2E_ADMIN_PASSWORD` pour un compte admin de démonstration autorisé, puis lancer `node tests/browser/control-tower-live.mjs`. Le scénario utilise par défaut le port 3000 et crée une simulation de fermeture de station T2 à durée limitée. Il résout cette simulation en fin de test et conserve l’historique de la décision.
