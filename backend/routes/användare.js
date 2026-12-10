const express = require('express');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');
const ws = require('ws');
const { kräverInloggning, kräverTyp } = require('../middleware/auth');
const { hämtaAnvändareViaEmail, hämtaAnvändareViaId, uppdateraProfil, uppdateraProfilBild, uppdateraStad, sparaPushToken, hämtaPushToken, hämtaAllaPrivatpersoner, godkännAvtal, återkallaAvtal, hämtaAllaFöretag, raderaKonto, hämtaRaderadeKonton } = require('../db/användare');
const { skapaDokument, hämtaDokumentFörAnvändare, hämtaDokument, räknaDokument, raderaDokument, hämtaLagringPathsFörAnvändare, raderaAllaDokumentFörAnvändare } = require('../db/dokument');
const { hämtaTotalTimmar, avvisaVäntandeAnsökningar } = require('../db/ansokningar');
const { ärPro } = require('../db/prenumeration');
const { beräknaÅlder } = require('../utils/alder');
const { skickaNotifikation } = require('../utils/pushNotifikation');
const { skickaAvtalÅterkalladMail } = require('../utils/email');
const { hämtaJobbFörFöretag } = require('../db/jobb');
const { sändRealtidsPing } = require('../realtid');
const { hämtaFrånCache, sparaTillCache, ogiltigförklaraCache } = require('../utils/cache');
const { ärGiltigStad } = require('../utils/svenskaOrter');

const router = express.Router();

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY,
  { realtime: { transport: ws } }
);

// GET /api/users/profil — kräver giltig JWT
router.get('/profil', kräverInloggning, async (req, res) => {
  try {
    // Profilen läses vid varje sidladdning på webben – cacha det sammansatta svaret
    // per användar-id i 60 s för att slippa tre Supabase-anrop per laddning.
    const cacheNyckel = `profil:${req.användare.id}`;
    const cachad = hämtaFrånCache(cacheNyckel);
    if (cachad) return res.json(cachad);

    const [användare, totalTimmar, dokument] = await Promise.all([
      hämtaAnvändareViaEmail(req.användare.email),
      hämtaTotalTimmar(req.användare.id),
      hämtaDokumentFörAnvändare(req.användare.id),
    ]);

    if (!användare) {
      return res.status(404).json({ fel: 'Användaren hittades inte' });
    }

    const svar = {
      id: användare.id,
      namn: användare.Namn,
      email: användare.Email,
      typ: användare.Typ,
      skapad: användare.Created_at,
      cv: användare.cv ?? null,
      erfarenheter: användare.erfarenheter ?? null,
      kompetenser: användare.kompetenser ?? null,
      intressen: användare.intressen ?? null,
      profilBild: användare.profil_bild ?? null,
      beskrivning: användare.beskrivning ?? null,
      bransch: användare.bransch ?? null,
      stad: användare.stad ?? null,
      hemsida: användare.hemsida ?? null,
      alder: beräknaÅlder(användare.fodelsedatum),
      utbetalningInstallning: användare.utbetalning_installning ?? 'direkt',
      dokument,
      totalTimmar,
      avtalGodkant: användare.avtal_godkant ?? false,
      prenumerationStatus: användare.prenumeration_status ?? 'gratis',
      prenumerationExpiresAt: användare.prenumeration_expires_at ?? null,
      pro: ärPro(användare),
    };

    sparaTillCache(cacheNyckel, svar, 60);
    res.json(svar);
  } catch (fel) {
    console.error('Profilfel:', fel);
    res.status(500).json({ fel: 'Serverfel vid hämtning av profil' });
  }
});

