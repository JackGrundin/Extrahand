import { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { View, Text, FlatList, TextInput, TouchableOpacity, StyleSheet, KeyboardAvoidingView, Platform, ActivityIndicator, Alert, Modal } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useHeaderHeight } from '@react-navigation/elements';
import { Ionicons } from '@expo/vector-icons';
import { api, felText } from '../api/klient';
import { useAuth } from '../context/AuthContext';
import { useNotifikationer } from '../context/NotifikationsContext';
import { STATUSFÄRGER_TIDRAPPORT, utbetalningstextFörInstallning } from '../utils/konstanter';
import { parsaObTillagg } from '../utils/datumHelper';
import ErbjudPassModal from '../components/ErbjudPassModal';
import JobbforfraganKort from '../components/JobbforfraganKort';
import PassKort from '../components/PassKort';
import AvslutaPassModal from '../components/AvslutaPassModal';
import { useRealtidsPing } from '../context/RealtidsContext';
import { useBetyg } from '../context/BetygsContext';
import { useLoggaRefresh } from '../components/LoggaRefresh';
import TomtTillstånd from '../components/TomtTillstånd';
import { haptik } from '../utils/haptik';

// Tolkar en tidsträng till millisekunder; 0 vid trasigt/ogiltigt värde.
function tidVärde(v) {
  const t = new Date(v).getTime();
  return Number.isNaN(t) ? 0 : t;
}

// Kräver tidrapporten den inloggades åtgärd? Speglar knapplogiken i TidrapportKort:
// privatpersonen godkänner/bestrider en väntande rapport, företaget kan skicka en
// korrigerad vid bestridande eller justera en auto-skapad rapport som fortfarande väntar.
function kräverÅtgärd(rapport, ärPrivatperson) {
  if (ärPrivatperson) return rapport.status === 'väntar';
  return rapport.status === 'bestridd' || (rapport.auto_skapad && rapport.status === 'väntar');
}

