const { createClient } = require('@supabase/supabase-js');
const ws = require('ws');
const { beräknaLönedatum } = require('../utils/lonedatum');
const { hämtaIBitar } = require('./ansokningar');

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY,
  { realtime: { transport: ws } }
);

async function skapaTidrapport({ ansokan_id, foretag_id, anvandare_id, datum, timmar, timlon, ob_belopp, ob_tillagg, totalt_belopp, paslag, auto_skapad = false, avdrag = [], avdrag_belopp = 0, rast_minuter = 0 }) {
  // Blockera bara om det redan finns en aktiv tidrapport (väntar på svar eller godkänd).
  // En bestridd tidrapport får ersättas av en ny korrigerad rapport.
  const befintlig = await hämtaTidrapportFörAnsökan(ansokan_id);
  if (befintlig && befintlig.status !== 'bestridd') {
    throw Object.assign(new Error('En aktiv tidrapport finns redan för denna ansökan'), { kod: 409 });
  }

  const { data, error } = await supabase
    .from('tidrapporter')
    .insert([{ ansokan_id, foretag_id, anvandare_id, datum, timmar, timlon, ob_belopp: ob_belopp || 0, ob_tillagg: ob_tillagg || [], totalt_belopp, paslag, status: 'väntar', auto_skapad, avdrag: avdrag || [], avdrag_belopp: avdrag_belopp || 0, rast_minuter: rast_minuter || 0 }])
    .select()
    .single();

  if (error) throw error;
  return data;
}

// Korrigerar en automatiskt skapad tidrapport PÅ PLATS, så länge den fortfarande väntar
// på svar. Schemapass rapporteras med schemalagda timmar; blev det övertid eller rast ska
// företaget kunna rätta siffran utan att lägga ett andra kort i chatten. Efter ett
// bestridande gäller i stället det vanliga flödet: en ny rapport via skapaTidrapport.
async function uppdateraAutoTidrapport(id, foretag_id, { timmar, ob_belopp, ob_tillagg, totalt_belopp, avdrag_belopp }) {
  const { data, error } = await supabase
    .from('tidrapporter')
    .update({
      timmar,
      ob_belopp: ob_belopp || 0,
      ob_tillagg: ob_tillagg || [],
      totalt_belopp,
      // avdrag-arrayen rörs inte – bara summan, som kan behöva klampas mot ett lägre brutto.
      ...(avdrag_belopp != null ? { avdrag_belopp } : {}),
    })
    .eq('id', id)
    .eq('foretag_id', foretag_id)
    .eq('auto_skapad', true)
    .eq('status', 'väntar')
    .select()
    .maybeSingle();

  if (error) throw error;
  return data;
}

// Returnerar den senaste tidrapporten för en ansökan (det kan nu finnas flera, där
// äldre är bestridda och ersatta av korrigerade rapporter).
async function hämtaTidrapportFörAnsökan(ansokan_id) {
  const { data, error } = await supabase
    .from('tidrapporter')
    .select('*')
    .eq('ansokan_id', ansokan_id)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data;
}

async function uppdateraTidrapportStatus(id, status, bestridande_orsak, starttid = null, sluttid = null) {
  const fält = { status };
  if (status === 'bestridd') {
    fält.bestridande_orsak = bestridande_orsak ?? null;
    // Stämpla när bestridandet skedde – cronens 24h-gräns för eskalering mäts mot den
    // (spegling av hur godkand_at stämplas vid 'godkänd').
    fält.bestridd_at = new Date().toISOString();
    // Valfria föreslagna korrigerade tider. Rör kolumnerna BARA när tider faktiskt angetts –
    // annars funkar ett vanligt bestridande (utan tider) även innan migrationen körts.
    if (starttid && sluttid) {
      fält.bestridande_starttid = starttid;
      fält.bestridande_sluttid = sluttid;
    }
  }
  // Stämpla godkännandetidpunkten – lönedatumet (direkt/25:e) härleds ur den.
  if (status === 'godkänd') fält.godkand_at = new Date().toISOString();
  const { error } = await supabase
    .from('tidrapporter')
    .update(fält)
    .eq('id', id);

  if (error) throw error;
}

