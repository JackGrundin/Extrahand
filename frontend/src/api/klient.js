import AsyncStorage from '@react-native-async-storage/async-storage';

// Adressen till backend. Läses ur EXPO_PUBLIC_API_URL så att den går att peka om utan att
// röra någon spårad fil – lägg din överstyrning i frontend/.env.local (gitignorerad).
// Produktionsvärdet står i frontend/.env, som är versionerad.
//
// EXPO_PUBLIC-variabler INLINEAS av Metro vid byggtid, inte vid körning. Därför måste
// process.env.EXPO_PUBLIC_API_URL stå ordagrant här: destrukturering eller dynamisk
// uppslagning ersätts inte, och värdet blir undefined i den byggda appen.
//
// Fallbacken är produktionsadressen och inte ett kastat fel: en release-build som saknar
// .env ska fungera, inte krascha. Ett felstavat variabelnamn ger då produktion, vilket är
// rätt håll att fela åt.
const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'https://api.fastgig.se/api';

// Meddelandet som visas när telefonen inte når servern. Samlat på ett ställe så att
// alla skärmar säger samma sak – de flesta visar bara fel.message i en Alert.
export const INGEN_ANSLUTNING_TEXT =
  'Ingen internetanslutning – kontrollera din anslutning och försök igen';

// Felkod som skärmar kan känna igen om de vill särbehandla nätverksfel (t.ex. visa
// en "Försök igen"-knapp i stället för ett rött felmeddelande).
export const INGEN_ANSLUTNING = 'INGEN_ANSLUTNING';

// Efter så här lång tid utan svar ger vi upp. Utan gräns hänger fetch kvar i minuter
// på ett dåligt mobilnät, och användaren ser bara en snurra som aldrig tar slut.
const TIMEOUT_MS = 20000;

// Prenumeranter som vill veta när anslutningen tappas eller kommer tillbaka.
// AnslutningsContext hakar på här och visar bannern; klienten känner inte till
// React och kan användas likadant utanför komponentträdet.
const anslutningsLyssnare = new Set();
let harAnslutning = true;

function rapporteraAnslutning(uppkopplad) {
  if (uppkopplad === harAnslutning) return;
  harAnslutning = uppkopplad;
  for (const lyssnare of anslutningsLyssnare) lyssnare(uppkopplad);
}

export function lyssnaPåAnslutning(lyssnare) {
  anslutningsLyssnare.add(lyssnare);
  return () => anslutningsLyssnare.delete(lyssnare);
}

export function harInternetanslutning() {
  return harAnslutning;
}

// Returnerar en garanterat användarvänlig svensk text för ett fångat fel. Skärmar visar den
// i stället för fel.message direkt, så att inget rått JS/native-undantag (ofta engelskt, t.ex.
// "Cannot open URL" eller en Supabase-sträng) någonsin når användaren.
//
// Nätverksfel (kod INGEN_ANSLUTNING) och fel från ett HTTP-svar (status satt – backendens
// fel-fält är alltid ren svenska, inklusive valideringstexter som "Timlönen måste vara större
// än noll") släpps igenom oförändrade. Allt annat är ett oväntat undantag och genericeras.
export function felText(fel) {
  if (fel && (fel.kod === INGEN_ANSLUTNING || fel.status != null) && typeof fel.message === 'string') {
    return fel.message;
  }
  return 'Något gick fel. Försök igen.';
}

// Prenumeranter som vill veta när en autentiserad request avvisats (401 med token) –
// alltså när sessionen är död: token saknas, är ogiltig eller har gått ut. AuthContext
// hakar på här och loggar ut, så användaren skickas till inloggning i stället för att
// fastna på en trasig skärm. Klienten känner inte till React och kan användas likadant
// utanför komponentträdet (samma mönster som anslutningsLyssnare ovan).
const authFelLyssnare = new Set();

export function lyssnaPåAuthFel(lyssnare) {
  authFelLyssnare.add(lyssnare);
  return () => authFelLyssnare.delete(lyssnare);
}

function nätverksfel(meddelande) {
  const err = new Error(meddelande);
  err.kod = INGEN_ANSLUTNING;
  return err;
}

