# Déploiement Render

Render héberge l’application Next.js. La base vient de Render Postgres Free (30 jours) ou de Neon Free. Le worker Gmail est un cron GitHub Actions. Cette combinaison reste gratuite sans réécrire le projet.

## Base de données

Le Blueprint crée une base Render Postgres Free dans la même région que l’app. Elle est gratuite mais **expire 30 jours après sa création** et n’a pas de sauvegarde. Pour une démo courte, elle suffit. Pour un déploiement durable, remplacer `CASAMOVE_DATABASE_URL` par une base Neon Free et retirer la section `databases` du Blueprint.

Pour seeder la base Render, ouvrir sa page **Connect** dans le dashboard et copier l’URL **External**. Elle accepte les connexions depuis l’extérieur avec `sslmode=require`.

## Prérequis

- Compte Render connecté à GitHub, avec une carte bancaire pour vérifier l’identité (autorisation temporaire de 1 $US, non débitée).
- Compte GitHub avec accès aux secrets du dépôt.
- Clé `COMPOSIO_CONSUMER_KEY` et clé `NVIDIA_API_KEY`.

## 1. Blueprint Render

Le fichier `render.yaml` décrit un web service Docker Free et une base Postgres Free :

- app : `casamove-linka`, région `frankfurt`, plan `free`
- base : `casamove-db`, plan `free`
- health check : `/api/health`
- déploiement automatique sur `main`

Dans le dashboard Render :

1. **New → Blueprint**.
2. Connecter le dépôt `el-abid/Linka`.
3. Valider `render.yaml`.
4. Renseigner les secrets demandés :
   - `NVIDIA_API_KEY`
   - `COMPOSIO_CONSUMER_KEY`
   - `EMAIL_SYNC_SECRET`
5. Lancer le déploiement.

L’URL sera `https://casamove-linka.onrender.com`, ou un suffixe si le nom est déjà pris.

## 2. Seed

Ouvrir la base `casamove-db` dans Render → **Connect** → copier l’URL **External**, puis depuis la machine locale :

```powershell
$env:CASAMOVE_DATABASE_URL="postgresql://...render.com/...?sslmode=require"
node scripts/seed-tickets.ts
node scripts/seed-subscriptions.mjs
node scripts/create-admin.mjs admin@casamove.ma "MotDePasseSolide" "Admin CasaMove" 0600000000
```

Le seed crée le schéma si nécessaire, 24 dossiers, trois usagers et le compte admin. Utiliser un mot de passe différent de la démo locale.

Si l’URL externe est désactivée, la réactiver dans **Networking** ou utiliser une base Neon.

## 3. Cron Gmail

Le fichier `.github/workflows/email-sync.yml` appelle `POST /api/email/sync` toutes les 5 minutes. Il garde aussi le service Render éveillé.

Dans GitHub → Settings → Secrets and variables → Actions :

- `RENDER_APP_URL` : `https://casamove-linka.onrender.com`
- `EMAIL_SYNC_SECRET` : même valeur que dans Render

Lancer le workflow une fois manuellement pour vérifier. Ensuite il tourne toutes les 5 minutes.

## 4. Vérifications

1. `GET /api/health` répond `200`.
2. La page `/fr` s’affiche.
3. Le login admin fonctionne.
4. `GET /api/email/sync` répond `configured: true` avec la session admin.
5. Un email de test à `linka.reclamation@gmail.com` crée un dossier en moins de 10 minutes.

## Limites Render Free

- 512 Mo de RAM, 0,1 CPU. Si l’app ou le sync Gmail manque de mémoire, passer au plan payant.
- Sleep après 15 minutes sans trafic. Le cron de 5 minutes le réveille et le garde actif.
- 750 heures d’instance par mois. Un service éveillé en permanence consomme environ 744 heures.
- Pas de disque persistant. La base est externe, donc ce n’est pas bloquant.
- Pas de worker ni de cron Render gratuits. D’où GitHub Actions.
- Le service peut redémarrer à tout moment. Les sessions et les dossiers sont dans Render Postgres ou Neon.

## Dépannage

| Symptôme | Cause | Geste |
|---|---|---|
| Build échoue par manque de mémoire | Build Docker trop lourd | Relancer, ou publier l’image sur GHCR et utiliser `runtime: image` |
| Health `503` | base Render ou Neon inaccessible | Vérifier `CASAMOVE_DATABASE_URL` et `sslmode=require` |
| `email_sync` répond 403 | Secret différent | Aligner `EMAIL_SYNC_SECRET` Render et GitHub |
| `configured:false` | Clé Composio absente | Renseigner `COMPOSIO_CONSUMER_KEY` |
| Le site dort | Cron absent ou en échec | Vérifier l’onglet Actions et les secrets GitHub |
| Gmail non synchronisé | Workflow désactivé | Relancer le workflow manuellement |

## Coût

Render Free + base Render Free (30 jours) ou Neon Free + GitHub Actions public : 0 €. La limite réelle est la mémoire Render et les 750 heures mensuelles.
