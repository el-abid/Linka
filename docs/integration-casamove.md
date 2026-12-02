# Intégration de CasaMove

## Références Git

| Référence | Commit |
| --- | --- |
| Branche locale active `codex/theraflow-2` et version CasaMove `feature/connected-mobility-intelligence` | `fe309b7a5483fc4244a11f371151a45fb1ff4785` |
| Branche partagée `origin/main` au début de l’intégration | `a18fc0c3a9433b1bffbc474d973ed06a10690b4c` |
| Ancêtre commun | `4ea2d1efcf1d81852164f98cdeb21eac7739d24e` |
| Sauvegardes locales | `backup/casamove-local-2026-12-02` et `backup/casamove-origin-main-2026-12-02` |
| Branche intégrée | `codex/casamove-integration` |

La branche d’intégration part de `origin/main`. Le commit de fusion conserve les deux historiques. Les 31 ajouts préparés de TheraFlow sont restés dans l’index de l’espace de travail d’origine. L’intégration utilise un espace Git séparé.

## Comparaison fonctionnelle

| Composant | Version locale | Version de Marouane | Version consolidée |
| --- | --- | --- | --- |
| Portail et opérateurs | Site Tramway–Busway FR/AR/EN | Portail multi-opérateurs, Casabus ALSA et emplacements pour les prochains opérateurs | Portail partagé et parcours Tramway–Busway, Casabus, FR/AR/EN |
| Planification | Graphe Tramway–Busway, détours sur incident, cartes et alternatives conversationnelles | Graphe intermodal avec Casabus et des liaisons ONCF simplifiées | Un trajet canonique Tramway–Busway passe par le moteur connecté aux incidents. Le planificateur intermodal traite les trajets qui sortent de ce réseau et les demandes explicites concernant un autre mode |
| Incidents et voyage | Tour de contrôle, assistant en lecture seule et Travel Companion | Tour de contrôle et compagnon hérités du socle | Une seule source métier dans PostgreSQL. Recalcul, signalement de perturbation ou résolution, actions d’administration réservées au personnel autorisé |
| Compte, cartes et PWA | Favoris, trajets sauvegardés, options d’évitement, alternative choisie, espace mobilité et alertes | Espace compte commun, nouveaux liens opérateurs et cache PWA adapté | Liens canoniques vers le planificateur et la carte. Les options enregistrées et les routes historiques restent lisibles |
| Agents et réclamations | Superviseur, spécialistes LangGraph, RAG, validation humaine et assistance proactive | Corpus ALSA, délégation vers les opérateurs, réclamation depuis le portail général et point d’entrée HTTP `a2a-subset` | Corpus et assistance limités au bon opérateur. Réclamations et validation humaine conservées. Le point d’entrée agent et les deux chats sont corrélés |
| Observabilité | Chronologie technique, graphe et opérations détaillées sans texte de conversation | Vue développeur, coûts et compteurs NVIDIA, signaux de sécurité et rétention | Résumés et spans reliés par une référence UUID. Les réponses et demandes de mobilité restent hors des résumés de texte. La vue développeur conserve les résumés des autres échanges selon sa politique |
| Sécurité et déploiement | Restrictions métier, PostgreSQL et Compose | Limites d’entrée et de débit, en-têtes, TOTP admin, CI et Dependabot | Garde-fous et règles GitHub conservés. La création du compte admin de démonstration demande désormais un mot de passe fourni localement |

Le socle commun conserve Community Pulse, la modération, les dossiers, les abonnements, les cartes géographique et schématique et le suivi de voyage. Les six conflits Git concernaient l’API du chat, le widget, le planificateur, l’espace personnel, LangGraph et le module NVIDIA. Les contrats provider et SSE ont été combinés avec le contexte de trajet et le modèle de traces. Le même appel au modèle alimente le suivi d’usage et le span technique. Les routes de réclamation continuent de transmettre l’opérateur et de suspendre l’exécution pour validation humaine.

## Disponibilité et données

