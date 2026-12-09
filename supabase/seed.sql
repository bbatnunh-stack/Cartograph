-- Placeholder rows until something creates real ones. Organization ids are real
-- Clerk ids, because the policy matches them against the session token.
-- Re-running is safe: fixed ids, conflicts ignored.

insert into public.organizations (id, name) values
  ('org_3NEuyAqmkNMf3qb8X7Jb9WbP1kf', 'baagi''s Organization')
on conflict (id) do nothing;

insert into public.projects (id, org_id, repo_owner, repo_name) values
  ('00000000-0000-4000-8000-000000000101', 'org_3NEuyAqmkNMf3qb8X7Jb9WbP1kf', 'vercel', 'next.js'),
  ('00000000-0000-4000-8000-000000000102', 'org_3NEuyAqmkNMf3qb8X7Jb9WbP1kf', 'colinhacks', 'zod')
on conflict (id) do nothing;

insert into public.analyses (id, org_id, project_id, status, commit_sha, error, created_at, finished_at) values
  ('00000000-0000-4000-8000-000000000201', 'org_3NEuyAqmkNMf3qb8X7Jb9WbP1kf', '00000000-0000-4000-8000-000000000101',
   'complete', null, null, now() - interval '2 days', now() - interval '2 days' + interval '41 seconds'),
  ('00000000-0000-4000-8000-000000000202', 'org_3NEuyAqmkNMf3qb8X7Jb9WbP1kf', '00000000-0000-4000-8000-000000000102',
   'failed', null, 'Seeded row. No analysis ran.', now() - interval '5 hours', now() - interval '5 hours' + interval '3 seconds'),
  ('00000000-0000-4000-8000-000000000203', 'org_3NEuyAqmkNMf3qb8X7Jb9WbP1kf', '00000000-0000-4000-8000-000000000101',
   'parsing', null, null, now() - interval '2 minutes', null)
on conflict (id) do nothing;

-- Second organization, with different rows so switching visibly changes the list.
insert into public.organizations (id, name) values
  ('org_3NFkvwZvhReMKBkTw3Lzilslf3J', 'Batmunkh')
on conflict (id) do nothing;

insert into public.projects (id, org_id, repo_owner, repo_name) values
  ('00000000-0000-4000-8000-000000000111', 'org_3NFkvwZvhReMKBkTw3Lzilslf3J', 'expressjs', 'express')
on conflict (id) do nothing;

insert into public.analyses (id, org_id, project_id, status, commit_sha, error, created_at, finished_at) values
  ('00000000-0000-4000-8000-000000000211', 'org_3NFkvwZvhReMKBkTw3Lzilslf3J', '00000000-0000-4000-8000-000000000111',
   'complete', null, null, now() - interval '1 day', now() - interval '1 day' + interval '12 seconds'),
  ('00000000-0000-4000-8000-000000000212', 'org_3NFkvwZvhReMKBkTw3Lzilslf3J', '00000000-0000-4000-8000-000000000111',
   'queued', null, null, now() - interval '30 seconds', null)
on conflict (id) do nothing;
