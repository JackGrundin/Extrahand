const express = require('express');
const { kräverInloggning, kräverTyp } = require('../middleware/auth');
const { skapaAnsökan, uppdateraIntygande, hämtaAnsökningarFörSökande, hämtaAnsökningarFörJobb, finnsDubblettAnsökan, uppdateraStatus, markeraGodkändSedd, sättFavorit, hämtaAnsökanViaId, återställAllaFörJobb, hämtaAllaKonversationerFörFöretag, ångraAnsökan, hämtaAnsökanMedJobbInfo, hämtaKonversationMellan, hämtaGrupperadeKonversationer, hämtaGodkändaFörJobb } = require('../db/ansokningar');
const { hämtaPushToken, hämtaAnvändareViaId, hämtaAvtalGodkant } = require('../db/användare');
const { hämtaJobbViaId, sättJobbPåslag } = require('../db/jobb');
const { minskaPassDennaManad } = require('../db/prenumeration');
const { återställSchema } = require('../db/schemaTilldelning');
const { hämtaSchemaViaAnnonsJobb } = require('../db/scheman');
const { godkännAnsökan } = require('../db/godkannande');
const { hittaKrockFörSökande } = require('../db/dubbelbokning');
const { normaliseraKrav, saknadeKrav } = require('../utils/behorighet');
const { idagStockholm } = require('../utils/tid');
const { skickaNotifikation } = require('../utils/pushNotifikation');
const { sändRealtidsPing, sändJobblistaPing } = require('../realtid');

const router = express.Router();