function TidrapportKort({ rapport, ärPrivatperson, utbetalningInstallning, ärSenaste, onUppdaterad }) {
  const [sparar, setSparar] = useState(false);
  const [bestridVisas, setBestridVisas] = useState(false);
  const [bestridText, setBestridText] = useState('');
  const [korrigeraVisas, setKorrigeraVisas] = useState(false);
  const { kollaBetyg } = useBetyg();

  async function godkänn() {
    setSparar(true);
    try {
      await api.uppdateraTidrapportStatus(rapport.id, 'godkänd');
      haptik.lyckat();
      onUppdaterad();
      // Företaget får sin prompt via realtidspingen från backend, men den som själv
      // godkände får ingen ping till sig själv – och det är precis här popupen ska komma.
      kollaBetyg();
    } catch (fel) {
      haptik.fel();
      Alert.alert('Fel', felText(fel));
    } finally {
      setSparar(false);
    }
  }

  async function skickaBestridande() {
    const orsak = bestridText.trim();
    if (!orsak) {
      Alert.alert('Fel', 'Skriv en förklaring till varför du bestrider tidrapporten.');
      return;
    }
    setSparar(true);
    try {
      await api.bestridTidrapport(rapport.id, orsak);
      setBestridVisas(false);
      setBestridText('');
      onUppdaterad();
    } catch (fel) {
      Alert.alert('Fel', felText(fel));
    } finally {
      setSparar(false);
    }
  }

  // En automatiskt skapad rapport som fortfarande väntar på svar rättas PÅ PLATS – annars
  // skulle dubblettspärren i backend svara 409, och chatten få två kort för samma pass.
  // Efter ett bestridande gäller det vanliga flödet: en ny korrigerad rapport.
  const kanKorrigeraPåPlats = rapport.auto_skapad && rapport.status === 'väntar';

  async function skickaKorrigering({ timmar, ob_tillagg }) {
    setSparar(true);
    try {
      if (kanKorrigeraPåPlats) {
        await api.korrigeraTidrapport(rapport.id, { timmar, ob_tillagg });
      } else {
        await api.skapaRapport({ ansokan_id: rapport.ansokan_id, timmar, ob_tillagg });
      }
      setKorrigeraVisas(false);
      onUppdaterad();
    } catch (fel) {
      Alert.alert('Fel', felText(fel));
    } finally {
      setSparar(false);
    }
  }

  const färg = STATUSFÄRGER_TIDRAPPORT[rapport.status] ?? STATUSFÄRGER_TIDRAPPORT.väntar;

  return (
    <View style={styles.rapportKort}>
      <View style={styles.rapportHuvud}>
        <Ionicons name="document-text-outline" size={18} color="#2563eb" accessible={false} importantForAccessibility="no" />
        <Text style={styles.rapportRubrik}>Tidrapport</Text>
        <View style={[styles.statusBricka, { backgroundColor: färg.bg }]}>
          <Text style={[styles.statusText, { color: färg.text }]}>{färg.etikett}</Text>
        </View>
      </View>

      <View style={styles.rapportRader}>
        <View style={styles.rapportRad}>
          <Text style={styles.rapportEtikett}>Datum</Text>
          <Text style={styles.rapportVärde}>{new Date(rapport.datum).toLocaleDateString('sv-SE')}</Text>
        </View>
        <View style={styles.rapportRad}>
          <Text style={styles.rapportEtikett}>Timmar</Text>
          <Text style={styles.rapportVärde}>{rapport.timmar} tim</Text>
        </View>
        {/* Rastavdraget: bruttot härleds ur de frysta värdena (timmar + rast/60), så raden
            går alltid ihop, även efter en manuell korrigering av timmarna. */}
        {rapport.rast_minuter > 0 && (
          <Text style={styles.rastRad}>
            {(rapport.timmar + rapport.rast_minuter / 60).toLocaleString('sv-SE', { maximumFractionDigits: 2 })} tim
            {' − '}{rapport.rast_minuter} min rast ={' '}
            {Number(rapport.timmar).toLocaleString('sv-SE', { maximumFractionDigits: 2 })} tim
          </Text>
        )}
        <View style={styles.rapportRad}>
          <Text style={styles.rapportEtikett}>Timlön</Text>
          <Text style={styles.rapportVärde}>{rapport.timlon?.toLocaleString('sv-SE')} kr/tim</Text>
        </View>
        {(() => {
          const ob = parsaObTillagg(rapport.ob_tillagg);
          if (!ob.length || !rapport.timlon) return null;
          return (
            <View style={styles.obSektion}>
              <Text style={styles.obRubrik}>OB-tillägg</Text>
              {ob.map((o, i) => {
                const [sh = 0, sm = 0] = o.start.split(':').map(Number);
                const [eh = 0, em = 0] = o.slut.split(':').map(Number);
                const h = (eh * 60 + em - (sh * 60 + sm)) / 60;
                const belopp = o.typ === 'procent'
                  ? h * rapport.timlon * (o.värde / 100)
                  : h * o.värde;
                return (
                  <View key={i} style={styles.obRad}>
                    <Text style={styles.obIntervall}>
                      {o.start}–{o.slut} · {h} tim · {o.typ === 'procent' ? `${o.värde}%` : `${o.värde} kr/h`}
                    </Text>
                    <Text style={styles.obBelopp}>+{belopp.toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kr</Text>
                  </View>
                );
              })}
            </View>
          );
        })()}
        {/* Löneavdrag. Privatpersonen måste se dem här – det är enda stället de kan
            granska rapporten innan de godkänner den. */}
        {(() => {
          const avdrag = Array.isArray(rapport.avdrag) ? rapport.avdrag : [];
          if (!avdrag.length) return null;
          return (
            <View style={styles.avdragSektion}>
              <Text style={styles.avdragRubrik}>Löneavdrag</Text>
              {avdrag.map((a, i) => (
                <View key={i} style={styles.avdragRad}>
                  <Text style={styles.avdragNamn}>
                    {a.namn}
                    {a.typ === 'totalt' ? ` (del av ${Number(a.belopp).toLocaleString('sv-SE')} kr)` : ''}
                  </Text>
                  <Text style={styles.avdragBelopp}>
                    −{Number(a.avdraget).toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kr
                  </Text>
                </View>
              ))}
            </View>
          );
        })()}

        <View style={[styles.rapportRad, styles.totalRad]}>
          <Text style={styles.totalEtikett}>Totalt</Text>
          <Text style={styles.totalVärde}>{rapport.totalt_belopp?.toLocaleString('sv-SE')} kr</Text>
        </View>

        {rapport.avdrag_belopp > 0 && (
          <View style={styles.rapportRad}>
            <Text style={styles.utbetalningEtikett}>Att betala ut</Text>
            <Text style={styles.utbetalningVärde}>
              {((rapport.totalt_belopp ?? 0) - rapport.avdrag_belopp).toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kr
            </Text>
          </View>
        )}

        {/* Tydlig utbetalningsregel för privatpersonen, utifrån hens utbetalningsinställning.
            Inget faktiskt datum visas – bara den generella texten. */}
        {ärPrivatperson && rapport.status === 'godkänd' && (
          <Text style={styles.utbetalningInfo}>{utbetalningstextFörInstallning(utbetalningInstallning)}</Text>
        )}
      </View>

      {ärPrivatperson && rapport.status === 'väntar' && (
        <View style={styles.rapportKnappar}>
          <TouchableOpacity
            style={[styles.bestridKnapp, sparar && { opacity: 0.5 }]}
            onPress={() => setBestridVisas(true)}
            disabled={sparar}
          >
            <Text style={styles.bestridText}>Bestrid</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.godkännKnapp, sparar && { opacity: 0.5 }]}
            onPress={godkänn}
            disabled={sparar}
          >
            <Text style={styles.godkännText}>Godkänn</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Företaget rättar antingen en bestriden rapport, eller ett schemapass som
          rapporterats automatiskt med schemalagda timmar (övertid eller rast). */}
      {!ärPrivatperson && ärSenaste && (rapport.status === 'bestridd' || kanKorrigeraPåPlats) && (
        <TouchableOpacity
          style={[styles.korrigeraKnapp, sparar && { opacity: 0.5 }]}
          onPress={() => setKorrigeraVisas(true)}
          disabled={sparar}
          accessibilityRole="button"
          accessibilityLabel={kanKorrigeraPåPlats ? 'Justera timmar' : 'Skicka korrigerad tidrapport'}
        >
          <Ionicons name="create-outline" size={16} color="#2563eb" accessible={false} importantForAccessibility="no" />
          <Text style={styles.korrigeraText}>
            {kanKorrigeraPåPlats ? 'Justera timmar' : 'Skicka korrigerad tidrapport'}
          </Text>
        </TouchableOpacity>
      )}

      {kanKorrigeraPåPlats && (
        <Text style={styles.autoNot}>
          Skapad automatiskt från schemalagda tider. Justera vid övertid eller rast.
        </Text>
      )}

      {rapport.created_at && !Number.isNaN(new Date(rapport.created_at).getTime()) && (
        <Text style={styles.rapportTid}>
          {new Date(rapport.created_at).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })}
        </Text>
      )}

      {/* Ruta där privatpersonen förklarar varför tidrapporten bestrids */}
      <Modal visible={bestridVisas} transparent animationType="fade" onRequestClose={() => setBestridVisas(false)}>
        <View style={styles.modalBakgrund}>
          <View style={styles.modalKort}>
            <Text style={styles.modalRubrik}>Bestrid tidrapport</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="Förklara vad som inte stämmer med tidrapporten"
              value={bestridText}
              onChangeText={setBestridText}
              multiline
              autoFocus
            />
            <View style={styles.modalKnappar}>
              <TouchableOpacity style={styles.modalAvbryt} onPress={() => setBestridVisas(false)} disabled={sparar}>
                <Text style={styles.modalAvbrytText}>Avbryt</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.modalSkicka, sparar && { opacity: 0.5 }]} onPress={skickaBestridande} disabled={sparar}>
                <Text style={styles.modalSkickaText}>Skicka</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Korrigerad tidrapport använder samma formulär som "Avsluta pass" */}
      <AvslutaPassModal
        visible={korrigeraVisas}
        onClose={() => setKorrigeraVisas(false)}
        timlön={rapport.timlon}
        paslag={rapport.paslag}
        initialObTillagg={rapport.ob_tillagg}
        sparar={sparar}
        onSkicka={skickaKorrigering}
        rubrik="Korrigerad tidrapport"
      />
    </View>
  );
}

