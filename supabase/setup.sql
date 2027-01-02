begin;
create schema if not exists drift;
revoke all on schema drift from public, anon, authenticated;
create table if not exists drift.orders (
  mode text, id text, owner text not null, item text not null, amount int not null,
  payment text, state text default 'pending', created timestamptz default now(),
  primary key(mode,id), unique(mode,payment)
);
create index if not exists drift_lookup on drift.orders(mode,owner,item,state);
create table if not exists drift.ratings (
  mode text, owner text, item text, stars int check(stars between 1 and 5),
  primary key(mode,owner,item)
);
create table if not exists drift.limits (
  mode text, bucket text, n int, expires timestamptz, primary key(mode,bucket)
);

create or replace function public.drift_shop(op text, m text, args jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  who text := args->>'owner';
  product text := args->>'item';
  result jsonb;
  b text;
  hits int;
begin
  if m not in ('test','live') then raise exception 'Invalid mode'; end if;
  case op
  when 'stats' then
    select coalesce(jsonb_agg(to_jsonb(s)), '[]') into result from (
      select o.item as id,count(*) as buyers,round(avg(r.stars),1) as stars,
        max(r.stars) filter(where o.owner=who) as mine,bool_or(o.owner=who) as owned
      from (select distinct item,owner from drift.orders where mode=m and state='paid') o
      left join drift.ratings r on r.mode=m and r.item=o.item and r.owner=o.owner
      group by o.item
    ) s;
    return result;
  when 'owns' then
    return to_jsonb(exists(select from drift.orders where mode=m and owner=who
      and state='paid' and (item=product or (
        product in ('night','bloom','snow','newyear','fireworks','moonbloom')
        and (item='all' or (item like 'pick-%' and product=any(string_to_array(item,'-'))))
      ))));
  when 'rate' then
    insert into drift.ratings select m,who,product,(args->>'stars')::int
      where exists(select from drift.orders where mode=m and owner=who and item=product and state='paid')
      on conflict(mode,owner,item) do update set stars=excluded.stars;
    return to_jsonb(found);
  when 'limit' then
    delete from drift.limits where expires<now();
    foreach b in array array[who,'global'] loop
      insert into drift.limits values(m,b,1,now()+interval '60 seconds')
        on conflict(mode,bucket) do update set n=drift.limits.n+1 returning n into hits;
      if hits>(case when b='global' then 120 else 8 end) then return 'false'; end if;
    end loop;
  when 'order' then
    insert into drift.orders(mode,id,owner,item,amount) values(m,args->>'id',who,product,(args->>'amount')::int);
  when 'lookup' then
    select to_jsonb(o) into result from drift.orders o where mode=m and id=args->>'id';
    return result;
  when 'settle' then
    update drift.orders set state=args->>'state',payment=args->>'payment'
      where mode=m and id=args->>'id' and state!='refunded'
      and (payment is null or payment=args->>'payment');
    return to_jsonb(found);
  when 'refund' then
    update drift.orders set state='refunded' where mode=m and payment=args->>'payment';
  else raise exception 'Unknown operation';
  end case;
  return 'true';
end $$;
revoke all on function public.drift_shop(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.drift_shop(text,text,jsonb) to service_role;
commit;