async function hämtaAllaTidrapporter({ fromDate, toDate } = {}) {
  let query = supabase
    .from('tidrapporter')
    .select('*')
    .eq('status', 'godkänd')
    .eq('betald', false)
    .order('datum', { ascending: false });

  if (fromDate) query = query.gte('datum', fromDate);
  if (toDate) query = query.lte('datum', toDate);

  const { data: rapporter, error } = await query;
  if (error) throw error;
  if (!rapporter.length) return [];

  const anvandareIds = [...new Set(rapporter.map(r => r.anvandare_id))];
  const foretagIds = [...new Set(rapporter.map(r => r.foretag_id))];
  const ansokanIds = [...new Set(rapporter.map(r => r.ansokan_id))];

  const [{ data: anvandare }, { data: foretag }, { data: ansokningar }] = await Promise.all([
    supabase.from('användare').select('id, Namn, Email, telefonnummer, utbetalning_installning').in('id', anvandareIds),
    supabase.from('användare').select('id, Namn').in('id', foretagIds),
    supabase.from('ansokningar').select('id, jobb_id').in('id', ansokanIds),
  ]);

  // Jobbtiteln så att admin ser VAD en tidrapport avser, och schema_id för att kunna
  // märka schemapass. Samma join-mönster som hämtaTidrapporterFörFöretag (företagsvyn).
  const jobbIds = [...new Set((ansokningar || []).map(a => a.jobb_id))];
  const { data: jobb } = await supabase.from('Jobb').select('id, Titel, schema_id').in('id', jobbIds);

  const anvandareMap = Object.fromEntries((anvandare || []).map(a => [a.id, a]));
  const foretagMap = Object.fromEntries((foretag || []).map(f => [f.id, f]));
  const ansokanMap = Object.fromEntries((ansokningar || []).map(a => [a.id, a]));
  const jobbMap = Object.fromEntries((jobb || []).map(j => [j.id, j]));

  return rapporter.map(r => {
    const j = jobbMap[ansokanMap[r.ansokan_id]?.jobb_id];
    const installning = anvandareMap[r.anvandare_id]?.utbetalning_installning ?? 'direkt';
    return {
      ...r,
      anvandareNamn: anvandareMap[r.anvandare_id]?.Namn ?? null,
      anvandareEmail: anvandareMap[r.anvandare_id]?.Email ?? null,
      anvandareTelefon: anvandareMap[r.anvandare_id]?.telefonnummer ?? null,
      foretagNamn: foretagMap[r.foretag_id]?.Namn ?? null,
      jobbTitel: j?.Titel ?? null,
      ärSchemapass: j?.schema_id != null,
      utbetalning_installning: installning,
      // Alla rader här är godkända; lönedatumet styr grupperingen i adminvyn.
      lonedatum: beräknaLönedatum(r.godkand_at, installning, r.created_at),
    };
  });
}

async function hämtaTidrapporterFörFöretag(foretagId) {
  const { data: allaRapporter, error } = await supabase
    .from('tidrapporter')
    .select('*')
    .eq('foretag_id', foretagId)
    .order('datum', { ascending: false });

  if (error) throw error;
  if (!allaRapporter || !allaRapporter.length) return [];

  // En ansökan kan ha flera tidrapporter (bestridd + korrigerad). Visa bara den
  // senaste per ansökan så att "Tidigare pass" inte dubbleras.
  const senastePerAnsökan = {};
  for (const r of allaRapporter) {
    const befintlig = senastePerAnsökan[r.ansokan_id];
    if (!befintlig || new Date(r.created_at ?? r.datum) > new Date(befintlig.created_at ?? befintlig.datum)) {
      senastePerAnsökan[r.ansokan_id] = r;
    }
  }
  const rapporter = Object.values(senastePerAnsökan);

  const ansokanIds = rapporter.map(r => r.ansokan_id);
  const anvandareIds = [...new Set(rapporter.map(r => r.anvandare_id))];

  const [{ data: ansokningar }, { data: anvandare }] = await Promise.all([
    supabase.from('ansokningar').select('id, jobb_id').in('id', ansokanIds),
    supabase.from('användare').select('id, Namn').in('id', anvandareIds),
  ]);

  const jobbIds = [...new Set((ansokningar || []).map(a => a.jobb_id))];
  const { data: jobb } = await supabase.from('Jobb').select('id, Titel, schema_id').in('id', jobbIds);

  const ansokanMap = Object.fromEntries((ansokningar || []).map(a => [a.id, a]));
  const anvandareMap = Object.fromEntries((anvandare || []).map(a => [a.id, a]));
  const jobbMap = Object.fromEntries((jobb || []).map(j => [j.id, j]));

  // Historiken visar bara enstaka pass – schema-genererade pass-jobb hör till Scheman-
  // vyn/schemaöversikten, aldrig den platta listan. Samma regel som .is('schema_id', null)
  // i jobb-frågorna; tidrapporter saknar egen schema_id så filtret sker via jobbet.
  // (saknat jobb → schema_id undefined == null → behålls som förut)
  return rapporter
    .filter(r => jobbMap[ansokanMap[r.ansokan_id]?.jobb_id]?.schema_id == null)
    .map(r => {
      const ansökan = ansokanMap[r.ansokan_id];
      return {
        ...r,
        jobbId: ansökan?.jobb_id ?? null,
        jobbTitel: jobbMap[ansökan?.jobb_id]?.Titel ?? null,
        privatpersonNamn: anvandareMap[r.anvandare_id]?.Namn ?? null,
      };
    });
}

