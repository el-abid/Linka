# Réclamations par email

Le canal Gmail alimente le même pipeline que le chat : classification, priorité, SLA, brouillon et validation humaine. Il n’y a pas de second agent.

## Prérequis Composio

1. Créer un compte Composio et une auth config Gmail.
2. Utiliser les scopes `gmail.modify` et `userinfo.email`. `gmail.modify` suffit pour lire, marquer comme lu et répondre.
3. Connecter `linka.reclamation@gmail.com` à cette auth config.
4. Relever l’identifiant utilisateur Composio utilisé pour la connexion.
5. Renseigner les variables :

```text
COMPOSIO_API_KEY=...
COMPOSIO_USER_ID=...
EMAIL_SELF_ADDRESS=linka.reclamation@gmail.com
EMAIL_AUTO_ACK=true
EMAIL_SYNC_SECRET=...
```

Le worker crée une session `gmail` avec MCP activé, puis appelle uniquement quatre outils : `GMAIL_FETCH_EMAILS`, `GMAIL_ADD_LABEL_TO_EMAIL`, `GMAIL_REPLY_TO_THREAD` et `GMAIL_SEND_EMAIL`.

## Fonctionnement

1. `POST /api/email/sync` lit les messages non lus de moins de 7 jours.
2. Un message d’un nouvel expéditeur lance le graphe Réclamation avec `channel=email`.
3. Le ticket apparaît dans `/admin` avec le badge `Email` et l’adresse de l’expéditeur.
4. Un accusé de réception avec le numéro de dossier part automatiquement.
5. Un suivi dans le même fil Gmail est ajouté au ticket existant. Un dossier clos est rouvert.
6. Quand un agent approuve le brouillon, la réponse part dans le fil Gmail. Sinon elle reste dans `email_outbox` et sera retentée.

La synchronisation est protégée par un verrou PostgreSQL : deux appels simultanés ne traitent pas les mêmes emails.

## Console admin

- Bouton `Sync Gmail` dans la file d’attente.
- Badge `Email` sur les dossiers concernés.
- Adresse de l’expéditeur dans le détail.
- Le composer existant envoie la réponse par email pour ces dossiers.

## Sécurité

- Le LLM ne reçoit jamais les outils Gmail bruts. Il ne peut ni lire la boîte, ni changer le destinataire, ni supprimer un message.
- Le destinataire est toujours l’adresse du ticket, jamais une adresse trouvée dans le corps.
- Les messages `no-reply`, `Auto-Submitted`, `Precedence: bulk`, `List-Id` et les emails de la boîte elle-même sont ignorés.
- Les pièces jointes ne sont pas téléchargées. Une mention est ajoutée au ticket.
- Le HTML est converti en texte avant stockage et affichage.
- Les emails sont dédupliqués par identifiant Gmail.
- Une injection de prompt détectée est journalisée dans les événements du ticket, sans bloquer la réclamation.
- Aucun brouillon LLM n’est envoyé sans validation humaine. Seul l’accusé de réception est automatique.

## Limites de la v1

- Synchronisation par bouton ou cron, pas de push Gmail Pub/Sub.
- Pas de pièces jointes.
- Un seul compte Gmail.
- L’usager sans compte ne voit pas son dossier dans `/account`. L’admin le voit.
- Les emails trop vagues ne créent pas de ticket : le graphe demande des détails, puis le message est marqué lu.

## Cron local

```powershell
Invoke-RestMethod -Method Post `
  -Uri http://localhost:3000/api/email/sync `
  -Headers @{ Authorization = "Bearer $env:EMAIL_SYNC_SECRET" }
```

Planifier toutes les deux minutes avec le Planificateur de tâches Windows.

## Tests

```powershell
npx vitest run tests/unit/email.test.ts --config vitest.offline.config.ts
npx vitest run tests/api/email.test.ts
```

Les tests utilisent un transport en mémoire. Aucun appel Composio n’est nécessaire.

## Dépannage

| Symptôme | Cause probable |
|---|---|
| `configured: false` | `COMPOSIO_API_KEY` ou `COMPOSIO_USER_ID` absent |
| `gmail_fetch: ...` | compte Gmail non connecté ou scopes insuffisants |
| `Outil MCP ... absent` | outils Gmail non exposés dans la session Composio |
| `locked: true` | une synchronisation est déjà en cours |
| `email_outbox` en attente | réponse admin créée hors ligne, lancer `Sync Gmail` |
