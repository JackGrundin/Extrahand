const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const {
  skapaAnvändare,
  hämtaAnvändareViaEmail,
  sparaVerifieringskod,
  markeraEmailVerifierad,
  sparaÅterställningsToken,
  hämtaAnvändareViaÅterställningsToken,
  uppdateraLösenord,
} = require('../db/användare');
const { skickaVerifieringsMail, skickaÅterställningsMail } = require('../utils/email');
const { valideraLösenord } = require('../utils/losenord');
const { giltigtFödelsedatum } = require('../utils/alder');
const { ärGiltigStad } = require('../utils/svenskaOrter');
const { JWT_HEMLIG_NYCKEL } = require('../utils/jwt');
const { inloggningsGräns, känsligGräns } = require('../middleware/rateLimit');

const router = express.Router();

// Återställningslänken är giltig i en timme. Kort nog att en glömd, oläst länk i
// inkorgen inte blir en permanent bakdörr in i kontot.
const ÅTERSTÄLLNING_GILTIG_TIMMAR = 1;

// Basadressen som länken i mejlet pekar på. Samma värd som API:t, eftersom sidan
// serveras av den här servern.
const APP_BAS_URL = process.env.APP_BAS_URL || 'https://api.fastgig.se';

function genereraKod() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

// Token i klartext går bara till mejlet; i databasen ligger SHA-256-hashen.
function hashaToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function skapaToken(användare) {
  return jwt.sign(
    { id: användare.id, email: användare.Email, typ: användare.Typ },
    JWT_HEMLIG_NYCKEL,
    { expiresIn: '7d' }
  );
}

// POST /api/auth/registrera
router.post('/registrera', känsligGräns, async (req, res) => {
  const { namn, email, lösenord, typ, beskrivning, bransch, stad, hemsida, telefonnummer, fodelsedatum, organisationsnummer, fakturaadress, postnummer, ort, fakturamail, referensperson } = req.body;

  if (!namn || !email || !lösenord || !typ) {
    return res.status(400).json({ fel: 'Alla fält krävs: namn, e-post, lösenord, typ' });
  }

  if (!['företag', 'privatperson'].includes(typ)) {
    return res.status(400).json({ fel: 'Typ måste vara "företag" eller "privatperson"' });
  }

  // Kanonisera e-posten en gång: trimma blanksteg och gör gemener. Backend är enda
  // sanningskällan så att olika klienter (app skickar otrimmat, webben trimmat) ändå
  // lagrar adressen likadant – annars kan uppslaget vid login landa på fel/ingen rad.
  const normEmail = String(email).trim().toLowerCase();

  try {
    const befintlig = await hämtaAnvändareViaEmail(normEmail);
    if (befintlig) {
      return res.status(409).json({ fel: 'E-postadressen används redan' });
    }

    // Privatpersoner måste ange ett giltigt födelsedatum (sista försvaret – klienterna
    // validerar också). Företag anger inget.
    if (typ === 'privatperson' && !giltigtFödelsedatum(fodelsedatum)) {
      return res.status(400).json({ fel: 'Ange ett giltigt födelsedatum' });
    }

    // Privatpersoner måste ange vilken stad de bor i, vald ur SVENSKA_ORTER (sista
    // försvaret – klienterna validerar också). Fri text tillåts aldrig: en stavning
    // utanför listan splittrar stadsmatchningen i backend. Företag berörs inte – de har
    // sin egen ort för fakturering.
    if (typ === 'privatperson' && !ärGiltigStad(stad)) {
      return res.status(400).json({ fel: 'Ange en giltig stad' });
    }

    const hashatLösenord = await bcrypt.hash(lösenord, 10);
    if (typ === 'företag') {
      const orgNrFormat = /^\d{6}-\d{4}$/;
      if (!organisationsnummer || !fakturaadress || !postnummer || !ort || !fakturamail || !referensperson) {
        return res.status(400).json({ fel: 'Alla obligatoriska fält för företag krävs' });
      }
      if (!orgNrFormat.test(organisationsnummer)) {
        return res.status(400).json({ fel: 'Organisationsnummer måste ha format XXXXXX-XXXX' });
      }
    }

    const användare = await skapaAnvändare({
      namn, email: normEmail, lösenord: hashatLösenord, typ,
      beskrivning: beskrivning || null,
      bransch: bransch || null,
      stad: stad || null,
      hemsida: hemsida || null,
      telefonnummer: telefonnummer || null,
      fodelsedatum: fodelsedatum || null,
      organisationsnummer: organisationsnummer || null,
      fakturaadress: fakturaadress || null,
      postnummer: postnummer || null,
      ort: ort || null,
      fakturamail: fakturamail || null,
      referensperson: referensperson || null,
    });

    const kod = genereraKod();
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    try {
      await sparaVerifieringskod(användare.id, kod, expiresAt);
    } catch (dbFel) {
      console.error('DB-fel vid lagring av verifieringskod:', dbFel);
      return res.status(500).json({ fel: 'Databasfel: Kör SQL-migrering för e-postverifiering.' });
    }

    try {
      await skickaVerifieringsMail(normEmail, kod);
    } catch (mailFel) {
      console.error('Mailfelet är icke-kritiskt, koden finns sparad:', mailFel.message);
    }

    res.status(201).json({ väntarVerifiering: true });
  } catch (fel) {
    console.error('Registreringsfel:', fel);
    res.status(500).json({ fel: 'Serverfel vid registrering' });
  }
});

