import { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, ActivityIndicator, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../api/klient';
import { useRealtidsPing } from '../context/RealtidsContext';
import { useLoggaRefresh } from '../components/LoggaRefresh';
import MånadsKalender from '../components/MånadsKalender';
import VeckoRutnät, { måndagIVeckan } from '../components/VeckoRutnät';
import HittaErsättareModal from '../components/HittaErsättareModal';
import { datumTillIso, formatDagDatum, veckodagsNamn } from '../utils/datumHelper';
import { rollFärg, frånvaroOrsakEtikett } from '../utils/konstanter';

// Grupperar dagens pass per roll. Rubriken visas ALLTID för en namngiven roll, även när
// dagen bara har en – tidigare krävdes två roller, vilket gjorde att rollen i praktiken
// aldrig syntes för ett schema med en avdelning.
//
// Pass utan roll hamnar i en grupp utan rubrik i stället för under en påhittad
// "Övrigt"-rubrik: ett schema där ingen roll angetts ska inte få en meningslös rubrik
// över varje dag.
//
// Ordningen MÅSTE vara densamma som rollerFörDag i components/MånadsKalender.js, annars
// radar kalenderns prickar och den här listan upp rollerna olika för samma dag.
function grupperaPerKategori(pass) {
  const grupper = {};
  for (const p of pass) {
    const kategori = p.kategori || null;
    (grupper[kategori ?? ''] ??= { kategori, pass: [] }).pass.push(p);
  }
  return Object.values(grupper).sort((a, b) => {
    if (!a.kategori) return 1;   // namnlösa sist
    if (!b.kategori) return -1;
    return a.kategori.localeCompare(b.kategori, 'sv');
  });
}

// Rollerna i den visade månaden, vanligast först. Matar förklaringsraden som kopplar
// kalenderns färgprickar till namn – utan den är färgerna obegripliga.
function rollerIMånaden(pass, år, månad) {
  const prefix = `${år}-${String(månad + 1).padStart(2, '0')}`;
  const antal = {};
  for (const p of pass) {
    if (!p.datum?.startsWith(prefix) || !p.kategori) continue;
    antal[p.kategori] = (antal[p.kategori] || 0) + 1;
  }
  return Object.entries(antal)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'sv'))
    .map(([namn, n]) => ({ namn, antal: n, färg: rollFärg(namn) }));
}

// Räknar dagar som är bemannade respektive väntar på personal. En dag med både och räknas
// i BÅDA talen – den är delvis bemannad, och att tvinga in den i ett av talen skulle dölja
// att där finns pass kvar att tillsätta.
function räknaDagar(passPerDatum, år, månad) {
  const prefix = `${år}-${String(månad + 1).padStart(2, '0')}`;
  let bemannade = 0;
  let väntande = 0;
  for (const [datum, dagensPass] of Object.entries(passPerDatum)) {
    if (!datum.startsWith(prefix)) continue;
    if (dagensPass.some(p => p.personId != null)) bemannade += 1;
    if (dagensPass.some(p => p.personId == null)) väntande += 1;
  }
  return { bemannade, väntande };
}

