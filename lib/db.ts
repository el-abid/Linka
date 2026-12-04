import { Pool } from "pg";

// Cette app ne lit jamais DATABASE_URL directement : sur ce poste la variable
// globale pointe vers une autre base (dental_saas). Voir scripts/db-url.mjs.
export const connectionString =
  process.env.CASAMOVE_DATABASE_URL ??
  "postgresql://casamove@127.0.0.1:5544/casamove_dev";

const globalDb = globalThis as unknown as {
  __casamovePool?: Pool;
  __casamoveReady?: Promise<void>;
};

export const pool =
  globalDb.__casamovePool ??
  new Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 30_000,
  });

globalDb.__casamovePool = pool;

async function migrate() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS tickets (
      number       text PRIMARY KEY,
      status       text NOT NULL DEFAULT 'pending',
      priority     text NOT NULL,
      theme        text NOT NULL,
      locale       text NOT NULL,
      thread_id    text NOT NULL,
      user_query   text NOT NULL,
      draft        text NOT NULL,
      created_at   timestamptz NOT NULL DEFAULT now(),
      sla_deadline timestamptz NOT NULL
    );

    CREATE INDEX IF NOT EXISTS tickets_status_idx
      ON tickets (status, created_at DESC);

    CREATE SEQUENCE IF NOT EXISTS ticket_number_seq START WITH 149;

    CREATE TABLE IF NOT EXISTS signals (
      id         serial PRIMARY KEY,
      kind       text NOT NULL,
      line       text,
      payload    jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      expires_at timestamptz NOT NULL
    );

    CREATE INDEX IF NOT EXISTS signals_created_idx
      ON signals (created_at DESC);

    CREATE TABLE IF NOT EXISTS users (
      id            serial PRIMARY KEY,
      email         text NOT NULL UNIQUE,
      password_hash text NOT NULL,
      full_name     text NOT NULL,
      phone         text,
      role          text NOT NULL DEFAULT 'user',
      locale        text NOT NULL DEFAULT 'fr',
      mfa_secret    text,
      mfa_enabled   boolean NOT NULL DEFAULT false,
      mfa_recovery_codes jsonb NOT NULL DEFAULT '[]'::jsonb,
      created_at    timestamptz NOT NULL DEFAULT now()
    );

    ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_secret text;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_enabled boolean NOT NULL DEFAULT false;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_recovery_codes jsonb NOT NULL DEFAULT '[]'::jsonb;

    CREATE TABLE IF NOT EXISTS sessions (
      id         serial PRIMARY KEY,
      token_hash text NOT NULL UNIQUE,
      user_id    integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);

    CREATE TABLE IF NOT EXISTS mfa_challenges (
      token_hash text PRIMARY KEY,
      user_id    integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      attempts   integer NOT NULL DEFAULT 0,
      expires_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS mfa_challenges_user_idx
      ON mfa_challenges (user_id, expires_at DESC);

    CREATE TABLE IF NOT EXISTS subscriptions (
      id         serial PRIMARY KEY,
      user_id    integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      plan       text NOT NULL,
      status     text NOT NULL DEFAULT 'active',
      started_at timestamptz NOT NULL DEFAULT now(),
      ends_at    timestamptz NOT NULL,
      auto_renew boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS subscriptions_user_idx
      ON subscriptions (user_id, ends_at DESC);

    ALTER TABLE signals
      ADD COLUMN IF NOT EXISTS user_id integer REFERENCES users(id) ON DELETE CASCADE;

    ALTER TABLE signals
      ADD COLUMN IF NOT EXISTS severity text NOT NULL DEFAULT 'info';

    ALTER TABLE signals
      ADD COLUMN IF NOT EXISTS created_by integer REFERENCES users(id) ON DELETE SET NULL;

    ALTER TABLE signals
      ADD COLUMN IF NOT EXISTS created_by_email text NOT NULL DEFAULT '';

    CREATE INDEX IF NOT EXISTS signals_user_idx
      ON signals (user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS signal_deliveries (
      id           serial PRIMARY KEY,
      signal_id    integer NOT NULL REFERENCES signals(id) ON DELETE CASCADE,
      user_id      integer REFERENCES users(id) ON DELETE CASCADE,
      session_id   text,
      delivered_at timestamptz NOT NULL DEFAULT now(),
      read_at      timestamptz,
      dismissed_at timestamptz
    );

    ALTER TABLE signal_deliveries
      ADD COLUMN IF NOT EXISTS read_at timestamptz;

    UPDATE signal_deliveries
    SET read_at = dismissed_at
    WHERE read_at IS NULL AND dismissed_at IS NOT NULL;

    CREATE INDEX IF NOT EXISTS signal_deliveries_signal_idx
      ON signal_deliveries (signal_id, delivered_at DESC);

    CREATE UNIQUE INDEX IF NOT EXISTS signal_deliveries_user_idx
      ON signal_deliveries (signal_id, user_id)
      WHERE user_id IS NOT NULL;

    CREATE UNIQUE INDEX IF NOT EXISTS signal_deliveries_session_idx
      ON signal_deliveries (signal_id, session_id)
      WHERE session_id IS NOT NULL;

    ALTER TABLE tickets
      ADD COLUMN IF NOT EXISTS user_id integer REFERENCES users(id) ON DELETE SET NULL;

    ALTER TABLE tickets
      ADD COLUMN IF NOT EXISTS provider text NOT NULL DEFAULT 'tram';

    ALTER TABLE tickets
      ADD COLUMN IF NOT EXISTS assigned_to integer REFERENCES users(id) ON DELETE SET NULL;

    ALTER TABLE tickets
      ADD COLUMN IF NOT EXISTS assigned_at timestamptz;

    ALTER TABLE tickets
      ADD COLUMN IF NOT EXISTS sentiment text NOT NULL DEFAULT 'neutral';

    ALTER TABLE tickets
      ADD COLUMN IF NOT EXISTS line text;

    CREATE INDEX IF NOT EXISTS tickets_line_idx
      ON tickets (line, created_at DESC);

    ALTER TABLE tickets
      ADD COLUMN IF NOT EXISTS resolved_at timestamptz;

    ALTER TABLE tickets
      ADD COLUMN IF NOT EXISTS csat_score integer;

    ALTER TABLE tickets
      ADD COLUMN IF NOT EXISTS csat_at timestamptz;

    ALTER TABLE tickets
      ADD COLUMN IF NOT EXISTS channel text NOT NULL DEFAULT 'chat';

    ALTER TABLE tickets
      ADD COLUMN IF NOT EXISTS requester_email text;

    ALTER TABLE tickets
      ADD COLUMN IF NOT EXISTS external_thread_id text;

    CREATE UNIQUE INDEX IF NOT EXISTS tickets_external_thread_idx
      ON tickets (channel, external_thread_id)
      WHERE external_thread_id IS NOT NULL;

    UPDATE tickets
    SET status = 'resolved',
        resolved_at = COALESCE(resolved_at, created_at)
    WHERE status = 'approved';

    UPDATE tickets SET theme = 'ponctualité' WHERE theme = 'ponctualitÃ©';
    UPDATE tickets SET theme = 'propreté' WHERE theme = 'propretÃ©';
    UPDATE tickets SET theme = 'sécurité' WHERE theme = 'sÃ©curitÃ©';

    CREATE INDEX IF NOT EXISTS tickets_sentiment_idx
      ON tickets (sentiment, created_at DESC);

    CREATE TABLE IF NOT EXISTS ticket_messages (
      id            serial PRIMARY KEY,
      ticket_number text NOT NULL REFERENCES tickets(number) ON DELETE CASCADE,
      role          text NOT NULL,
      body          text NOT NULL,
      author_email  text NOT NULL DEFAULT '',
      created_at    timestamptz NOT NULL DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS ticket_messages_ticket_idx
      ON ticket_messages (ticket_number, created_at ASC);

    ALTER TABLE ticket_messages
      ADD COLUMN IF NOT EXISTS external_id text;

    CREATE UNIQUE INDEX IF NOT EXISTS ticket_messages_external_idx
      ON ticket_messages (external_id)
      WHERE external_id IS NOT NULL;

    CREATE TABLE IF NOT EXISTS email_outbox (
      id                  serial PRIMARY KEY,
      ticket_number       text NOT NULL REFERENCES tickets(number) ON DELETE CASCADE,
      gmail_thread_id     text,
      recipient_email     text NOT NULL,
      subject             text NOT NULL DEFAULT '',
      body                text NOT NULL,
      dedupe_key          text NOT NULL UNIQUE,
      status              text NOT NULL DEFAULT 'pending',
      attempts            integer NOT NULL DEFAULT 0,
      last_error          text,
      external_message_id text,
      created_at          timestamptz NOT NULL DEFAULT now(),
      sent_at             timestamptz
    );

    CREATE INDEX IF NOT EXISTS email_outbox_status_idx
      ON email_outbox (status, created_at ASC);

    CREATE TABLE IF NOT EXISTS ticket_events (
      id            serial PRIMARY KEY,
      ticket_number text NOT NULL REFERENCES tickets(number) ON DELETE CASCADE,
      event         text NOT NULL,
      actor_id      integer REFERENCES users(id) ON DELETE SET NULL,
      actor_email   text NOT NULL DEFAULT '',
      detail        text NOT NULL DEFAULT '',
      created_at    timestamptz NOT NULL DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS ticket_events_ticket_idx
      ON ticket_events (ticket_number, created_at ASC);

    CREATE TABLE IF NOT EXISTS ticket_decisions (
      id            serial PRIMARY KEY,
      ticket_number text NOT NULL REFERENCES tickets(number) ON DELETE CASCADE,
      action        text NOT NULL,
      comment       text NOT NULL DEFAULT '',
      admin_id      integer REFERENCES users(id) ON DELETE SET NULL,
      admin_email   text NOT NULL,
      created_at    timestamptz NOT NULL DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS ticket_decisions_ticket_idx
      ON ticket_decisions (ticket_number, created_at ASC);

    CREATE TABLE IF NOT EXISTS agent_traces (
      id            serial PRIMARY KEY,
      created_at    timestamptz NOT NULL DEFAULT now(),
      session_id    text NOT NULL DEFAULT '',
      channel       text NOT NULL DEFAULT 'chat',
      provider      text NOT NULL DEFAULT 'tram',
      query         text NOT NULL DEFAULT '',
      intent        text NOT NULL DEFAULT 'unknown',
      confidence    real,
      theme         text,
      priority      text,
      sentiment     text,
      route         text NOT NULL DEFAULT 'unknown',
      reply         text NOT NULL DEFAULT '',
      sources       jsonb NOT NULL DEFAULT '[]'::jsonb,
      ticket_number text,
      duration_ms   integer,
      prompt_tokens integer NOT NULL DEFAULT 0,
      completion_tokens integer NOT NULL DEFAULT 0,
      llm_calls     integer NOT NULL DEFAULT 0,
      status        text NOT NULL DEFAULT 'ok',
      model         text,
      metadata      jsonb NOT NULL DEFAULT '{}'::jsonb
    );

    ALTER TABLE agent_traces
      ADD COLUMN IF NOT EXISTS prompt_tokens integer NOT NULL DEFAULT 0;

    ALTER TABLE agent_traces
      ADD COLUMN IF NOT EXISTS completion_tokens integer NOT NULL DEFAULT 0;

    ALTER TABLE agent_traces
      ADD COLUMN IF NOT EXISTS llm_calls integer NOT NULL DEFAULT 0;

    CREATE INDEX IF NOT EXISTS agent_traces_created_idx
      ON agent_traces (created_at DESC);

    CREATE INDEX IF NOT EXISTS agent_traces_provider_idx
      ON agent_traces (provider, created_at DESC);

    CREATE TABLE IF NOT EXISTS rate_limits (
      bucket_key text PRIMARY KEY,
      count      integer NOT NULL DEFAULT 0,
      reset_at   timestamptz NOT NULL
    );

    CREATE INDEX IF NOT EXISTS rate_limits_reset_idx
      ON rate_limits (reset_at);

    DELETE FROM rate_limits WHERE reset_at < now() - interval '7 days';

    DELETE FROM mfa_challenges WHERE expires_at < now() - interval '1 day';

    DELETE FROM agent_traces
    WHERE created_at < now() - interval '90 days';

    INSERT INTO ticket_events
      (ticket_number, event, actor_email, detail, created_at)
    SELECT t.number, 'created', 'système', 'Dossier créé', t.created_at
    FROM tickets t
    WHERE NOT EXISTS (
      SELECT 1 FROM ticket_events e
      WHERE e.ticket_number = t.number AND e.event = 'created'
    );

    INSERT INTO ticket_events
      (ticket_number, event, actor_id, actor_email, detail, created_at)
    SELECT d.ticket_number, d.action, d.admin_id, d.admin_email,
           d.comment, d.created_at
    FROM ticket_decisions d
    WHERE NOT EXISTS (
      SELECT 1 FROM ticket_events e
      WHERE e.ticket_number = d.ticket_number
        AND e.event = d.action
        AND e.actor_email = d.admin_email
        AND e.detail = d.comment
    );
  `);
}

export function ensureDb(): Promise<void> {
  if (!globalDb.__casamoveReady) {
    globalDb.__casamoveReady = migrate().catch((error) => {
      globalDb.__casamoveReady = undefined;
      throw error;
    });
  }
  return globalDb.__casamoveReady;
}
