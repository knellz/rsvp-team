-- The Make tab: team picture generations and "send to Korey" approvals.
-- Same rule as the rest: RLS on with no policies; only the `team` function (service role) touches these.
alter table public.team_members add column if not exists can_approve boolean not null default false;

create table if not exists public.team_generations (
  id          uuid primary key default gen_random_uuid(),
  member_id   uuid not null references public.team_members (id) on delete cascade,
  status      text not null default 'running' check (status in ('running', 'done', 'failed')),
  path        text,
  light       text,
  moment      text,
  note        text check (char_length(note) <= 200),
  error       text check (char_length(error) <= 200),
  cost_usd    numeric(8,4),
  created_at  timestamptz not null default now()
);
create index if not exists team_generations_member_idx on public.team_generations (member_id, created_at desc);

create table if not exists public.team_submissions (
  id           uuid primary key default gen_random_uuid(),
  member_id    uuid not null references public.team_members (id) on delete cascade,
  destination  text not null check (destination in ('page', 'ad')),
  image_path   text not null,
  caption      text not null check (char_length(caption) <= 2500),
  song         text not null check (char_length(song) <= 160),
  note         text check (char_length(note) <= 500),
  status       text not null default 'new' check (status in ('new', 'approved', 'sent_back')),
  reply        text check (char_length(reply) <= 500),
  notified_at  timestamptz,
  created_at   timestamptz not null default now(),
  decided_at   timestamptz
);
create index if not exists team_submissions_status_idx on public.team_submissions (status, created_at);
create index if not exists team_submissions_member_idx on public.team_submissions (member_id, created_at desc);

-- The picture recipe and song list, pushed from the vault by team_sync.py.
create table if not exists public.team_config (
  key         text primary key,
  value       jsonb not null,
  updated_at  timestamptz not null default now()
);

alter table public.team_config enable row level security;
alter table public.team_generations enable row level security;
alter table public.team_submissions enable row level security;
revoke all on public.team_config, public.team_generations, public.team_submissions from anon, authenticated;
