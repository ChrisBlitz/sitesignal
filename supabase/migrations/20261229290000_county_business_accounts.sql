-- M30: the county's published business accounts as a third research source.
-- Only the list of allowed providers widens. Nothing else changes.

alter table public.source_snapshots drop constraint source_snapshots_provider_check;
alter table public.source_snapshots add constraint source_snapshots_provider_check
  check (provider in ('overture', 'nppes', 'loudoun'));

alter table public.source_listings drop constraint source_listings_provider_check;
alter table public.source_listings add constraint source_listings_provider_check
  check (provider in ('overture', 'nppes', 'loudoun'));
