-- CRM, campaign and scheduling extensions for OpenBrands.

do $$ begin
  create type public.proposal_status as enum ('draft','pending_approval','sent','accepted','rejected','expired');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.appointment_status as enum ('proposed','confirmed','completed','cancelled','no_show');
exception when duplicate_object then null; end $$;

create table if not exists public.proposals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  client_id uuid references public.clients(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  title text not null,
  summary text,
  amount numeric(12,2),
  currency char(3) not null default 'INR',
  status public.proposal_status not null default 'draft',
  terms jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  client_id uuid references public.clients(id) on delete set null,
  lead_id uuid references public.leads(id) on delete set null,
  title text not null,
  scheduled_at timestamptz not null,
  duration_minutes integer not null default 30,
  meeting_url text,
  status public.appointment_status not null default 'proposed',
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.campaigns (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  provider text not null default 'meta',
  account_ref text,
  name text not null,
  objective text,
  daily_budget numeric(12,2),
  currency char(3) not null default 'INR',
  status text not null default 'draft' check (status in ('draft','pending_approval','approved','active','paused','completed','rejected')),
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.model_configs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  provider text not null,
  model_name text not null,
  secret_ref text,
  capabilities jsonb not null default '[]'::jsonb,
  enabled boolean not null default true,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique(workspace_id, provider, model_name)
);

create table if not exists public.user_flow_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  target_origin text not null,
  flow_name text not null,
  status text not null default 'queued',
  steps jsonb not null default '[]'::jsonb,
  failures jsonb not null default '[]'::jsonb,
  evidence_paths jsonb not null default '[]'::jsonb,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_proposals_workspace_status on public.proposals(workspace_id, status, created_at desc);
create index if not exists idx_appointments_workspace_date on public.appointments(workspace_id, scheduled_at);
create index if not exists idx_campaigns_workspace_status on public.campaigns(workspace_id, status, created_at desc);
create index if not exists idx_user_flow_runs_workspace on public.user_flow_runs(workspace_id, created_at desc);

alter table public.proposals enable row level security;
alter table public.appointments enable row level security;
alter table public.campaigns enable row level security;
alter table public.model_configs enable row level security;
alter table public.user_flow_runs enable row level security;

create policy "proposals workspace access" on public.proposals for all
using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id));
create policy "appointments workspace access" on public.appointments for all
using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id));
create policy "campaigns workspace access" on public.campaigns for all
using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id));
create policy "model configs workspace access" on public.model_configs for all
using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id));
create policy "user flow runs workspace access" on public.user_flow_runs for all
using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id));
