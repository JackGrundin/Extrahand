const express = require('express');
const { kräverInloggning, kräverTyp } = require('../middleware/auth');
const {
  skapaSchema,
  sättAnnonsJobb,
  hämtaSchemaViaId,
  hämtaÖppnaScheman,
  hämtaSchemanFörFöretag,
  uppdateraSchema,
  skapaSchemaPass,
  hämtaPassFörSchema,
  hämtaSchemaPassFörAnvändare,
  hämtaKalenderPass,
  passMedArv,
  räknaKategorier,
  hämtaEgnaKategorier,
  synkaAnnonsJobb,
  sättSchemaPeriod,
  hämtaPassViaId,
  sättPassInställt,
  ställInPass,
  återställPass,
  anmälFrånvaro,
  begärÅterställning,
  godkännÅterställning,
  nekaÅterställning,
  kopplaErsättareJobb,
  taBortSchema,
} = require('../db/scheman');
const { GILTIGA_TYPER: AVDRAGSTYPER, skapaAvdrag, hämtaAktivaAvdrag, avaktiveraAvdrag } = require('../db/schemaAvdrag');
const { tilldelaSchema, frigörFramtidaPass, återställSchema } = require('../db/schemaTilldelning');
const { skapaJobb, räknaJobbDennaMånad, sättJobbPåslag, hämtaJobbFörFöretag, markeraAnsökningarSedda } = require('../db/jobb');
const { hämtaAnsökningarFörJobb, hämtaAnsökanFörJobbOchSökande, uppdateraStatus, markeraAvhopp, hämtaGodkändaFörFleraJobb, hämtaNamnFörAnvändare, hämtaProfilbilderFörAnvändare } = require('../db/ansokningar');
const { hämtaPrenumeration, ärPro, harGjortPlanval, sättPlanvalGjort, minskaPassDennaManad } = require('../db/prenumeration');
const { hämtaPrivatpersonerIStad, hämtaPushToken, ärBlockerad } = require('../db/användare');
const { hämtaInbjudningarFörSchema } = require('../db/schemaInbjudan');
const { GRATIS_PASS_PER_MANAD, MIN_ANTAL_PASS_SCHEMA, valideraObTillagg } = require('../utils/pris');
const { normaliseraKrav, valideraBehorighetsKrav } = require('../utils/behorighet');
const { notifieraOmNyaKrav } = require('../utils/kravNotis');
const { skickaNotifikation } = require('../utils/pushNotifikation');
const { idagStockholm, parsaArbetstider, passTimmar, slutEpochFörPass } = require('../utils/tid');
const { sändJobblistaPing, sändRealtidsPing } = require('../realtid');

const router = express.Router();

// Speglas av SCHEMATYPER i frontend/src/utils/konstanter.js – ändra alltid på båda ställena.
// 'sommarjobb' fanns i den gamla listan, så befintliga scheman förblir giltiga.
const GILTIGA_TYPER = ['sommarjobb', 'sasongsarbete', 'deltidsjobb', 'periodsarbete'];
const DATUM_MÖNSTER = /^\d{4}-\d{2}-\d{2}$/;
// Speglas av MAX_ANTAL_PASS i frontend/src/screens/PubliceraSchemaScreen.js.
const MAX_ANTAL_PASS = 200;
const TID_MÖNSTER = /^\d{2}:\d{2}$/;

// Validerar ett inkommande schema. Returnerar felmeddelande (sträng) eller null.
// Samma roll som valideraJobbInput i routes/jobb.js: servern är sista försvaret, för en
// tom timlön ger tidrapporter på 0 kr och ett schema utan pass är meningslöst.
const MAX_KATEGORI_LÄNGD = 40;

// Validerar ett inkommande schema. Returnerar felmeddelande (sträng) eller null.
//
// Perioden skickas INTE in längre – den härleds ur passens datum (se härledPeriod). När
// pass läggs ett i taget finns ingen period att validera mot innan passen finns, och
// regeln "alla pass måste ligga inom perioden" blev bara en felkälla.
// Validerar en passlista. Delas av publiceringen och av POST /:id/pass, som lägger till
// pass i efterhand – reglerna måste vara identiska på båda vägarna.
//
// befintliga är pass som redan finns i schemat. Krockkontrollen måste omfatta dem, annars
// kan ett tillagt pass få samma datum + starttid som ett befintligt och ge två tidrapporter
// för samma arbetspass.
function valideraPassLista(pass, befintliga = []) {
  if (!Array.isArray(pass) || !pass.length) return 'Schemat måste innehålla minst ett pass';

  const aktivaBefintliga = befintliga.filter(p => p.status !== 'installt');

  // Varje pass blir en Jobb-rad och en ansökan, kopplade i en sekventiell loop i
  // schemaTilldelning. Utan tak kan ett anrop förbi appen skapa tiotusentals rader.
  // Speglas av MAX_ANTAL_PASS i frontend/src/screens/PubliceraSchemaScreen.js.
  if (pass.length + aktivaBefintliga.length > MAX_ANTAL_PASS) {
    return `Ett schema kan ha högst ${MAX_ANTAL_PASS} pass`;
  }

  const idag = idagStockholm();
  const sedda = new Set(aktivaBefintliga.map(p => `${p.datum} ${p.starttid}`));
  for (const p of pass) {
    if (!DATUM_MÖNSTER.test(p?.datum || '')) return 'Varje pass måste ha ett datum';
    // Ett pass daterat före idag blir permanent dött: hämtaPassAttTilldela filtrerar på
    // .gte('datum', idag) så det tilldelas aldrig, och cronen kräver ansokan_id så det
    // rapporteras aldrig. Det räknas ändå av räknaPassFörSchema, som är divisorn i
    // beräknaAvdragFörPass – ett dött pass späder alltså ut löneavdraget så att summan
    // aldrig når det inskrivna beloppet. Dagens datum är däremot giltigt.
    if (p.datum < idag) return 'Pass kan inte läggas på ett datum som redan passerat';
    if (!TID_MÖNSTER.test(p?.starttid || '') || !TID_MÖNSTER.test(p?.sluttid || '')) {
      return 'Varje pass måste ha start- och sluttid';
    }
    // Identiska tider ger noll timmar. Cronen markerar då passet rapporterat UTAN
    // tidrapport, så personen får inget betalt medan företaget ser "Genomfört".
    // Blockera ALDRIG "sluttid före starttid" – pass över midnatt (22:00–06:00) är giltiga.
    if (p.starttid === p.sluttid) return 'Start- och sluttid kan inte vara samma';
    // Ett pass vars sluttid redan passerat kan aldrig arbetas. Datumkontrollen ovan
    // släpper igenom dagens datum oavsett klockslag, så utan den här raden gick det att
    // publicera ett pass som var över redan när det skapades. Ett midnattspass (idag
    // 22:00–06:00) påverkas inte – slutEpochFörPass ger morgondagens 06:00.
    const passSlut = slutEpochFörPass({ datum: p.datum, starttid: p.starttid, sluttid: p.sluttid });
    if (passSlut != null && passSlut <= Date.now()) {
      return 'Pass kan inte läggas på en tid som redan passerat';
    }
    // Kategori per pass är fri text – företaget namnger sina egna avdelningar och är inte
    // bundet till KATEGORIER-listan. Bara längden begränsas.
    if (p.kategori != null && String(p.kategori).trim().length > MAX_KATEGORI_LÄNGD) {
      return `Kategori får vara högst ${MAX_KATEGORI_LÄNGD} tecken`;
    }
    // Formkontrollen är inte kosmetisk: ett trasigt OB får beräknaObBelopp att kasta, och
    // cron-jobbet skulle då försöka rapportera passet om och om igen var femte minut.
    const obFel = valideraObTillagg(p.ob_tillagg);
    if (obFel) return obFel;

    // Rast per pass (minuter) dras av från de rapporterade timmarna. Måste vara ett
    // heltal ≥ 0 och KORTARE än passet – en rast lika lång som passet ger en tidrapport
    // på noll timmar, vilket inte är en giltig rast utan ett inställt pass.
    if (p.rast_minuter != null) {
      const rast = Number(p.rast_minuter);
      if (!Number.isInteger(rast) || rast < 0) return 'Rast måste anges i hela minuter (0 eller mer)';
      if (rast >= passTimmar({ datum: p.datum, starttid: p.starttid, sluttid: p.sluttid }) * 60) {
        return 'Rasten kan inte vara lika lång som eller längre än passet';
      }
    }

    // Samma datum + starttid två gånger skulle ge två tidrapporter för samma pass.
    // Olika starttid samma datum är däremot tillåtet – det är så en dag med två roller ser ut.
    const nyckel = `${p.datum} ${p.starttid}`;
    if (sedda.has(nyckel)) return 'Samma pass förekommer flera gånger';
    sedda.add(nyckel);
  }
  return null;
}

