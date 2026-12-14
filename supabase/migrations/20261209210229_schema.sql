-- Phase 2: the workspace schema.
--
-- Every row belongs to an organization. Who may read it is decided here, by
-- policy, from the organization claim on the Clerk session token. Application
-- code never filters by organization.

-- RLS on by default, not per table. A table someone forgot to secure returns
-- everything silently; a secured table with no policy returns nothing, which
-- is visible. This trigger makes the first case impossible for any table
-- created in public from here on, including by later migrations.
create function public.enable_rls_on_new_table()
returns event_trigger
language plpgsql
as $$
declare
  command record;
begin
  for command in
    select * from pg_event_trigger_ddl_commands()
    where command_tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      and schema_name = 'public'
  loop
    execute format('alter table %s enable row level security', command.object_identity);
  end loop;
end;
$$;

create event trigger enable_rls_on_new_table
  on ddl_command_end
  when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
  execute function public.enable_rls_on_new_table();

-- Outside public so the Data API doesn't expose it as an RPC.
create schema private;
grant usage on schema private to authenticated;

-- Session token v2 carries the active organization as o.id. One function so
-- every policy reads the claim the same way.
create function private.current_org_id()
returns text
language sql
stable
as $$
  select auth.jwt() -> 'o' ->> 'id'
$$;

-- Organizations live in Clerk; this table mirrors their ids so that ownership
-- is a foreign key and deleting an organization cascades in the database.
create table public.organizations (
  id text primary key,
  name text not null,
  created_at timestamptz not null default now()
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  org_id text not null references public.organizations (id) on delete cascade,
  repo_owner text not null,
  repo_name text not null,
  created_at timestamptz not null default now(),
  unique (org_id, repo_owner, repo_name),
  unique (id, org_id)
);

create table public.analyses (
  id uuid primary key default gen_random_uuid(),
  org_id text not null references public.organizations (id) on delete cascade,
  project_id uuid not null,
  status text not null check (status in ('queued', 'parsing', 'complete', 'failed')),
  commit_sha text,
  error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (id, org_id),
  -- Composite keys keep a child's org_id equal to its parent's, so a row can't
  -- sit under one organization's analysis while claiming another's.
  foreign key (project_id, org_id) references public.projects (id, org_id) on delete cascade
);

create table public.files (
  id uuid primary key default gen_random_uuid(),
  org_id text not null references public.organizations (id) on delete cascade,
  analysis_id uuid not null,
  path text not null,
  unique (analysis_id, path),
  unique (id, org_id),
  foreign key (analysis_id, org_id) references public.analyses (id, org_id) on delete cascade
);

create table public.edges (
  id uuid primary key default gen_random_uuid(),
  org_id text not null references public.organizations (id) on delete cascade,
  analysis_id uuid not null,
  source_file_id uuid not null,
  target_file_id uuid not null,
  kind text not null check (kind in ('import', 're-export', 'dynamic-import', 'require')),
  foreign key (analysis_id, org_id) references public.analyses (id, org_id) on delete cascade,
  foreign key (source_file_id, org_id) references public.files (id, org_id) on delete cascade,
  foreign key (target_file_id, org_id) references public.files (id, org_id) on delete cascade
);

create table public.routes (
  id uuid primary key default gen_random_uuid(),
  org_id text not null references public.organizations (id) on delete cascade,
  analysis_id uuid not null,
  file_id uuid not null,
  method text not null,
  path text not null,
  foreign key (analysis_id, org_id) references public.analyses (id, org_id) on delete cascade,
  foreign key (file_id, org_id) references public.files (id, org_id) on delete cascade
);

create table public.explanations (
  id uuid primary key default gen_random_uuid(),
  org_id text not null references public.organizations (id) on delete cascade,
  analysis_id uuid not null,
  file_id uuid not null,
  body text not null,
  created_at timestamptz not null default now(),
  foreign key (analysis_id, org_id) references public.analyses (id, org_id) on delete cascade,
  foreign key (file_id, org_id) references public.files (id, org_id) on delete cascade
);

create table public.file_roles (
  id uuid primary key default gen_random_uuid(),
  org_id text not null references public.organizations (id) on delete cascade,
  analysis_id uuid not null,
  file_id uuid not null,
  role text not null,
  unique (file_id),
  foreign key (analysis_id, org_id) references public.analyses (id, org_id) on delete cascade,
  foreign key (file_id, org_id) references public.files (id, org_id) on delete cascade
);

create table public.insights (
  id uuid primary key default gen_random_uuid(),
  org_id text not null references public.organizations (id) on delete cascade,
  analysis_id uuid not null,
  body text not null,
  created_at timestamptz not null default now(),
  foreign key (analysis_id, org_id) references public.analyses (id, org_id) on delete cascade
);

-- The trigger already did this. Stated again so the migration reads as
-- complete on its own and doesn't depend on the trigger having fired.
alter table public.organizations enable row level security;
alter table public.projects enable row level security;
alter table public.analyses enable row level security;
alter table public.files enable row level security;
alter table public.edges enable row level security;
alter table public.routes enable row level security;
alter table public.explanations enable row level security;
alter table public.file_roles enable row level security;
alter table public.insights enable row level security;

-- Read access only. Nothing writes from a client yet; a write policy arrives
-- with the first thing that writes.
create policy "members read their organization" on public.organizations
  for select to authenticated using (id = (select private.current_org_id()));
create policy "members read their organization's rows" on public.projects
  for select to authenticated using (org_id = (select private.current_org_id()));
create policy "members read their organization's rows" on public.analyses
  for select to authenticated using (org_id = (select private.current_org_id()));
create policy "members read their organization's rows" on public.files
  for select to authenticated using (org_id = (select private.current_org_id()));
create policy "members read their organization's rows" on public.edges
  for select to authenticated using (org_id = (select private.current_org_id()));
create policy "members read their organization's rows" on public.routes
  for select to authenticated using (org_id = (select private.current_org_id()));
create policy "members read their organization's rows" on public.explanations
  for select to authenticated using (org_id = (select private.current_org_id()));
create policy "members read their organization's rows" on public.file_roles
  for select to authenticated using (org_id = (select private.current_org_id()));
create policy "members read their organization's rows" on public.insights
  for select to authenticated using (org_id = (select private.current_org_id()));

-- Every policy filters on org_id, and the dashboard orders by recency.
create index on public.projects (org_id);
create index on public.analyses (org_id, created_at desc);
create index on public.analyses (project_id, org_id);
create index on public.files (org_id);
create index on public.edges (analysis_id, org_id);
create index on public.edges (source_file_id, org_id);
create index on public.edges (target_file_id, org_id);
create index on public.edges (org_id);
create index on public.routes (analysis_id, org_id);
create index on public.routes (file_id, org_id);
create index on public.routes (org_id);
create index on public.explanations (analysis_id, org_id);
create index on public.explanations (file_id, org_id);
create index on public.explanations (org_id);
create index on public.file_roles (analysis_id, org_id);
create index on public.file_roles (file_id, org_id);
create index on public.file_roles (org_id);
create index on public.insights (analysis_id, org_id);
create index on public.insights (org_id);