// Företagets bemanningsöversikt: vilka dagar de har personal och vem som jobbar när.
// Hämtar tre månader åt gången (föregående, visad, nästa) så att grannmånadernas data
// redan finns medan en ny hämtning pågår. Varje månadsbyte hämtar om – marginalen ger
// överlappande data, inte färre anrop.
export default function SchemaKalenderScreen({ navigation }) {
  const idag = new Date();
  const [år, setÅr] = useState(idag.getFullYear());
  const [månad, setMånad] = useState(idag.getMonth());
  const [valtDatum, setValtDatum] = useState(datumTillIso(idag));
  const [läge, setLäge] = useState('kalender'); // 'kalender' | 'vecka'
  const [valdVecka, setValdVecka] = useState(() => måndagIVeckan(idag));
  const [pass, setPass] = useState([]);
  const [laddar, setLaddar] = useState(true);
  // Passet företaget söker ersättare till (öppnar HittaErsättareModal).
  const [ersättarePass, setErsättarePass] = useState(null);

  const hämta = useCallback(async () => {
    try {
      // Från första dagen i föregående månad till sista dagen i nästa.
      const från = datumTillIso(new Date(år, månad - 1, 1));
      const till = datumTillIso(new Date(år, månad + 2, 0));
      setPass(await api.schemaKalender(från, till));
    } catch (fel) {
      console.error('Kalender fel:', fel);
    } finally {
      setLaddar(false);
    }
  }, [år, månad]);

  const refresh = useLoggaRefresh(hämta);

  useEffect(() => { hämta(); }, [hämta]);
  // Filtrera på 'ansokan': hämta() drar tre månaders kalenderdata, och ska inte köras om
  // för varje chattping. Samma resonemang som i MinaJobbScreen.
  useRealtidsPing((payload) => { if (payload?.typ === 'ansokan' || payload?.typ === 'pass-status') hämta(); });

  // Tryck på ett passkort öppnar chatten med personen direkt. Finns ingen aktiv chatt
  // (inga utbytta meddelanden) går vi till personens profil, där chatten kan startas.
  async function öppnaPerson(p) {
    // Obemannat pass: ingen person att chatta med – behåll schemavyn.
    if (p.personId == null) {
      if (p.schemaId) navigation.navigate('SchemaDetalj', { schemaId: p.schemaId });
      return;
    }
    try {
      const konv = await api.hämtaKonversation(p.personId);
      if (konv?.meddelanden?.length > 0) {
        navigation.navigate('Chatt', {
          medAnvandareId: p.personId,
          motpartNamn: p.personNamn,
          ansokningId: konv.aktivAnsokanId,
        });
      } else {
        navigation.navigate('SökanadeProfil', { sokandeId: p.personId, ansokningId: konv?.aktivAnsokanId ?? undefined });
      }
    } catch (fel) {
      console.error('Kunde inte avgöra chattstatus:', fel);
      navigation.navigate('SökanadeProfil', { sokandeId: p.personId });
    }
  }

  // Öppnar ersättarmodalen förifylld från frånvaropassets data (adress/plats följer med i
  // kalenderpayloaden just för detta).
  function öppnaErsättare(p) {
    setErsättarePass({
      schemaId: p.schemaId,
      passId: p.passId,
      titel: p.titel,
      kategori: p.kategori,
      timlon: p.timlon,
      datum: p.datum,
      starttid: p.starttid,
      sluttid: p.sluttid,
      adress: p.adress,
      plats: p.plats,
      obTillagg: [],
    });
  }

  const passPerDatum = useMemo(() => {
    const grupper = {};
    for (const p of pass) (grupper[p.datum] ??= []).push(p);
    return grupper;
  }, [pass]);

  function bytMånad(steg) {
    const ny = new Date(år, månad + steg, 1);
    setÅr(ny.getFullYear());
    setMånad(ny.getMonth());
    // Valt datum MÅSTE följa med. Annars matchar ingen dag i den nya månaden och kalendern
    // ser omarkerad ut, samtidigt som dagslistan står kvar på den gamla dagen. Landar man i
    // innevarande månad väljs idag, annars den 1:a.
    const nu = new Date();
    const ärDennaMånad = ny.getFullYear() === nu.getFullYear() && ny.getMonth() === nu.getMonth();
    setValtDatum(datumTillIso(ärDennaMånad ? nu : ny));
  }

  // Byter vecka i veckorutnätet. Ligger den nya veckans måndag i en annan månad än den visade
  // uppdateras år/månad också, så hämta() refetchar och veckan alltid ryms i det hämtade
  // tremånadersfönstret (prev → next). Utan det blir cellerna tomma så fort veckan lämnar det.
  function bytVecka(nyMåndag) {
    setValdVecka(nyMåndag);
    if (nyMåndag.getFullYear() !== år || nyMåndag.getMonth() !== månad) {
      setÅr(nyMåndag.getFullYear());
      setMånad(nyMåndag.getMonth());
    }
  }

  // Växlar vy. Vid byte till veckoläget utgår vi från den dag som är vald i månadsvyn.
  function växlaLäge(nyttLäge) {
    if (nyttLäge === 'vecka') setValdVecka(måndagIVeckan(new Date(valtDatum + 'T12:00:00')));
    setLäge(nyttLäge);
  }

  const rollerIVisadMånad = useMemo(() => rollerIMånaden(pass, år, månad), [pass, år, månad]);
  const dagensPass = passPerDatum[valtDatum] ?? [];
  const { bemannade, väntande } = useMemo(
    () => räknaDagar(passPerDatum, år, månad),
    [passPerDatum, år, månad]
  );

  if (laddar) return <ActivityIndicator style={{ flex: 1 }} size="large" />;

  return (
    <>
    {refresh.LoggaOverlay}
    <ScrollView
      style={styles.container}
      refreshControl={refresh.refreshControl}
      onScroll={refresh.onScroll}
      scrollEventThrottle={refresh.scrollEventThrottle}
      onLayout={refresh.onListLayout}
    >
      {/* Vy-växling: månadskalender eller veckorutnät (speglar webbens /kalender-toggle). */}
      <View style={styles.lägeRad}>
        {[['kalender', 'Kalender'], ['vecka', 'Vecka']].map(([värde, etikett]) => (
          <TouchableOpacity
            key={värde}
            style={[styles.lägeKnapp, läge === värde && styles.lägeKnappAktiv]}
            onPress={() => växlaLäge(värde)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityState={{ selected: läge === värde }}
          >
            <Text style={[styles.lägeText, läge === värde && styles.lägeTextAktiv]}>{etikett}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {läge === 'vecka' ? (
        <VeckoRutnät
          pass={pass}
          valdVecka={valdVecka}
          onBytVecka={bytVecka}
          onTryckPass={öppnaPerson}
          idagIso={datumTillIso(idag)}
        />
      ) : (
      <>
      <MånadsKalender
        år={år}
        månad={månad}
        passPerDatum={passPerDatum}
        valtDatum={valtDatum}
        onVäljDag={setValtDatum}
        onBytMånad={bytMånad}
      />

      {/* Förklaring till kalenderns färgprickar. Utan den säger färgerna ingenting, och
          färgen får aldrig vara enda signalen. */}
      {rollerIVisadMånad.length > 0 && (
        <View style={styles.förklaring}>
          {rollerIVisadMånad.map(r => (
            <View key={r.namn} style={styles.förklaringPost}>
              <View style={[styles.förklaringPrick, { backgroundColor: r.färg }]} />
              <Text style={styles.förklaringText}>{r.namn}</Text>
              <Text style={styles.förklaringAntal}>{r.antal}</Text>
            </View>
          ))}
        </View>
      )}

      <View style={styles.sammanfattning}>
        <Ionicons name="people-outline" size={16} color="#2563eb" accessible={false} importantForAccessibility="no" />
        <Text style={styles.sammanfattningText}>
          {bemannade === 0 && väntande === 0
            ? 'Inga pass inbokade den här månaden'
            : [
                bemannade > 0 && `${bemannade} ${bemannade === 1 ? 'dag' : 'dagar'} bemannade`,
                väntande > 0 && `${väntande} ${väntande === 1 ? 'dag' : 'dagar'} väntar på personal`,
              ].filter(Boolean).join(' · ')}
        </Text>
      </View>

      <View style={styles.dagSektion}>
        <Text style={styles.dagRubrik}>
          {veckodagsNamn(valtDatum)} {formatDagDatum(valtDatum)}
        </Text>

        {dagensPass.length === 0 ? (
          <Text style={styles.tomText}>Ingen personal inbokad den här dagen.</Text>
        ) : (
          // Grupperat per roll så att företaget ser vilka avdelningar som är bemannade –
          // det är hela poängen med kategori per pass.
          grupperaPerKategori(dagensPass).map(grupp => (
            <View key={grupp.kategori ?? 'utan-roll'}>
              {grupp.kategori && (
                <View style={styles.kategoriRubrikRad}>
                  <View style={[styles.kategoriPrick, { backgroundColor: rollFärg(grupp.kategori) }]} />
                  <Text style={[styles.kategoriRubrik, { color: rollFärg(grupp.kategori) }]}>
                    {grupp.kategori}
                  </Text>
                  <Text style={styles.kategoriAntal}>{grupp.pass.length} st</Text>
                </View>
              )}
              {grupp.pass.map((p, i) => (
                <TouchableOpacity
                  key={`${p.datum}-${p.personId}-${i}`}
                  style={styles.passKort}
                  onPress={() => öppnaPerson(p)}
                  activeOpacity={0.7}
                >
                  <View style={styles.passHuvud}>
                    <Text style={[styles.passNamn, !p.personNamn && styles.passNamnTom]}>
                      {p.personNamn ?? 'Ej tillsatt'}
                    </Text>
                    {p.status === 'rapporterad' && (
                      <View style={styles.genomfördBricka}>
                        <Text style={styles.genomfördText}>Genomfört</Text>
                      </View>
                    )}
                    {p.status === 'frånvaro' && (
                      <View style={styles.frånvaroBricka}>
                        <Text style={styles.frånvaroBrickaText}>Frånvaro</Text>
                      </View>
                    )}
                  </View>
                  <View style={styles.passRad}>
                    <Ionicons name="time-outline" size={14} color="#6b7280" accessible={false} importantForAccessibility="no" />
                    <Text style={styles.passTid}>{p.starttid ?? '–'} – {p.sluttid ?? '–'}</Text>
                    <View style={{ flex: 1 }} />
                    <Ionicons name="chevron-forward" size={16} color="#c7ccd4" accessible={false} importantForAccessibility="no" />
                  </View>
                  {p.titel ? <Text style={styles.passTitel} numberOfLines={1}>{p.titel}</Text> : null}

                  {p.status === 'frånvaro' && (
                    <View style={styles.frånvaroFot}>
                      <Text style={styles.frånvaroOrsakText}>
                        {frånvaroOrsakEtikett(p.franvaroOrsak)}
                        {p.aterstallningBegärd ? ' · vill ångra' : ''}
                      </Text>
                      <TouchableOpacity style={styles.ersättareKnapp} onPress={() => öppnaErsättare(p)} activeOpacity={0.7}>
                        <Ionicons name="person-add-outline" size={14} color="#fff" />
                        <Text style={styles.ersättareKnappText}>Hitta ersättare</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </TouchableOpacity>
              ))}
            </View>
          ))
        )}
      </View>
      </>
      )}

      <View style={{ height: 32 }} />
    </ScrollView>

    <HittaErsättareModal
      visible={!!ersättarePass}
      onStäng={() => setErsättarePass(null)}
      onKlar={() => {
        setErsättarePass(null);
        hämta();
      }}
      data={ersättarePass}
    />
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },

  lägeRad: { flexDirection: 'row', alignSelf: 'center', margin: 12, padding: 3, backgroundColor: '#fff', borderRadius: 999, borderWidth: 1, borderColor: '#e5e7eb' },
  lägeKnapp: { paddingHorizontal: 18, paddingVertical: 7, borderRadius: 999 },
  lägeKnappAktiv: { backgroundColor: '#2563eb' },
  lägeText: { fontSize: 13, fontWeight: '700', color: '#6b7280' },
  lägeTextAktiv: { color: '#fff' },

  sammanfattning: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderTopColor: '#f0f0f0' },
  sammanfattningText: { fontSize: 13, color: '#6b7280', flex: 1 },

  dagSektion: { padding: 16 },
  dagRubrik: { fontSize: 15, fontWeight: '700', color: '#1a1a1a', marginBottom: 12, textTransform: 'capitalize' },
  tomText: { fontSize: 14, color: '#9ca3af', fontStyle: 'italic' },
  kategoriRubrikRad: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6, marginBottom: 8 },
  kategoriPrick: { width: 7, height: 7, borderRadius: 4 },
  kategoriRubrik: { flex: 1, fontSize: 12, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase' },
  kategoriAntal: { fontSize: 12, color: '#9ca3af' },

  förklaring: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, backgroundColor: '#fff', paddingHorizontal: 16, paddingBottom: 12 },
  förklaringPost: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  förklaringPrick: { width: 8, height: 8, borderRadius: 4 },
  förklaringText: { fontSize: 12, color: '#374151', fontWeight: '600' },
  förklaringAntal: { fontSize: 11, color: '#9ca3af' },

  passKort: { backgroundColor: '#fff', borderRadius: 12, padding: 14, marginBottom: 10, shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 4, elevation: 2 },
  passHuvud: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  passNamn: { fontSize: 15, fontWeight: '600', color: '#1a1a1a', flex: 1 },
  passNamnTom: { color: '#9ca3af', fontStyle: 'italic' },
  genomfördBricka: { backgroundColor: '#dcfce7', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  genomfördText: { fontSize: 11, fontWeight: '700', color: '#16a34a' },
  frånvaroBricka: { backgroundColor: '#fef3c7', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  frånvaroBrickaText: { fontSize: 11, fontWeight: '700', color: '#b45309' },
  frånvaroFot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 10 },
  frånvaroOrsakText: { fontSize: 12, color: '#b45309', fontWeight: '600', flexShrink: 1 },
  ersättareKnapp: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#2563eb', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  ersättareKnappText: { fontSize: 13, color: '#fff', fontWeight: '700' },
  passRad: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  passTid: { fontSize: 14, color: '#374151' },
  passTitel: { fontSize: 13, color: '#9ca3af', marginTop: 4 },
});