// POST /api/auth/logga-in
router.post('/logga-in', inloggningsGräns, async (req, res) => {
  const { email, lösenord } = req.body;

  if (!email || !lösenord) {
    return res.status(400).json({ fel: 'E-post och lösenord krävs' });
  }

  try {
    const användare = await hämtaAnvändareViaEmail(email);
    if (!användare) {
      return res.status(401).json({ fel: 'Felaktig e-post eller lösenord' });
    }

    // Raderat konto. E-postadressen anonymiseras vid raderingen, så uppslaget ovan
    // hittar normalt ingenting – men kontrollen står kvar som sista försvar ifall
    // raderingen skulle avbrytas halvvägs. NULL = konto från före kolumnen fanns.
    if (användare.aktiv === false) {
      return res.status(401).json({ fel: 'Felaktig e-post eller lösenord' });
    }

    const lösenordStämmer = await bcrypt.compare(lösenord, användare.Lösenord);
    if (!lösenordStämmer) {
      return res.status(401).json({ fel: 'Felaktig e-post eller lösenord' });
    }

    // email_verifierad = false → blockera (null = gammal användare, tillåt)
    if (användare.email_verifierad === false) {
      return res.status(403).json({
        fel: 'Verifiera din e-postadress först. Kolla din inkorg.',
        kod: 'EMAIL_EJ_VERIFIERAD',
      });
    }

    const token = skapaToken(användare);
    res.json({ token, användare: { id: användare.id, namn: användare.Namn, email: användare.Email, typ: användare.Typ, avtalGodkant: användare.avtal_godkant ?? false, utbetalningInstallning: användare.utbetalning_installning ?? 'direkt' } });
  } catch (fel) {
    console.error('Inloggningsfel:', fel);
    res.status(500).json({ fel: 'Serverfel vid inloggning' });
  }
});

// POST /api/auth/verifiera-kod
router.post('/verifiera-kod', känsligGräns, async (req, res) => {
  const { email, kod } = req.body;
  if (!email || !kod) {
    return res.status(400).json({ fel: 'E-post och kod krävs' });
  }

  try {
    const användare = await hämtaAnvändareViaEmail(email);
    if (!användare) {
      return res.status(404).json({ fel: 'Användaren hittades inte' });
    }

    if (användare.email_verifierad) {
      return res.status(400).json({ fel: 'E-postadressen är redan verifierad' });
    }

    if (!användare.verifieringskod || användare.verifieringskod !== kod) {
      return res.status(400).json({ fel: 'Felaktig verifieringskod' });
    }

    if (användare.kod_expires_at && new Date(användare.kod_expires_at) < new Date()) {
      return res.status(400).json({ fel: 'Verifieringskoden har gått ut. Begär en ny.' });
    }

    await markeraEmailVerifierad(användare.id);

    const token = skapaToken(användare);
    res.json({ token, användare: { id: användare.id, namn: användare.Namn, email: användare.Email, typ: användare.Typ, avtalGodkant: användare.avtal_godkant ?? false, utbetalningInstallning: användare.utbetalning_installning ?? 'direkt' } });
  } catch (fel) {
    console.error('Verifieringsfel:', fel);
    res.status(500).json({ fel: 'Serverfel vid verifiering' });
  }
});