async function anrop(metod, sökväg, kropp) {
  const token = await AsyncStorage.getItem('token');

  // AbortController i stället för Promise.race: annars fortsätter det övergivna
  // anropet i bakgrunden och håller kvar sockeln.
  const kontroller = new AbortController();
  const timeout = setTimeout(() => kontroller.abort(), TIMEOUT_MS);

  let svar;
  try {
    svar = await fetch(`${API_URL}${sökväg}`, {
      method: metod,
      signal: kontroller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(kropp ? { body: JSON.stringify(kropp) } : {}),
    });
  } catch (fel) {
    // fetch kastar bara vid nätverksfel eller avbrott – aldrig på HTTP-statuskoder.
    // Bägge fallen betyder samma sak för användaren: appen når inte servern.
    rapporteraAnslutning(false);
    throw nätverksfel(
      fel.name === 'AbortError'
        ? 'Servern svarar inte just nu – kontrollera din anslutning och försök igen'
        : INGEN_ANSLUTNING_TEXT
    );
  } finally {
    clearTimeout(timeout);
  }

  // Vi fick ett svar, alltså finns det en anslutning – även om svaret är ett fel.
  rapporteraAnslutning(true);

  // Läs som text först så vi inte kraschar på icke-JSON-svar (t.ex. 404/502 HTML)
  let rå;
  try {
    rå = await svar.text();
  } catch {
    // Kopplingen bröts mitt i svaret.
    rapporteraAnslutning(false);
    throw nätverksfel(INGEN_ANSLUTNING_TEXT);
  }

  let data = null;
  if (rå) {
    try {
      data = JSON.parse(rå);
    } catch {
      const err = new Error('Servern svarade på ett oväntat sätt. Försök igen om en stund.');
      err.status = svar.status;
      throw err;
    }
  }

  if (!svar.ok) {
    const err = new Error((data && data.fel) || 'Något gick fel. Försök igen om en stund.');
    err.status = svar.status;
    if (data && data.kod) err.kod = data.kod;

    // 401 på ett SKYDDAT anrop = sessionen är död (token saknas, är ogiltig eller har gått
    // ut). Signalera lyssnarna så AuthContext kan logga ut. Vi villkorar på SÖKVÄGEN, inte
    // på att token finns: den reella buggen var just att token SAKNADES i lagringen, och då
    // skickas inget Authorization-huvud – en guard på token hade missat exakt det fallet.
    // /auth/* utesluts i stället: ett felaktigt lösenord ger också 401 men sker under
    // inloggningen, där ingen session finns att logga ut från och skärmen visar sitt eget
    // fel. 403 rör vi aldrig – det är ett behörighetsnekande där användaren ska förbli
    // inloggad.
    if (svar.status === 401 && !sökväg.startsWith('/auth/')) {
      for (const lyssnare of authFelLyssnare) lyssnare();
    }
    throw err;
  }

  return data;
}