- Les incidents de circulation sont simulés. Le graphe ONCF est simplifié et les modes train, aérien, maritime et privé disposent d’écrans d’annonce. Les observations Casabus proviennent du jeu ALSA importé, avec ses limites de fraîcheur.
- L’API agent expose un sous-ensemble HTTP `a2a-subset`. La délégation interne de LangGraph correspond à des appels locaux. Le dépôt ne dispose pas de connecteur MCP.
- Les durées de trajet sont estimées. Le compte mobilité, les abonnements et le portefeuille de démonstration sont présents. Aucun paiement réel n’est traité.
- Les alertes personnelles sont livrées dans l’assistant ouvert. Les tuiles géographiques externes nécessitent une connexion ou un cache préalable. Le schéma du réseau est utilisable avec le cache PWA.

## Lancement

Depuis l’espace Git d’intégration, avec Docker Desktop lancé :

```powershell
docker compose config --quiet
docker compose up --build -d --wait
docker compose ps
```

Pour configurer un port, une base ou NVIDIA sur un autre poste, copier `.env.docker.example` vers `.env.docker` et ajouter `--env-file .env.docker` aux commandes Compose. Avec un volume existant, reprendre ses paramètres PostgreSQL. Les migrations se déclenchent depuis `/api/health` et au premier accès aux fonctions de mobilité. Sur une base de démonstration neuve, définir `CASAMOVE_SEED_ADMIN_PASSWORD` dans le fichier local et utiliser `docker compose --env-file .env.docker run --rm --build seed`. Le profil seed crée des données de démonstration, dont des comptes voyageurs prédéfinis. Laisser ce profil désactivé sur les bases réelles.