// GET /api/users/:id/profil — hämtar en annan användares publika profil
router.get('/:id/profil', kräverInloggning, async (req, res) => {
  try {
    const användare = await hämtaAnvändareViaId(req.params.id);

    if (!användare) {
      return res.status(404).json({ fel: 'Användaren hittades inte' });
    }

    const [totalTimmar, aktivaJobb, dokument] = await Promise.all([
      hämtaTotalTimmar(req.params.id),
      användare.Typ === 'företag' ? hämtaJobbFörFöretag(req.params.id, { endastAktiva: true }) : Promise.resolve([]),
      användare.Typ === 'privatperson' ? hämtaDokumentFörAnvändare(req.params.id) : Promise.resolve([]),
    ]);

    res.json({
      id: användare.id,
      namn: användare.Namn,
      typ: användare.Typ,
      cv: användare.cv ?? null,
      erfarenheter: användare.erfarenheter ?? null,
      kompetenser: användare.kompetenser ?? null,
      intressen: användare.intressen ?? null,
      profilBild: användare.profil_bild ?? null,
      beskrivning: användare.beskrivning ?? null,
      bransch: användare.bransch ?? null,
      stad: användare.stad ?? null,
      hemsida: användare.hemsida ?? null,
      alder: användare.Typ === 'privatperson' ? beräknaÅlder(användare.fodelsedatum) : null,
      dokument,
      totalTimmar,
      aktivaJobb,
    });
  } catch (fel) {
    console.error('Profilfel:', fel);
    res.status(500).json({ fel: 'Serverfel' });
  }
});

// PUT /api/users/profil — uppdaterar CV och profilinformation
router.put('/profil', kräverInloggning, async (req, res) => {
  const { cv, erfarenheter, kompetenser, intressen, beskrivning, bransch, stad, hemsida, utbetalning_installning } = req.body;

  // Utbetalningsinställningen kan sparas ensam (toggle i profilen) – validera den innan
  // den når databasen, check-constrainten är bara sista försvaret.
  if (utbetalning_installning !== undefined && !['direkt', '25'].includes(utbetalning_installning)) {
    return res.status(400).json({ fel: 'Ogiltig utbetalningsinställning' });
  }

  // Bygg en partiell uppdatering: skicka bara med de fält som faktiskt kom med i anropet,
  // så en ensam inställningstoggle inte nollar cv/erfarenheter m.m.
  const fält = {};
  if (cv !== undefined) fält.cv = cv?.trim() || null;
  if (erfarenheter !== undefined) fält.erfarenheter = erfarenheter?.trim() || null;
  if (kompetenser !== undefined) fält.kompetenser = kompetenser?.trim() || null;
  if (intressen !== undefined) fält.intressen = intressen?.trim() || null;
  if (beskrivning !== undefined) fält.beskrivning = beskrivning?.trim() || null;
  if (bransch !== undefined) fält.bransch = bransch?.trim() || null;
  if (stad !== undefined) {
    const trimmadStad = stad?.trim() || null;
    if (trimmadStad) {
      // Validera bara en NY stad. Ett gammalt fritextvärde som skickas tillbaka oförändrat
      // tolereras (konton från före listtvånget); en ändrad stad måste väljas ur SVENSKA_ORTER.
      // Tom stad rensar och behöver ingen validering.
      const nuvarande = await hämtaAnvändareViaId(req.användare.id);
      const lagradStad = (nuvarande?.stad ?? '').trim() || null;
      if (trimmadStad !== lagradStad && !ärGiltigStad(trimmadStad)) {
        return res.status(400).json({ fel: 'Ange en giltig stad' });
      }
    }
    fält.stad = trimmadStad;
  }
  if (hemsida !== undefined) fält.hemsida = hemsida?.trim() || null;
  if (utbetalning_installning !== undefined) fält.utbetalning_installning = utbetalning_installning;

  try {
    await uppdateraProfil(req.användare.id, fält);
    ogiltigförklaraCache(`profil:${req.användare.id}`);
    res.json({ ok: true });
  } catch (fel) {
    console.error('Profiluppdatering fel:', fel);
    res.status(500).json({ fel: 'Serverfel' });
  }
});