// Validerar ett frivilligt datum (YYYY-MM-DD). Tomt/utelämnat är giltigt – fälten är inte
// obligatoriska. Returnerar felmeddelande eller null.
function valideraValfrittDatum(värde, etikett) {
  if (värde == null || värde === '') return null;
  if (!DATUM_MÖNSTER.test(String(värde))) return `${etikett} måste anges som YYYY-MM-DD`;
  return null;
}

function valideraSchemaInput({ titel, beskrivning, typ, plats, adress, kategori, timlon, pass, avdrag, behorighets_krav, sista_ansokningsdag, senast_besked }) {
  if (!titel || !String(titel).trim()) return 'Titel krävs';
  if (!beskrivning || !String(beskrivning).trim()) return 'Beskrivning krävs';
  if (typ && !GILTIGA_TYPER.includes(typ)) return 'Ogiltig typ';
  if (!plats || !String(plats).trim()) return 'Stad krävs';
  if (!adress || !String(adress).trim()) return 'Adress till arbetsplatsen krävs';
  // Ingen huvudkategori krävs: rollen sätts per pass. Fältet finns kvar i databasen för
  // scheman som skapades när det var obligatoriskt – deras pass utan egen roll ärver det.
  if (timlon == null || !(Number(timlon) > 0)) return 'Giltig timlön krävs';

  const passFel = valideraPassLista(pass);
  if (passFel) return passFel;

  // Frivilliga datum. Formatet kontrolleras alltid, men en redan passerad
  // sista_ansokningsdag avvisas BARA vid publicering (här) – att publicera ett schema som
  // ingen kan söka är ett misstag. I PUT tillåts passerat datum, så företaget kan stänga
  // ansökningar i förtid.
  const sistaFel = valideraValfrittDatum(sista_ansokningsdag, 'Sista ansökningsdag');
  if (sistaFel) return sistaFel;
  if (sista_ansokningsdag && String(sista_ansokningsdag) < idagStockholm()) {
    return 'Sista ansökningsdag kan inte ligga i det förflutna';
  }
  const beskedFel = valideraValfrittDatum(senast_besked, 'Senast besked');
  if (beskedFel) return beskedFel;

  for (const a of (Array.isArray(avdrag) ? avdrag : [])) {
    if (!a?.namn || !String(a.namn).trim()) return 'Varje avdrag måste ha ett namn';
    if (!(Number(a.belopp) > 0)) return 'Varje avdrag måste ha ett belopp större än noll';
    if (a.typ != null && !AVDRAGSTYPER.includes(a.typ)) return 'Ogiltig avdragstyp';
  }

  // Behörighetskrav är frivilliga, men skickas de måste de hålla formatet – annars går de
  // inte att jämföra mot vad den sökande intygat.
  return valideraBehorighetsKrav(behorighets_krav);
}

// Perioden är min/max av passens datum. Ett schema utan pass kan inte publiceras, så
// listan är alltid icke-tom här.
function härledPeriod(pass) {
  const datum = pass.map(p => p.datum).sort();
  return { startdatum: datum[0], slutdatum: datum[datum.length - 1] };
}

// POST /api/scheman — företag publicerar ett schema
router.post('/', kräverInloggning, kräverTyp('företag'), async (req, res) => {
  const {
    titel, beskrivning, plats, adress, kategori, typ,
    timlon, pass, avdrag, behorighets_krav, acceptera_hogre_paslag,
    sista_ansokningsdag, senast_besked, privat,
  } = req.body;

  const valideringsfel = valideraSchemaInput({
    titel, beskrivning, typ, plats, adress, kategori, timlon, pass, avdrag, behorighets_krav,
    sista_ansokningsdag, senast_besked,
  });
  if (valideringsfel) return res.status(400).json({ fel: valideringsfel });

  // Miniminivå för scheman. Ligger medvetet HÄR och inte i valideraPassLista: den
  // funktionen delas av POST /:id/pass (lägga pass på ett redan publicerat schema), där
  // 10-pass-regeln inte ska slå till. Färre pass hör hemma som ett enstaka pass.
  if (!Array.isArray(pass) || pass.length < MIN_ANTAL_PASS_SCHEMA) {
    return res.status(400).json({ fel: `Ett schema måste innehålla minst ${MIN_ANTAL_PASS_SCHEMA} pass` });
  }

  try {
    // Blockerade företag får inte publicera. Flaggan bor i databasen (JWT:n bär den inte),
    // så den läses här – backend är sista försvaret.
    if (await ärBlockerad(req.användare.id)) {
      return res.status(403).json({ fel: 'Ditt konto är blockerat från att publicera.' });
    }

    // Samma planvals-gate som vid vanlig publicering. Ett schema räknas som EN
    // publicering: annons-jobbet nedan är en Jobb-rad, medan passjobben filtreras bort
    // i räknaJobbDennaMånad (se db/jobb.js).
    const prenumeration = await hämtaPrenumeration(req.användare.id);
    if (!ärPro(prenumeration) && !acceptera_hogre_paslag && !harGjortPlanval(prenumeration)) {
      const publicerade = await räknaJobbDennaMånad(req.användare.id);
      if (publicerade >= GRATIS_PASS_PER_MANAD) {
        return res.status(409).json({
          fel: 'Ni har redan publicerat två pass denna månad',
          kod: 'KRAVER_PLANVAL',
        });
      }
    }

    const sorteradePass = [...pass].sort((a, b) =>
      a.datum === b.datum ? a.starttid.localeCompare(b.starttid) : a.datum.localeCompare(b.datum)
    );
    const { startdatum, slutdatum } = härledPeriod(sorteradePass);

    const schema = await skapaSchema({
      foretag_id: req.användare.id,
      titel: titel.trim(),
      beskrivning: beskrivning.trim(),
      plats: plats.trim(),
      adress: adress.trim(),
      // Valfri. Rollen sätts per pass, och huvudkategorin når aldrig jobbfiltret ändå:
      // hämtaAllaJobb, hämtaJobbFörFöretag och hämtaTidigareJobbFörFöretag i db/jobb.js
      // filtrerar alla bort schemajobb med .is('schema_id', null), och schemalistans eget
      // filter i JobbScreen går bara på stad. Optional chaining är inte kosmetiskt här –
      // utan det kastar raden TypeError och ger 500 så fort ett schema saknar kategori.
      kategori: kategori?.trim() || null,
      typ: typ || 'sommarjobb',
      startdatum,
      slutdatum,
      timlon: Number(timlon),
      // OB bor numera på passet. Kolumnen behålls tom för nya scheman och är kvar för
      // gamla, där den fortfarande ärvs av pass utan eget OB.
      ob_tillagg: [],
      behorighets_krav: normaliseraKrav(behorighets_krav),
      // Frivilliga datum. Spärren för sista_ansokningsdag sitter i POST /api/ansokningar.
      sista_ansokningsdag: sista_ansokningsdag || null,
      senast_besked: senast_besked || null,
      // Privat = syns bara för inbjudna (filtreras bort i hämtaÖppnaScheman).
      privat: privat === true,
    });

    // Annons-jobbet. Det bär schemats ansökningar och därmed chatten, och det är här
    // påslaget fryses när en person godkänns. arbetstider innehåller ALLA pass, så
    // annons-ansökan blir det samlade schemakortet i privatpersonens Mina pass.
    // Påslaget sätts inte nu – det fryses vid godkännandet, precis som för vanliga jobb.
    const annonsJobb = await skapaJobb({
      titel: schema.titel,
      beskrivning: schema.beskrivning,
      plats: schema.plats,
      adress: schema.adress,
      lon: schema.timlon,
      typ: schema.typ,
      kategori: schema.kategori,
      antal_dagar: sorteradePass.length,
      // kategori följer med per dag så att personens PassKort kan visa avdelningen.
      arbetstider: JSON.stringify(
        sorteradePass.map(p => ({
          datum: p.datum,
          start: p.starttid,
          slut: p.sluttid,
          kategori: p.kategori?.trim() || null,
        }))
      ),
      ob_tillagg: [],
      // Måste med redan här. Annons-jobbet skapas EN gång och synkaAnnonsJobb körs först
      // vid en senare redigering, så utan raden vore ett nypublicerat schemas krav
      // verkningslösa: spärren i POST /api/ansokningar läser Jobb-raden, inte schemat.
      behorighets_krav: schema.behorighets_krav ?? [],
      foretag_id: req.användare.id,
      schema_id: schema.id,
    });

    await sättAnnonsJobb(schema.id, annonsJobb.id);

    await skapaSchemaPass(sorteradePass.map(p => ({
      schema_id: schema.id,
      datum: p.datum,
      starttid: p.starttid,
      sluttid: p.sluttid,
      // null = ärv schemats värde. Tom sträng ska aldrig sparas som kategori.
      kategori: p.kategori?.trim() || null,
      // [] betyder medvetet inget OB, null betyder ärv. Skicka bara [] när klienten
      // faktiskt angett en (tom) lista.
      ob_tillagg: Array.isArray(p.ob_tillagg) ? p.ob_tillagg : null,
      // Rast i minuter, per pass (ärver inget). 0 = ingen rast.
      rast_minuter: Number.isInteger(Number(p.rast_minuter)) ? Math.max(0, Number(p.rast_minuter)) : 0,
    })));

    for (const a of (Array.isArray(avdrag) ? avdrag : [])) {
      await skapaAvdrag({
        schema_id: schema.id,
        namn: a.namn,
        belopp: Number(a.belopp),
        typ: a.typ,
      });
    }

    if (acceptera_hogre_paslag && !ärPro(prenumeration) && !harGjortPlanval(prenumeration)) {
      await sättPlanvalGjort(req.användare.id);
    }

    res.status(201).json({ ...schema, annons_jobb_id: annonsJobb.id, antalPass: sorteradePass.length });

    sändJobblistaPing('schema-ny');

    // Privata scheman notifierar ALDRIG hela staden – de syns bara för inbjudna.
    if (!schema.privat) {
      notifieraPrivatpersonerIStad(schema).catch(notisfel =>
        console.error('Notisfel vid nytt schema:', notisfel)
      );
    }
  } catch (fel) {
    console.error('Fel vid skapande av schema:', fel);
    res.status(500).json({ fel: 'Serverfel vid skapande av schema' });
  }
});

