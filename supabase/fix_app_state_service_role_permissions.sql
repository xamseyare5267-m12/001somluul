-- Repair access for the server-only service_role used by the app_state API.
-- This does not grant access to anon or authenticated browser clients.
grant usage on schema public to service_role;
grant select, insert, update on table public.app_state to service_role;