// POST /api/ansokningar/:jobbId — privatperson söker ett jobb
router.post('/:jobbId', kräverInloggning, kräverTyp('privatperson'), async (req, res) => {
  const { jobbId } = req.params;
  const { meddelande, intygade_krav } = req.body;

  try {
    // Backend är sista försvaret: en privatperson utan godkänt avtal får inte söka jobb,
    // även om appen normalt döljer knappen. Slår till direkt när admin återkallat avtalet.
    // NULL räknas som ej godkänt, precis som appen behandlar det.
    if (!(await hämtaAvtalGodkant(req.användare.id))) {
      return res.status(403).json({ fel: 'Ditt avtal är inte godkänt – du kan inte söka jobb just nu.', kod: 'AVTAL_EJ_GODKANT' });
    }

    // Materialiserade schemapass söks aldrig direkt – man söker schemat som helhet via
    // dess annons-jobb, och passens ansökningar skapas automatiskt vid godkännandet.
    const jobbet = await hämtaJobbViaId(jobbId);
    if (!jobbet || jobbet.schema_pass_id) {
      return res.status(404).json({ fel: 'Jobbet hittades inte' });
    }

    // Sista ansökningsdag på ett schema. En schemaansökan går mot annons-jobbet, alltså
    // genom just den här routen, så spärren räcker här. Datumet bor på schemat (rent
    // schema-begrepp, inte speglat till Jobb), så vi slår upp det via annons-jobbet.
    // Jämförelsen är inklusiv: ansökan tillåts t.o.m. hela sista dagen.
    if (jobbet.schema_id) {
      const schema = await hämtaSchemaViaAnnonsJobb(jobbId);
      if (schema?.sista_ansokningsdag && idagStockholm() > schema.sista_ansokningsdag) {
        return res.status(403).json({ fel: 'Sista ansökningsdag har passerat – schemat tar inte emot fler ansökningar.', kod: 'ANSOKAN_STANGD' });
      }
    }

    // Passet är tillsatt om någon redan blivit godkänd – då går det inte längre att söka
    const godkända = await hämtaGodkändaFörJobb(jobbId);
    if (godkända.length > 0) {
      return res.status(409).json({ fel: 'Jobbet är redan tillsatt' });
    }

    const dubblett = await finnsDubblettAnsökan(jobbId, req.användare.id);
    if (dubblett) {
      return res.status(409).json({ fel: 'Du har redan sökt detta jobb' });
    }

    // Behörighetskraven. Spärren sitter här och ingen annanstans: en schemaansökan går mot
    // schemats annons-jobb, alltså genom precis den här routen, så den täcker både enstaka
    // pass och scheman. Förutsätter att synkaAnnonsJobb speglat schemats krav till Jobb.
    const krav = normaliseraKrav(jobbet.behorighets_krav);
    if (saknadeKrav(krav, intygade_krav).length > 0) {
      return res.status(400).json({ fel: 'Du måste intyga att du uppfyller alla behörighetskrav' });
    }

    const ansökan = await skapaAnsökan({
      jobb_id: jobbId,
      sokande_id: req.användare.id,
      meddelande: meddelande || null,
      // Jobbets lista, inte klientens – se skapaAnsökan i db/ansokningar.js.
      intygade_krav: krav,
    });

    // Dubbelbokningsvarning (BLOCKERAR INTE): har personen redan en väntande eller godkänd
    // ansökan på ett annat jobb som krockar i tid? Då får hen det jobb hen godkänns på först.
    // Krock-kollen får aldrig fälla själva ansökan – misslyckas den svarar vi ändå utan flagga.
    let krock = null;
    try {
      krock = await hittaKrockFörSökande({
        sokande_id: req.användare.id,
        jobb: jobbet,
        statusar: ['väntande', 'godkänd'],
        exkluderaJobbId: jobbId,
      });
    } catch (krockfel) {
      console.error('Fel vid dubbelbokningskoll:', krockfel);
    }

    res.status(201).json({
      ...ansökan,
      krock: !!krock,
      krockTitel: krock?.titel ?? null,
      krockDatum: krock?.datum ?? null,
    });

    try {
      const [jobb, sökande] = await Promise.all([
        hämtaJobbViaId(jobbId),
        hämtaAnvändareViaId(req.användare.id),
      ]);
      const foretagId = jobb?.Foretag_id ?? jobb?.foretag_id;
      // Realtidssignal (utan innehåll) till företaget om den nya ansökan
      sändRealtidsPing(foretagId, 'ansokan');
      const pushToken = await hämtaPushToken(foretagId);
      await skickaNotifikation(
        pushToken,
        'Ny ansökan',
        `${sökande?.Namn ?? 'Någon'} har ansökt till ${jobb?.Titel ?? 'ditt jobb'}`,
        { typ: 'ny_ansökan', jobbId: jobb?.id }
      )
    } catch (notisfel) {
      console.error('Push-notifikation fel:', notisfel);
    }
  } catch (fel) {
    console.error('Fel vid ansökan:', fel);
    res.status(500).json({ fel: 'Serverfel vid ansökan' });
  }
});

