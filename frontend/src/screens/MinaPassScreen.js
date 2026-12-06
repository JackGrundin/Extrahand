import { useCallback, useRef, useState } from 'react';
import { View, Text, SectionList, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api, felText } from '../api/klient';
import { useRealtidsPing } from '../context/RealtidsContext';
import { useNyaPass } from '../context/NyaPassContext';
import { useAppStateAktiv } from '../utils/useAppStateAktiv';
import { useLoggaRefresh } from '../components/LoggaRefresh';
import HandlingsKnapp from '../components/HandlingsKnapp';
import RollBrickor from '../components/RollBrickor';
import SkeletonLista from '../components/SkeletonKort';
import TomtTillstånd from '../components/TomtTillstånd';

import { parsaArbetstider, formatDagMedTid, formatBricka, passSlutTidpunkt, förstaArbetsdatum } from '../utils/datumHelper';

// Ett pass räknas som genomfört när dess sista sluttid redan passerat, eller när
// företaget skapat en tidrapport för passet. Vi jämför mot exakt sluttidpunkt (samma
// logik som företagssidans behöverAvslutas) så att ett pass flyttas till "Genomförda"
// så snart det tagit slut – även samma dag. Saknas datum och tidrapport är passet kommande.
function ärGenomfört(ansökan) {
  if (ansökan.rapportStatus != null) return true;
  const slut = passSlutTidpunkt(ansökan.arbetstider);
  return slut != null && slut.getTime() < Date.now();
}

// Gruppera på ARBETSDATUM, inte på när ansökan skapades. Ett schema tilldelas i en enda
// transaktion, så alla dess pass har samma created_at – utan detta skulle hela sommaren
// hamna under den månad personen godkändes. Faller tillbaka på created_at för pass som
// saknar datum.
function grupperaPerMånad(pass) {
  const grupper = {};
  pass.forEach(p => {
    const arbetsdatum = förstaArbetsdatum(p.arbetstider);
    const datum = arbetsdatum ? new Date(arbetsdatum + 'T12:00:00') : new Date(p.created_at);
    const nyckel = datum.toLocaleDateString('sv-SE', { year: 'numeric', month: 'long' });
    if (!grupper[nyckel]) grupper[nyckel] = { titel: nyckel, sortering: datum.getTime(), data: [] };
    grupper[nyckel].data.push(p);
  });
  return Object.values(grupper).sort((a, b) => a.sortering - b.sortering);
}

