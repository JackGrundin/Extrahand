-- Prestandaindex för de långsamma läs-endpointsen (/inkorg, /konversationer,
-- /ansokningar/mina, /jobbforfragan/mina-vantande samt pass-/företagsdetaljer).
-- Ren PostgreSQL – körs manuellt i Supabase SQL-editorn (samma procedur som
-- index_prestanda.sql; ingen migrations-runner). Alla är idempotenta (IF NOT EXISTS).
--
-- OBS casing: tabellen "Jobb" och kolumnen "Foretag_id" är versal-blandade och MÅSTE
-- citeras. Övriga tabeller/kolumner är gemener. Dedupat mot index_prestanda.sql
-- (meddelanden(ansokan_id, created_at) finns redan) och dokument.sql
-- (dokument(anvandare_id, skapad_datum) finns redan).

-- ansokningar: sokande_id är den heta filterkolumnen (/mina, inkorg, konversationer,
-- totalTimmar) men saknar index idag – det befintliga idx_ansokningar_anvandare_id ligger
-- på fel kolumn. Composite täcker även rena sokande_id-uppslag via leftmost prefix.
create index if not exists idx_ansokningar_sokande_status on ansokningar(sokande_id, status);
create index if not exists idx_ansokningar_jobb_status on ansokningar(jobb_id, status);

-- tidrapporter: hämtas nästan alltid per ansokan_id (.in('ansokan_id', …)), ofta sorterat
-- på created_at; plus status-filter per anvandare_id/foretag_id i inkorgen.
create index if not exists idx_tidrapporter_ansokan_created on tidrapporter(ansokan_id, created_at);
create index if not exists idx_tidrapporter_anvandare_status on tidrapporter(anvandare_id, status);
create index if not exists idx_tidrapporter_foretag_status on tidrapporter(foretag_id, status);

-- Jobb: företagets annonser samt schemats pass-jobb (versalkänsliga identifierare).
create index if not exists idx_jobb_foretag_id on "Jobb"("Foretag_id");
create index if not exists idx_jobb_schema_id on "Jobb"(schema_id);

-- jobbforfragan: /mina-vantande + inkorgens förfrågningsposter.
create index if not exists idx_jobbforfragan_till_status on jobbforfragan(till_anvandare_id, status);

-- betyg: obetygsatta-underlaget (av_anvandare_id + ansokan_id) samt publika profilbetyg
-- (till_anvandare_id).
create index if not exists idx_betyg_av_ansokan on betyg(av_anvandare_id, ansokan_id);
create index if not exists idx_betyg_till_anvandare on betyg(till_anvandare_id);

-- schema_inbjudningar: inkorgens inbjudningsposter (anvandare_id + ej avböjda).
create index if not exists idx_schema_inbjudningar_anvandare on schema_inbjudningar(anvandare_id, avbojd_at);