// POST /api/ansokningar/:id/intyga — bekräftar krav som tillkommit efter ansökan
//
// Företaget får lägga till krav när som helst. Personens intygande är fryst på ansökan och
// täcker bara de krav som fanns då, så tills hen bekräftar på nytt ser företaget "Kräver ny
// bekräftelse" på sökandekortet.
router.post('/:id/intyga', kräverInloggning, kräverTyp('privatperson'), async (req, res) => {
  try {
    // hämtaAnsökanViaId använder .single() och KASTAR när raden saknas, i stället för att
    // ge null. Utan den här hanteringen blir ett okänt (eller felformat) id ett 500, fast
    // rätt svar är 404. Andra fel ska fortfarande bubbla upp som serverfel.
    let ansökan = null;
    try {
      ansökan = await hämtaAnsökanViaId(req.params.id);
    } catch (uppslagsfel) {
      // PGRST116 = noll rader, 22P02 = ogiltig uuid-syntax.
      if (!['PGRST116', '22P02'].includes(uppslagsfel?.code)) throw uppslagsfel;
    }
    if (!ansökan) return res.status(404).json({ fel: 'Ansökan hittades inte' });
    if (String(ansökan.sokande_id) !== String(req.användare.id)) {
      return res.status(403).json({ fel: 'Åtkomst nekad' });
    }
    if (ansökan.status === 'avvisad') {
      return res.status(409).json({ fel: 'Ansökan är inte längre aktiv' });
    }

    const jobbet = await hämtaJobbViaId(ansökan.jobb_id);
    if (!jobbet) return res.status(404).json({ fel: 'Jobbet hittades inte' });

    const krav = normaliseraKrav(jobbet.behorighets_krav);
    if (saknadeKrav(krav, req.body?.intygade_krav).length > 0) {
      return res.status(400).json({ fel: 'Du måste intyga att du uppfyller alla behörighetskrav' });
    }

    await uppdateraIntygande(ansökan.id, krav);
    res.json({ ok: true });

    // Företagets vy uppdateras direkt – brickan är härledd ur saknadeKrav.
    sändRealtidsPing(jobbet.Foretag_id ?? jobbet.foretag_id, 'ansokan');
  } catch (fel) {
    console.error('Fel vid intygande av behörighetskrav:', fel);
    res.status(500).json({ fel: 'Serverfel vid intygande' });
  }
});

// GET /api/ansokningar/mina — privatperson ser sina egna ansökningar
router.get('/mina', kräverInloggning, kräverTyp('privatperson'), async (req, res) => {
  try {
    const ansökningar = await hämtaAnsökningarFörSökande(req.användare.id);
    res.json(ansökningar);
  } catch (fel) {
    console.error('Fel vid hämtning av ansökningar:', fel);
    res.status(500).json({ fel: 'Serverfel vid hämtning av ansökningar' });
  }
});

// GET /api/ansokningar/foretag — hämtar alla konversationer för inloggat företag
router.get('/foretag', kräverInloggning, kräverTyp('företag'), async (req, res) => {
  try {
    const konversationer = await hämtaAllaKonversationerFörFöretag(req.användare.id);
    res.json(konversationer);
  } catch (fel) {
    console.error('Fel vid hämtning av konversationer:', fel);
    res.status(500).json({ fel: 'Serverfel' });
  }
});

// GET /api/ansokningar/konversationer — konversationer grupperade per motpart (företag eller privatperson)
router.get('/konversationer', kräverInloggning, async (req, res) => {
  try {
    const ärFöretag = req.användare.typ === 'företag';
    const konversationer = await hämtaGrupperadeKonversationer(req.användare.id, ärFöretag);
    res.json(konversationer);
  } catch (fel) {
    console.error('Fel vid hämtning av grupperade konversationer:', fel);
    res.status(500).json({ fel: 'Serverfel vid hämtning av konversationer' });
  }
});

// GET /api/ansokningar/konversation/:medAnvandareId — all chattinfo mellan inloggad och motpart
router.get('/konversation/:medAnvandareId', kräverInloggning, async (req, res) => {
  try {
    const ärFöretag = req.användare.typ === 'företag';
    const motpartId = Number(req.params.medAnvandareId);
    const företagId = ärFöretag ? req.användare.id : motpartId;
    const privatpersonId = ärFöretag ? motpartId : req.användare.id;
    const data = await hämtaKonversationMellan(företagId, privatpersonId, motpartId);
    res.json(data);
  } catch (fel) {
    console.error('Fel vid hämtning av konversation:', fel);
    res.status(500).json({ fel: 'Serverfel vid hämtning av konversation' });
  }
});

// GET /api/ansokningar/jobb/:jobbId — företag ser ansökningar på sitt jobb
router.get('/jobb/:jobbId', kräverInloggning, kräverTyp('företag'), async (req, res) => {
  try {
    const ansökningar = await hämtaAnsökningarFörJobb(req.params.jobbId);
    res.json(ansökningar);
  } catch (fel) {
    console.error('Fel vid hämtning av ansökningar:', fel);
    res.status(500).json({ fel: 'Serverfel vid hämtning av ansökningar' });
  }
});