// Push till privatpersoner i schemats stad, samma mönster som routes/jobb.js
async function notifieraPrivatpersonerIStad(schema) {
  if (!schema?.plats) return;
  const mottagare = await hämtaPrivatpersonerIStad(schema.plats);
  for (const person of mottagare) {
    await skickaNotifikation(
      person.push_token,
      'Nytt längre uppdrag nära dig',
      `${schema.titel} i ${schema.plats}`
    );
  }
}

// GET /api/scheman — öppna scheman att söka
router.get('/', kräverInloggning, async (req, res) => {
  try {
    // Skicka med e-posten så privata scheman personen bjudits in till unionas in.
    const scheman = await hämtaÖppnaScheman(req.användare.email);
    res.json(scheman);
  } catch (fel) {
    console.error('Fel vid hämtning av scheman:', fel);
    res.status(500).json({ fel: 'Serverfel vid hämtning av scheman' });
  }
});

// GET /api/scheman/mina — företagets egna scheman
router.get('/mina', kräverInloggning, kräverTyp('företag'), async (req, res) => {
  try {
    const scheman = await hämtaSchemanFörFöretag(req.användare.id);
    res.json(scheman);
  } catch (fel) {
    console.error('Fel vid hämtning av egna scheman:', fel);
    res.status(500).json({ fel: 'Serverfel vid hämtning av egna scheman' });
  }
});

// GET /api/scheman/mina-pass — privatpersonens kommande schemapass
router.get('/mina-pass', kräverInloggning, kräverTyp('privatperson'), async (req, res) => {
  try {
    const pass = await hämtaSchemaPassFörAnvändare(req.användare.id, idagStockholm());
    res.json(pass);
  } catch (fel) {
    console.error('Fel vid hämtning av schemapass:', fel);
    res.status(500).json({ fel: 'Serverfel vid hämtning av schemapass' });
  }
});

// GET /api/scheman/kategorier — företagets tidigare passkategorier, för autocomplete.
// MÅSTE ligga före GET /:id, annars fångar id-routen den.
router.get('/kategorier', kräverInloggning, kräverTyp('företag'), async (req, res) => {
  try {
    res.json(await hämtaEgnaKategorier(req.användare.id));
  } catch (fel) {
    console.error('Fel vid hämtning av kategorier:', fel);
    res.status(500).json({ fel: 'Serverfel vid hämtning av kategorier' });
  }
});

// GET /api/scheman/kalender?from&till — bemanningen per datum för kalendervyn.
// Unionerar schemapass OCH företagets godkända enstaka pass. Utan det senare skulle
// företaget bara se halva sin bemanning i kalendern.
router.get('/kalender', kräverInloggning, kräverTyp('företag'), async (req, res) => {
  const { from, till } = req.query;
  if (!DATUM_MÖNSTER.test(from || '') || !DATUM_MÖNSTER.test(till || '')) {
    return res.status(400).json({ fel: 'Ange from och till som YYYY-MM-DD' });
  }

  try {
    const [schemaPass, enstakaPass] = await Promise.all([
      hämtaKalenderPass(req.användare.id, from, till),
      hämtaEnstakaPassFörKalender(req.användare.id, from, till),
    ]);

    const alla = [...schemaPass, ...enstakaPass].sort((a, b) =>
      a.datum === b.datum ? (a.starttid ?? '').localeCompare(b.starttid ?? '') : a.datum.localeCompare(b.datum)
    );
    res.json(alla);
  } catch (fel) {
    console.error('Fel vid hämtning av kalender:', fel);
    res.status(500).json({ fel: 'Serverfel vid hämtning av kalender' });
  }
});

// Företagets godkända enstaka pass i intervallet, plockade ur jobbens arbetstider.
// Schemajobb hoppas över – de kommer via hämtaKalenderPass i stället, med rätt status.
async function hämtaEnstakaPassFörKalender(foretag_id, från, till) {
  const jobb = await hämtaJobbFörFöretag(foretag_id);
  if (!jobb.length) return [];

  const godkända = await hämtaGodkändaFörFleraJobb(jobb.map(j => j.id));
  if (!godkända.length) return [];

  const namn = await hämtaNamnFörAnvändare(godkända.map(a => a.sokande_id));
  const bilder = await hämtaProfilbilderFörAnvändare(godkända.map(a => a.sokande_id));
  const personPerJobb = Object.fromEntries(godkända.map(a => [a.jobb_id, a]));

  const rader = [];
  for (const j of jobb) {
    const person = personPerJobb[j.id];
    if (!person) continue;
    for (const dag of parsaArbetstider(j.arbetstider)) {
      if (!dag?.datum || dag.datum < från || dag.datum > till) continue;
      rader.push({
        datum: dag.datum,
        starttid: dag.start ?? null,
        sluttid: dag.slut ?? null,
        personId: person.sokande_id,
        personNamn: namn[person.sokande_id] ?? null,
        // Profilbild så veckovyns avatar kan visa bilden i stället för initialer.
        profilbild: bilder[person.sokande_id] ?? null,
        titel: j.Titel ?? null,
        // Måste finnas även här, annars blir de två källorna olika formade och kalenderns
        // gruppering per kategori tappar hälften av bemanningen.
        kategori: j.Kategori ?? null,
        // Timlön och frysta påslaget – veckovyns kostnadsberäkning läser dem per pass.
        timlon: j.Lon ?? null,
        paslag: j.paslag ?? null,
        // Jobb-id så veckovyns cell kan länka till företagets jobbvy.
        jobbId: j.id,
        typ: 'pass',
        status: 'planerad',
      });
    }
  }
  return rader;
}