// PUT /api/users/stad — uppdaterar enbart användarens stad (från GPS eller manuell inmatning)
router.put('/stad', kräverInloggning, async (req, res) => {
  const { stad } = req.body;
  // Samma regel och samma lista som registreringen: tom/null rensar fältet, men en
  // icke-tom stad måste väljas ur SVENSKA_ORTER – fri text splittrar stadsmatchningen.
  const trimmad = stad?.trim() || null;
  if (trimmad && !ärGiltigStad(trimmad)) {
    return res.status(400).json({ fel: 'Ange en giltig stad' });
  }
  try {
    await uppdateraStad(req.användare.id, trimmad);
    ogiltigförklaraCache(`profil:${req.användare.id}`);
    res.json({ ok: true });
  } catch (fel) {
    console.error('Stadsuppdatering fel:', fel);
    res.status(500).json({ fel: 'Serverfel' });
  }
});

// POST /api/users/profil-bild — laddar upp profilbild till Supabase Storage
router.post('/profil-bild', kräverInloggning, async (req, res) => {
  const { bild } = req.body;
  if (!bild) return res.status(400).json({ fel: 'Bild saknas' });

  try {
    const base64 = bild.includes(',') ? bild.split(',')[1] : bild;
    const buffer = Buffer.from(base64, 'base64');

    // Explicit storlekstak. Den globala express.json-gränsen (5 MB) bromsar redan
    // råa jättebodys, men en tydlig kontroll ger ett begripligt fel och skyddar
    // mot att onödigt stora bilder tar plats i Storage.
    if (buffer.length > 3 * 1024 * 1024) {
      return res.status(400).json({ fel: 'Bilden är för stor (max 3 MB)' });
    }

    const filNamn = `${req.användare.id}.jpg`;

    const { error: uploadFel } = await supabase.storage
      .from('profilbilder')
      .upload(filNamn, buffer, { contentType: 'image/jpeg', upsert: true });

    if (uploadFel) throw uploadFel;

    const { data: { publicUrl } } = supabase.storage.from('profilbilder').getPublicUrl(filNamn);

    await uppdateraProfilBild(req.användare.id, publicUrl);
    ogiltigförklaraCache(`profil:${req.användare.id}`);
    res.json({ url: publicUrl });
  } catch (fel) {
    console.error('Profilbild fel:', fel);
    res.status(500).json({ fel: 'Serverfel vid uppladdning' });
  }
});

// Tillåtna filtyper för profildokument. Nyckeln är MIME-typen klienten skickar,
// värdet filändelsen i Storage. PDF + vanliga bildformat räcker för CV, körkort,
// truck-/certifikat­bilder och intyg.
const TILLÅTNA_DOKUMENTTYPER = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};
const MAX_DOKUMENT = 10;
const MAX_DOKUMENT_BYTE = 10 * 1024 * 1024;

