CREATE SCHEMA IF NOT EXISTS unisson_game;
REVOKE ALL ON SCHEMA unisson_game FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS unisson_game.settings (
  id smallint PRIMARY KEY CHECK (id = 1),
  token_hash text NOT NULL CHECK (token_hash ~ '^[0-9a-f]{64}$')
);
CREATE TABLE IF NOT EXISTS unisson_game.live_room (
  id smallint PRIMARY KEY CHECK (id = 1),
  revision bigint NOT NULL CHECK (revision >= 0),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS unisson_game.audio (
  path text PRIMARY KEY CHECK (path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}-[01]\.mp3$'),
  data bytea NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 4000000),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE unisson_game.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE unisson_game.live_room ENABLE ROW LEVEL SECURITY;
ALTER TABLE unisson_game.audio ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE unisson_game.settings, unisson_game.live_room, unisson_game.audio FROM PUBLIC, anon, authenticated;