// GET /api/scheman/:id — schema med pass. Ägaren får dessutom sökandelistan.
router.get('/:id', kräverInloggning, async (req, res) => {
  try {
    const schema = await hämtaSchemaViaId(req.params.id);
    if (!schema) return res.status(404).json({ fel: 'Schemat hittades inte' });

    const rådaPass = await hämtaPassFörSchema(schema.id);
    const pass = rådaPass.map(p => passMedArv(schema, p));
    const ärÄgare = String(schema.foretag_id) === String(req.användare.id);

    // Avdragen följer med för alla, inte bara ägaren – den som söker måste se dem först.
    const avdrag = await hämtaAktivaAvdrag(schema.id);

    // Schemats totala längd i timmar, till den som överväger att söka. Räknas HÄR och
    // inte i appen: passTimmar hanterar både pass över midnatt (22:00–06:00 = 8 h, inte
    // −16) och svenska sommartidsskiften, och är exakt samma funktion som
    // cron/schemaTidrapport använder för timmarna som faktiskt betalas ut. Telefonens
    // tidszon behöver inte vara Europe/Stockholm, så en spegling i frontend hade kunnat
    // visa en annan siffra än lönen.
    //
    // Inställda pass räknas inte – de ger aldrig någon tidrapport och ingen lön, samma
    // regel som räknaPassFörSchema. antalPass nedan räknar däremot ALLA pass, oförändrat,
    // så ett schema med inställda pass visar fler pass än timmarna motsvarar.
    //
    // Summan avrundas igen: passTimmar avrundar per pass, och sextio termer flyter annars
    // till 464.99999999999994.
    const totaltTimmar = Math.round(
      pass
        .filter(p => p.status !== 'installt')
        .reduce((sum, p) => sum + passTimmar(p), 0) * 100
    ) / 100;

    const svar = {
      ...schema,
      pass,
      antalPass: pass.length,
      totaltTimmar,
      avdrag,
      // Vanligast först, samma ordning som schemalistan använder.
      kategorier: räknaKategorier(pass),
    };

    if (schema.annons_jobb_id) {
      if (ärÄgare) {
        // Ägaren (företaget) får hela sökandelistan.
        svar.ansokningar = await hämtaAnsökningarFörJobb(schema.annons_jobb_id);
      } else {
        // Den som överväger att söka får sin EGEN ansökningsstatus, så klienten kan
        // dölja "Ansök"-knappen i stället för att låta den falla på backends 409.
        const min = await hämtaAnsökanFörJobbOchSökande(schema.annons_jobb_id, req.användare.id);
        svar.minAnsökan = min ? { status: min.status, avhoppad_at: min.avhoppad_at } : null;
      }
    }

    res.json(svar);
  } catch (fel) {
    console.error('Fel vid hämtning av schema:', fel);
    res.status(500).json({ fel: 'Serverfel vid hämtning av schema' });
  }
});

// GET /api/scheman/:id/avdrag — schemats löneavdrag.
// Öppen för alla inloggade med flit: den som funderar på att söka måste kunna se att
// t.ex. 200 kr/dag dras för boende INNAN de ansöker, inte först på tidrapporten.
router.get('/:id/avdrag', kräverInloggning, async (req, res) => {
  try {
    res.json(await hämtaAktivaAvdrag(req.params.id));
  } catch (fel) {
    console.error('Fel vid hämtning av avdrag:', fel);
    res.status(500).json({ fel: 'Serverfel vid hämtning av avdrag' });
  }
});

// POST /api/scheman/:id/pass — lägger till pass i ett redan publicerat schema.
//
// Befintliga pass rörs aldrig här: deras datum och tider är låsta efter publicering. Att
// LÄGGA TILL går däremot även på ett tillsatt schema, och då materialiseras de nya passen
// direkt för den godkända personen.
router.post('/:id/pass', kräverInloggning, kräverTyp('företag'), async (req, res) => {
  const { pass } = req.body;

  try {
    const schema = await hämtaSchemaViaId(req.params.id);
    if (!schema) return res.status(404).json({ fel: 'Schemat hittades inte' });
    if (String(schema.foretag_id) !== String(req.användare.id)) {
      return res.status(403).json({ fel: 'Åtkomst nekad' });
    }
    if (schema.status === 'avbrutet') {
      return res.status(409).json({ fel: 'Ett avbrutet schema kan inte ändras' });
    }

    const befintliga = await hämtaPassFörSchema(schema.id);
    const fel = valideraPassLista(pass, befintliga);
    if (fel) return res.status(400).json({ fel });

    await skapaSchemaPass(pass.map(p => ({
      schema_id: schema.id,
      datum: p.datum,
      starttid: p.starttid,
      sluttid: p.sluttid,
      // NULL betyder "ärv schemats värde" – se passMedArv. Tom sträng blir alltså null,
      // inte '', annars ärver passet inte längre.
      kategori: p.kategori?.trim() || null,
      ob_tillagg: p.ob_tillagg ?? null,
      // Rast i minuter, per pass (ärver inget). 0 = ingen rast.
      rast_minuter: Number.isInteger(Number(p.rast_minuter)) ? Math.max(0, Number(p.rast_minuter)) : 0,
      status: 'planerad',
    })));

    // Perioden härleds ur passens datum, precis som vid publicering.
    const allaPass = await hämtaPassFörSchema(schema.id);
    const aktiva = allaPass.filter(p => p.status !== 'installt');
    if (aktiva.length) await sättSchemaPeriod(schema.id, härledPeriod(aktiva));

    const uppdaterat = await hämtaSchemaViaId(schema.id);
    await synkaAnnonsJobb(uppdaterat, allaPass);

    // Är schemat tillsatt ska de nya passen tilldelas samma person direkt. tilldelaSchema
    // är idempotent – hämtaPassAttTilldela plockar bara pass utan ansokan_id, alltså exakt
    // de nyss tillagda. Påslaget som redan är fryst på schemat återanvänds; det får aldrig
    // räknas om, och pass_denna_manad ska inte öka: schemat är redan räknat som ett pass.
    if (uppdaterat.anvandare_id) {
      await tilldelaSchema(schema.id, uppdaterat.anvandare_id, uppdaterat.paslag);
      try {
        const token = await hämtaPushToken(uppdaterat.anvandare_id);
        await skickaNotifikation(
          token,
          'Nya pass i ditt schema',
          `${pass.length} ${pass.length === 1 ? 'nytt pass' : 'nya pass'} har lagts till i "${uppdaterat.titel}".`
        );
      } catch (pushFel) {
        console.error('Kunde inte skicka notis om nya pass:', pushFel);
      }
    }

    res.status(201).json({ antalPass: aktiva.length, tillagda: pass.length });
  } catch (fel) {
    console.error('Fel vid tillägg av schemapass:', fel);
    res.status(500).json({ fel: 'Serverfel vid tillägg av pass' });
  }
});

