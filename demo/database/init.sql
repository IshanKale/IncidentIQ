CREATE TABLE IF NOT EXISTS demo_health (
  id integer PRIMARY KEY,
  status text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO demo_health (id, status) VALUES (1, 'healthy') ON CONFLICT (id) DO NOTHING;
