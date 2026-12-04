-- Frånvaroflöde för schemapass.
--
-- Den TILLSATTA privatpersonen kan anmäla frånvaro på ett kommande pass. Passet får då
-- status 'frånvaro' (schema_pass.status har ingen check-constraint, så värdet är redan
-- giltigt – se scheman.sql). Cronen hoppar över det automatiskt via .eq('status','planerad').
--
-- Personen kan begära att ångra frånvaron; begäran stämplas i aterstallning_begard_at och
-- företaget måste godkänna återställningen (status -> 'planerad' igen). Har företaget redan
-- publicerat en ersättarannons (ersattare_jobb_id) måste den tas bort först – on delete set
-- null nollar då länken så att återställningen kan godkännas.
--
-- Kör i Supabase SQL-editorn. Idempotent.

alter table schema_pass add column if not exists franvaro_orsak text;          -- sjuk | nodsituation | annat
alter table schema_pass add column if not exists franvaro_kommentar text;
alter table schema_pass add column if not exists franvaro_anmald_at timestamptz;
alter table schema_pass add column if not exists aterstallning_begard_at timestamptz;

-- Länk till den ersättarannons (vanligt Jobb, schema_id NULL) företaget publicerat för
-- passet. Typen måste matcha Jobb.id exakt för att främmande nyckeln ska kunna skapas – samma
-- mönster som annons_jobb_id i scheman.sql. on delete set null: tas annonsen bort nollas länken.
do $$
declare t_jobb text;
begin
  select format_type(atttypid, atttypmod) into t_jobb
    from pg_attribute where attrelid = '"Jobb"'::regclass and attname = 'id';

  execute format('alter table schema_pass add column if not exists ersattare_jobb_id %s', t_jobb);
  execute format('alter table schema_pass add constraint schema_pass_ersattare_jobb_fk foreign key (ersattare_jobb_id) references "Jobb"(id) on delete set null');
exception when duplicate_object then
  null;  -- främmande nyckeln finns redan sedan en tidigare körning
end $$;