// DELETE /api/scheman/:id/pass/:passId — ställer in ett kommande pass.
//
// Passet RADERAS aldrig och ansökan inte heller: chattmeddelanden hänger på
// meddelanden.ansokan_id, så en radering skulle slita bort historiken. Samma mönster som
// frigörFramtidaPass använder när någon hoppar av. Ett pass med tidrapport rörs inte alls –
// arbetet är utfört och ska betalas.
router.delete('/:id/pass/:passId', kräverInloggning, kräverTyp('företag'), async (req, res) => {
  try {
    const schema = await hämtaSchemaViaId(req.params.id);
    if (!schema) return res.status(404).json({ fel: 'Schemat hittades inte' });
    if (String(schema.foretag_id) !== String(req.användare.id)) {
      return res.status(403).json({ fel: 'Åtkomst nekad' });
    }

    const passet = await hämtaPassViaId(req.params.passId);
    if (!passet || String(passet.schema_id) !== String(schema.id)) {
      return res.status(404).json({ fel: 'Passet hittades inte' });
    }
    if (passet.tidrapport_id) {
      return res.status(409).json({ fel: 'Passet är redan rapporterat och kan inte tas bort' });
    }
    if (passet.status !== 'planerad') {
      return res.status(409).json({ fel: 'Bara planerade pass kan tas bort' });
    }

    if (passet.ansokan_id) await uppdateraStatus(passet.ansokan_id, 'avvisad');
    await sättPassInställt(passet.id);

    const allaPass = await hämtaPassFörSchema(schema.id);
    const aktiva = allaPass.filter(p => p.status !== 'installt');
    // Perioden nollas INTE när sista passet ställs in: startdatum/slutdatum är not null,
    // och en period utan pass är ändå meningslös att visa. Annons-jobbet får däremot noll
    // pass via synkaAnnonsJobb, vilket är det som syns för den som söker.
    if (aktiva.length) await sättSchemaPeriod(schema.id, härledPeriod(aktiva));

    await synkaAnnonsJobb(await hämtaSchemaViaId(schema.id), allaPass);

    res.json({ ok: true, antalPass: aktiva.length });
  } catch (fel) {
    console.error('Fel vid borttagning av schemapass:', fel);
    res.status(500).json({ fel: 'Serverfel vid borttagning av pass' });
  }
});

// POST /api/scheman/:id/pass/:passId/stall-in — markerar ett kommande pass som inställt
// (sjukdom/frånvaro). REVERSIBELT: passet behåller status, ansökan och tilldelad person –
// bara installt_at/installt_orsak sätts. Crons hoppar över inställda pass. Till skillnad från
// DELETE (ta bort pass) avvisas ingen ansökan och annons-jobbet synkas inte om.
router.post('/:id/pass/:passId/stall-in', kräverInloggning, kräverTyp('företag'), async (req, res) => {
  try {
    const schema = await hämtaSchemaViaId(req.params.id);
    if (!schema) return res.status(404).json({ fel: 'Schemat hittades inte' });
    if (String(schema.foretag_id) !== String(req.användare.id)) {
      return res.status(403).json({ fel: 'Åtkomst nekad' });
    }

    const passet = await hämtaPassViaId(req.params.passId);
    if (!passet || String(passet.schema_id) !== String(schema.id)) {
      return res.status(404).json({ fel: 'Passet hittades inte' });
    }
    if (passet.tidrapport_id) {
      return res.status(409).json({ fel: 'Passet är redan rapporterat och kan inte ställas in' });
    }

    const orsak = typeof req.body?.orsak === 'string' ? req.body.orsak.trim() : '';
    await ställInPass(passet.id, orsak);

    // Push till den tilldelade personen om passet är tillsatt.
    if (passet.anvandare_id) {
      try {
        const token = await hämtaPushToken(passet.anvandare_id);
        const orsakText = orsak ? ` Orsak: ${orsak}` : '';
        await skickaNotifikation(
          token,
          'Pass inställt',
          `Ditt pass ${passet.datum} ${passet.starttid}–${passet.sluttid} har ställts in.${orsakText}`
        );
      } catch (pushFel) {
        console.error('Kunde inte skicka notis om inställt pass:', pushFel);
      }
    }

    res.json({ ok: true });
  } catch (fel) {
    console.error('Fel vid inställning av schemapass:', fel);
    res.status(500).json({ fel: 'Serverfel vid inställning av pass' });
  }
});

// POST /api/scheman/:id/pass/:passId/aterstall — ångrar en inställning: nollar
// installt_at/installt_orsak så att passet åter behandlas normalt av cron.
router.post('/:id/pass/:passId/aterstall', kräverInloggning, kräverTyp('företag'), async (req, res) => {
  try {
    const schema = await hämtaSchemaViaId(req.params.id);
    if (!schema) return res.status(404).json({ fel: 'Schemat hittades inte' });
    if (String(schema.foretag_id) !== String(req.användare.id)) {
      return res.status(403).json({ fel: 'Åtkomst nekad' });
    }

    const passet = await hämtaPassViaId(req.params.passId);
    if (!passet || String(passet.schema_id) !== String(schema.id)) {
      return res.status(404).json({ fel: 'Passet hittades inte' });
    }
    if (passet.tidrapport_id) {
      return res.status(409).json({ fel: 'Passet är redan rapporterat' });
    }

    await återställPass(passet.id);
    res.json({ ok: true });
  } catch (fel) {
    console.error('Fel vid återställning av schemapass:', fel);
    res.status(500).json({ fel: 'Serverfel vid återställning av pass' });
  }
});

// ----------------------------------------------------------------- Frånvaro

const FRÅNVARO_ORSAKER = ['sjuk', 'nodsituation', 'annat'];

// POST /api/scheman/:id/pass/:passId/franvaro — den TILLSATTA privatpersonen anmäler att hen
// inte kan jobba ett kommande pass. Passet får status 'frånvaro' (ingen auto-tidrapport skapas)
// och företaget notifieras. Personen förblir kopplad (anvandare_id/ansokan_id rörs inte), så en
// godkänd återställning är bara en statusflip tillbaka.
router.post('/:id/pass/:passId/franvaro', kräverInloggning, kräverTyp('privatperson'), async (req, res) => {
  try {
    const schema = await hämtaSchemaViaId(req.params.id);
    if (!schema) return res.status(404).json({ fel: 'Schemat hittades inte' });

    const passet = await hämtaPassViaId(req.params.passId);
    if (!passet || String(passet.schema_id) !== String(schema.id)) {
      return res.status(404).json({ fel: 'Passet hittades inte' });
    }
    if (String(passet.anvandare_id) !== String(req.användare.id)) {
      return res.status(403).json({ fel: 'Du är inte tilldelad det här passet' });
    }
    if (passet.tidrapport_id) {
      return res.status(409).json({ fel: 'Passet är redan rapporterat' });
    }
    if (passet.installt_at) {
      return res.status(409).json({ fel: 'Passet är inställt av företaget' });
    }
    if (passet.status !== 'planerad') {
      return res.status(409).json({ fel: 'Frånvaro kan bara anmälas på planerade pass' });
    }
    if (passet.datum < idagStockholm(new Date())) {
      return res.status(400).json({ fel: 'Frånvaro kan inte anmälas på ett passerat pass' });
    }

    const orsak = typeof req.body?.orsak === 'string' ? req.body.orsak.trim() : '';
    if (!FRÅNVARO_ORSAKER.includes(orsak)) {
      return res.status(400).json({ fel: 'Ogiltig orsak' });
    }
    const kommentar = typeof req.body?.kommentar === 'string' ? req.body.kommentar.trim() : '';

    await anmälFrånvaro(passet.id, orsak, kommentar);

    // Notis till företaget.
    try {
      const namnMap = await hämtaNamnFörAnvändare([req.användare.id]);
      const namn = namnMap[req.användare.id] || 'En person';
      const token = await hämtaPushToken(schema.foretag_id);
      await skickaNotifikation(
        token,
        'Frånvaro anmäld',
        `${namn} har anmält frånvaro för passet ${passet.datum} ${passet.starttid}–${passet.sluttid}.`
      );
    } catch (pushFel) {
      console.error('Kunde inte skicka notis om frånvaro:', pushFel);
    }

    sändRealtidsPing(schema.foretag_id, 'pass-status');
    sändRealtidsPing(passet.anvandare_id, 'pass-status');
    res.json({ ok: true });
  } catch (fel) {
    console.error('Fel vid anmälan av frånvaro:', fel);
    res.status(500).json({ fel: 'Serverfel vid anmälan av frånvaro' });
  }
});