// PATCH /api/ansokningar/:id/status — företag godkänner eller återkallar godkännande
router.patch('/:id/status', kräverInloggning, kräverTyp('företag'), async (req, res) => {
  const { status } = req.body;
  if (!['godkänd', 'väntande', 'avvisad'].includes(status)) {
    return res.status(400).json({ fel: 'Ogiltigt status' });
  }
  try {
    // hämtaAnsökanViaId använder .single() och KASTAR när raden saknas – fånga det och svara
    // 404 i stället för att låta det bubbla upp som ett 500 (samma mönster som /intyga).
    let ansökan = null;
    try {
      ansökan = await hämtaAnsökanViaId(req.params.id);
    } catch (uppslagsfel) {
      // PGRST116 = noll rader, 22P02 = ogiltig uuid-syntax.
      if (!['PGRST116', '22P02'].includes(uppslagsfel?.code)) throw uppslagsfel;
    }
    if (!ansökan) return res.status(404).json({ fel: 'Ansökan hittades inte' });

    // Gäller ansökan ett helt schema? Schemats annons-jobb har schema_id men inget
    // schema_pass_id. Hela påslags- och räknarlogiken nedan är oförändrad och gör redan
    // rätt för ett schema: ett schema = ett pass mot gratisgränsen.
    const jobb = await hämtaJobbViaId(ansökan.jobb_id);
    if (!jobb) return res.status(404).json({ fel: 'Jobbet hittades inte' });

    // Äganderättskontroll: bara företaget som äger jobbet får godkänna eller återkalla
    // ansökningar på det. Utan den här kontrollen kunde vilket inloggat företag som helst
    // ändra status på en annan firmas ansökningar (IDOR) – samma kontroll som /favorit gör.
    if ((jobb.Foretag_id ?? jobb.foretag_id) !== req.användare.id) {
      return res.status(403).json({ fel: 'Åtkomst nekad' });
    }

    // Avvisa en enskild sökande. Ligger FÖRE godkänn/väntande-logiken och returnerar direkt,
    // så ingen påslags-, räknar- eller schematilldelningskod körs. En VÄNTANDE ansökan bär
    // ingen sådan sidoeffekt (de sätts först vid godkännande), så avvisning är en ren
    // statusändring. Bara väntande får avvisas – en redan godkänd måste först tas tillbaka
    // (status 'väntande'), vilket nollar påslag/räknare korrekt. Sätt INTE avhoppad_at: den
    // är enbart för privatpersonens självavhopp; ett företagsnekande ska visas som "Nekad".
    if (status === 'avvisad') {
      if (ansökan.status !== 'väntande') {
        return res.status(409).json({
          fel: 'Bara väntande ansökningar kan avvisas. Ta tillbaka godkännandet först.',
          kod: 'EJ_VÄNTANDE',
        });
      }
      await uppdateraStatus(req.params.id, 'avvisad');
      res.json({ ok: true });

      // Realtid: sökandens listor + företagets egen vy uppdateras direkt. Jobbet blir varken
      // ledigt eller tillsatt av detta, så ingen sändJobblistaPing.
      sändRealtidsPing(ansökan.sokande_id, 'pass-status');
      sändRealtidsPing(req.användare.id, 'ansokan');

      // Push till sökanden (bakgrund, får inte fälla svaret – samma mönster som godkänn).
      try {
        const pushToken = await hämtaPushToken(ansökan.sokande_id);
        await skickaNotifikation(
          pushToken,
          'Besked om din ansökan',
          `Din ansökan till "${jobb?.Titel ?? 'jobbet'}" gick tyvärr inte vidare den här gången.`
        );
      } catch (notisfel) {
        console.error('Push-notifikation fel:', notisfel);
      }
      return;
    }

    // Var passet redan tillsatt innan den här ändringen? Avgör om räknaren ska röras.
    // Ett jobb är ett pass och räknas en enda gång – byter företaget godkänd person på
    // ett redan tillsatt jobb är det inte ett nytt pass.
    const godkändaFöre = await hämtaGodkändaFörJobb(ansökan.jobb_id);

    const ärSchemaAnnons = !!(jobb.schema_id && !jobb.schema_pass_id);

    // Berörda sökande (utöver den vars status ändras direkt) att signalera om
    let övrigaBerörda = [];
    if (status === 'godkänd') {
      // Dubbelbokningsskydd: personen får inte godkännas på ett pass som krockar i tid med
      // ett annat redan GODKÄNT pass. Ett schema jämförs pass-för-pass (se kandidatPassFörJobb).
      const krock = await hittaKrockFörSökande({
        sokande_id: ansökan.sokande_id,
        jobb,
        statusar: ['godkänd'],
        exkluderaJobbId: ansökan.jobb_id,
      });
      if (krock) {
        return res.status(409).json({
          fel: 'Personen har redan ett godkänt pass som överlappar i tid.',
          kod: 'DUBBELBOKAD',
        });
      }

      // Själva godkännandet (statusbyte, påslagsfrysning med ev. inbjudningsrabatt,
      // schematilldelning) bor i db/godkannande.js och delas med den inbjudnes
      // POST /api/inbjudan/:token/acceptera – penninglogiken får bara finnas på ETT ställe.
      // Här är det företaget självt som godkänner, så företagId = req.användare.id.
      try {
        ({ övrigaBerörda } = await godkännAnsökan({
          ansökan,
          jobb,
          företagId: req.användare.id,
          godkändaFöre,
          ärSchemaAnnons,
        }));
      } catch (e) {
        if (e.kod === 'SCHEMA_UTAN_PASS') {
          return res.status(409).json({ fel: e.message, kod: 'SCHEMA_UTAN_PASS' });
        }
        throw e;
      }
    } else {
      övrigaBerörda = await återställAllaFörJobb(ansökan.jobb_id);

      if (godkändaFöre.length > 0) {
        // Godkännandet togs tillbaka – passet blev aldrig av och ska inte förbruka ett
        // gratispass. Påslaget nollas så att det sätts om vid ett nytt godkännande.
        //
        // För ett schema gäller det bara om INGET pass hunnit genomföras. Har personen
        // redan jobbat en dag är passet av och ska faktureras som avtalat.
        let skaNollas = true;
        if (ärSchemaAnnons) {
          const { harGenomfört } = await återställSchema(jobb.schema_id);
          skaNollas = !harGenomfört;
        }
        if (skaNollas) {
          await minskaPassDennaManad(req.användare.id);
          await sättJobbPåslag(ansökan.jobb_id, null);
        }
      }
    }

    res.json({ ok: true });

    // Realtidssignal (utan innehåll) om passets statusändring till alla berörda sökande
    const berörda = new Set([ansökan.sokande_id, ...övrigaBerörda].filter(Boolean));
    for (const sokandeId of berörda) sändRealtidsPing(sokandeId, 'pass-status');

    // Signalera företaget så att dess "Mina jobb"-lista uppdateras direkt vid statusändring
    sändRealtidsPing(req.användare.id, 'ansokan');

    // Jobbet döljs vid godkännande och dyker upp igen när godkännandet ångras – signalera
    // den delade jobblista-kanalen så att alla privatpersoners lista uppdateras direkt.
    sändJobblistaPing(status === 'godkänd' ? 'jobb-tillsatt' : 'jobb-ledigt');

    if (status === 'godkänd') {
      try {
        const pushToken = await hämtaPushToken(ansökan.sokande_id);
        const jobbTitel = jobb?.Titel ?? 'jobbet';
        await skickaNotifikation(
          pushToken,
          'Grattis!',
          ärSchemaAnnons
            ? `Du är godkänd för hela schemat "${jobbTitel}"!`
            : `Din ansökan till "${jobbTitel}" har godkänts!`
        );
      } catch (notisfel) {
        console.error('Push-notifikation fel:', notisfel);
      }
    }
  } catch (fel) {
    console.error('Status fel:', fel);
    res.status(500).json({ fel: 'Serverfel' });
  }
});