| Écran | URL locale |
| --- | --- |
| Portail général | [Portail](http://localhost:3000/fr) |
| Tramway–Busway | [CasaMove](http://localhost:3000/fr/tram) |
| Casabus | [Casabus](http://localhost:3000/fr/bus) |
| Supervision | [Console agents](http://localhost:3000/admin), [Tour de contrôle](http://localhost:3000/admin/mobility), [Centre d’activité](http://localhost:3000/admin/activity) |

Pour la démonstration, le [scénario de mobilité connectée](connected-mobility.md) reste applicable depuis le portail général ou le site Tramway–Busway. Ajouter un trajet vers Rabat depuis le portail général pour montrer le second moteur, puis ouvrir la chronologie depuis une trace développeur.

## Vérification du 2 décembre 2026

| Contrôle | Résultat |
| --- | --- |
| Types et build de production | TypeScript réussi. Next.js 16.4.6 compilé dans Docker avec Turbopack. Compilation Windows réussie avec Webpack pour la suite locale qui partage le dossier de dépendances |
| Tests unitaires et API | 165 tests réussis dans 24 fichiers, avec Next.js et PostgreSQL 18 isolés. La couverture inclut le TOTP admin, la recherche Casabus, le contexte de trajet, la confidentialité des traces, la validation humaine et les garde-fous d’accès |
| Docker et base existante | `app` et `db` healthy sur le projet `casamove`. `/api/health` et les trois portails renvoient 200. Base existante conservée, 151 stations sur six lignes, tables `agent_activity`, `agent_traces` et `mfa_challenges` présentes |
| Chrome sur la base de démonstration | Parcours complet du portail au trajet enregistré, à l’alerte simulée, au recalcul et à sa trace. Refus de modification par le voyageur, résolution par l’admin, Casabus et trajet intermodal jusqu’à Rabat vérifiés. Vérifications desktop et mobile, 11 captures |
| Chrome, régressions mobilité | Recherche bilingue et clavier, itinéraire sauvegardé, compagnon après rechargement, état sans alternative, signalement et modération, notifications et portefeuille de démonstration. 151 stations schématiques, 143 positions géographiques, 18 tuiles chargées et carte et trajet disponibles hors ligne via le cache PWA. 15 captures, aucune erreur de page |
| API agent Casabus | Appel HTTP réel en Docker avec réponse du corpus ALSA, ligne L006 et identifiant de corrélation |
| NVIDIA | Au moment de la fusion, neuf tests externes étaient ignorés en l’absence de `NVIDIA_API_KEY`. La vérification avec NVIDIA est détaillée ci-dessous |

Le recalcul observé dans le scénario Chrome a pris 178 ms côté serveur. Le dernier fetch du dépôt partagé a confirmé `origin/main` à `a18fc0c3a9433b1bffbc474d973ed06a10690b4c`. La publication est en attente d’approbation.

## Activation de NVIDIA NIM

Le backend utilise l’API hébergée NVIDIA NIM sur `https://integrate.api.nvidia.com/v1`. Le modèle de chat est `nvidia/nemotron-3.5-bolt-e4b` et le modèle d’embeddings est `nvidia/nemotron-3.5-embed-1b`. La liste des modèles renvoie HTTP 200 et confirme les deux identifiants. Un appel à `/chat/completions` a renvoyé le texte attendu `CASAMOVE_OK` avec HTTP 200. Les neuf tests distants ont réussi, dont le routage documentaire en français, arabe et anglais et la recherche hybride avec les vecteurs de 1 024 dimensions utilisés par CasaMove. [Référence NVIDIA du chat](https://build.nvidia.com/nvidia/nemotron-3.5-bolt-e4b/apireference) · [Référence NVIDIA des embeddings](https://build.nvidia.com/nvidia/nemotron-3_5-embed-1b/modelcard)

Compose injecte la clé au démarrage du service `app`. La session Windows en cours peut ne pas avoir hérité de la variable récemment ajoutée. Dans ce cas, exécuter ces commandes depuis l’espace Git d’intégration :

```powershell
if ([string]::IsNullOrWhiteSpace($env:NVIDIA_API_KEY)) {
  $env:NVIDIA_API_KEY = [Environment]::GetEnvironmentVariable('NVIDIA_API_KEY', 'User')
}
if ([string]::IsNullOrWhiteSpace($env:NVIDIA_API_KEY)) {
  $env:NVIDIA_API_KEY = [Environment]::GetEnvironmentVariable('NVIDIA_API_KEY', 'Machine')
}
if ([string]::IsNullOrWhiteSpace($env:NVIDIA_API_KEY)) {
  throw 'NVIDIA_API_KEY est indisponible.'
}
$env:LLM_ENABLED = 'true'
$env:EMBEDDINGS_ENABLED = 'true'
docker compose up -d --build --wait app
```

La clé est transmise par l’environnement du processus à Compose. PostgreSQL et le service de démonstration ne reçoivent pas cette variable. Les réponses HTTP d’échec des endpoints NVIDIA sont journalisées par statut uniquement. Les calculs du planificateur et la lecture des incidents reposent toujours sur le réseau canonique et PostgreSQL.

Le scénario `tests/browser/nvidia-live.mjs` utilise deux comptes de démonstration dans une base isolée. Il compare le modèle, les appels et les compteurs enregistrés dans la vue développeur avec les événements `nvidia_chat` en succès dans le Centre d’activité. Le dossier créé sert à contrôler la production du brouillon et la reprise après approbation humaine.

| Vérification avec le modèle actif | Résultat |
| --- | --- |
| Chat public sur le port 3000 | HTTP 200, réponse à 8 DH avec la source `fares`, trois appels NVIDIA réussis et 134 tokens de sortie. Corrélation `ea53a92a-7435-4737-b019-a2de746cb970` |
| Six échanges dans Chrome | Conversation et superviseur, tarifs sourcés, abonnement, brouillon de réclamation, assistant Casabus et délégation depuis le portail général. Quatorze appels de génération réussis, avec concordance entre les traces et les compteurs |
| Validation humaine | Brouillon généré distinct du texte de repli, état `hitl` confirmé. Approbation admin suivie d’une publication du brouillon dans le dossier et du passage à `in_progress` |
| Point d’entrée HTTP agent | Réponse Casabus contenant L006. Deux appels NVIDIA réussis, reliés à la trace de l’agent |
| Cloisonnement | La clé est présente dans le backend applicatif et absente de PostgreSQL, du HTML public, du flux SSE et des 34 ressources navigateur vérifiées |
| Régression après correction de l’état `hitl` | 165 tests réussis dans 24 fichiers. Le conteneur principal reconstruit reste sain sur le port 3000 |

Les parcours testés ont utilisé le fournisseur réel. Les réponses de repli restent disponibles en cas d’indisponibilité du service.
