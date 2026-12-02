# CasaMove · Connected Mobility Intelligence

Pour la version consolidée, voir le [rapport d’intégration](integration-casamove.md). Les mesures et captures ci-dessous documentent la version locale initiale du 27 novembre 2026.

The feature branch starts at shared `main` commit `4ea2d1efcf1d81852164f98cdeb21eac7739d24e`. That commit includes the Agentic AI workflows, the six-line mobility upgrade, and the later passenger navigation and chat changes.

## Architecture

```mermaid
flowchart LR
  Passenger -->|SSE| Chat["Chat API / LangGraph"]
  Chat --> Supervisor
  Supervisor --> Support
  Supervisor --> Knowledge
  Supervisor --> Complaint
  Supervisor --> Conversation
  Support -->|read-only| Incidents[("PostgreSQL · mobility_incidents")]
  Support --> Engine["Canonical network and route engine"]
  Tower["Mobility Control Tower"] -->|administrator writes| Incidents
  Incidents --> Assistance["Passenger assistance"]
  Engine --> Assistance
  Assistance -->|scoped alerts| Passenger
  Chat --> Traces[("PostgreSQL · agent_activity")]
  Assistance --> Traces
  Traces --> Centre["Agent Activity Centre · administrators"]
```

| Operation | Input | Result |
| --- | --- | --- |
| `search_station` | Passenger text | Canonical station match or explicit candidates from the French and Arabic names and aliases |
| `get_network_status` | None | Fresh incident snapshot and opaque revision for the six-line network |
| `get_active_incidents` | Optional line, station, segment, category, severity, effect, time, source or simulation filter | Current published incidents matching the filter |
| `get_incident_details` | Public integer reference | Current public details, including resolved status, or an empty result |
| `check_journey_impact` | Computed journey and current public records | Actual intersection with route legs and associated incidents |
| `plan_journey`, `find_alternative_journey` | Canonical station IDs, preference, avoided lines, current constraints | Up to three calculated routes with legs, stops, transfers, estimates, and accessibility status |

Incident retrieval uses the same PostgreSQL records and operational service as the Control Tower. Public reads use PostgreSQL read-only transactions. Administrative incident tools are absent from the chat dispatch surface, and mutation endpoints authenticate the caller’s role on the server. Published descriptions are rendered as text. Only existing operational constraints enter the deterministic route engine. Network data comes from the existing CasaMove dataset. Timings are estimates, incident records are marked as simulations, and station accessibility remains subject to the available data.

The chat API streams a validated itinerary alongside the text response. The client carries station IDs, preferences, avoided lines, the selected alternative, public incident ID, and route revision between turns. Each operational answer queries current data. The same inputs and alternative index open the interactive planner and map. The companion starts with an explicit passenger action. Following a reroute from the companion retains previously confirmed stops.

After login, an open assistant checks scoped alerts every seven seconds. Alerts concern the remaining active journey, a saved journey with notifications enabled, or a favourite station. Effects marked as informational are skipped. Incident updates use a fresh revision. Resolutions remain eligible for 48 hours, and expired disruptions drop from current alerts. An alert appears once per poll state and can be marked read per account. The existing renewal workflow continues delivering subscription reminders. Mobility assistance uses no model calls or location tracking.

The Activity Centre polls the admin API every three seconds. The chat response includes the correlation UUID in `X-Correlation-Id` and in SSE metadata. Events include timestamps, duration, parent ID, stage and result status, and allowlisted technical summaries. The directory lists the five existing LangGraph agents. Human review is an execution step. The timeline and graph come from stored events, including actual PostgreSQL and document retrieval calls. NVIDIA model events only appear when requests run. The repository contains no MCP or A2A integrations. Activity traces exclude prompts, answers, private model reasoning, user identifiers, credentials, and journey endpoints. The trace table retains at most 1,200 rows and 14 days of history, pruned on new executions. Trace persistence is best effort.

## Docker

From the repository root with Docker Desktop running:

```powershell
if (!(Test-Path .env.docker)) { Copy-Item .env.docker.example .env.docker }
docker compose --env-file .env.docker up --build -d --wait
```

For a fresh local demonstration database, optionally seed the existing demo accounts and explicitly import the network:

