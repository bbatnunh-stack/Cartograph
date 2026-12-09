-- Both functions already qualify every name they use; an empty search_path
-- makes that a guarantee rather than a habit.
alter function public.enable_rls_on_new_table() set search_path = '';
alter function private.current_org_id() set search_path = '';