// POST /api/users/dokument — privatperson laddar upp ett dokument (CV, intyg, körkort).
// Filen skickas som base64 (samma mönster som profilbilden) och proxas till Supabase
// Storage med service-nyckeln. Den dedikerade body-parsern i server.js släpper fram
// den större bodyn; den globala 5 MB-gränsen hade annars gett 413 innan routen nås.
router.post('/dokument', kräverInloggning, kräverTyp('privatperson'), async (req, res) => {
  const { namn, fil, mimeType } = req.body;

  const rensatNamn = typeof namn === 'string' ? namn.trim() : '';
  if (!rensatNamn) return res.status(400).json({ fel: 'Ange ett namn på dokumentet' });

  const ext = TILLÅTNA_DOKUMENTTYPER[mimeType];
  if (!ext) return res.status(400).json({ fel: 'Otillåten filtyp. Tillåtet: PDF, JPG, PNG' });

  if (!fil) return res.status(400).json({ fel: 'Fil saknas' });

  try {
    const base64 = fil.includes(',') ? fil.split(',')[1] : fil;
    const buffer = Buffer.from(base64, 'base64');

    if (buffer.length > MAX_DOKUMENT_BYTE) {
      return res.status(400).json({ fel: 'Filen är för stor (max 10 MB)' });
    }

    // Taket kontrolleras mot databasen, inte mot klienten. Det finns en teoretisk
    // kapplöpning vid två samtidiga uppladdningar, men en elfte fil är ofarlig och
    // nästa uppladdning stoppas ändå.
    const antal = await räknaDokument(req.användare.id);
    if (antal >= MAX_DOKUMENT) {
      return res.status(400).json({ fel: `Du kan ha max ${MAX_DOKUMENT} dokument` });
    }

    // Slumpat UUID i sökvägen så att den publika URL:en inte går att gissa.
    const lagring_path = `${req.användare.id}/${crypto.randomUUID()}.${ext}`;

    const { error: uploadFel } = await supabase.storage
      .from('dokument')
      .upload(lagring_path, buffer, { contentType: mimeType, upsert: false });

    if (uploadFel) throw uploadFel;

    const { data: { publicUrl } } = supabase.storage.from('dokument').getPublicUrl(lagring_path);

    const dokument = await skapaDokument({
      anvandare_id: req.användare.id,
      namn: rensatNamn,
      lagring_path,
      url: publicUrl,
      mime_type: mimeType,
      storlek: buffer.length,
    });

    ogiltigförklaraCache(`profil:${req.användare.id}`);
    res.status(201).json(dokument);
  } catch (fel) {
    console.error('Dokumentuppladdning fel:', fel);
    res.status(500).json({ fel: 'Serverfel vid uppladdning' });
  }
});

// DELETE /api/users/dokument/:id — tar bort ett eget dokument ur Storage och databasen.
router.delete('/dokument/:id', kräverInloggning, async (req, res) => {
  try {
    const dokument = await hämtaDokument(req.params.id);
    if (!dokument) return res.status(404).json({ fel: 'Dokumentet hittades inte' });
    // Ägarkontroll: 403 (inte 404) – användaren förblir inloggad, resursen är bara
    // inte hens. id:n är bigint respektive från token, jämför löst.
    if (dokument.anvandare_id != req.användare.id) {
      return res.status(403).json({ fel: 'Åtkomst nekad' });
    }

    // Filen först, sedan raden. Misslyckas Storage loggas det men raderingen av raden
    // får gå igenom – en kvarglömd fil är bättre än en rad som pekar på ingenting.
    const { error: bildFel } = await supabase.storage.from('dokument').remove([dokument.lagring_path]);
    if (bildFel) console.error('Kunde inte ta bort dokumentfil ur Storage:', bildFel);

    await raderaDokument(dokument.id);
    ogiltigförklaraCache(`profil:${req.användare.id}`);
    res.json({ ok: true });
  } catch (fel) {
    console.error('Dokumentradering fel:', fel);
    res.status(500).json({ fel: 'Serverfel vid radering' });
  }
});

// POST /api/users/testa-notifikation — skickar en testnotifikation till inloggad användare
router.post('/testa-notifikation', kräverInloggning, async (req, res) => {
  try {
    const pushToken = await hämtaPushToken(req.användare.id);
    if (!pushToken) {
      return res.status(400).json({ fel: 'Ingen push-token sparad. Logga in i appen på en riktig enhet först.' });
    }
    await skickaNotifikation(pushToken, 'Testnotifikation', 'Push-notifikationer fungerar!');
    res.json({ ok: true });
  } catch (fel) {
    console.error('Testnotifikation fel:', fel);
    res.status(500).json({ fel: 'Serverfel' });
  }
});

// PUT /api/users/push-token — sparar Expo-pushtoken för inloggad användare
router.put('/push-token', kräverInloggning, async (req, res) => {
  const { token } = req.body;
  if (!token) return res.status(400).json({ fel: 'Token krävs' });
  try {
    await sparaPushToken(req.användare.id, token);
    res.json({ ok: true });
  } catch (fel) {
    console.error('Push-token fel:', fel);
    res.status(500).json({ fel: 'Serverfel' });
  }
});

