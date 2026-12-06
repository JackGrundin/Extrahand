-- Punkt 32: inkorgskortet "Du är godkänd – öppna chatten" ska försvinna när det lästs.
-- Nullbar, utan default: NULL = oläst (visa kort), stämplad = läst (dölj). Samma mönster
-- som Jobb.ansokningar_sedda_at. Stämpeln nollas vid varje statusbyte (se uppdateraStatus),
-- så ett återkallat + på nytt godkänt pass ger ett nytt kort.
-- Körs manuellt i Supabase SQL-editorn (ingen runner).
ALTER TABLE ansokningar ADD COLUMN godkand_sedd_at timestamptz;
