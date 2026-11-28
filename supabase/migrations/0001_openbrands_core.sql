-- OpenBrands core schema (starter).
-- Run with Supabase CLI in a development project first; review RLS before production.

create extension if not exists pgcrypto;

do $$ begin
  create type public.business_mode as enum ('brand', 'freelance');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.entry_path as enum ('own-brand', 'own-freelance', 'start-brand', 'start-freelancing');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.project_status as enum ('idea', 'planning', 'active', 'paused', 'completed', 'archived');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.task_status as enum ('pending', 'queued', 'running', 'waiting_approval', 'completed', 'failed', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.approval_status as enum ('pending', 'approved', 'rejected', 'expired', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.lead_stage as enum ('research', 'qualified', 'draft_ready', 'contacted', 'replied', 'call_booked', 'proposal', 'won', 'lost', 'suppressed');
exception when duplicate_object then null; end $$;

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  mode public.business_mode not null,
  entry_path public.entry_path not null,
  niche text,
  website text,
  selected_theme_id text not null default 'midnight',
  settings jsonb not null default '{"approval_mode":true}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner','admin','member','viewer')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  description text,
  type text not null default 'general',
  status public.project_status not null default 'planning',
  theme_id text,
  deadline timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  company text,
  email text,
  website text,
  status text not null default 'prospect',
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  parent_task_id uuid references public.tasks(id) on delete set null,
  title text not null,
  description text,
  status public.task_status not null default 'pending',
  priority smallint not null default 3 check (priority between 1 and 5),
  assigned_agent text,
  input jsonb not null default '{}'::jsonb,
  output jsonb not null default '{}'::jsonb,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.workflow_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  workflow_key text not null,
  workflow_version integer not null default 1,
  status public.task_status not null default 'queued',
  input jsonb not null default '{}'::jsonb,
  output jsonb not null default '{}'::jsonb,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  workflow_run_id uuid references public.workflow_runs(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete set null,
  agent_key text not null,
  model_provider text,
  model_name text,
  status public.task_status not null default 'queued',
  input jsonb not null default '{}'::jsonb,
  output jsonb not null default '{}'::jsonb,
  usage jsonb not null default '{}'::jsonb,
  error jsonb,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  company_name text not null,
  contact_name text,
  role text,
  website text,
  email text,
  source text not null,
  source_url text,
  stage public.lead_stage not null default 'research',
  fit_score numeric(5,2),
  permission_basis text,
  permission_evidence jsonb not null default '{}'::jsonb,
  opted_out boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.outreach_drafts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete set null,
  channel text not null check (channel in ('email','instagram','whatsapp')),
  subject text,
  body text not null,
  status text not null default 'draft' check (status in ('draft','pending_approval','approved','sent','rejected','suppressed')),
  permission_basis text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

create table if not exists public.content_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  title text not null,
  content_type text not null,
  channel text,
  status text not null default 'idea',
  caption text,
  script text,
  media_path text,
  scheduled_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.content_reviews (
  id uuid primary key default gen_random_uuid(),
  content_item_id uuid not null references public.content_items(id) on delete cascade,
  reviewer_type text not null default 'agent',
  overall_score numeric(5,2),
  passed boolean not null default false,
  checks jsonb not null default '{}'::jsonb,
  issues jsonb not null default '[]'::jsonb,
  suggested_edits jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.content_iterations (
  id uuid primary key default gen_random_uuid(),
  content_item_id uuid not null references public.content_items(id) on delete cascade,
  iteration integer not null,
  change_summary text,
  media_path text,
  review_id uuid references public.content_reviews(id) on delete set null,
  created_at timestamptz not null default now(),
  unique(content_item_id, iteration)
);

create table if not exists public.questionnaires (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  client_id uuid references public.clients(id) on delete set null,
  title text not null,
  questions jsonb not null default '[]'::jsonb,
  public_token_hash text,
  status text not null default 'draft',
  created_at timestamptz not null default now()
);

create table if not exists public.questionnaire_responses (
  id uuid primary key default gen_random_uuid(),
  questionnaire_id uuid not null references public.questionnaires(id) on delete cascade,
  answers jsonb not null default '{}'::jsonb,
  submitted_at timestamptz not null default now()
);

create table if not exists public.approvals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  agent_run_id uuid references public.agent_runs(id) on delete set null,
  action_type text not null,
  action_payload jsonb not null,
  payload_sha256 text not null,
  reason text not null,
  status public.approval_status not null default 'pending',
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.artifacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  agent_run_id uuid references public.agent_runs(id) on delete set null,
  name text not null,
  artifact_type text not null,
  storage_path text,
  local_relative_path text,
  mime_type text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.integrations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  provider text not null,
  account_label text,
  secret_ref text,
  granted_scopes jsonb not null default '[]'::jsonb,
  status text not null default 'disconnected',
  created_at timestamptz not null default now(),
  unique(workspace_id, provider, account_label)
);

create table if not exists public.authorised_targets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  target_origin text not null,
  exact_hosts text[] not null,
  authorisation_reference text not null,
  approved_by uuid not null references auth.users(id),
  valid_from timestamptz not null default now(),
  valid_until timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.security_test_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  authorised_target_id uuid not null references public.authorised_targets(id) on delete restrict,
  scan_type text not null check (scan_type in ('passive','active','user_flow')),
  status text not null default 'queued',
  findings jsonb not null default '[]'::jsonb,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.worker_devices (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  platform text not null,
  version text,
  status text not null default 'offline',
  capabilities jsonb not null default '[]'::jsonb,
  last_heartbeat timestamptz,
  registered_at timestamptz not null default now()
);

create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  actor_type text not null,
  actor_id text,
  event_type text not null,
  resource_type text,
  resource_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_projects_workspace on public.projects(workspace_id, created_at desc);
create index if not exists idx_tasks_workspace_status on public.tasks(workspace_id, status, created_at desc);
create index if not exists idx_leads_workspace_stage on public.leads(workspace_id, stage, created_at desc);
create index if not exists idx_approvals_workspace_status on public.approvals(workspace_id, status, created_at desc);
create index if not exists idx_content_workspace_status on public.content_items(workspace_id, status, created_at desc);
create index if not exists idx_audit_workspace_time on public.audit_events(workspace_id, created_at desc);

-- Workspace membership helper. SECURITY DEFINER avoids recursive RLS evaluation.
create or replace function public.is_workspace_member(target_workspace uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.workspaces w
    where w.id = target_workspace and w.owner_id = auth.uid()
  ) or exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = target_workspace and wm.user_id = auth.uid()
  );
$$;

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.projects enable row level security;
alter table public.clients enable row level security;
alter table public.tasks enable row level security;
alter table public.workflow_runs enable row level security;
alter table public.agent_runs enable row level security;
alter table public.leads enable row level security;
alter table public.outreach_drafts enable row level security;
alter table public.content_items enable row level security;
alter table public.content_reviews enable row level security;
alter table public.content_iterations enable row level security;
alter table public.questionnaires enable row level security;
alter table public.questionnaire_responses enable row level security;
alter table public.approvals enable row level security;
alter table public.artifacts enable row level security;
alter table public.integrations enable row level security;
alter table public.authorised_targets enable row level security;
alter table public.security_test_runs enable row level security;
alter table public.worker_devices enable row level security;
alter table public.audit_events enable row level security;

create policy "workspace owners and members can read workspaces" on public.workspaces
for select using (public.is_workspace_member(id));
create policy "owners can create workspaces" on public.workspaces
for insert with check (owner_id = auth.uid());
create policy "owners can update workspaces" on public.workspaces
for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy "members can read memberships" on public.workspace_members
for select using (public.is_workspace_member(workspace_id));
create policy "owners can manage memberships" on public.workspace_members
for all using (exists (select 1 from public.workspaces w where w.id = workspace_id and w.owner_id = auth.uid()))
with check (exists (select 1 from public.workspaces w where w.id = workspace_id and w.owner_id = auth.uid()));

-- Workspace-scoped policies for all remaining tables.
do $$
declare t text;
begin
  foreach t in array array[
    'projects','clients','tasks','workflow_runs','agent_runs','leads','outreach_drafts',
    'content_items','questionnaires','approvals','artifacts','integrations',
    'authorised_targets','security_test_runs','worker_devices','audit_events'
  ] loop
    execute format('create policy "%s workspace access" on public.%I for all using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id))', t, t);
  end loop;
end $$;

-- Child rows inherit access through their parent workspace. They are intentionally
-- not exposed by a public client until server-side ownership joins are implemented.
create policy "content review access through content item" on public.content_reviews
for all using (exists (
  select 1 from public.content_items ci
  where ci.id = content_item_id and public.is_workspace_member(ci.workspace_id)
)) with check (exists (
  select 1 from public.content_items ci
  where ci.id = content_item_id and public.is_workspace_member(ci.workspace_id)
));

create policy "content iteration access through content item" on public.content_iterations
for all using (exists (
  select 1 from public.content_items ci
  where ci.id = content_item_id and public.is_workspace_member(ci.workspace_id)
)) with check (exists (
  select 1 from public.content_items ci
  where ci.id = content_item_id and public.is_workspace_member(ci.workspace_id)
));

create policy "questionnaire response access through questionnaire" on public.questionnaire_responses
for all using (exists (
  select 1 from public.questionnaires q
  where q.id = questionnaire_id and public.is_workspace_member(q.workspace_id)
)) with check (exists (
  select 1 from public.questionnaires q
  where q.id = questionnaire_id and public.is_workspace_member(q.workspace_id)
));