// POST /api/scheman/:id/pass/:passId/franvaro/angra — personen begär att ångra sin frånvaro.
// Passet stannar i 'frånvaro' tills företaget godkänner; bara begäran-stämpeln sätts.
router.post('/:id/pass/:passId/franvaro/angra', kräverInloggning, kräverTyp('privatperson'), async (req, res) => {
  try {
    const schema = await hämtaSchemaViaId(req.params.id);
    if (!schema) return res.status(404).json({ fel: 'Schemat hittades inte' });

    const passet = await hämtaPassViaId(req.params.passId);
    if (!passet || String(passet.schema_id) !== String(schema.id)) {
      return res.status(404).json({ fel: 'Passet hittades inte' });
    }
    if (String(passet.anvandare_id) !== String(req.användare.id)) {
      return res.status(403).json({ fel: 'Du är inte tilldelad det här passet' });
    }
    if (passet.status !== 'frånvaro') {
      return res.status(409).json({ fel: 'Ingen frånvaro att ångra' });
    }
    if (passet.aterstallning_begard_at) {
      return res.status(409).json({ fel: 'Du har redan begärt att ångra frånvaron' });
    }

    await begärÅterställning(passet.id);

    try {
      const namnMap = await hämtaNamnFörAnvändare([req.användare.id]);
      const namn = namnMap[req.användare.id] || 'En person';
      const token = await hämtaPushToken(schema.foretag_id);
      await skickaNotifikation(
        token,
        'Begäran om att ångra frånvaro',
        `${namn} vill ångra sin frånvaro för passet ${passet.datum}. Godkänn återställningen.`
      );
    } catch (pushFel) {
      console.error('Kunde inte skicka notis om ångra-begäran:', pushFel);
    }

    sändRealtidsPing(schema.foretag_id, 'pass-status');
    sändRealtidsPing(passet.anvandare_id, 'pass-status');
    res.json({ ok: true });
  } catch (fel) {
    console.error('Fel vid begäran om att ångra frånvaro:', fel);
    res.status(500).json({ fel: 'Serverfel vid begäran om att ångra frånvaro' });
  }
});

// POST /api/scheman/:id/pass/:passId/franvaro/godkann-aterstallning — företaget godkänner att
// personen ångrar frånvaron. Passet går tillbaka till 'planerad'. Finns en öppen ersättarannons
// måste den tas bort först (409), annars vore passet dubbelbemannat.
router.post('/:id/pass/:passId/franvaro/godkann-aterstallning', kräverInloggning, kräverTyp('företag'), async (req, res) => {
  try {
    const schema = await hämtaSchemaViaId(req.params.id);
    if (!schema) return res.status(404).json({ fel: 'Schemat hittades inte' });
    if (String(schema.foretag_id) !== String(req.användare.id)) {
      return res.status(403).json({ fel: 'Åtkomst nekad' });
    }

    const passet = await hämtaPassViaId(req.params.passId);
    if (!passet || String(passet.schema_id) !== String(schema.id)) {
      return res.status(404).json({ fel: 'Passet hittades inte' });
    }
    if (passet.status !== 'frånvaro' || !passet.aterstallning_begard_at) {
      return res.status(409).json({ fel: 'Ingen återställning att godkänna' });
    }
    if (passet.ersattare_jobb_id) {
      return res.status(409).json({ fel: 'Avsluta ersättarannonsen först' });
    }

    await godkännÅterställning(passet.id);

    if (passet.anvandare_id) {
      try {
        const token = await hämtaPushToken(passet.anvandare_id);
        await skickaNotifikation(
          token,
          'Frånvaro återställd',
          `Din frånvaro för passet ${passet.datum} har återställts – du är schemalagd igen.`
        );
      } catch (pushFel) {
        console.error('Kunde inte skicka notis om godkänd återställning:', pushFel);
      }
    }

    sändRealtidsPing(schema.foretag_id, 'pass-status');
    sändRealtidsPing(passet.anvandare_id, 'pass-status');
    res.json({ ok: true });
  } catch (fel) {
    console.error('Fel vid godkännande av återställning:', fel);
    res.status(500).json({ fel: 'Serverfel vid godkännande av återställning' });
  }
});

// POST /api/scheman/:id/pass/:passId/franvaro/neka-aterstallning — företaget nekar; passet
// stannar i 'frånvaro' och begäran-stämpeln rensas.
router.post('/:id/pass/:passId/franvaro/neka-aterstallning', kräverInloggning, kräverTyp('företag'), async (req, res) => {
  try {
    const schema = await hämtaSchemaViaId(req.params.id);
    if (!schema) return res.status(404).json({ fel: 'Schemat hittades inte' });
    if (String(schema.foretag_id) !== String(req.användare.id)) {
      return res.status(403).json({ fel: 'Åtkomst nekad' });
    }

    const passet = await hämtaPassViaId(req.params.passId);
    if (!passet || String(passet.schema_id) !== String(schema.id)) {
      return res.status(404).json({ fel: 'Passet hittades inte' });
    }
    if (passet.status !== 'frånvaro' || !passet.aterstallning_begard_at) {
      return res.status(409).json({ fel: 'Ingen återställning att neka' });
    }

    await nekaÅterställning(passet.id);

    if (passet.anvandare_id) {
      try {
        const token = await hämtaPushToken(passet.anvandare_id);
        await skickaNotifikation(
          token,
          'Återställning nekad',
          `Din begäran om att ångra frånvaron för passet ${passet.datum} har nekats.`
        );
      } catch (pushFel) {
        console.error('Kunde inte skicka notis om nekad återställning:', pushFel);
      }
    }

    sändRealtidsPing(schema.foretag_id, 'pass-status');
    sändRealtidsPing(passet.anvandare_id, 'pass-status');
    res.json({ ok: true });
  } catch (fel) {
    console.error('Fel vid nekande av återställning:', fel);
    res.status(500).json({ fel: 'Serverfel vid nekande av återställning' });
  }
});

// PATCH /api/scheman/:id/pass/:passId/koppla-ersattare — länkar frånvaropasset till den
// ersättarannons (vanligt Jobb) företaget nyss publicerat. Anropas direkt efter publiceringen.
router.patch('/:id/pass/:passId/koppla-ersattare', kräverInloggning, kräverTyp('företag'), async (req, res) => {
  try {
    const schema = await hämtaSchemaViaId(req.params.id);
    if (!schema) return res.status(404).json({ fel: 'Schemat hittades inte' });
    if (String(schema.foretag_id) !== String(req.användare.id)) {
      return res.status(403).json({ fel: 'Åtkomst nekad' });
    }

    const passet = await hämtaPassViaId(req.params.passId);
    if (!passet || String(passet.schema_id) !== String(schema.id)) {
      return res.status(404).json({ fel: 'Passet hittades inte' });
    }
    if (passet.status !== 'frånvaro') {
      return res.status(409).json({ fel: 'Passet är inte frånvaroanmält' });
    }

    const jobbId = req.body?.jobb_id;
    if (!jobbId) return res.status(400).json({ fel: 'jobb_id krävs' });

    await kopplaErsättareJobb(passet.id, jobbId);
    res.json({ ok: true });
  } catch (fel) {
    console.error('Fel vid koppling av ersättarannons:', fel);
    res.status(500).json({ fel: 'Serverfel vid koppling av ersättarannons' });
  }
});

// POST /api/scheman/:id/markera-ansokningar-sedda — nollställer räknaren för nya
// ansökningar på ett schema (anropas när företaget öppnar schemat och ser ansökningarna).
//
// Stämpeln sitter på annons-jobbet, inte på schemat: schemats ansökningar är vanliga rader
// mot den Jobb-raden, så samma markeraAnsökningarSedda som vanliga jobb använder gäller här.
router.post('/:id/markera-ansokningar-sedda', kräverInloggning, kräverTyp('företag'), async (req, res) => {
  try {
    const schema = await hämtaSchemaViaId(req.params.id);
    if (!schema) return res.status(404).json({ fel: 'Schemat hittades inte' });
    if (String(schema.foretag_id) !== String(req.användare.id)) {
      return res.status(403).json({ fel: 'Åtkomst nekad' });
    }
    // Utan annons kan schemat inte ha några ansökningar – inget att stämpla.
    if (schema.annons_jobb_id) {
      await markeraAnsökningarSedda(schema.annons_jobb_id, req.användare.id);
    }
    res.json({ ok: true });
  } catch (fel) {
    console.error('Fel vid markering av sedda schemaansökningar:', fel);
    res.status(500).json({ fel: 'Serverfel' });
  }
});

