# CasaMove

Application Next.js 16 unique, sans service Python : site public FR/AR/EN, chat RAG, console agents et réclamations avec validation humaine. Postgres 18 sert de base métier, de checkpointer LangGraph et de stockage des embeddings. Interface et docs en français, identifiants de code en anglais.

## Commandes

- `npm run dev` : port 3000, `/` redirige vers `/fr`.
- `npm run typecheck`, `npm run format:check`. Pas d'ESLint : `typescript-eslint` ne supporte pas TypeScript 7.
- `npm run test` : build Next puis Vitest. Le build est obligatoire : `tests/setup/global.ts` vérifie `.next/BUILD_ID`.
- `npm run test:unit` et `test:api` ne buildent pas : lancer `npm run build` d'abord si `.next` est absent.
- `npm run test:unit:offline` lance les tests unitaires sans Next.js ni PostgreSQL. Le test qui exerce le rate limiting sur PostgreSQL reste dans la suite habituelle.
- Les suites unit et api passent par le setup global : serveur Next dédié sur **3210** et base `casamove_test` recréée. Un serveur déjà sur 3210 fait échouer le setup.
- `npm run test:smoke` appelle NVIDIA et se saute automatiquement sans `NVIDIA_API_KEY`.

## Base de données

### Déploiement Docker permanent

- Utiliser le projet Compose `casamove` et le fichier `compose.yaml` de la copie de travail de CasaMove. Le site et les API partagent le service `app` sur le port 3000. Le service `db` conserve le volume `casamove_postgres_data` et le réseau `casamove_default`.
- Avant une intervention, vérifier `docker compose -p casamove ps -a` et les montages. Si les conteneurs sont arrêtés, les redémarrer avec `docker compose -p casamove start --wait`.
- Après un changement de code, mettre à jour uniquement le service concerné. Pour le site et le chat, utiliser `docker compose -p casamove up -d --build --no-deps --wait app`. Laisser PostgreSQL en cours d’exécution et utiliser les paramètres du déploiement. Charger `NVIDIA_API_KEY` dans le processus qui exécute Compose si nécessaire, sans afficher sa valeur.
- Utiliser les tests unitaires sans serveur et la validation sur le déploiement existant. Réserver les écritures de test à des fixtures explicitement identifiées. Les tests avec remise à zéro de `casamove_test` exigent une base locale de test dédiée hors Compose. Ne pas créer de projet Docker parallèle à chaque intervention.
- Pour le nettoyage, retirer uniquement les conteneurs et les tags d’images obsolètes identifiés, puis les réseaux vides de ces projets. Confirmer que les bases résident dans des volumes préservés. Demander l’accord de l’utilisateur avant toute suppression de volume ou de données potentiellement utiles. Ne jamais utiliser de prune global ni `docker compose down -v`.

- Cluster PG18 local dans `.pgdata`, port 5544, piloté par `scripts/db.ps1`. Les binaires sont codés en dur (`C:\Program Files\PostgreSQL\18\bin`) : scripts Windows uniquement.
- L'application ne lit que `CASAMOVE_DATABASE_URL` (`lib/db.ts`). `DATABASE_URL` est volontairement ignorée : sur ce poste cette variable globale appartient au projet dental_saas. Les scripts résolvent l'URL via `scripts/db-url.mjs`.
- Bases : `casamove_dev` par défaut, `casamove_test` pour les tests.
- Le cluster doit tourner (`npm run db:start`) avant seeds et tests, sinon la connexion au port 5544 échoue.
- Piège : `npm run db:init` crée la base `casamove`, pas `casamove_dev`. Créer `casamove_dev` ou pointer `CASAMOVE_DATABASE_URL` sur `casamove`.
- Migrations paresseuses : `ensureDb()` exécute le schéma au premier accès DB, déclenché par `/api/health`. Sans ce premier appel, `npm run db:seed` échoue sur `relation "tickets" does not exist`.
- Seeds : `db:seed` (24 dossiers VoC), `db:seed:subs` (3 usagers + abonnements), `db:admin -- email motdepasse "Nom" 0600000000`.
- `README.md` et `scripts/README.md` mentionnent encore `DATABASE_URL` : le code fait foi.

## Architecture