// DELETE /api/users/konto — användaren raderar sitt eget konto (krav från App Store).
//
// Kontot markeras som inaktivt och all personuppgift nollas på användarraden, men
// RADEN RADERAS ALDRIG. Tidrapporter, fakturaunderlag, betyg och chattmeddelanden
// pekar på användarens id, och en borttagen rad hade slitit sönder både bokföringen
// och motpartens historik. Utfört arbete ska fortfarande gå att betala ut och
// fakturera efter att personen lämnat plattformen.
//
// Väntande ansökningar avvisas först, så att företag inte blir sittande med
// ansökningar från ett konto som inte längre finns. Godkända ansökningar rörs inte.
router.delete('/konto', kräverInloggning, async (req, res) => {
  try {
    const användare = await hämtaAnvändareViaEmail(req.användare.email);
    if (!användare) return res.status(404).json({ fel: 'Användaren hittades inte' });
    if (användare.aktiv === false) return res.json({ ok: true });

    if (användare.Typ === 'privatperson') {
      await avvisaVäntandeAnsökningar(användare.id);
    }

    // Profilbilden ligger utanför databasen och måste tas bort separat – annars
    // blir en publik URL med användarens ansikte kvar. Icke-kritiskt: raderingen
    // ska gå igenom även om Storage strular. Storage-klienten RETURNERAR sina fel
    // i stället för att kasta, så felet måste läsas ur svaret.
    try {
      const { error: bildFel } = await supabase.storage
        .from('profilbilder')
        .remove([`${användare.id}.jpg`]);
      if (bildFel) throw bildFel;
    } catch (bildFel) {
      console.error('Kunde inte ta bort profilbild vid kontoradering:', bildFel);
    }

    // Profildokument är också personuppgifter och måste bort ur både Storage och
    // databasen. Användarraden raderas aldrig, så FK-cascade fäller inte raderna.
    // Icke-kritiskt: raderingen av kontot ska gå igenom även om något av detta strular.
    try {
      const paths = await hämtaLagringPathsFörAnvändare(användare.id);
      if (paths.length) {
        const { error: dokFel } = await supabase.storage.from('dokument').remove(paths);
        if (dokFel) throw dokFel;
      }
      await raderaAllaDokumentFörAnvändare(användare.id);
    } catch (dokFel) {
      console.error('Kunde inte ta bort dokument vid kontoradering:', dokFel);
    }

    await raderaKonto(användare.id);
    ogiltigförklaraCache(`profil:${req.användare.id}`);
    res.json({ ok: true });
  } catch (fel) {
    console.error('Kontoradering fel:', fel);
    res.status(500).json({ fel: 'Serverfel vid radering av konto' });
  }
});

const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'info@fastgig.se';

// GET /api/users/admin/privatpersoner — admin: lista alla privatpersoner
router.get('/admin/privatpersoner', kräverInloggning, async (req, res) => {
  if (req.användare.email !== ADMIN_EMAIL) return res.status(403).json({ fel: 'Åtkomst nekad' });
  try {
    const privatpersoner = await hämtaAllaPrivatpersoner();
    res.json(privatpersoner);
  } catch (fel) {
    console.error('Admin privatpersoner fel:', fel);
    res.status(500).json({ fel: 'Serverfel' });
  }
});

// GET /api/users/admin/foretag — admin: lista alla företagskonton
router.get('/admin/foretag', kräverInloggning, async (req, res) => {
  if (req.användare.email !== ADMIN_EMAIL) return res.status(403).json({ fel: 'Åtkomst nekad' });
  try {
    const företag = await hämtaAllaFöretag();
    res.json(företag);
  } catch (fel) {
    console.error('Admin företag fel:', fel);
    res.status(500).json({ fel: 'Serverfel' });
  }
});