// GET /api/scheman/:id/inbjudningar — företagets lista över inbjudna till schemat.
router.get('/:id/inbjudningar', kräverInloggning, kräverTyp('företag'), async (req, res) => {
  try {
    const schema = await hämtaSchemaViaId(req.params.id);
    if (!schema) return res.status(404).json({ fel: 'Schemat hittades inte' });
    if (String(schema.foretag_id) !== String(req.användare.id)) {
      return res.status(403).json({ fel: 'Åtkomst nekad' });
    }
    const inbjudningar = await hämtaInbjudningarFörSchema(schema.id);
    res.json(
      inbjudningar.map(i => ({
        email: i.email,
        hadeKonto: i.anvandare_id != null,
        accepterad_at: i.accepterad_at,
        skapad_datum: i.skapad_datum,
      }))
    );
  } catch (fel) {
    console.error('Fel vid hämtning av inbjudningar:', fel);
    res.status(500).json({ fel: 'Serverfel' });
  }
});

// POST /api/scheman/:id/avdrag — företag lägger till ett löneavdrag
router.post('/:id/avdrag', kräverInloggning, kräverTyp('företag'), async (req, res) => {
  const { namn, belopp, typ } = req.body;
  if (!namn || !String(namn).trim()) return res.status(400).json({ fel: 'Namn krävs' });
  if (!(Number(belopp) > 0)) return res.status(400).json({ fel: 'Giltigt belopp krävs' });
  if (typ != null && !AVDRAGSTYPER.includes(typ)) return res.status(400).json({ fel: 'Ogiltig avdragstyp' });

  try {
    const schema = await hämtaSchemaViaId(req.params.id);
    if (!schema) return res.status(404).json({ fel: 'Schemat hittades inte' });
    if (String(schema.foretag_id) !== String(req.användare.id)) {
      return res.status(403).json({ fel: 'Åtkomst nekad' });
    }

    const avdrag = await skapaAvdrag({ schema_id: schema.id, namn, belopp, typ });
    res.status(201).json(avdrag);

    // Är schemat redan tillsatt måste personen få veta direkt. Ett löneavdrag som dyker
    // upp först på tidrapporten är fel ordning – de ska kunna reagera innan de jobbar.
    if (schema.anvandare_id != null) {
      sändRealtidsPing(schema.anvandare_id, 'pass-status');
      (async () => {
        const token = await hämtaPushToken(schema.anvandare_id);
        const enhet = avdrag.typ === 'totalt' ? 'totalt' : 'per pass';
        await skickaNotifikation(
          token,
          'Nytt löneavdrag',
          `${schema.titel}: ${avdrag.namn} ${avdrag.belopp} kr ${enhet} dras från kommande pass.`
        );
      })().catch(console.error);
    }
  } catch (fel) {
    console.error('Fel vid skapande av avdrag:', fel);
    res.status(500).json({ fel: 'Serverfel vid skapande av avdrag' });
  }
});

// DELETE /api/scheman/:id/avdrag/:avdragId — mjuk borttagning.
// Redan skapade tidrapporter bär sin frysta kopia och påverkas aldrig.
router.delete('/:id/avdrag/:avdragId', kräverInloggning, kräverTyp('företag'), async (req, res) => {
  try {
    const schema = await hämtaSchemaViaId(req.params.id);
    if (!schema) return res.status(404).json({ fel: 'Schemat hittades inte' });
    if (String(schema.foretag_id) !== String(req.användare.id)) {
      return res.status(403).json({ fel: 'Åtkomst nekad' });
    }

    await avaktiveraAvdrag(req.params.avdragId, schema.id);
    res.json({ ok: true });
  } catch (fel) {
    console.error('Fel vid borttagning av avdrag:', fel);
    res.status(500).json({ fel: 'Serverfel vid borttagning av avdrag' });
  }
});

// PATCH /api/scheman/:id/ersatt — företag byter person för schemats framtida pass.
// Den nya personen måste redan ha sökt schemat. Genomförda pass behåller den gamla
// personen, och påslaget är redan fryst så ingen ny debitering sker.
router.patch('/:id/ersatt', kräverInloggning, kräverTyp('företag'), async (req, res) => {
  const { ny_anvandare_id } = req.body;
  if (ny_anvandare_id == null) return res.status(400).json({ fel: 'Ny person krävs' });

  try {
    const schema = await hämtaSchemaViaId(req.params.id);
    if (!schema) return res.status(404).json({ fel: 'Schemat hittades inte' });
    if (String(schema.foretag_id) !== String(req.användare.id)) {
      return res.status(403).json({ fel: 'Åtkomst nekad' });
    }
    if (!schema.annons_jobb_id) return res.status(400).json({ fel: 'Schemat saknar annons' });

    const ansökningar = await hämtaAnsökningarFörJobb(schema.annons_jobb_id);
    const nyAnsökan = ansökningar.find(a => String(a.sokande_id) === String(ny_anvandare_id));
    if (!nyAnsökan) {
      return res.status(400).json({ fel: 'Personen har inte sökt det här schemat' });
    }

    const tidigare = ansökningar.filter(a => a.status === 'godkänd' && a.id !== nyAnsökan.id);

    // Frigör den förra personens framtida pass innan den nya tilldelas, annars skulle
    // passen redan ha en godkänd ansökan och hoppas över av tilldelaSchema.
    await frigörFramtidaPass(schema.id);
    for (const a of tidigare) await uppdateraStatus(a.id, 'avvisad');
    await uppdateraStatus(nyAnsökan.id, 'godkänd');

    // Samma frysta påslag som tidigare – ett personbyte får inte ändra ett avtalat pris.
    await tilldelaSchema(schema.id, nyAnsökan.sokande_id, schema.paslag);

    res.json({ ok: true });

    for (const a of tidigare) sändRealtidsPing(a.sokande_id, 'pass-status');
    sändRealtidsPing(nyAnsökan.sokande_id, 'pass-status');

    (async () => {
      const token = await hämtaPushToken(nyAnsökan.sokande_id);
      await skickaNotifikation(token, 'Grattis!', `Du är godkänd för schemat "${schema.titel}"!`);
    })().catch(console.error);
  } catch (fel) {
    console.error('Fel vid byte av person i schema:', fel);
    res.status(500).json({ fel: 'Serverfel vid byte av person' });
  }
});

// POST /api/scheman/:id/hoppa-av — privatpersonen lämnar schemat
router.post('/:id/hoppa-av', kräverInloggning, kräverTyp('privatperson'), async (req, res) => {
  try {
    const schema = await hämtaSchemaViaId(req.params.id);
    if (!schema) return res.status(404).json({ fel: 'Schemat hittades inte' });
    if (String(schema.anvandare_id ?? '') !== String(req.användare.id)) {
      return res.status(403).json({ fel: 'Du är inte tilldelad det här schemat' });
    }

    // Frigör framtida pass och gör schemat sökbart igen. Genomförda pass och deras
    // tidrapporter rörs inte – arbetet är utfört och ska betalas.
    const { harGenomfört, frigjordaAnsökningar } = await återställSchema(schema.id);

    // Har inget pass genomförts blev schemat aldrig av och ska inte förbruka ett
    // gratispass. Samma regel som när företaget tar tillbaka ett godkännande.
    if (!harGenomfört) {
      await minskaPassDennaManad(schema.foretag_id);
      if (schema.annons_jobb_id) await sättJobbPåslag(schema.annons_jobb_id, null);
    }

    // Annons-ansökan sätts tillbaka till väntande så att företaget kan välja en ny person.
    const avhoppade = [...(frigjordaAnsökningar || [])];
    if (schema.annons_jobb_id) {
      const ansökningar = await hämtaAnsökningarFörJobb(schema.annons_jobb_id);
      for (const a of ansökningar) {
        if (String(a.sokande_id) === String(req.användare.id)) {
          await uppdateraStatus(a.id, 'avvisad');
          avhoppade.push(a.id);
        } else if (a.status === 'avvisad') {
          await uppdateraStatus(a.id, 'väntande');
        }
      }
    }

    // Stämplas här och ingen annanstans: statusen är 'avvisad' precis som när företaget
    // nekar någon, och utan stämpeln skulle personen få beskedet "Avvisad" om ett uppdrag
    // hen själv valde att lämna.
    await markeraAvhopp(avhoppade);

    res.json({ ok: true });

    sändRealtidsPing(schema.foretag_id, 'ansokan');
    sändJobblistaPing('schema-ledigt');

    (async () => {
      const token = await hämtaPushToken(schema.foretag_id);
      await skickaNotifikation(
        token,
        'Avhopp från schema',
        `En person har hoppat av schemat "${schema.titel}". Framtida pass är lediga igen.`
      );
    })().catch(console.error);
  } catch (fel) {
    console.error('Fel vid avhopp från schema:', fel);
    res.status(500).json({ fel: 'Serverfel vid avhopp' });
  }
});