async function hämtaTidrapportViaId(id) {
  const { data, error } = await supabase
    .from('tidrapporter')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

// Markerar en tidrapport som betald (mjuk markering – raden behålls för historiken)
async function markeraTidrapportBetald(id) {
  const { error } = await supabase
    .from('tidrapporter')
    .update({ betald: true })
    .eq('id', id);
  if (error) throw error;
}

// Punkt 17: bestridanden som passerat 24 h och ännu inte eskalerats. cutoffIso är
// (nu − 24 h) som ISO-sträng; lt-filtret på bestridd_at utesluter automatiskt gamla rader
// utan tidsstämpel (bestridd_at = NULL), som aldrig ska eskaleras retroaktivt.
async function hämtaBestridandenAttEskalera(cutoffIso) {
  const { data, error } = await supabase
    .from('tidrapporter')
    .select('*')
    .eq('status', 'bestridd')
    .eq('eskalerad', false)
    .lt('bestridd_at', cutoffIso);
  if (error) throw error;
  return data || [];
}

// Atomiskt anspråk på eskaleringen (mönster från krävPåminnelse i db/scheman.js): bara den
// körning som vinner uppdateringen får notifiera, så en omstartad process varken dubblerar
// eller tappar eskaleringsnotiser.
async function krävEskalering(id) {
  const { data, error } = await supabase
    .from('tidrapporter')
    .update({ eskalerad: true })
    .eq('id', id)
    .eq('eskalerad', false)
    .select('id');
  if (error) throw error;
  return (data || []).length > 0;
}

// Markerar en eskalering som hanterad (admin skickade en korrigering). Raden lämnar
// bestridande-listan utan att av-eskaleras.
async function markeraEskaleringHanterad(id) {
  const { error } = await supabase
    .from('tidrapporter')
    .update({ eskalering_hanterad: true })
    .eq('id', id);
  if (error) throw error;
}

// Alla tidrapporter för ett schemas pass-jobb. Schemachatten öppnas mot annons-ansökan,
// men tidrapporterna hänger på pass-jobbens ansökningar – den här samlar ihop dem så att
// chatten kan visa ett kort per pass. Scopa med anvandareId (privatpersonen ser bara sina
// egna); utelämnas det ser företaget schemats tilldelade person.
async function hämtaSchemaTidrapporterFörAnvändare(schemaId, { anvandareId = null } = {}) {
  // Pass-jobben (schema_pass_id satt) bär passens ansökningar och tidrapporter.
  const { data: passJobb, error: jobbFel } = await supabase
    .from('Jobb')
    .select('id')
    .eq('schema_id', schemaId)
    .not('schema_pass_id', 'is', null);
  if (jobbFel) throw jobbFel;
  if (!passJobb || !passJobb.length) return [];

  // Ett schema ger en ansökan per pass → listorna växer snabbt, därav hämtaIBitar.
  const ansökningar = await hämtaIBitar(passJobb.map(j => j.id), bit => {
    let q = supabase.from('ansokningar').select('id').in('jobb_id', bit);
    if (anvandareId != null) q = q.eq('sokande_id', anvandareId);
    return q;
  });
  if (!ansökningar.length) return [];

  const tidrapporter = await hämtaIBitar(ansökningar.map(a => a.id), bit =>
    supabase.from('tidrapporter').select('*').in('ansokan_id', bit));
  if (!tidrapporter.length) return [];

  // Lönedatum ("Lön betalas ut …") på godkända rapporter – samma beräkning som
  // GET /tidrapporter/ansokan/:id. Slås upp per person för robusthet.
  const godkända = tidrapporter.filter(r => r.status === 'godkänd');
  if (godkända.length) {
    const personIds = [...new Set(godkända.map(r => r.anvandare_id))];
    const { data: personer } = await supabase
      .from('användare')
      .select('id, utbetalning_installning')
      .in('id', personIds);
    const installningMap = Object.fromEntries((personer || []).map(p => [p.id, p.utbetalning_installning ?? 'direkt']));
    for (const r of godkända) {
      r.lonedatum = beräknaLönedatum(r.godkand_at, installningMap[r.anvandare_id] ?? 'direkt', r.created_at);
    }
  }

  // Stigande på datum – samma ordning som enstaka pass visas i chatten.
  tidrapporter.sort((a, b) => new Date(a.datum ?? a.created_at) - new Date(b.datum ?? b.created_at));
  return tidrapporter;
}

module.exports = { skapaTidrapport, uppdateraAutoTidrapport, hämtaTidrapportFörAnsökan, hämtaTidrapportViaId, uppdateraTidrapportStatus, hämtaAllaTidrapporter, hämtaTidrapporterFörFöretag, markeraTidrapportBetald, hämtaBestridandenAttEskalera, krävEskalering, markeraEskaleringHanterad, hämtaSchemaTidrapporterFörAnvändare };
