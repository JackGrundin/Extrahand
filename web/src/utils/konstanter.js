// Speglar frontend/src/utils/konstanter.js i mobilappen – ändra alltid på båda ställena.
export const TYPER = ['gig', 'sommarjobb'];

// Schematyper. Lagrade värden är ASCII-slugar som resten av typvärdena i databasen
// ('gig', 'sommarjobb') – etiketten är det enda som visas för användaren.
// Speglas av GILTIGA_TYPER i backend/routes/scheman.js.
export const SCHEMATYPER = [
  { värde: 'sommarjobb',    etikett: 'Sommarjobb' },
  { värde: 'sasongsarbete', etikett: 'Säsongsarbete' },
  { värde: 'deltidsjobb',   etikett: 'Deltidsjobb' },
  { värde: 'periodsarbete', etikett: 'Periodsarbete' },
];

// Faller tillbaka på 'Schema' i stället för att visa råvärdet. Scheman som skapades när
// valideringen tillät 'gig', 'deltid', 'heltid' och 'uppdrag' kan bära de värdena.
export function schematypEtikett(värde) {
  return SCHEMATYPER.find(t => t.värde === värde)?.etikett ?? 'Schema';
}

// Jobbkategorier grupperade per bransch. Kategorisökningen (normalisera) gör listan
// lätt att navigera trots längden. Ordningen styr hur de visas i väljaren.
// OBS: ta inte bort befintliga kategorier utan att migrera Jobb.Kategori – annars
// tappar redan publicerade jobb sin kategori i filtret.
export const KATEGORIER = [
  // Restaurang
  'Servitör', 'Kock', 'Kockassistent', 'Kallskänka', 'Diskare', 'Bartender',
  'Hovmästare', 'Pizzabagare', 'Cateringpersonal',
  // Café & bageri
  'Barista', 'Cafébiträde', 'Bagare', 'Konditor',
  // Butik & handel
  'Butiksbiträde', 'Butikssäljare', 'Kassör', 'Visual merchandiser', 'Lagerbiträde',
  // Lager & logistik
  'Lagerarbetare', 'Truckförare', 'Orderplockare', 'Paketerare', 'Terminalarbetare',
  'Godsmottagare',
  // Kontor & administration
  'Kontorsassistent', 'Administratör', 'Receptionist', 'Kundtjänstmedarbetare',
  'Dataregistrerare',
  // IT & teknik
  'IT-tekniker', 'IT-support', 'Systemutvecklare', 'Webbutvecklare', 'Testare',
  // Bygg & anläggning
  'Snickare', 'Byggarbetare', 'Målare', 'Elektriker', 'VVS-montör', 'Betongarbetare',
  'Ställningsbyggare', 'Golvläggare', 'Plattsättare', 'Hantlangare', 'Anläggningsarbetare',
  // Städ & lokalvård
  'Städare', 'Lokalvårdare', 'Fönsterputsare', 'Flyttstädare',
  // Vård & omsorg
  'Undersköterska', 'Vårdbiträde', 'Personlig assistent', 'Sjuksköterska',
  'Stödassistent', 'Barnskötare',
  // Transport
  'Chaufför', 'Lastbilschaufför', 'Budbilsförare', 'Taxiförare', 'Distributionsförare',
  'Flyttarbetare',
  // Event & underhållning
  'Eventpersonal', 'Eventvärd', 'Scenarbetare', 'Riggare', 'Garderobiär', 'Biljettvärd',
  'Promotor',
  // Säkerhet
  'Väktare', 'Vakt', 'Ordningsvakt', 'Entrévärd', 'Parkeringsvakt',
  // Hotell
  'Hotellstädare', 'Frukostvärd', 'Concierge', 'Nattreceptionist', 'Portier',
  // Utbildning
  'Lärarvikarie', 'Elevassistent', 'Fritidsledare', 'Läxhjälpare', 'Förskolevikarie',
  // Sport & fritid
  'Personlig tränare', 'Gruppträningsinstruktör', 'Simlärare', 'Livräddare', 'Idrottsledare',
  // Trädgård & fastighet
  'Trädgårdsarbetare', 'Fastighetsskötare', 'Vaktmästare', 'Snöröjare',
  // Hushåll & övrigt
  'Barnvakt', 'Hundvakt', 'Handyman', 'Montör', 'Säljare', 'Telefonförsäljare', 'Fotograf',
];