// POST /api/auth/skicka-verifieringsmail
router.post('/skicka-verifieringsmail', känsligGräns, async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ fel: 'E-post krävs' });

  try {
    const användare = await hämtaAnvändareViaEmail(email);
    if (!användare) {
      return res.status(404).json({ fel: 'Användaren hittades inte' });
    }
    if (användare.email_verifierad) {
      return res.status(400).json({ fel: 'E-postadressen är redan verifierad' });
    }

    const kod = genereraKod();
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    await sparaVerifieringskod(användare.id, kod, expiresAt);
    await skickaVerifieringsMail(email, kod);

    res.json({ ok: true });
  } catch (fel) {
    console.error('Resend-fel:', fel);
    res.status(500).json({ fel: 'Kunde inte skicka verifieringsmail' });
  }
});

// POST /api/auth/glomt-losenord — skickar en återställningslänk via mejl.
//
// Svarar ALLTID { ok: true }, även när adressen inte finns. Ett svar som skiljer
// på "finns" och "finns inte" gör endpointen till ett verktyg för att kartlägga
// vilka som har konto hos oss.
router.post('/glomt-losenord', känsligGräns, async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ fel: 'E-post krävs' });

  try {
    const användare = await hämtaAnvändareViaEmail(email.trim());

    // Raderade konton får ingen länk – kontot går inte att logga in på ändå.
    if (användare && användare.aktiv !== false) {
      const token = crypto.randomBytes(32).toString('hex');
      const expiresAt = new Date(
        Date.now() + ÅTERSTÄLLNING_GILTIG_TIMMAR * 60 * 60 * 1000
      ).toISOString();

      await sparaÅterställningsToken(användare.id, hashaToken(token), expiresAt);

      const länk = `${APP_BAS_URL}/aterstall-losenord?token=${token}`;
      await skickaÅterställningsMail(användare.Email, länk, ÅTERSTÄLLNING_GILTIG_TIMMAR);
    }

    res.json({ ok: true });
  } catch (fel) {
    console.error('Glömt lösenord-fel:', fel);
    // Även här utan att avslöja om adressen fanns: felet loggas, användaren får
    // samma svar som alltid. Går mejlet inte fram kan hen begära en ny länk.
    res.json({ ok: true });
  }
});

// POST /api/auth/aterstall-losenord — sätter nytt lösenord med token från mejlet.
// Anropas av webbsidan på /aterstall-losenord, inte av appen.
router.post('/aterstall-losenord', känsligGräns, async (req, res) => {
  const { token, lösenord } = req.body;
  if (!token) return res.status(400).json({ fel: 'Återställningslänken är ogiltig' });

  const lösenordsFel = valideraLösenord(lösenord);
  if (lösenordsFel) return res.status(400).json({ fel: lösenordsFel });

  try {
    const användare = await hämtaAnvändareViaÅterställningsToken(hashaToken(token));
    if (!användare || användare.aktiv === false) {
      return res.status(400).json({ fel: 'Länken är ogiltig eller redan använd. Begär en ny.' });
    }

    if (!användare.aterstallning_expires_at || new Date(användare.aterstallning_expires_at) < new Date()) {
      return res.status(400).json({ fel: 'Länken har gått ut. Begär en ny i appen.' });
    }

    const hashatLösenord = await bcrypt.hash(lösenord, 10);
    await uppdateraLösenord(användare.id, hashatLösenord);

    // Den som kommer åt sin inkorg äger adressen – då är den också verifierad.
    // Utan detta hamnar en användare som aldrig hann verifiera sig i en låst
    // position: rätt lösenord men blockerad inloggning.
    if (användare.email_verifierad === false) {
      await markeraEmailVerifierad(användare.id);
    }

    res.json({ ok: true });
  } catch (fel) {
    console.error('Återställningsfel:', fel);
    res.status(500).json({ fel: 'Serverfel vid återställning av lösenord' });
  }
});

module.exports = router;