// PATCH /api/ansokningar/:id/favorit — företaget stjärnmarkerar en ansökan så att
// kortet fästs överst i ansökningslistan. Äganderättskontroll som /:id/status: bara
// företaget som äger jobbet får ändra.
router.patch('/:id/favorit', kräverInloggning, kräverTyp('företag'), async (req, res) => {
  const favorit = req.body?.favorit === true;
  try {
    const ansökan = await hämtaAnsökanViaId(req.params.id);
    if (!ansökan) return res.status(404).json({ fel: 'Ansökan hittades inte' });

    const jobb = await hämtaJobbViaId(ansökan.jobb_id);
    if ((jobb?.Foretag_id ?? jobb?.foretag_id) !== req.användare.id) {
      return res.status(403).json({ fel: 'Åtkomst nekad' });
    }

    await sättFavorit(req.params.id, favorit);
    res.json({ ok: true, favorit });
  } catch (fel) {
    console.error('Favorit fel:', fel);
    res.status(500).json({ fel: 'Serverfel' });
  }
});

// POST /api/ansokningar/:id/markera-godkand-sedd — privatperson har läst "Du är godkänd"-kortet
// i inkorgen. Stämplar godkand_sedd_at så kortet försvinner. eq sokande_id i helpern är
// äganderättsskyddet; ett anrop på någon annans ansökan rör inga rader. Idempotent.
router.post('/:id/markera-godkand-sedd', kräverInloggning, kräverTyp('privatperson'), async (req, res) => {
  try {
    await markeraGodkändSedd(req.params.id, req.användare.id);
    res.json({ ok: true });
  } catch (fel) {
    console.error('Markera godkänd sedd fel:', fel);
    res.status(500).json({ fel: 'Serverfel' });
  }
});

