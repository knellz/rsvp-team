-- RSVP team page: approved promo pictures for the team, and their picture requests.
-- Teammates never sign in to Supabase. They hold a personal access code; only the `team`
-- edge function (service role, server side) can read or write these tables.
-- RLS is on with NO policies on purpose: anon and authenticated get nothing.

create table if not exists public.team_members (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 60),
  role        text not null default 'team' check (role in ('team', 'admin')),
  code_hash   text not null unique,              -- sha256 of the access code; the code itself is never stored
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  last_seen   timestamptz
);

create table if not exists public.team_media (
  id           uuid primary key default gen_random_uuid(),
  source_name  text not null unique,              -- vault file name it came from
  title        text not null check (char_length(title) <= 80),
  category     text not null check (category in ('pictures', 'banners', 'slides')),
  group_key    text,                              -- banners: one grid set (day + variant)
  path         text not null,
  thumb_path   text not null,
  width        int,
  height       int,
  sort         int not null default 0,
  created_at   timestamptz not null default now()
);
create index if not exists team_media_cat_idx on public.team_media (category, sort desc);

create table if not exists public.team_requests (
  id          uuid primary key default gen_random_uuid(),
  member_id   uuid not null references public.team_members (id) on delete cascade,
  kind        text not null check (kind in ('new', 'edit', 'other')),
  body        text not null check (char_length(body) between 3 and 500),
  status      text not null default 'new' check (status in ('new', 'seen', 'in_progress', 'done', 'declined')),
  note        text check (char_length(note) <= 300),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists team_requests_member_idx on public.team_requests (member_id, created_at desc);
create index if not exists team_requests_status_idx on public.team_requests (status, created_at);

create table if not exists public.team_login_fails (
  id  bigint generated always as identity primary key,
  ip  text not null,
  at  timestamptz not null default now()
);
create index if not exists team_login_fails_ip_idx on public.team_login_fails (ip, at desc);

alter table public.team_members     enable row level security;
alter table public.team_media       enable row level security;
alter table public.team_requests    enable row level security;
alter table public.team_login_fails enable row level security;

revoke all on public.team_members, public.team_media, public.team_requests, public.team_login_fails
  from anon, authenticated;

-- Private bucket: files are only reachable through short-lived signed links the function hands out.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('team-media', 'team-media', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;