// Tydligt kort i chatten som visar att privatpersonen bestridit tidrapporten,
// med förklaringstexten inuti kortet (ersätter ett vanligt chattmeddelande).
function BestriddKort({ rapport }) {
  return (
    <View style={styles.bestriddKort}>
      <View style={styles.bestriddHuvud}>
        <Ionicons name="alert-circle" size={18} color="#dc2626" accessible={false} importantForAccessibility="no" />
        <Text style={styles.bestriddRubrik}>Tidrapport bestriden</Text>
      </View>
      <Text style={styles.bestriddText}>{rapport.bestridande_orsak}</Text>
    </View>
  );
}

// Egen sektion nederst i chatten för tidrapporterna – speglar webbens
// TidrapportSektionFöretag. Ett bestridande visas som ett eget "Bestridd"-kort direkt
// efter sin tidrapport. Max EN tidrapport visas direkt: den som kräver den inloggades
// åtgärd, annars den senaste. Finns det fler fäller en diskret "Visa alla"-knapp ut
// resten. När den synliga godkänns/bestrids filtreras den bort vid nästa hämtning och
// nästa relevanta rapport tar automatiskt dess plats.
function TidrapportSektion({ tidrapporter, ärPrivatperson, utbetalningInstallning, onUppdaterad }) {
  const [visaAlla, setVisaAlla] = useState(false);

  if (!tidrapporter.length) return null;

  // Memon är sorterad stigande (nyast sist). För privatpersonen surfas den ÄLDSTA
  // åtgärdskrävande rapporten (agera i tur och ordning). För företaget surfas i stället den
  // SENASTE – korrigeringsknappen visas bara på passets senaste rapport (ärSenaste), så efter
  // flera bestridanden måste det synliga kortet vara det senaste, annars hamnar knappen i den
  // kollapsade "Visa alla"-listan. Saknas åtgärdskrävande rapport: fall tillbaka på den senaste.
  const åtgärdskrävande = tidrapporter.filter((t) => kräverÅtgärd(t.data, ärPrivatperson));
  const primär = (ärPrivatperson ? åtgärdskrävande[0] : åtgärdskrävande[åtgärdskrävande.length - 1])
    ?? tidrapporter[tidrapporter.length - 1];
  const övriga = tidrapporter.filter((t) => t.key !== primär.key);

  const renderKort = (t) => (
    <View key={t.key}>
      <TidrapportKort
        rapport={t.data}
        ärPrivatperson={ärPrivatperson}
        utbetalningInstallning={utbetalningInstallning}
        ärSenaste={t.ärSenaste}
        onUppdaterad={onUppdaterad}
      />
      {t.data.status === 'bestridd' && t.data.bestridande_orsak && (
        <BestriddKort rapport={t.data} />
      )}
    </View>
  );

  return (
    <View style={styles.tidrapportSektion}>
      {renderKort(primär)}

      {övriga.length > 0 && (
        <>
          <TouchableOpacity
            style={styles.visaAllaKnapp}
            onPress={() => setVisaAlla((v) => !v)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityState={{ expanded: visaAlla }}
          >
            <Text style={styles.visaAllaText}>
              {visaAlla ? 'Visa färre' : `Visa alla tidrapporter (${tidrapporter.length})`}
            </Text>
            <Ionicons
              name={visaAlla ? 'chevron-up' : 'chevron-down'}
              size={14}
              color="#2563eb"
              accessible={false}
              importantForAccessibility="no"
            />
          </TouchableOpacity>
          {visaAlla && övriga.map(renderKort)}
        </>
      )}
    </View>
  );
}

export default function ChattScreen({ route, navigation }) {
  const { användare } = useAuth();
  const { markeraLäst } = useNotifikationer();
  const ärPrivatperson = användare?.typ === 'privatperson';
  // Dynamisk headerhöjd så KeyboardAvoidingView kompenserar rätt (samma mönster som
  // JobbDetalj/SchemaDetalj m.fl.) – en hårdkodad offset stämde inte på alla enheter.
  const rubrikHöjd = useHeaderHeight();

  const [motpartId, setMotpartId] = useState(route.params?.medAnvandareId ?? null);
  const [motpartNamn, setMotpartNamn] = useState(route.params?.motpartNamn ?? null);
  const [aktivAnsokanId, setAktivAnsokanId] = useState(route.params?.ansokningId ?? null);
  const [meddelanden, setMeddelanden] = useState([]);
  const [pass, setPass] = useState([]);
  const [förfrågningar, setFörfrågningar] = useState([]);
  const [erbjudVisas, setErbjudVisas] = useState(false);
  const [skickarFörfrågan, setSkickarFörfrågan] = useState(false);
  const [text, setText] = useState('');
  const [laddar, setLaddar] = useState(true);
  const [skickar, setSkickar] = useState(false);
  const listRef = useRef(null);

  // Tar reda på motpartens id – antingen direkt från params eller via en ansökan
  async function bestämMotpart() {
    if (route.params?.medAnvandareId != null) return route.params.medAnvandareId;
    if (motpartId != null) return motpartId;
    if (route.params?.ansokningId != null) {
      try {
        const detaljer = await api.hämtaAnsökanDetaljer(route.params.ansokningId);
        return ärPrivatperson ? detaljer?.foretagId : detaljer?.sokande_id;
      } catch (fel) {
        console.error('Kunde inte avgöra motpart:', fel);
      }
    }
    return null;
  }

  // Öppnar motpartens profil från det klickbara namnet överst. Privatpersonen leds till
  // företagsprofilen, företaget till den sökandes profil. motpartId är redan rätt id för
  // respektive roll (foretagId för privatperson, sokande_id för företag).
  function öppnaMotpartsProfil() {
    if (motpartId == null) return;
    if (ärPrivatperson) {
      navigation.navigate('FöretagsProfil', { foretagId: motpartId });
    } else {
      navigation.navigate('SökanadeProfil', { sokandeId: motpartId, ansokningId: aktivAnsokanId ?? undefined });
    }
  }

  // Scrollar till botten av tidslinjen. Retries fångar att pass-/tidrapportkorten
  // längst ned mäts klart först efter första scrollen (variabel höjd).
  const scrollaTillBotten = useCallback((animated = false) => {
    requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated }));
    setTimeout(() => listRef.current?.scrollToEnd({ animated }), 150);
    setTimeout(() => listRef.current?.scrollToEnd({ animated }), 400);
  }, []);

  async function hämta() {
    const id = await bestämMotpart();
    if (id == null) { setLaddar(false); return; }
    setMotpartId(id);

    const [konvResult, förfrResult] = await Promise.allSettled([
      api.hämtaKonversation(id),
      api.hämtaJobbforfragningar(id),
    ]);

    if (konvResult.status === 'fulfilled') {
      const k = konvResult.value;
      setMeddelanden(k.meddelanden ?? []);
      setPass(k.pass ?? []);
      setMotpartNamn(k.motpartNamn ?? null);
      if (k.aktivAnsokanId) setAktivAnsokanId(k.aktivAnsokanId);
    }
    if (förfrResult.status === 'fulfilled') setFörfrågningar(förfrResult.value);

    markeraLäst(String(id));
    setLaddar(false);
    // Chatten ska alltid öppnas längst ned i konversationen.
    scrollaTillBotten(false);
  }

  const refresh = useLoggaRefresh(hämta);

  async function skickaFörfrågan(data) {
    if (motpartId == null) {
      Alert.alert('Kunde inte öppna chatten', 'Vi kunde inte hitta vem meddelandet ska skickas till. Gå tillbaka och öppna chatten igen.');
      return;
    }
    setSkickarFörfrågan(true);
    try {
      await api.skapaJobbforfragan({ till_anvandare_id: motpartId, ...data });
      setErbjudVisas(false);
      hämta();
    } catch (fel) {
      Alert.alert('Fel', felText(fel));
    } finally {
      setSkickarFörfrågan(false);
    }
  }

  useFocusEffect(useCallback(() => { hämta(); }, []));

  // Realtid för den öppna konversationen: en signal på användarens kanal (nytt meddelande,
  // tidrapport eller jobbförfrågan) hämtar färsk konversation direkt.
  useRealtidsPing(() => { hämta(); });

  async function skicka() {
    if (!text.trim() || skickar || !aktivAnsokanId) return;
    setSkickar(true);
    try {
      const nytt = await api.skicka(aktivAnsokanId, { innehall: text.trim() });
      haptik.lätt();
      setMeddelanden((prev) => [...prev, nytt]);
      setText('');
      scrollaTillBotten(true);
    } catch (fel) {
      console.error(fel);
    } finally {
      setSkickar(false);
    }
  }

  // Slår ihop meddelanden, jobbförfrågningar och pass (utan tidrapport) till en
  // gemensam tidslinje sorterad kronologiskt (äldst överst, nyast nederst).
  // Tidrapporterna ligger INTE här – de bryts ut till en egen sektion (se nedan),
  // precis som webbens chatt-tråd, så de aldrig bakas in bland meddelandebubblorna.
  const tidslinje = useMemo(() => {
    const poster = [
      ...meddelanden.map((m) => ({ typ: 'meddelande', tid: tidVärde(m.created_at), data: m, key: `m-${m.id}` })),
      ...förfrågningar.map((f) => ({ typ: 'förfrågan', tid: tidVärde(f.skapad_datum), data: f, key: `f-${f.id}` })),
      // Ett pass bidrar bara med ett passkort när det saknar tidrapport. Pass med
      // tidrapport visas i stället via tidrapportsektionen nederst.
      ...pass.flatMap((p) => {
        const rapporter = p.tidrapporter ?? (p.tidrapport ? [p.tidrapport] : []);
        if (rapporter.length) return [];
        // Ett schema ger ett pass per dag. Utan den här kollapsen skulle ett sommarschema
        // lägga 60 passkort i tidslinjen. Schemats annons-pass (schemaPassId null) har
        // alla datum i sina arbetstider och visas i stället som ett samlat kort.
        if (p.schemaPassId) return [];
        return [{ typ: 'pass', tid: tidVärde(p.created_at), data: p, key: `p-${p.id}` }];
      }),
    ];
    poster.sort((a, b) => a.tid - b.tid);
    return poster;
  }, [meddelanden, förfrågningar, pass]);

  // Tidrapporterna som ska visas i den egna sektionen nederst, filtrerade och
  // sorterade stigande på tid (nyast sist, som webben).
  const tidrapporter = useMemo(() => {
    // Den senaste tidrapporten i HELA konversationen (över alla pass). På ett schema
    // ligger varje pass i en egen ansökan med en egen rapport, så "senaste per pass"
    // räcker inte för att dölja de godkända – jämför globalt.
    const allaRapporter = pass.flatMap((p) => p.tidrapporter ?? (p.tidrapport ? [p.tidrapport] : []));
    const senasteRapportId = allaRapporter.reduce(
      (bäst, r) => (bäst && tidVärde(bäst.created_at ?? bäst.datum) >= tidVärde(r.created_at ?? r.datum) ? bäst : r),
      null,
    )?.id ?? null;

    const poster = pass.flatMap((p) => {
      const rapporter = p.tidrapporter ?? (p.tidrapport ? [p.tidrapport] : []);
      return rapporter.flatMap((r, i) => {
        // ärSenaste är per pass och styr bara korrigeringsknappen på passets senaste rapport.
        const ärSenaste = i === rapporter.length - 1;

        // Godkända tidrapporter som inte är den senaste i hela konversationen döljs –
        // de är klara och klottrar annars ned sektionen på scheman med många pass.
        if (r.status === 'godkänd' && r.id !== senasteRapportId) return [];

        // Ett bestridande som fått en nyare rapport i samma ansökan (ärSenaste=false) är redan
        // åtgärdat (korrigerat) – dölj det så det inte ligger kvar som ett öppet bestridande utan knapp.
        if (r.status === 'bestridd' && !ärSenaste) return [];

        return [{ tid: tidVärde(r.created_at ?? r.datum), data: r, ärSenaste, key: `t-${r.id}` }];
      });
    });
    poster.sort((a, b) => a.tid - b.tid);
    return poster;
  }, [pass]);

  if (laddar) return <ActivityIndicator style={{ flex: 1 }} size="large" />;

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={rubrikHöjd}>
      {refresh.LoggaOverlay}
      {motpartNamn && (
        motpartId != null ? (
          // Namnet är klickbart och leder till motpartens profil: privatpersonen till
          // företagsprofilen, företaget till den sökandes profil.
          <TouchableOpacity
            style={styles.passStrip}
            onPress={öppnaMotpartsProfil}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Visa ${motpartNamn}s profil`}
          >
            <View style={styles.motpartRad}>
              <Text style={[styles.passTitel, styles.passTitelRad]} numberOfLines={1}>{motpartNamn}</Text>
              <Ionicons name="chevron-forward" size={16} color="#2563eb" accessible={false} importantForAccessibility="no" />
            </View>
          </TouchableOpacity>
        ) : (
          <View style={styles.passStrip}>
            <Text style={styles.passTitel} numberOfLines={1}>{motpartNamn}</Text>
          </View>
        )
      )}

      {!ärPrivatperson && (
        <TouchableOpacity style={styles.erbjudKnapp} onPress={() => setErbjudVisas(true)} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Erbjud pass">
          <Ionicons name="add-circle-outline" size={18} color="#2563eb" accessible={false} importantForAccessibility="no" />
          <Text style={styles.erbjudText}>Erbjud pass</Text>
        </TouchableOpacity>
      )}

      <FlatList
        ref={listRef}
        data={tidslinje}
        keyExtractor={(item) => item.key}
        removeClippedSubviews={true}
        maxToRenderPerBatch={10}
        windowSize={5}
        initialNumToRender={8}
        contentContainerStyle={styles.meddelandeLista}
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
        refreshControl={refresh.refreshControl}
        onScroll={refresh.onScroll}
        scrollEventThrottle={refresh.scrollEventThrottle}
        onLayout={refresh.onListLayout}
        ListEmptyComponent={
          <TomtTillstånd
            ikon="chatbubbles-outline"
            rubrik="Inga meddelanden ännu"
            text="Säg hej och kom överens om detaljerna för passet."
          />
        }
        // Tidrapporterna ligger i en egen sektion sist i scroll-ytan, aldrig bland
        // meddelandebubblorna – speglar webbens chatt-tråd.
        ListFooterComponent={
          <TidrapportSektion
            tidrapporter={tidrapporter}
            ärPrivatperson={ärPrivatperson}
            utbetalningInstallning={användare?.utbetalningInstallning}
            onUppdaterad={hämta}
          />
        }
        renderItem={({ item }) => {
          if (item.typ === 'förfrågan') {
            return (
              <JobbforfraganKort
                förfrågan={item.data}
                ärPrivatperson={ärPrivatperson}
                onUppdaterad={hämta}
              />
            );
          }
          if (item.typ === 'pass') {
            return <PassKort pass={item.data} />;
          }
          const m = item.data;
          const ärMitt = m.avsandare_id === användare?.id;
          return (
            <View style={[styles.bubbla, ärMitt ? styles.mittBubbla : styles.deras]}>
              <Text style={[styles.bubblaText, ärMitt && styles.mittText]}>{m.innehall}</Text>
              <Text style={[styles.tid, ärMitt && styles.mittTid]}>
                {new Date(m.created_at).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })}
              </Text>
            </View>
          );
        }}
      />

      <View style={styles.inmatning}>
        <TextInput
          style={styles.input}
          placeholder="Skriv ett meddelande..."
          value={text}
          onChangeText={setText}
          multiline
        />
        <TouchableOpacity style={[styles.skickaKnapp, !text.trim() && styles.inaktiv]} onPress={skicka} disabled={!text.trim() || skickar}>
          <Text style={styles.skickaText}>Skicka</Text>
        </TouchableOpacity>
      </View>

      <ErbjudPassModal
        visible={erbjudVisas}
        onClose={() => setErbjudVisas(false)}
        onSkicka={skickaFörfrågan}
        skickar={skickarFörfrågan}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  passStrip: { backgroundColor: '#fff', paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  passTitel: { fontSize: 13, fontWeight: '700', color: '#2563eb', marginBottom: 6 },
  motpartRad: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  passTitelRad: { marginBottom: 0, flexShrink: 1 },
  datumRad: { flexDirection: 'row' },
  datumChip: { backgroundColor: '#eff6ff', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, borderWidth: 1, borderColor: '#bfdbfe' },
  datumChipText: { fontSize: 13, fontWeight: '700', color: '#2563eb' },
  erbjudKnapp: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#eff6ff', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#dbeafe' },
  erbjudText: { fontSize: 14, fontWeight: '600', color: '#2563eb' },
  meddelandeLista: { padding: 16, gap: 8 },
  bubbla: { maxWidth: '75%', padding: 12, borderRadius: 16, backgroundColor: '#fff', alignSelf: 'flex-start', borderBottomLeftRadius: 4 },
  mittBubbla: { alignSelf: 'flex-end', backgroundColor: '#2563eb', borderBottomLeftRadius: 16, borderBottomRightRadius: 4 },
  deras: {},
  bubblaText: { fontSize: 15, color: '#1a1a1a', lineHeight: 21 },
  mittText: { color: '#fff' },
  tid: { fontSize: 11, color: '#aaa', marginTop: 4 },
  mittTid: { color: 'rgba(255,255,255,0.7)', textAlign: 'right' },
  tom: { textAlign: 'center', color: '#999', marginTop: 40 },
  inmatning: { flexDirection: 'row', padding: 12, backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#eee', gap: 8 },
  input: { flex: 1, borderWidth: 1, borderColor: '#ddd', borderRadius: 20, paddingHorizontal: 16, paddingVertical: 8, fontSize: 15, maxHeight: 100, letterSpacing: 0 },
  skickaKnapp: { backgroundColor: '#2563eb', borderRadius: 20, paddingHorizontal: 18, justifyContent: 'center' },
  inaktiv: { backgroundColor: '#c7d2fe' },
  skickaText: { color: '#fff', fontWeight: '600' },
  tidrapportSektion: { marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderTopColor: '#e5e7eb' },
  visaAllaKnapp: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 10 },
  visaAllaText: { fontSize: 13, fontWeight: '600', color: '#2563eb' },
  rapportKort: { backgroundColor: '#fff', borderRadius: 14, padding: 16, marginTop: 12, borderWidth: 1, borderColor: '#e0e7ff' },
  rapportHuvud: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 },
  rapportRubrik: { fontSize: 15, fontWeight: '700', color: '#1a1a1a', flex: 1 },
  statusBricka: { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 },
  statusText: { fontSize: 12, fontWeight: '600' },
  rapportRader: { gap: 8, marginBottom: 14 },
  rapportRad: { flexDirection: 'row', justifyContent: 'space-between' },
  rapportEtikett: { fontSize: 14, color: '#888' },
  rapportVärde: { fontSize: 14, fontWeight: '500', color: '#1a1a1a' },
  rastRad: { fontSize: 13, color: '#6b7280', fontStyle: 'italic', marginTop: 2 },
  totalRad: { borderTopWidth: 1, borderTopColor: '#eee', paddingTop: 8, marginTop: 4 },
  totalEtikett: { fontSize: 15, fontWeight: '700', color: '#1a1a1a' },
  totalVärde: { fontSize: 15, fontWeight: '700', color: '#2563eb' },
  rapportTid: { fontSize: 11, color: '#aaa', marginTop: 10, textAlign: 'right' },
  rapportKnappar: { flexDirection: 'row', gap: 10 },
  bestridKnapp: { flex: 1, borderWidth: 1, borderColor: '#ef4444', borderRadius: 10, paddingVertical: 10, alignItems: 'center' },
  bestridText: { color: '#ef4444', fontWeight: '600', fontSize: 14 },
  godkännKnapp: { flex: 1, backgroundColor: '#16a34a', borderRadius: 10, paddingVertical: 10, alignItems: 'center' },
  godkännText: { color: '#fff', fontWeight: '600', fontSize: 14 },
  bestriddKort: { backgroundColor: '#fef2f2', borderRadius: 14, padding: 16, marginTop: 12, borderWidth: 1, borderColor: '#fecaca' },
  bestriddHuvud: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  bestriddRubrik: { fontSize: 15, fontWeight: '700', color: '#dc2626', flex: 1 },
  bestriddText: { fontSize: 15, color: '#7f1d1d', lineHeight: 21 },
  korrigeraKnapp: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderColor: '#2563eb', borderRadius: 10, paddingVertical: 10 },
  korrigeraText: { color: '#2563eb', fontWeight: '600', fontSize: 14 },
  autoNot: { fontSize: 12, color: '#9ca3af', fontStyle: 'italic', marginTop: 6 },
  avdragSektion: { backgroundColor: '#fef2f2', borderRadius: 10, padding: 10, marginTop: 8, borderWidth: 1, borderColor: '#fecaca' },
  avdragRubrik: { fontSize: 12, fontWeight: '700', color: '#991b1b', marginBottom: 6 },
  avdragRad: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 3 },
  avdragNamn: { fontSize: 13, color: '#991b1b', flex: 1 },
  avdragBelopp: { fontSize: 13, fontWeight: '700', color: '#dc2626' },
  utbetalningEtikett: { fontSize: 14, fontWeight: '700', color: '#16a34a' },
  utbetalningVärde: { fontSize: 15, fontWeight: '700', color: '#16a34a' },
  utbetalningInfo: { fontSize: 13, color: '#666', marginTop: 8 },
  modalBakgrund: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 24 },
  modalKort: { backgroundColor: '#fff', borderRadius: 16, padding: 20 },
  modalRubrik: { fontSize: 17, fontWeight: '700', color: '#1a1a1a', marginBottom: 8 },
  modalInput: { borderWidth: 1, borderColor: '#ddd', borderRadius: 10, padding: 12, fontSize: 15, minHeight: 48, textAlignVertical: 'top', marginBottom: 16 },
  modalKnappar: { flexDirection: 'row', gap: 10 },
  modalAvbryt: { flex: 1, borderWidth: 1, borderColor: '#ddd', borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  modalAvbrytText: { color: '#666', fontWeight: '600', fontSize: 15 },
  modalSkicka: { flex: 1, backgroundColor: '#2563eb', borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  modalSkickaText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  obSektion: { backgroundColor: '#fff7ed', borderRadius: 8, padding: 10, marginVertical: 4, borderWidth: 1, borderColor: '#fed7aa' },
  obRubrik: { fontSize: 12, fontWeight: '700', color: '#9a3412', marginBottom: 6 },
  obRad: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 2 },
  obIntervall: { fontSize: 13, color: '#7c2d12', flex: 1 },
  obBelopp: { fontSize: 13, fontWeight: '700', color: '#c2410c' },
});
