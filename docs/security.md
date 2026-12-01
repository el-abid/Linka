# Sécurité

## 1. Contrôles livrés

| Contrôle | Mise en œuvre |
|---|---|
| Mots de passe | scrypt avec sel aléatoire, comparaison à temps constant |
| Sessions | token aléatoire 32 octets, hash SHA-256 en base, cookie `httpOnly`, `SameSite=Lax`, 7 jours |
| Accès admin | `requireAdmin` sur la console, `isAdmin` sur les API sensibles |
| Dossiers usager | lecture limitée au propriétaire, à la session ou à un admin |
| SQL | requêtes paramétrées, aucun SQL construit avec des entrées utilisateur |
| XSS | rendu React échappé, aucun `dangerouslySetInnerHTML` |
| Prompt injection | JSON strict, outils autorisés, preuve documentaire, HITL |
| Actions sensibles | publication de réclamation réservée à un admin, CSAT unique |
| Docker | image non-root, secrets hors image |
| Dépendances | `npm audit` à 0 vulnérabilité |
| Journalisation | traces agents, monitoring, événements dossier |

## 2. Rate limiting

Le rate limiting est stocké dans Postgres, table `rate_limits`, avec une clé hachée. Il fonctionne donc aussi avec plusieurs instances.

| Route | Limite |
|---|---|
| `POST /api/chat` | 30 / 5 min par IP, 200 / jour par IP, 60 / 5 min par usager connecté |
| `POST /api/chat/general` | 20 / 5 min par IP, 120 / jour par IP, 40 / 5 min par usager |
| `POST /api/agents/[provider]` | 30 / 5 min par IP et par opérateur, 200 / jour |
| `POST /api/auth/login` | 10 / 15 min par IP et par email |
| `POST /api/auth/register` | 5 / heure par IP |

Une réponse bloquée renvoie `429`, un champ `retryAfter` et l’en-tête `Retry-After`.

En test, `RATE_LIMIT_DISABLED=true` évite de bloquer la suite Vitest. En production, la variable doit rester absente ou à `false`.

## 3. Limites d’entrée

| Champ | Limite |
|---|---|
| Message chat | 2 000 caractères |
| Session | 8 à 128 caractères, `A-Z`, `a-z`, `0-9`, `_`, `-` |
| Numéro de dossier | format `CM-AAAA-000000` |
| Email | 254 caractères |
| Mot de passe | 8 à 128 caractères |
| Nom | 120 caractères |
| Téléphone | 30 caractères |
| Commentaire de décision | 2 000 caractères |
| Brouillon de décision | 5 000 caractères |
| Message support | 2 000 caractères |
| Payload de signal | titre 120, corps 600, trois langues |

## 4. En-têtes HTTP

`next.config.mjs` applique sur toutes les routes :

- `Content-Security-Policy`
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(self), payment=()`
- `Strict-Transport-Security`
- `X-DNS-Prefetch-Control: off`

La CSP autorise les tuiles OpenStreetMap, les styles inline nécessaires à React et les scripts inline de Next. Une CSP à nonce reste une amélioration V2.

## 5. MFA admin

La double authentification est optionnelle, par administrateur. Elle utilise TOTP :

- secret base32 de 20 octets ;
- code à 6 chiffres, période 30 secondes, fenêtre ±1 ;
- compatible Google Authenticator, Authy et 1Password ;
- 8 codes de secours à usage unique, stockés sous forme de hash ;
- challenge de connexion de 5 minutes, token haché, 5 tentatives maximum.

Le mot de passe seul ne crée plus de session si la MFA est active. Le login renvoie un challenge, puis `POST /api/auth/mfa/verify` vérifie le code et crée la session. La désactivation exige un code TOTP ou un code de secours.

Limite connue : le secret TOTP est stocké en clair dans `users.mfa_secret`. Une compromission directe de Postgres permettrait de contourner la MFA. Le chiffrement du secret avec une clé d’environnement reste une amélioration V2.

## 6. Prompt injection

Les messages usager sont délimités par `<user_input>...</user_input>` avant chaque appel LLM. Les instructions système rappellent que ce bloc est une donnée non fiable. Les balises `system`, `assistant`, `developer` et `script` sont retirées du message.

Un détecteur heuristique signale les tentatives explicites : ignorer les instructions, révéler un prompt, changer de rôle, référencer un secret ou un payload encodé. Le risque est stocké dans `agent_traces.metadata` et visible dans l’espace développeur. Une détection haute écrit aussi un avertissement dans les logs serveur.

Cette protection réduit le risque, elle ne garantit pas une immunité totale. Les contrôles de sortie, les outils autorisés et le HITL restent nécessaires.

## 7. Rétention

Les traces `agent_traces` sont purgées après 90 jours au démarrage. Les compteurs `rate_limits` expirés sont purgés après 7 jours.

## 8. Risques résiduels

| Risque | Niveau | Commentaire |
|---|---|---|
| Prompt injection | Moyen | Délimitation, détection, outils autorisés et HITL. Pas d’immunité garantie. |
| Consommation LLM | Moyen | Rate limiting ajouté, pas encore de quota budget par compte |
| Fuite de données dans les traces | Moyen | Requêtes et réponses complètes, accès admin seulement, purge à 90 jours |
| Authentification | Faible | MFA admin livrée. Pas de vérification email ni verrouillage définitif |
| En-têtes de sécurité | Faible | CSP avec `unsafe-inline`, pas de nonce |
| Supervision | Faible | Monitoring applicatif, pas d’alerting externe |
| Déploiement | Faible | Pas de CI, pas de scan d’image, pas de sauvegarde automatisée |

## 9. CI et dépendances

GitHub Actions exécute à chaque push et pull request :

1. `npm ci`
2. `npm run typecheck`
3. `npm audit --omit=dev --audit-level=high`
4. `npm run test`
5. `docker build`

Dependabot ouvre chaque semaine les mises à jour npm et Docker. Le workflow est dans `.github/workflows/ci.yml`.

## 10. Vérification

```bash
npm run test
```

La suite couvre les en-têtes HTTP, les limites d’entrée, l’accès admin et le rate limiter. Vérification manuelle :

```bash
curl -I http://localhost:3000/fr
```

## 11. Reverse proxy

`clientIp()` lit `X-Forwarded-For`, `X-Real-IP` ou `CF-Connecting-IP`. En production, le reverse proxy doit écraser ces en-têtes. Si l’application est exposée directement, un client peut falsifier `X-Forwarded-For` et contourner la limite par IP.
