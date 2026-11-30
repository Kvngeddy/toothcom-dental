-- Expose staff names for case-note attribution through a restricted RPC.
create or replace function public.get_staff_names(p_staff_ids uuid[])
returns table (id uuid, full_name text)
language sql
security definer
set search_path = public
stable
as $$
  select staff.id, staff.full_name
  from public.staff
  where staff.id = any(coalesce(p_staff_ids, '{}'::uuid[]));
$$;

revoke all on function public.get_staff_names(uuid[]) from public;
grant execute on function public.get_staff_names(uuid[]) to authenticated;

-- Add restorative and splinting services to the shared catalog.
insert into public.services (
  category,
  name,
  note,
  price_type,
  price,
  price_min,
  price_max,
  is_active
)
select seed.category, seed.name, seed.note, seed.price_type, seed.price, seed.price_min, seed.price_max, true
from (
  values
    ('Restorative', 'Composite Filling - Class 1', null, 'fixed', 45000::numeric, null::numeric, null::numeric),
    ('Restorative', 'Composite Filling - Class 2', null, 'fixed', 52000::numeric, null::numeric, null::numeric),
    ('Restorative', 'Composite Filling - Class 3', null, 'variable', null::numeric, 55000::numeric, 65000::numeric),
    ('Restorative', 'Veneer Composite', null, 'fixed', 75000::numeric, null::numeric, null::numeric),
    ('Restorative', 'Sandwich', null, 'fixed', 65000::numeric, null::numeric, null::numeric),
    ('Restorative', 'GIC', null, 'fixed', 35000::numeric, null::numeric, null::numeric),
    ('Restorative', 'Splinting - With Composite', 'per tooth', 'fixed', 45000::numeric, null::numeric, null::numeric),
    ('Restorative', 'Splinting - Extra Tooth', null, 'fixed', 300000::numeric, null::numeric, null::numeric)
) as seed(category, name, note, price_type, price, price_min, price_max)
where not exists (
  select 1
  from public.services as existing
  where existing.category = seed.category
    and existing.name = seed.name
);
