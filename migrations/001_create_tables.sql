create table if not exists poker_tables (
  id text primary key,
  invite_token text not null unique,
  code text not null unique,
  closed boolean not null default false,
  state jsonb not null,
  updated_at timestamptz not null default now()
);

create index if not exists poker_tables_open_idx on poker_tables (closed);
