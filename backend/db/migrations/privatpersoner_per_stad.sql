-- Adminvyn "Privatpersoner per stad": antal aktiva privatpersoner grupperat på stad.
-- Grupperingen sker i databasen i stället för i JS: antalet privatpersoner kan överstiga
-- PostgRESTs standardgräns på 1000 rader, och att dra hem alla rader bara för att räkna
-- vore onödigt. Kör i Supabase SQL-editorn.
--
-- aktiv is distinct from false ger true för både NULL och true, så bara konton med
-- aktiv = false (raderade) exkluderas – NULL är konton från före kolumnen fanns och
-- räknas som aktiva. Städer utan värde (NULL eller tom sträng) grupperas som NULL och
-- mappas till etiketten 'Ej angiven' i db/admin.js.
create or replace function antal_privatpersoner_per_stad()
returns table(stad text, antal bigint)
language sql stable as $$
  select nullif(btrim(stad), '') as stad, count(*)::bigint as antal
  from "användare"
  where "Typ" = 'privatperson'
    and aktiv is distinct from false
  group by nullif(btrim(stad), '')
  order by antal desc;
$$;