// PATCH /api/users/admin/:id/avtal — admin: godkänn avtal för en privatperson
router.patch('/admin/:id/avtal', kräverInloggning, async (req, res) => {
  if (req.användare.email !== ADMIN_EMAIL) return res.status(403).json({ fel: 'Åtkomst nekad' });
  try {
    await godkännAvtal(req.params.id);
    // Signalera privatpersonen i realtid så att ansökningsspärren släpper direkt,
    // utan att appen behöver startas om. Ingen await – ett broadcast-fel loggas
    // internt och ska aldrig fälla själva godkännandet.
    sändRealtidsPing(req.params.id, 'avtal');
    res.json({ ok: true });
  } catch (fel) {
    console.error('Avtalsgodkännande fel:', fel);
    res.status(500).json({ fel: 'Serverfel' });
  }
});

// PATCH /api/users/admin/:id/avtal-aterkalla — admin: återkalla ett godkänt avtal.
// Sätter avtal_godkant = false så att personen inte längre kan söka jobb (spärren i
// POST /api/ansokningar är sista försvaret), signalerar appen i realtid och mejlar
// personen om återkallandet och varför.
router.patch('/admin/:id/avtal-aterkalla', kräverInloggning, async (req, res) => {
  if (req.användare.email !== ADMIN_EMAIL) return res.status(403).json({ fel: 'Åtkomst nekad' });
  const orsak = typeof req.body?.orsak === 'string' ? req.body.orsak.trim() : '';
  if (!orsak) return res.status(400).json({ fel: 'En orsak till återkallandet krävs' });

  try {
    const person = await återkallaAvtal(req.params.id);
    if (!person) return res.status(404).json({ fel: 'Användaren hittades inte' });

    // Signalera privatpersonen i realtid så att ansökningsspärren slår till direkt, utan
    // omstart – samma 'avtal'-kanal som godkännandet använder (appen hämtar om profilen).
    sändRealtidsPing(req.params.id, 'avtal');

    // Informera personen. Ett mejlfel får ALDRIG fälla åtgärden: spärren är redan satt,
    // felet loggas och personen kan kontaktas manuellt.
    try {
      if (person.Email) await skickaAvtalÅterkalladMail(person.Email, person.Namn, orsak);
    } catch (mailFel) {
      console.error('Kunde inte skicka avtal-återkallat-mejl:', mailFel.message);
    }

    res.json({ ok: true });
  } catch (fel) {
    console.error('Avtalåterkallande fel:', fel);
    res.status(500).json({ fel: 'Serverfel' });
  }
});

// GET /api/users/admin/raderade — admin: lista alla raderade konton (aktiv = false)
router.get('/admin/raderade', kräverInloggning, async (req, res) => {
  if (req.användare.email !== ADMIN_EMAIL) return res.status(403).json({ fel: 'Åtkomst nekad' });
  try {
    const konton = await hämtaRaderadeKonton();
    res.json(konton);
  } catch (fel) {
    console.error('Admin raderade konton fel:', fel);
    res.status(500).json({ fel: 'Serverfel' });
  }
});

// PATCH /api/users/admin/:id/avtal-aterkalla-raderad — admin: ta tillbaka ett godkänt
// avtal på ett REDAN RADERAT konto. Till skillnad från /avtal-aterkalla krävs ingen
// orsak och inget mejl skickas: kontot är redan inaktivt och kan inte söka jobb, och
// mejlet hade bara gått till platshållaradressen raderad+<id>@fastgig.se.
router.patch('/admin/:id/avtal-aterkalla-raderad', kräverInloggning, async (req, res) => {
  if (req.användare.email !== ADMIN_EMAIL) return res.status(403).json({ fel: 'Åtkomst nekad' });
  try {
    const person = await återkallaAvtal(req.params.id);
    if (!person) return res.status(404).json({ fel: 'Användaren hittades inte' });
    // Ofarligt broadcast, ingen await – som övriga avtalsroutes.
    sändRealtidsPing(req.params.id, 'avtal');
    res.json({ ok: true });
  } catch (fel) {
    console.error('Avtalåterkallande (raderad) fel:', fel);
    res.status(500).json({ fel: 'Serverfel' });
  }
});

module.exports = router;