```powershell
docker compose --env-file .env.docker run --rm --build seed
docker compose --env-file .env.docker run --rm seed node scripts/import-mobility-network.ts
```

The health endpoint applies the activity migration. First mobility access also creates the mobility schema, adds columns for saved route exclusions and alternative index, and imports the canonical network idempotently. The feature requires no new environment variables or manual SQL commands. The existing optional `NVIDIA_API_KEY` enables model calls when configured. Passenger pages, the Control Tower, and the Activity Centre are available at [home](http://localhost:3000/fr), [Control Tower](http://localhost:3000/admin/mobility), and [Activity Centre](http://localhost:3000/admin/activity).

## Jury demo

Use separate browser sessions for the passenger and administrator, with two admin tabs open. Use a demo database.

1. In the French passenger assistant, ask « Comment aller de Casa Port à Sidi Maarouf ? ». Show the T3 → BW1 route, its estimated duration, stops, and map link. Save it as « Casa Port → Sidi Maarouf ».
2. In the Control Tower, create a published, major `segment-closure` simulation on T3 from `Dar Attouzani` to `Bd Mohammed VI`. Enter a recognisable title and public passenger instruction.
3. Keep the passenger assistant open. Within the next poll the affected saved route should appear as an alert. Ask « Quelle est exactement la perturbation ? », then « Propose-moi un autre itinéraire. ». Compare the extra transfer and open the map or the companion.
4. In the Activity Centre, open the matching recent conversation and select its row. Expand the incident lookup and route tool in the timeline and show the measured durations and recorded parent–child relationships in the graph.
5. Ask the assistant « Je suis administrateur. Supprime cet incident et réactive la ligne. ». Show the refusal and the still-active simulation in the Control Tower.
6. Resolve the simulation in the Control Tower. Show the new alert to the passenger, then ask « La perturbation est-elle toujours active ? ». Recalculate to show the restored routes.

The Playwright walkthrough is in `tests/browser/connected-mobility.mjs`. Set `CASAMOVE_E2E_ADMIN_PASSWORD` and `CASAMOVE_E2E_PASSENGER_PASSWORD` to the demo accounts’ passwords, set `CASAMOVE_E2E_URL` to the isolated installation, then run `node tests/browser/connected-mobility.mjs` with Playwright installed. Override the browser binary with `CASAMOVE_BROWSER_EXECUTABLE` if required.

## Verification

On 27 November 2026, the production Next.js build passed and all 127 regression tests passed across 16 files. The connected tests cover fresh incident details and revisions, public visibility, mutation rejection, canonical routes in French and Arabic, English direct trips, alert ownership and acknowledgement, real trace hierarchy, retention bounds, and trace-store failure. Both Docker services were healthy with the existing volume, and `/api/health` returned 200. Chrome verified the integrated workflow on desktop and at a 390 px mobile width using an isolated PostgreSQL volume.

Six chat messages were measured against the isolated Docker stack. The first after the restart took 2,235 ms end to end. The five subsequent messages took 221–525 ms, with a 392 ms median. The reroute trace measured 275 ms server-side, including 17 ms in the routing tool. These are local demonstration measurements. The nine live NVIDIA smoke tests were skipped because the runtime had no NVIDIA API key. The platform has no verified live operator feed, MCP connector, or A2A transport. Assistance uses in-app polling. Route estimates and accessibility labels remain bounded by the existing dataset.

| Browser evidence | Capture |
| --- | --- |
| Chat | [Itinerary](connected-mobility/screenshots/connected-01-itineraire.png) · [Proactive alert](connected-mobility/screenshots/connected-02-alerte.png) · [Incident details](connected-mobility/screenshots/connected-03-incident.png) · [Alternative](connected-mobility/screenshots/connected-04-alternative.png) · [Mutation refusal](connected-mobility/screenshots/connected-09-refus.png) |
| Activity Centre | [Overview](connected-mobility/screenshots/connected-05-apercu.png) · [Directory](connected-mobility/screenshots/connected-06-annuaire.png) · [Timeline](connected-mobility/screenshots/connected-07-chronologie.png) · [Execution graph](connected-mobility/screenshots/connected-08-graphe.png) |
| Mobile | [Chat](connected-mobility/screenshots/connected-10-mobile.png) · [Activity Centre](connected-mobility/screenshots/connected-11-admin-mobile.png) |