export const api = {
  // Auth
  registrera: (kropp) => anrop('POST', '/auth/registrera', kropp),
  loggaIn: (kropp) => anrop('POST', '/auth/logga-in', kropp),
  skickaVerifieringsmail: (email) => anrop('POST', '/auth/skicka-verifieringsmail', { email }),
  verifieraKod: (email, kod) => anrop('POST', '/auth/verifiera-kod', { email, kod }),
  // Svarar alltid ok, även för okända adresser – servern avslöjar inte vilka som har
  // konto. Själva lösenordet byts sedan på webbsidan som länken i mejlet öppnar.
  glömtLösenord: (email) => anrop('POST', '/auth/glomt-losenord', { email }),

  // Lättaste möjliga anrop – används av AnslutningsContext för att märka när servern
  // kommer tillbaka efter ett avbrott.
  hälsokontroll: () => anrop('GET', '/health'),

  // Användare
  hämtaProfil: () => anrop('GET', '/users/profil'),
  hämtaAnvändareProfil: (id) => anrop('GET', `/users/${id}/profil`),
  // Markerar kontot som inaktivt och raderar all personuppgift (krav från App Store).
  taBortKonto: () => anrop('DELETE', '/users/konto'),

  // Jobb
  hämtaJobb: () => anrop('GET', '/jobb'),
  hämtaJobbId: (id) => anrop('GET', `/jobb/${id}`),
  publicera: (kropp) => anrop('POST', '/jobb', kropp),
  minaJobb: () => anrop('GET', '/jobb/mina'),
  minaTidigareJobb: () => anrop('GET', '/jobb/mina/tidigare'),
  markeraAnsökningarSedda: (jobbId) => anrop('POST', `/jobb/${jobbId}/markera-ansokningar-sedda`, {}),
  uppdateraJobb: (id, kropp) => anrop('PUT', `/jobb/${id}`, kropp),
  taBortJobb: (id) => anrop('DELETE', `/jobb/${id}`),

  // Ansökningar
  sökaJobb: (jobbId, kropp) => anrop('POST', `/ansokningar/${jobbId}`, kropp),
  minaAnsökningar: () => anrop('GET', '/ansokningar/mina'),
  ångraAnsökan: (id) => anrop('DELETE', `/ansokningar/${id}`),
  // Bekräftar behörighetskrav som företaget lagt till efter att ansökan skickades.
  intygaKrav: (id, kropp) => anrop('POST', `/ansokningar/${id}/intyga`, kropp),
  ansökningarFörJobb: (jobbId) => anrop('GET', `/ansokningar/jobb/${jobbId}`),
  företagsKonversationer: () => anrop('GET', '/ansokningar/foretag'),
  hämtaAnsökanDetaljer: (id) => anrop('GET', `/ansokningar/${id}/detaljer`),
  hämtaKonversationer: () => anrop('GET', '/ansokningar/konversationer'),
  hämtaKonversation: (medAnvandareId) => anrop('GET', `/ansokningar/konversation/${medAnvandareId}`),

  // Meddelanden
  hämtaMeddelanden: (ansokningId) => anrop('GET', `/meddelanden/${ansokningId}`),
  skicka: (ansokningId, kropp) => anrop('POST', `/meddelanden/${ansokningId}`, kropp),

  // Profil
  uppdateraProfil: (kropp) => anrop('PUT', '/users/profil', kropp),
  uppdateraStad: (stad) => anrop('PUT', '/users/stad', { stad }),
  laddaUppProfilBild: (bild) => anrop('POST', '/users/profil-bild', { bild }),
  // Profildokument (CV, intyg, körkort). kropp: { namn, fil (base64), mimeType }
  laddaUppDokument: (kropp) => anrop('POST', '/users/dokument', kropp),
  raderaDokument: (id) => anrop('DELETE', `/users/dokument/${id}`),
  // Privatperson vars avtal återkallats ber om en ny granskning (mejl till admin).
  ansökOmNyttAvtal: () => anrop('POST', '/avtal/ansok-om-nytt', {}),
  uppdateraStatus: (ansokningId, status) => anrop('PATCH', `/ansokningar/${ansokningId}/status`, { status }),
  växlaFavoritAnsökan: (ansokningId, favorit) => anrop('PATCH', `/ansokningar/${ansokningId}/favorit`, { favorit }),

  // Push-notifikationer
  sparaPushToken: (token) => anrop('PUT', '/users/push-token', { token }),
  testaNotifikation: () => anrop('POST', '/users/testa-notifikation'),

  // Tidrapporter
  skapaRapport: (kropp) => anrop('POST', '/tidrapporter', kropp),
  hämtaTidrapport: (ansokningId) => anrop('GET', `/tidrapporter/ansokan/${ansokningId}`),
  // Alla tidrapporter för ett schemas pass – schemachatten öppnas mot annons-ansökan men
  // tidrapporterna hänger på pass-jobbens ansökningar.
  hämtaSchemaTidrapporter: (schemaId) => anrop('GET', `/tidrapporter/schema/${schemaId}`),
  uppdateraTidrapportStatus: (id, status) => anrop('PATCH', `/tidrapporter/${id}/status`, { status }),
  bestridTidrapport: (id, orsak) => anrop('PATCH', `/tidrapporter/${id}/status`, { status: 'bestridd', orsak }),
  allaRapporter: (fromDate, toDate) => anrop('GET', `/tidrapporter/alla${fromDate || toDate ? `?${fromDate ? 'fromDate=' + fromDate : ''}${fromDate && toDate ? '&' : ''}${toDate ? 'toDate=' + toDate : ''}` : ''}`),
  tidrapporterFörFöretag: () => anrop('GET', '/tidrapporter/foretag'),
  markeraTidrapportBetald: (id) => anrop('PATCH', `/tidrapporter/${id}/betald`, {}),
  hämtaAllaPrivatpersoner: () => anrop('GET', '/users/admin/privatpersoner'),
  hämtaAllaFöretag: () => anrop('GET', '/users/admin/foretag'),
  godkännAvtal: (id) => anrop('PATCH', `/users/admin/${id}/avtal`),
  återkallaAvtal: (id, orsak) => anrop('PATCH', `/users/admin/${id}/avtal-aterkalla`, { orsak }),
  hämtaRaderadeKonton: () => anrop('GET', '/users/admin/raderade'),
  återkallaAvtalRaderad: (id) => anrop('PATCH', `/users/admin/${id}/avtal-aterkalla-raderad`),
  // Admin-dashboard: alla siffror i ett anrop. Tomt from = totalt (ingen undre datumgräns).
  adminStatistik: (from) => anrop('GET', `/admin/statistik${from ? `?from=${from}` : ''}`),
  // Berikad privatpersonslista (varningar, genomförda pass, betygssnitt). Skild från
  // hämtaAllaPrivatpersoner som matar Avtal-fliken.
  adminPrivatpersonerStatistik: () => anrop('GET', '/admin/privatpersoner'),
  // Antal aktiva privatpersoner per stad (fallande). Returnerar { totalt, städer: [{ stad, antal }] }.
  adminPrivatpersonerPerStad: () => anrop('GET', '/admin/privatpersoner-per-stad'),
  // Eskalerade, ohanterade bestridanden + admins två åtgärder. fusk=true utfärdar en varning.
  adminBestridanden: () => anrop('GET', '/admin/bestridanden'),
  adminGodkännBestridande: (id, fusk = false) => anrop('POST', `/admin/bestridanden/${id}/godkann`, { fusk }),
  adminKorrigeraBestridande: (id, timmar, fusk = false) => anrop('POST', `/admin/bestridanden/${id}/korrigera`, { timmar, fusk }),

  // Fakturering
  hämtaFaktureringsunderlag: () => anrop('GET', '/fakturering'),
  markeraFakturerad: (id) => anrop('PATCH', `/fakturering/${id}/fakturerad`, {}),

  // Prenumeration (Stripe). Checkout och kundportalen öppnas i webbläsaren.
  prenumerationStatus: () => anrop('GET', '/prenumeration/status'),
  skapaCheckout: () => anrop('POST', '/prenumeration/checkout', {}),
  öppnaPortal: () => anrop('POST', '/prenumeration/portal', {}),

  // Betyg
  sättaBetyg: (ansokningId, kropp) => anrop('POST', `/betyg/${ansokningId}`, kropp),
  hämtaBetyg: (anvandareId) => anrop('GET', `/betyg/anvandare/${anvandareId}`),
  // Avslutade uppdrag som ännu inte betygsatts – underlaget för betygspopupen.
  väntandeBetyg: () => anrop('GET', '/betyg/vantande'),

  // Inkorg (åtgärdslista – härledd, ingen egen tabell)
  hämtaInkorg: () => anrop('GET', '/inkorg'),
  // Markerar "Du är godkänd"-kortet som läst så det försvinner ur inkorgen.
  markeraGodkändSedd: (ansokanId) => anrop('POST', `/ansokningar/${ansokanId}/markera-godkand-sedd`, {}),

  // Scheman (längre uppdrag: sommarjobb, säsongsarbete). Ett schema söks som helhet via
  // sitt annons-jobb, så ansökan går genom sökaJobb ovan med schemats annons_jobb_id.
  skapaSchema: (kropp) => anrop('POST', '/scheman', kropp),
  hämtaScheman: () => anrop('GET', '/scheman'),
  hämtaSchema: (id) => anrop('GET', `/scheman/${id}`),
  // Adressförslag via backend-proxyn (Nominatim). Tom lista vid fel eller nedtid.
  sökAdress: (q, stad) =>
    anrop('GET', `/adress/sok?q=${encodeURIComponent(q)}&stad=${encodeURIComponent(stad ?? '')}`),

  minaScheman: () => anrop('GET', '/scheman/mina'),
  markeraSchemaAnsökningarSedda: (schemaId) => anrop('POST', `/scheman/${schemaId}/markera-ansokningar-sedda`, {}),
  minaSchemaPass: () => anrop('GET', '/scheman/mina-pass'),
  uppdateraSchema: (id, kropp) => anrop('PUT', `/scheman/${id}`, kropp),
  läggTillSchemaPass: (id, pass) => anrop('POST', `/scheman/${id}/pass`, { pass }),
  taBortSchemaPass: (id, passId) => anrop('DELETE', `/scheman/${id}/pass/${passId}`),
  ställInSchemaPass: (id, passId, orsak) => anrop('POST', `/scheman/${id}/pass/${passId}/stall-in`, { orsak }),
  återställSchemaPass: (id, passId) => anrop('POST', `/scheman/${id}/pass/${passId}/aterstall`, {}),
  // Frånvaro: den tilldelade personen anmäler/ångrar, företaget godkänner/nekar återställningen
  // och kopplar en publicerad ersättarannons till passet.
  anmälFrånvaro: (id, passId, kropp) => anrop('POST', `/scheman/${id}/pass/${passId}/franvaro`, kropp),
  ångraFrånvaro: (id, passId) => anrop('POST', `/scheman/${id}/pass/${passId}/franvaro/angra`, {}),
  godkännÅterställning: (id, passId) => anrop('POST', `/scheman/${id}/pass/${passId}/franvaro/godkann-aterstallning`, {}),
  nekaÅterställning: (id, passId) => anrop('POST', `/scheman/${id}/pass/${passId}/franvaro/neka-aterstallning`, {}),
  kopplaErsättare: (id, passId, jobbId) => anrop('PATCH', `/scheman/${id}/pass/${passId}/koppla-ersattare`, { jobb_id: jobbId }),
  ersättPersonISchema: (id, nyAnvandareId) => anrop('PATCH', `/scheman/${id}/ersatt`, { ny_anvandare_id: nyAnvandareId }),
  hoppaAvSchema: (id) => anrop('POST', `/scheman/${id}/hoppa-av`, {}),
  avbrytSchema: (id) => anrop('POST', `/scheman/${id}/avbryt`, {}),
  taBortSchema: (id) => anrop('DELETE', `/scheman/${id}`),
  schemaKalender: (från, till) => anrop('GET', `/scheman/kalender?from=${från}&till=${till}`),
  // Företagets egna tidigare passkategorier – förslag för fri text i pass-modalen.
  schemaKategorier: () => anrop('GET', '/scheman/kategorier'),
  hämtaSchemaAvdrag: (id) => anrop('GET', `/scheman/${id}/avdrag`),
  skapaSchemaAvdrag: (id, kropp) => anrop('POST', `/scheman/${id}/avdrag`, kropp),
  taBortSchemaAvdrag: (id, avdragId) => anrop('DELETE', `/scheman/${id}/avdrag/${avdragId}`),
  schemaInbjudningar: (id) => anrop('GET', `/scheman/${id}/inbjudningar`),
  // Inbjudan till ett jobb/schema. Utan email: generera delbar länk (svar { url }), annonsen
  // blir privat. Med email: skicka inbjudan direkt via mejl + ev. push (svar { ok, hadeKonto,
  // url }). Samma endpoint driver båda flikarna i "Bjud in"-modalen.
  genereraJobbInbjudan: (jobbId, email) => anrop('POST', `/inbjudan/jobb/${jobbId}`, email ? { email } : {}),
  genereraSchemaInbjudan: (schemaId, email) => anrop('POST', `/inbjudan/schema/${schemaId}`, email ? { email } : {}),
  // Förfrågningar-fliken: inkomna inbjudningar + acceptera via inbjudans id.
  hämtaMinaInbjudningar: () => anrop('GET', '/inbjudan/mina'),
  accepteraInbjudanViaId: (id) => anrop('POST', `/inbjudan/mina/${id}/acceptera`, {}),

  // Korrigerar en automatiskt skapad tidrapport som ännu väntar på svar (övertid/rast).
  // Efter ett bestridande skickas i stället en ny rapport via skapaRapport.
  korrigeraTidrapport: (id, kropp) => anrop('PATCH', `/tidrapporter/${id}/korrigera`, kropp),

  // Jobbförfrågningar (erbjud pass via chatten)
  skapaJobbforfragan: (kropp) => anrop('POST', '/jobbforfragan', kropp),
  hämtaJobbforfragningar: (medAnvandareId) => anrop('GET', `/jobbforfragan/konversation/${medAnvandareId}`),
  väntandeJobbforfragningar: () => anrop('GET', '/jobbforfragan/mina-vantande'),
  accepteraJobbforfragan: (id) => anrop('PATCH', `/jobbforfragan/${id}/acceptera`, {}),
  avbojJobbforfragan: (id) => anrop('PATCH', `/jobbforfragan/${id}/avboj`, {}),
};