- Portail multilingue : `app/(site)/[locale]/page.tsx`. Sous-sites : `app/(site)/[locale]/[provider]/...` avec `providers` = tram, bus, train, air, port.
- `content/providers.ts` : identité, statut, couleurs et sources de chaque opérateur. `components/providers/ProviderContext.tsx` fournit le `base` d'URL aux composants clients. Ne jamais coder `/${locale}/...` en dur dans un composant de sous-site, utiliser le contexte.
- Les anciennes routes `/fr/journey` et compagnie redirigent vers `/fr/tram/...` via `next.config.mjs`. Les providers `tram` et `bus` sont `live`, les autres sont `soon`.
- Données ALSA : `content/providers/alsa/network.json` est généré par `node scripts/import-alsa.mjs` depuis l'API publique `api.alsaalbaida.ma`. 57 lignes, 1 056 arrêts. Audit dans `docs/research/alsa-data-audit.md`.
- Agents : `lib/agent/corpus.ts` expose `corpusFor(provider)`, avec `corpus-alsa.ts` pour le bus. Le chat envoie `provider` dans `/api/chat`, le graphe le propage et `tickets.provider` conserve l'opérateur.
- Agent général intermodal : `lib/agent/general.ts` et `lib/mobility/intermodal.ts` (environ 1 200 nœuds, 3 900 arêtes tram + bus + train). Chat sur le portail via `/api/chat/general`. Les liaisons ONCF sont un tracé simplifié, pas une donnée scrapée. Interface A2A minimale : `GET/POST /api/agents/[provider]`.
- Personas : `PERSONAS` et `GREETINGS` dans `lib/agent/graph.ts` spécialisent chaque opérateur. Le bus ne doit jamais parler de CasaMove, de tramway ni de busway. Tester avec `LLM_ENABLED=false` pour vérifier les greetings de repli.
- Console unifiée : `AdminQueuePanel` filtre par opérateur, `PROVIDER_LABELS` dans `admin-format.ts` et badges `.adm-provider` dans `admin.css`. `formatDate` calcule l'heure Maroc (UTC+1) sans `Intl` pour éviter les mismatch SSR/client.
- Compte global à `/{locale}/account` (header portail). Les anciennes URL `/fr/tram/account` redirigent vers le compte global. Les réclamations exigent une session : le graphe renvoie un message de connexion et l'API émet un événement SSE `signin` si `userId` est absent.
- `components/` ne parle jamais à Postgres, `lib/` porte la logique métier sans React, `content/dictionary.ts`, `content/site.ts`, `content/portal.ts`, `content/alsa.ts` et `content/providers.ts` ne dépendent d'aucun autre dossier applicatif.
- `lib/db.ts` : pool et migrations. `lib/agent/graph.ts` : graphe LangGraph (superviseur, knowledge, complaint, HITL). `lib/agent/corpus.ts` : source de vérité des fiches RAG.
- Réclamation : `interrupt()` suspend le graphe, `POST /api/tickets/[id]/decision` reprend avec `Command({ resume })` sur le même `thread_id`.
- Réclamations email : canal Gmail via Composio MCP, `lib/agent/email/*`, `POST /api/email/sync`. Même graphe et même HITL que le chat, avec `channel=email`, `requester_email` et `external_thread_id` sur `tickets`. L’accusé de réception part automatiquement, jamais le brouillon. Voir `docs/email.md`.
- Pas de base vectorielle : embeddings précalculés dans `lib/agent/embeddings.json`, inclus dans le build standalone via `next.config.mjs`.
- Données ALSA : audit et endpoints dans `docs/research/alsa-data-audit.md`. L'API `api.alsaalbaida.ma` et les GTFS Azure sont publiques, pas besoin de scraper le HTML.
- `docs/` est un projet npm séparé (génération PDF, dépendances propres) exclu de `tsconfig`. Ne pas y ajouter de code applicatif.

## Conventions

- Server Components par défaut ; `"use client"` réservé aux écrans interactifs.
- Types partagés dans `lib/agent/types.ts`, pas de `any`.
- Composants en PascalCase, fonctions et variables en camelCase, CSS co-localisé par domaine.
- Next.js 16 diffère des versions connues : lire `node_modules/next/dist/docs/` avant d'écrire une route ou une page.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