// GET /api/ansokningar/:id/detaljer — hämtar ansökan med jobbinfo (tillgänglig för båda parter)
router.get('/:id/detaljer', kräverInloggning, async (req, res) => {
  try {
    const ansökan = await hämtaAnsökanMedJobbInfo(req.params.id);
    if (!ansökan) return res.status(404).json({ fel: 'Ansökan hittades inte' });

    const harTillgång = req.användare.id === ansökan.sokande_id || req.användare.id === ansökan.foretagId;
    if (!harTillgång) return res.status(403).json({ fel: 'Åtkomst nekad' });

    res.json(ansökan);
  } catch (fel) {
    console.error('Ansökan detaljer fel:', fel);
    res.status(500).json({ fel: 'Serverfel' });
  }
});

// DELETE /api/ansokningar/:id — privatperson ångrar en väntande ansökan
router.delete('/:id', kräverInloggning, kräverTyp('privatperson'), async (req, res) => {
  try {
    const borttagna = await ångraAnsökan(req.params.id, req.användare.id);
    res.json({ ok: true });

    // Signalera företaget så att dess "Mina jobb"-lista uppdateras direkt när en väntande
    // ansökan tas tillbaka. Bara om en rad faktiskt togs bort (rätt ägare och väntande).
    if (borttagna.length > 0) {
      try {
        const jobb = await hämtaJobbViaId(borttagna[0].jobb_id);
        sändRealtidsPing(jobb?.Foretag_id ?? jobb?.foretag_id, 'ansokan');
      } catch (pingfel) {
        console.error('Realtidsping vid ångra ansökan misslyckades:', pingfel);
      }
    }
  } catch (fel) {
    console.error('Fel vid ångra ansökan:', fel);
    res.status(500).json({ fel: 'Serverfel vid ångra ansökan' });
  }
});


module.exports = router;