// POST /api/scheman/:id/avbryt — företaget ställer in schemat
router.post('/:id/avbryt', kräverInloggning, kräverTyp('företag'), async (req, res) => {
  try {
    const schema = await hämtaSchemaViaId(req.params.id);
    if (!schema) return res.status(404).json({ fel: 'Schemat hittades inte' });
    if (String(schema.foretag_id) !== String(req.användare.id)) {
      return res.status(403).json({ fel: 'Åtkomst nekad' });
    }

    // ställInPass: framtida pass markeras 'installt' i stället för att bli sökbara igen.
    const { harGenomfört } = await återställSchema(schema.id, { ställInPass: true });

    if (!harGenomfört) {
      const godkända = schema.anvandare_id != null;
      if (godkända) {
        await minskaPassDennaManad(schema.foretag_id);
        if (schema.annons_jobb_id) await sättJobbPåslag(schema.annons_jobb_id, null);
      }
    }

    res.json({ ok: true });

    sändJobblistaPing('schema-borttagen');

    if (schema.anvandare_id != null) {
      sändRealtidsPing(schema.anvandare_id, 'pass-status');
      (async () => {
        const token = await hämtaPushToken(schema.anvandare_id);
        await skickaNotifikation(token, 'Schema inställt', `"${schema.titel}" har ställts in av företaget.`);
      })().catch(console.error);
    }
  } catch (fel) {
    console.error('Fel vid avbrytande av schema:', fel);
    res.status(500).json({ fel: 'Serverfel vid avbrytande av schema' });
  }
});

// DELETE /api/scheman/:id — företaget raderar ett schema PERMANENT.
// Bara ej tillsatta scheman får raderas: ett tillsatt schema kan ha genomförda pass
// och tidrapporter och ska avbrytas via /avbryt i stället.
router.delete('/:id', kräverInloggning, kräverTyp('företag'), async (req, res) => {
  try {
    const schema = await hämtaSchemaViaId(req.params.id);
    if (!schema) return res.status(404).json({ fel: 'Schemat hittades inte' });
    if (String(schema.foretag_id) !== String(req.användare.id)) {
      return res.status(403).json({ fel: 'Åtkomst nekad' });
    }
    if (schema.status === 'tillsatt' || schema.anvandare_id != null) {
      return res.status(409).json({ fel: 'Schemat har en tillsatt person och kan inte raderas.' });
    }

    await taBortSchema(schema.id);

    res.json({ ok: true });
    sändJobblistaPing('schema-borttagen'); // annons-jobbet försvann ur sökandes listor
  } catch (fel) {
    console.error('Fel vid radering av schema:', fel);
    res.status(500).json({ fel: 'Serverfel vid radering av schema' });
  }
});

// PUT /api/scheman/:id — företag redigerar ett ännu inte tillsatt schema
router.put('/:id', kräverInloggning, kräverTyp('företag'), async (req, res) => {
  const { titel, beskrivning, plats, adress, kategori, typ, timlon, behorighets_krav, sista_ansokningsdag, senast_besked, privat } = req.body;
  if (!titel || !String(titel).trim()) return res.status(400).json({ fel: 'Titel krävs' });
  if (timlon != null && !(Number(timlon) > 0)) return res.status(400).json({ fel: 'Giltig timlön krävs' });
  // Samma GILTIGA_TYPER som POST använder – ingen andra sanning om vilka typer som finns.
  if (typ !== undefined && !GILTIGA_TYPER.includes(typ)) return res.status(400).json({ fel: 'Ogiltig typ' });
  const kravFel = valideraBehorighetsKrav(behorighets_krav);
  if (kravFel) return res.status(400).json({ fel: kravFel });
  // Bara formatet kontrolleras här. Ett passerat sista_ansokningsdag tillåts med flit – det
  // är så företaget kan stänga ansökningar i förtid. Tomt värde nollar datumet.
  if (sista_ansokningsdag) {
    const f = valideraValfrittDatum(sista_ansokningsdag, 'Sista ansökningsdag');
    if (f) return res.status(400).json({ fel: f });
  }
  if (senast_besked) {
    const f = valideraValfrittDatum(senast_besked, 'Senast besked');
    if (f) return res.status(400).json({ fel: f });
  }

  try {
    // Läs timlönen och kravlistan före uppdateringen – jämförelserna efteråt avgör om
    // personen ska notifieras om ny lön respektive om de sökande måste bekräfta nya krav.
    const tidigare = await hämtaSchemaViaId(req.params.id);
    const tidigareTimlon = tidigare?.timlon;
    const tidigareKrav = tidigare?.behorighets_krav;

    // Bara fält som faktiskt skickats uppdateras. Tidigare nollades plats, adress och
    // kategori så fort de utelämnades, vilket gjorde en delvis uppdatering till tyst
    // dataförlust – en redigering av bara titeln raderade adressen.
    const schema = await uppdateraSchema(req.params.id, req.användare.id, {
      titel: titel.trim(),
      ...(beskrivning !== undefined ? { beskrivning: beskrivning?.trim() ?? null } : {}),
      ...(plats !== undefined ? { plats: plats?.trim() ?? null } : {}),
      ...(adress !== undefined ? { adress: adress?.trim() ?? null } : {}),
      ...(kategori !== undefined ? { kategori: kategori?.trim() ?? null } : {}),
      ...(typ !== undefined ? { typ } : {}),
      ...(timlon != null ? { timlon: Number(timlon) } : {}),
      ...(behorighets_krav !== undefined ? { behorighets_krav: normaliseraKrav(behorighets_krav) } : {}),
      // Tom sträng nollar datumet (company tar bort det), annars sätts det valda datumet.
      ...(sista_ansokningsdag !== undefined ? { sista_ansokningsdag: sista_ansokningsdag || null } : {}),
      ...(senast_besked !== undefined ? { senast_besked: senast_besked || null } : {}),
      ...(privat !== undefined ? { privat: privat === true } : {}),
    });

    // Inget matchade: schemat finns inte, ägs av någon annan, eller är redan tillsatt.
    if (!schema) {
      const befintligt = await hämtaSchemaViaId(req.params.id);
      if (!befintligt) return res.status(404).json({ fel: 'Schemat hittades inte' });
      if (String(befintligt.foretag_id) !== String(req.användare.id)) {
        return res.status(403).json({ fel: 'Åtkomst nekad' });
      }
      return res.status(409).json({ fel: 'Ett tillsatt schema kan inte redigeras' });
    }

    // Annons-jobbet är en riktig Jobb-rad och det är den som syns i chatten och i
    // personens Mina pass. Utan synkningen låg gamla värden kvar där efter en redigering.
    await synkaAnnonsJobb(schema);

    // En ändrad timlön på ett tillsatt schema ändrar vad någon får betalt för arbete de
    // redan tackat ja till. Det får inte ske tyst.
    if (schema.anvandare_id && timlon != null && Number(timlon) !== Number(tidigareTimlon)) {
      try {
        const token = await hämtaPushToken(schema.anvandare_id);
        await skickaNotifikation(
          token,
          'Timlönen har ändrats',
          `Timlönen för "${schema.titel}" är nu ${Number(timlon).toLocaleString('sv-SE')} kr/tim.`
        );
      } catch (pushFel) {
        // En utebliven notis får aldrig fälla själva redigeringen.
        console.error('Kunde inte skicka notis om ändrad timlön:', pushFel);
      }
    }

    res.json(schema);

    // Schemats ansökningar ligger på annons-jobbet, så notisen går på det jobb-id:t.
    notifieraOmNyaKrav(schema.annons_jobb_id, schema.titel, tidigareKrav, schema.behorighets_krav);
  } catch (fel) {
    console.error('Fel vid uppdatering av schema:', fel);
    res.status(500).json({ fel: 'Serverfel vid uppdatering av schema' });
  }
});

module.exports = router;