export default function MinaPassScreen({ navigation }) {
  const [ansökningar, setAnsökningar] = useState([]);
  const [laddar, setLaddar] = useState(true);
  const [aktivFlik, setAktivFlik] = useState('kommande');
  // Vilket enstaka pass som just nu hämtar sitt jobb inför navigering till JobbDetalj.
  // Spärrar dubbeltryck och ger möjlighet till laddningskänsla på kortet.
  const [öppnarId, setÖppnarId] = useState(null);

  // Orange prick på nyss godkända pass. nyaPassIds kommer från NyaPassContext (räknas på
  // navigatornivå vid godkännande-ping); vi fryser den aktuella mängden i en ref så prickarna
  // syns kvar under besöket även efter att vi släckt flikbadgen med markeraPassSedda.
  const { nyaPassIds, markeraPassSedda } = useNyaPass();
  const nyaPassIdsRef = useRef(nyaPassIds);
  nyaPassIdsRef.current = nyaPassIds;
  const [visadeNyaIds, setVisadeNyaIds] = useState(() => new Set());

  async function hämta() {
    try {
      const data = await api.minaAnsökningar();
      setAnsökningar(data);
    } catch (fel) {
      console.error(fel);
    } finally {
      setLaddar(false);
    }
  }

  const refresh = useLoggaRefresh(hämta);

  useFocusEffect(useCallback(() => { hämta(); }, []));

  // När skärmen öppnas: frys vilka pass som är "nya" just nu (för prickarna) och släck sedan
  // flikbadgen. Prickarna ligger kvar under besöket tack vare visadeNyaIds; nästa gång är
  // passen redan markerade som sedda och ingen prick visas.
  useFocusEffect(useCallback(() => {
    setVisadeNyaIds(new Set(nyaPassIdsRef.current.map(String)));
    markeraPassSedda();
  }, [markeraPassSedda]));

  // Realtid: passlistan uppdateras direkt vid statusändringar och nya tidrapporter
  useRealtidsPing(() => { hämta(); });

  // Bara till för att tvinga fram en omrendering – värdet läses aldrig.
  const [, setTick] = useState(0);

  // ärGenomfört jämför sluttiden mot Date.now() VID RENDERING. Ligger skärmen öppen över
  // ett passslut flyttas passet annars inte förrän användaren drar ned eller byter flik.
  // En tom state-bump räcker: datan har inte ändrats, bara klockan, så ingen hämtning
  // behövs. Intervallet ligger i useFocusEffect så timern rivs när skärmen lämnas och
  // inget snurrar i bakgrunden. Minutupplösning matchar sluttidernas HH:MM – tätare
  // intervall kan inte flytta något tidigare.
  useFocusEffect(useCallback(() => {
    const intervall = setInterval(() => setTick(t => t + 1), 60_000);
    return () => clearInterval(intervall);
  }, []));

  // Timern står still medan appen ligger i bakgrunden (JS suspenderas på iOS), och under
  // tiden kan cron ha hunnit skapa tidrapporter – rapportStatus är den andra halvan av
  // ärGenomfört. Vid återkomst hämtas därför på riktigt i stället för att bara ticka.
  useAppStateAktiv(() => { hämta(); });

  const godkända = ansökningar.filter(a => a.status === 'godkänd');
  // Godkända pass delas i tre ömsesidigt uteslutande högar. ärGenomfört betyder att
  // passet är över (sista sluttiden passerat) ELLER att en tidrapport finns.
  //
  // Ett schema ger både en annons-ansökan (alla datum, inget schemaPassId) och en ansökan
  // per pass. Under Kommande visas bara det samlade schemakortet, så ett sommarjobb inte
  // fyller listan med 60 rader. Under Att avsluta och Genomförda visas i stället varje
  // pass för sig, med sin egen tidrapport – och då döljs det samlade kortet.
  const kommande = godkända
    .filter(a => !ärGenomfört(a))
    .filter(a => !a.schemaPassId)
    // Närmaste pass överst. Sorteringen går på MINSTA arbetsdatumet, samma värde som
    // månadsgrupperingen ovan använder – tidigare lästes arrayens första element, och
    // eftersom arbetstider inte är garanterat sorterade kunde ett kort hamna i
    // juni-sektionen men sorteras som om det började i augusti. ISO-datum jämförs som
    // strängar; ingen Date behövs och tidszonen kan inte störa. Pass utan datum sist.
    .sort((a, b) => {
      const datumA = förstaArbetsdatum(a.arbetstider);
      const datumB = förstaArbetsdatum(b.arbetstider);
      if (!datumA && !datumB) return 0;
      if (!datumA) return 1;
      if (!datumB) return -1;
      return datumA < datumB ? -1 : datumA > datumB ? 1 : 0;
    });
  // Att avsluta: passet är över men har ännu ingen godkänd tidrapport – det kan sakna
  // rapport helt (väntar på att företaget rapporterar), eller ha en som väntar/bestridits.
  const attAvsluta = godkända
    .filter(a => ärGenomfört(a) && a.rapportStatus !== 'godkänd')
    .filter(a => !(a.schemaId && !a.schemaPassId));
  // Genomförda: enbart pass med godkänd tidrapport – klart och utbetalt.
  const genomförda = godkända
    .filter(a => a.rapportStatus === 'godkänd')
    .filter(a => !(a.schemaId && !a.schemaPassId));

  const aktivLista = aktivFlik === 'kommande' ? kommande
    : aktivFlik === 'avsluta' ? attAvsluta
    : genomförda;
  const sektioner = grupperaPerMånad(aktivLista);

  return (
    <View style={{ flex: 1, backgroundColor: '#f8fafc' }}>
      {refresh.LoggaOverlay}
      <View style={styles.flikar}>
        <TouchableOpacity
          style={[styles.flik, aktivFlik === 'avsluta' && styles.flikAktiv]}
          onPress={() => setAktivFlik('avsluta')}
          activeOpacity={0.8}
        >
          {/* Antalet visas bara när det finns pass att avsluta – annars står bara etiketten. */}
          <Text style={[styles.flikText, aktivFlik === 'avsluta' && styles.flikTextAktiv]}>
            Att avsluta{attAvsluta.length > 0 ? ` (${attAvsluta.length})` : ''}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.flik, aktivFlik === 'kommande' && styles.flikAktiv]}
          onPress={() => setAktivFlik('kommande')}
          activeOpacity={0.8}
        >
          <Text style={[styles.flikText, aktivFlik === 'kommande' && styles.flikTextAktiv]}>
            Kommande ({kommande.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.flik, aktivFlik === 'genomförda' && styles.flikAktiv]}
          onPress={() => setAktivFlik('genomförda')}
          activeOpacity={0.8}
        >
          <Text style={[styles.flikText, aktivFlik === 'genomförda' && styles.flikTextAktiv]}>
            Genomförda ({genomförda.length})
          </Text>
        </TouchableOpacity>
      </View>

      {laddar ? (
        <SkeletonLista style={styles.lista} />
      ) : (
      <SectionList
        sections={sektioner}
        keyExtractor={(item) => item.id}
        removeClippedSubviews={true}
        maxToRenderPerBatch={10}
        windowSize={5}
        initialNumToRender={8}
        contentContainerStyle={styles.lista}
        refreshControl={refresh.refreshControl}
        onScroll={refresh.onScroll}
        scrollEventThrottle={refresh.scrollEventThrottle}
        onLayout={refresh.onListLayout}
        renderSectionHeader={({ section }) => (
          <Text style={styles.månadRubrik}>{section.titel.toUpperCase()}</Text>
        )}
        ListEmptyComponent={
          aktivFlik === 'kommande' ? (
            <TomtTillstånd
              ikon="calendar-outline"
              rubrik="Du har inga kommande pass ännu"
              text="Sök och ansök till jobb – godkända pass hamnar här."
            />
          ) : aktivFlik === 'avsluta' ? (
            <TomtTillstånd
              ikon="time-outline"
              rubrik="Inga pass att avsluta"
              text="Pass som väntar på att företaget rapporterar hamnar här."
            />
          ) : (
            <TomtTillstånd
              ikon="checkmark-done-outline"
              rubrik="Inga genomförda pass ännu"
              text="Här samlas pass du har jobbat klart."
            />
          )
        }
        renderItem={({ item }) => {
          const schema = parsaArbetstider(item.arbetstider);
          const dagar = schema ? schema.filter(d => d?.datum) : [];
          const allaDatum = dagar.map(d => d.datum);
          const bricka = allaDatum.length > 0
            ? formatBricka(allaDatum)
            : (() => { const d = new Date(item.created_at); return { rader: [String(d.getDate()), d.toLocaleDateString('sv-SE', { month: 'short' })], variant: 'dag' }; })();
          const visaDagar = dagar.slice(0, 3);
          const fler = dagar.length > 3 ? dagar.length - 3 : 0;
          const ärSchemaKort = item.schemaId != null && item.schemaPassId == null;
          // Knappen längst ned öppnar chatt/schema som förut.
          const öppna = () => ärSchemaKort
            ? navigation.navigate('SchemaDetalj', { schemaId: item.schemaId })
            : navigation.navigate('Chatt', { ansokningId: item.id });
          // Kortkroppen öppnar passets detalj. Ett schema (annons-ansökan eller genomfört
          // pass) har sin SchemaDetalj; ett enstaka pass pekar på jobbdetaljen. JobbDetalj
          // kräver ett helt jobb-objekt, så vi hämtar det vid tryck – materialiserade
          // schemapass har inget öppningsbart annons-jobb (GET /jobb/:id ger 404) och går
          // därför aldrig den vägen.
          const öppnaDetalj = async () => {
            if (item.schemaId != null) {
              navigation.navigate('SchemaDetalj', { schemaId: item.schemaId });
              return;
            }
            if (öppnarId != null) return;
            setÖppnarId(item.id);
            try {
              const jobb = await api.hämtaJobbId(item.jobb_id);
              navigation.navigate('JobbDetalj', { jobb: { ...jobb, foretagNamn: item.foretagNamn } });
            } catch (fel) {
              Alert.alert('Fel', felText(fel));
            } finally {
              setÖppnarId(null);
            }
          };
          return (
            <TouchableOpacity style={styles.kort} onPress={öppnaDetalj} activeOpacity={0.85}>
              <View style={styles.datumRad}>
                <View style={styles.datumBricka}>
                  {/* Perioden ritas med två jämnstora rader. Dag-varianten behåller sin
                      stora siffra över en liten månadsrad. */}
                  {bricka.rader.map((rad, i) => (
                    <Text
                      key={i}
                      style={
                        bricka.variant === 'period' ? styles.datumPeriod
                          : i === 0 ? styles.datumDag
                          : styles.datumMån
                      }
                    >{rad}</Text>
                  ))}
                </View>
                <View style={styles.passInfo}>
                  <View style={styles.titelRad}>
                    {visadeNyaIds.has(String(item.id)) && <View style={styles.nyPrick} />}
                    <Text style={styles.passTitel} numberOfLines={1}>{item.jobbTitel ?? 'Jobb'}</Text>
                    {ärSchemaKort && (
                      <View style={styles.schemaBricka}>
                        <Text style={styles.schemaBrickaText}>Schema</Text>
                      </View>
                    )}
                  </View>
                  {item.foretagId ? (
                    <TouchableOpacity
                      onPress={() => navigation.navigate('FöretagsProfil', { foretagId: item.foretagId })}
                      activeOpacity={0.7}
                      style={{ alignSelf: 'flex-start' }}
                    >
                      <Text style={styles.passForetag} numberOfLines={1}>{item.foretagNamn ?? 'Okänt företag'}</Text>
                    </TouchableOpacity>
                  ) : (
                    <Text style={styles.passForetag} numberOfLines={1}>{item.foretagNamn ?? 'Okänt företag'}</Text>
                  )}
                  {/* Vilken avdelning personen är bokad på. Rollen ligger per dag i
                      arbetstider; det samlade schemakortet visar alla förekommande, ett
                      enskilt pass sin egen. */}
                  {(() => {
                    const roller = [...new Set((schema ?? []).map(d => d.kategori).filter(Boolean))];
                    return roller.length > 0
                      ? <RollBrickor roller={roller} max={2} style={{ marginTop: 4 }} />
                      : null;
                  })()}
                  {/* Schemakortets bricka visar redan hela perioden – där räcker antalet
                      pass. För ett vanligt pass visas varje dag med datum OCH tider, så man
                      ser när passet börjar och slutar utan att öppna detaljvyn. Datumen kan
                      vara utspridda (15, 18, 22 jun), så listan är mer sann än ett spann. */}
                  {ärSchemaKort ? (
                    allaDatum.length > 0 ? (
                      <View style={styles.passDetaljer}>
                        <Text style={styles.passDetalj}>{allaDatum.length} pass</Text>
                      </View>
                    ) : null
                  ) : dagar.length > 0 ? (
                    <View style={styles.passDetaljer}>
                      {visaDagar.map((d, i) => (
                        <Text key={i} style={styles.passDetalj}>{formatDagMedTid(d)}</Text>
                      ))}
                      {fler > 0 && <Text style={styles.passDetalj}>+{fler} till</Text>}
                    </View>
                  ) : item.antalDagar != null ? (
                    <View style={styles.passDetaljer}>
                      <Text style={styles.passDetalj}>{item.antalDagar} dag{item.antalDagar !== 1 ? 'ar' : ''}</Text>
                    </View>
                  ) : null}
                </View>
              </View>
              <HandlingsKnapp
                text={ärSchemaKort ? 'Visa schema →' : 'Öppna chatt →'}
                onPress={öppna}
              />
            </TouchableOpacity>
          );
        }}
      />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flikar: { flexDirection: 'row', backgroundColor: '#fff', padding: 12, gap: 8, borderBottomWidth: 1, borderBottomColor: '#eee' },
  flik: { flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: 'center', backgroundColor: '#f3f4f6' },
  flikAktiv: { backgroundColor: '#2563eb' },
  flikText: { fontSize: 14, fontWeight: '600', color: '#6b7280' },
  flikTextAktiv: { color: '#fff' },

  lista: { padding: 16, paddingBottom: 32 },
  månadRubrik: { fontSize: 12, fontWeight: '700', color: '#9ca3af', letterSpacing: 1, marginTop: 16, marginBottom: 8 },

  kort: { backgroundColor: '#fff', borderRadius: 12, padding: 14, marginBottom: 10, shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 4, elevation: 2 },
  datumRad: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
  // flexShrink: 0 – brickan växer efter innehållet och ska inte kunna tryckas ihop av en
  // lång titel bredvid.
  datumBricka: { minWidth: 44, flexShrink: 0, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, backgroundColor: '#eff6ff', alignItems: 'center', justifyContent: 'center' },
  datumDag: { fontSize: 18, fontWeight: '700', color: '#2563eb', lineHeight: 22 },
  datumMån: { fontSize: 10, color: '#2563eb', fontWeight: '600', textTransform: 'uppercase' },
  // Periodens båda rader, mitt emellan datumDag och datumMån. Ingen versalisering –
  // månadsnamnet står i gemener i '15 jun'.
  datumPeriod: { fontSize: 13, fontWeight: '700', color: '#2563eb', lineHeight: 17 },
  passInfo: { flex: 1 },
  titelRad: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  // Orange prick på nyss godkänt pass – samma som chattlistans tidrapportPrick.
  nyPrick: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#ea580c' },
  passTitel: { fontSize: 15, fontWeight: '600', color: '#1a1a1a', flexShrink: 1 },
  schemaBricka: { backgroundColor: '#eff6ff', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  schemaBrickaText: { fontSize: 11, fontWeight: '700', color: '#2563eb' },
  passForetag: { fontSize: 13, color: '#888', marginTop: 2 },
  passDetaljer: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  passDetalj: { fontSize: 12, color: '#6b7280', backgroundColor: '#f3f4f6', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  timmarBricka: { backgroundColor: '#dcfce7', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  timmarText: { fontSize: 13, fontWeight: '700', color: '#16a34a' },

  tomContainer: { alignItems: 'center', marginTop: 60 },
  tomText: { fontSize: 16, color: '#999' },
});
