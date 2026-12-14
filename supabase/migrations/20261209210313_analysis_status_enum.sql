-- An enum rather than a check constraint, so generated types carry the four
-- states as a union and the dashboard can't render a state that doesn't exist.
create type public.analysis_status as enum ('queued', 'parsing', 'complete', 'failed');

alter table public.analyses drop constraint analyses_status_check;
alter table public.analyses
  alter column status type public.analysis_status using status::public.analysis_status;