// Gör en sträng gemen och accent-okänslig, så att kategorisökningen matchar
// oavsett diakriter ("vaktare" hittar "Väktare"). Delas av alla kategorifilter
// (jobblistan samt publicera/redigera jobb) så att sökningen beter sig likadant.
export function normalisera(s) {
  return String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

// Faktureringspriset beror på företagets plan. Speglar backend/utils/pris.js –
// ändras formeln på ett ställe måste den ändras på båda.
//
// Utbetalningen går via Invoicery: fakturabelopp = bruttolön * 1.3142 / 0.94 (sociala
// avgifter + Invoicery-avgift), och därefter vårt påslag: * (1 + påslag).
//
// 20% gäller för Pro-kunder och gratiskontonas två första pass varje månad, därefter 40%.
// Scheman faktureras med ett fast schemapåslag (15%).
export const PÅSLAG_PRO = 0.20;
export const PÅSLAG_GRATIS = 0.40;
export const PÅSLAG_SCHEMA = 0.15;
export const PRO_PRIS_KR = 299;

// Rabatterat påslag för en person som är ny på plattformen och registrerar sig via
// en inbjudningslänk. Speglar backend/utils/pris.js – ändra alltid på alla ställena.
export const PÅSLAG_INBJUDAN_PASS = 0.15;
export const PÅSLAG_INBJUDAN_SCHEMA = 0.07;

// Minsta antal pass ett schema måste ha. Färre pass hör hemma som ett enstaka pass.
// Speglar backend/utils/pris.js och frontend – ändra alltid på alla ställena.
export const MIN_ANTAL_PASS_SCHEMA = 10;

// Koefficienten som gör om bruttolön till fakturabelopp före påslag (≈ 1.398085).
export const INVOICERY_AVGIFT = 0.06;
export const SOCIALA_AVGIFTER = 0.3142;
export const BRUTTO_KOEFFICIENT = (1 + SOCIALA_AVGIFTER) / (1 - INVOICERY_AVGIFT);

// Beräknar vad företaget faktureras för ett bruttobelopp (timlön eller OB-belopp).
export function beräknaFakturapris(belopp, paslag = PÅSLAG_GRATIS) {
  return belopp * BRUTTO_KOEFFICIENT * (1 + paslag);
}

// Jobb som publicerades före prenumerationssystemet saknar påslag och faktureras med 40%.
export function påslagEller40(paslag) {
  return paslag ?? PÅSLAG_GRATIS;
}

// Formaterar ett belopp som svensk valuta med två decimaler.
export function formateraPris(belopp) {
  return belopp.toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Vad företaget hade betalat med Pro, och hur mycket de sparar. Returnerar null när de
// redan har det lägsta priset – då finns inget att erbjuda. Att jämföra påslagen här
// (i stället för att skicka runt en pro-flagga) räcker: en Pro-kund har alltid lägsta
// påslaget, så raden kan aldrig råka visas för dem.
export function proBesparing(belopp, paslag) {
  if (!(belopp > 0) || paslag <= PÅSLAG_PRO) return null;

  const proPris = beräknaFakturapris(belopp, PÅSLAG_PRO);
  const nuPris = beräknaFakturapris(belopp, paslag);
  return { proPris, besparing: nuPris - proPris };
}

// Färger för schemapassens roller. Rollerna är fri text och obegränsat många, så färgen
// härleds ur namnet i stället för att tilldelas – samma roll får då alltid samma färg i
// kalenderrutnätet, i förklaringsraden ovanför det och på schemakorten. Utan det går de
// vyerna inte att läsa ihop.
//
// Färgen är ALDRIG enda signalen: förklaringsraden och dagslistan har alltid rollnamnet i
// klartext, så kollisioner vid fler än åtta roller är ofarliga.
const ROLLPALETT = ['#2563eb', '#16a34a', '#ea580c', '#9333ea', '#0891b2', '#db2777', '#ca8a04', '#dc2626'];

// Grått för pass utan angiven roll.
export const ROLL_UTAN_NAMN = '#9ca3af';

export function rollFärg(namn) {
  const nyckel = normalisera(namn).trim();
  if (!nyckel) return ROLL_UTAN_NAMN;

  // FNV-1a med avslutande avalanche-steg. Behöver inte vara kryptografisk, men den måste
  // fördela sig jämnt över en palett på ÅTTA färger – och det gör inte en enkel
  // hash * 31-summa: 31 ≡ −1 (mod 8), så resultatet mod 8 beror bara på en alternerande
  // summa av tecknens koder och svenska rollnamn av liknande längd hamnar då på samma färg.
  // Avalanche-stegen sprider de höga bitarna ner i de låga, vilket är de som modulo läser.
  let h = 2166136261;
  for (let i = 0; i < nyckel.length; i++) {
    h ^= nyckel.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;

  return ROLLPALETT[Math.abs(h) % ROLLPALETT.length];
}

// Hur ett löneavdrag påverkar beloppen. Speglar beräknaBelopp i backend/utils/pris.js –
// ändra alltid på båda ställena.
//
// Avdraget påverkar INTE fakturan: företaget faktureras på bruttot precis som förut.
// Det reglerar bara vad personen får ut. Taket mot bruttot gör att ett stort avdrag på ett
// kort pass aldrig kan ge negativ utbetalning.
export function beräknaBelopp({ timmar = 0, timlon = 0, obBelopp = 0, avdragBelopp = 0 }) {
  const brutto = (Number(timmar) || 0) * (Number(timlon) || 0) + (Number(obBelopp) || 0);
  const avdrag = Math.min(Math.max(Number(avdragBelopp) || 0, 0), Math.max(brutto, 0));
  return { brutto, avdrag, utbetalning: brutto - avdrag };
}

// Fördelar ett schemas avdrag på ETT pass. per_dag ger hela beloppet, totalt fördelas jämnt.
// Används för förhandsvisningen i publiceringsformuläret; på en skapad tidrapport är
// beloppen redan frysta i kolumnen avdrag och ska läsas därifrån.
export function beräknaAvdragFörPass(avdrag, antalPass) {
  const pass = Math.max(Number(antalPass) || 0, 1);
  return (Array.isArray(avdrag) ? avdrag : []).reduce((sum, a) => {
    const belopp = Number(a?.belopp) || 0;
    // Kvoten avrundas INTE till hela ören – se backend/utils/pris.js. Avrundar man här blir
    // summan över passen inte det företaget skrev in: 5000 / 14 gånger 14 = 4999,96.
    return sum + (a?.typ === 'totalt' ? belopp / pass : belopp);
  }, 0);
}

// Vad avdragen summerar till över HELA schemat, räknat ur de inskrivna beloppen.
//
// Räkna aldrig ut totalen genom att multiplicera tillbaka avdraget per pass. Det var
// precis så "5000 kr" blev "4999,96 kr" i steg 4, och det blir fel igen så fort någon
// återinför en avrundning i fördelningen.
export function beräknaAvdragTotalt(avdrag, antalPass) {
  const pass = Math.max(Number(antalPass) || 0, 1);
  return (Array.isArray(avdrag) ? avdrag : []).reduce((sum, a) => {
    const belopp = Number(a?.belopp) || 0;
    return sum + (a?.typ === 'totalt' ? belopp : belopp * pass);
  }, 0);
}

// Summerar de frysta avdragen på en tidrapport.
export function summeraAvdrag(avdrag) {
  if (!Array.isArray(avdrag)) return 0;
  return avdrag.reduce((sum, a) => sum + (Number(a?.avdraget) || 0), 0);
}

export const STATUSFÄRGER_ANSÖKAN = {
  godkänd:  { bg: '#dcfce7', text: '#166534' },
  avvisad:  { bg: '#fee2e2', text: '#b91c1c' },
  väntande: { bg: '#fef9c3', text: '#854d0e' },
};

// Mjukare, tydligare etiketter för en ansökans status. Avhopp hanteras separat (se nedan).
const ANSÖKAN_ETIKETTER = {
  godkänd:  'Bekräftat pass',
  väntande: 'Ansökan skickad',
  avvisad:  'Ej aktuell',
};

// Etikett och färg för en ansökans status.
//
// Ett avhopp lagras som status 'avvisad' med avhoppad_at satt (se migrations/ansokan_avhopp.sql):
// databasen har ingen egen status för det, eftersom statusvärdet styr ett dussin filter i
// både backend och app. Utan den här särskiljningen får den som själv lämnade ett uppdrag
// beskedet "Avvisad", vilket är fel besked till fel person.
//
// Perspektivet skiljer sig: personen läser sin egen historik ("Hoppat av"), företaget läser
// om någon annan ("Hoppade av").
export function ansökanStatusVisning(ansökan, { ärFöretag = false } = {}) {
  if (!ansökan?.status) return null;

  if (ansökan.avhoppad_at) {
    return { etikett: ärFöretag ? 'Hoppade av' : 'Hoppat av', bg: '#fef3c7', text: '#b45309' };
  }

  const färg = STATUSFÄRGER_ANSÖKAN[ansökan.status] ?? { bg: '#f3f4f6', text: '#6b7280' };
  const etikett = ANSÖKAN_ETIKETTER[ansökan.status]
    ?? ansökan.status.charAt(0).toUpperCase() + ansökan.status.slice(1);

  return { ...färg, etikett };
}

export const STATUSFÄRGER_TIDRAPPORT = {
  väntar:   { bg: '#fef9c3', text: '#854d0e', etikett: 'Väntar' },
  godkänd:  { bg: '#dcfce7', text: '#16a34a', etikett: 'Godkänd' },
  bestridd: { bg: '#fee2e2', text: '#dc2626', etikett: 'Bestridd' },
};

// Visas som varning (ej spärr) när en ansökan krockar i tid med ett pass personen redan
// sökt eller fått. Backend svarar med { krock: true } på ansökan. Speglas i appens konstanter.js.
export const KROCK_ANSOKAN_TEXT =
  'Du har redan ansökt ett pass som krockar i tid – du får det jobb du blir godkänd på först.';

// Utbetalningsinformation som visas för privatpersoner (aldrig för företag). Texten väljs
// efter personens utbetalningsinställning: 'direkt' betalas ut snabbt efter godkänd
// tidrapport, '25' betalas ut den 25:e månaden efter avslutat arbete.
// Speglas i appens konstanter.js – ändra alltid på båda ställena.
export const UTBETALNING_ENSTAKA =
  'Utbetalning sker inom 1–3 bankdagar efter att tidrapporten godkänts.';
export const UTBETALNING_SCHEMA =
  'Utbetalning sker den 25:e månaden efter avslutat arbete.';

// Tidrapportkortet vet inte om passet kom från ett schema, men personens
// utbetalningsinställning är den faktiska sanningen för när lönen betalas ut.
export function utbetalningstextFörInstallning(installning) {
  return installning === '25' ? UTBETALNING_SCHEMA : UTBETALNING_ENSTAKA;
}

// Frånvaroorsaker för schemapass. Värdena (ASCII-slugar) speglar FRÅNVARO_ORSAKER i
// backend/routes/scheman.js och frontend/src/utils/konstanter.js – ändra alltid på alla ställen.
export const FRÅNVARO_ORSAKER = [
  { värde: 'sjuk', etikett: 'Sjuk' },
  { värde: 'nodsituation', etikett: 'Nödsituation' },
  { värde: 'annat', etikett: 'Annat' },
];

// Etikett för en lagrad frånvaroorsak (faller tillbaka på neutralt "Frånvaro").
export function frånvaroOrsakEtikett(värde) {
  return FRÅNVARO_ORSAKER.find((o) => o.värde === värde)?.etikett ?? 'Frånvaro';
}

// Statusfärg för frånvaroanmälda pass. Delas av passlistan.
export const FRÅNVARO_FÄRG = { bg: '#fef3c7', text: '#b45309', etikett: 'Frånvaro' };
