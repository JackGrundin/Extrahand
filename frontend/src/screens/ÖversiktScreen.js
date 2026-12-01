import { useCallback, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../api/klient';
import { useAuth } from '../context/AuthContext';
import { useAttAvsluta } from '../context/AttAvslutaContext';
import { useRealtidsPing } from '../context/RealtidsContext';
import { useLoggaRefresh } from '../components/LoggaRefresh';
import { behöverAvslutas, förstaArbetsdatum, formatDagDatum } from '../utils/datumHelper';
import { ansökanStatusVisning } from '../utils/konstanter';
import { FÄRG } from '../utils/tema';

// Företagets översiktsflik – appens motsvarighet till webbens /oversikt. Hämtar jobb,
// scheman, tidrapporter, konversationer och prenumerationsstatus parallellt och visar en
// överblick: fyra summeringskort + genvägar till kommande pass och senaste ansökningar.
// "Pass att avsluta" räknas exakt som AttAvslutaContext (passerad sluttid, ingen tidrapport,
// godkänd person) så siffran här och flikbadgen alltid säger samma sak.
export default function ÖversiktScreen({ navigation }) {
  const { användare } = useAuth();
  // Håll flikbadgen i synk med den färska siffran – samma mönster som MinaJobbScreen.
  const { setAntalAttAvsluta } = useAttAvsluta();

  const [data, setData] = useState(null);
  const [laddar, setLaddar] = useState(true);

  async function hämta() {
    // Oberoende anrop – kör parallellt med allSettled så ett fel på ett inte fäller resten.
    const [jobbRes, schemaRes, tidigareRes, rapporterRes, konvRes, prenRes] = await Promise.allSettled([
      api.minaJobb(),
      api.minaScheman(),
      api.minaTidigareJobb(),
      api.tidrapporterFörFöretag(),
      api.företagsKonversationer(),
      api.prenumerationStatus(),
    ]);

    const värde = (res) => (res.status === 'fulfilled' && Array.isArray(res.value) ? res.value : []);
    const jobb = värde(jobbRes);
    const scheman = värde(schemaRes);
    const tidigare = värde(tidigareRes);
    const rapporter = värde(rapporterRes);
    const konversationer = värde(konvRes);
    const prenumeration = prenRes.status === 'fulfilled' ? prenRes.value : null;

    // Pass att avsluta: jobb (aktiva + tidigare) utan tidrapport där sista sluttiden passerat
    // och någon godkänts – exakt AttAvslutaContext.
    const avslutadeJobbIds = new Set(rapporter.map((r) => r.jobbId).filter(Boolean));
    const antalAttAvsluta = [...jobb, ...tidigare].filter(
      (j) => !avslutadeJobbIds.has(j.id) && behöverAvslutas(j.arbetstider) && j.harGodkänd
    ).length;

    // Nya ansökningar: summan av osedda ansökningar på jobb + scheman (backend räknar per rad).
    const nyaAnsökningar =
      jobb.reduce((s, j) => s + (Number(j.nyaAnsökningar) || 0), 0) +
      scheman.reduce((s, j) => s + (Number(j.nyaAnsökningar) || 0), 0);

    // De fem närmaste aktiva enstaka jobben, sorterade på första arbetsdatum (saknat datum sist).
    const kommande = jobb
      .map((j) => ({ id: j.id, titel: j.Titel, datum: förstaArbetsdatum(j.arbetstider) }))
      .sort((a, b) => {
        if (!a.datum) return 1;
        if (!b.datum) return -1;
        return a.datum.localeCompare(b.datum);
      })
      .slice(0, 5);

    // Pågående scheman (allt utom avbrutna) – visas som undertext på Aktiva annonser-kortet.
    const aktivaScheman = scheman.filter((s) => s.status !== 'avbrutet').length;

    // De fem senaste ansökningskonversationerna – schemapassens egna konversationer filtreras
    // bort (de hör till det tillsatta schemat, inte en ny ansökan). Listan är redan nyast först.
    const senaste = konversationer.filter((k) => k.schemaPassId == null).slice(0, 5);

    setAntalAttAvsluta(antalAttAvsluta);
    setData({
      antalAktivaJobb: jobb.length,
      aktivaScheman,
      antalAttAvsluta,
      nyaAnsökningar,
      kommande,
      senaste,
      prenumeration,
    });
    setLaddar(false);
  }

  const refresh = useLoggaRefresh(hämta);

  useFocusEffect(useCallback(() => { hämta(); }, []));

  // Realtid: räkna om när en ansökan inkommer eller byter status.
  useRealtidsPing((payload) => { if (payload?.typ === 'ansokan') hämta(); });

  // Genväg till Mina annonser (aktiva fliken) där pass som behöver avslutas ligger överst –
  // appen har ingen separat avsluta-skärm, flödet bor i MinaJobbScreen.
  const tillMinaJobb = () =>
    navigation.getParent()?.navigate('MinaJobbTab', { screen: 'MinaJobb', params: { flik: 'aktiva' } });

  const idagText = new Date().toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' });

  if (laddar || !data) {
    return (
      <View style={styles.laddar}>
        <ActivityIndicator size="large" color={FÄRG.primär} />
      </View>
    );
  }

  const pro = data.prenumeration?.pro;
  const gratisPassKvar = data.prenumeration?.gratisPassKvar ?? 0;

  return (
    <View style={{ flex: 1, backgroundColor: FÄRG.bakgrund }}>
      {refresh.LoggaOverlay}
      <ScrollView
        style={styles.lista}
        contentContainerStyle={styles.innehåll}
        refreshControl={refresh.refreshControl}
        onScroll={refresh.onScroll}
        scrollEventThrottle={refresh.scrollEventThrottle}
        onLayout={refresh.onListLayout}
      >
        {/* Hälsning */}
        <Text style={styles.datum}>{idagText}</Text>
        <Text style={styles.hälsning}>Hej {användare?.namn || 'där'}!</Text>

        {/* Summeringskort i 2×2-grid */}
        <View style={styles.grid}>
          <SummeringsKort
            etikett="Aktiva annonser"
            värde={data.antalAktivaJobb}
            under={data.aktivaScheman > 0 ? `+ ${data.aktivaScheman} schema${data.aktivaScheman === 1 ? '' : 'n'}` : null}
            onPress={tillMinaJobb}
          />
          <SummeringsKort
            etikett="Pass att avsluta"
            värde={data.antalAttAvsluta}
            under={data.antalAttAvsluta > 0 ? 'Fyll i jobbade timmar' : 'Allt klart'}
            accent={data.antalAttAvsluta > 0 ? FÄRG.varning : null}
            onPress={tillMinaJobb}
          />
          <SummeringsKort
            etikett="Nya ansökningar"
            värde={data.nyaAnsökningar}
            under={data.nyaAnsökningar > 0 ? 'Vänta på svar' : 'Inga nya'}
            accent={data.nyaAnsökningar > 0 ? FÄRG.primär : null}
            onPress={tillMinaJobb}
          />
          <SummeringsKort
            etikett="Plan"
            värde={pro ? 'Pro' : String(gratisPassKvar)}
            under={pro ? 'Aktiv prenumeration' : 'gratispass kvar'}
          />
        </View>

        {/* Kommande pass */}
        <Text style={styles.sektionsRubrik}>Kommande pass</Text>
        {data.kommande.length === 0 ? (
          <TouchableOpacity
            style={styles.tomRad}
            onPress={() => navigation.getParent()?.navigate('PubliceraTab')}
            activeOpacity={0.8}
          >
            <Text style={styles.tomText}>Inga kommande pass.</Text>
            <Text style={styles.tomLänk}>Publicera ett pass →</Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.kort}>
            {data.kommande.map((p, i) => (
              <TouchableOpacity
                key={p.id}
                style={[styles.rad, i < data.kommande.length - 1 && styles.radKant]}
                onPress={() => navigation.navigate('JobbAnsokningar', { jobbId: p.id, titel: p.titel })}
                activeOpacity={0.7}
              >
                <Text style={styles.radTitel} numberOfLines={1}>{p.titel}</Text>
                <View style={styles.radHöger}>
                  {p.datum && <Text style={styles.radDatum}>{formatDagDatum(p.datum)}</Text>}
                  <Ionicons name="chevron-forward" size={16} color={FÄRG.textSvag} />
                </View>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* Senaste ansökningar */}
        <Text style={styles.sektionsRubrik}>Senaste ansökningar</Text>
        {data.senaste.length === 0 ? (
          <View style={styles.tomRad}>
            <Text style={styles.tomText}>Inga ansökningar än.</Text>
          </View>
        ) : (
          <View style={styles.kort}>
            {data.senaste.map((a, i) => {
              const status = ansökanStatusVisning(a, { ärFöretag: true });
              return (
                <TouchableOpacity
                  key={a.id}
                  style={[styles.rad, i < data.senaste.length - 1 && styles.radKant]}
                  onPress={() => navigation.navigate('Chatt', {
                    medAnvandareId: a.sokande_id,
                    ansokningId: a.id,
                    motpartNamn: a.sökandeNamn,
                  })}
                  activeOpacity={0.7}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.radTitel} numberOfLines={1}>{a.sökandeNamn || 'Okänd sökande'}</Text>
                    {a.jobbTitel && <Text style={styles.radUnder} numberOfLines={1}>{a.jobbTitel}</Text>}
                  </View>
                  {status && (
                    <View style={[styles.statusBricka, { backgroundColor: status.bg }]}>
                      <Text style={[styles.statusText, { color: status.text }]}>{status.etikett}</Text>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

// Ett summeringskort. accent färgar den tunna topplisten och siffran när något kräver
// uppmärksamhet; utan accent ritas kortet neutralt. Är onPress satt blir hela kortet klickbart.
function SummeringsKort({ etikett, värde, under, accent, onPress }) {
  const Behållare = onPress ? TouchableOpacity : View;
  return (
    <Behållare
      style={[styles.summeringsKort, accent && { borderTopColor: accent, borderTopWidth: 3 }]}
      onPress={onPress}
      activeOpacity={0.8}
    >
      <Text style={styles.kortEtikett}>{etikett}</Text>
      <Text style={[styles.kortVärde, accent && { color: accent }]}>{värde}</Text>
      {under && <Text style={styles.kortUnder}>{under}</Text>}
    </Behållare>
  );
}

const styles = StyleSheet.create({
  laddar: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: FÄRG.bakgrund },
  lista: { flex: 1 },
  innehåll: { padding: 16, paddingBottom: 32 },

  datum: { fontSize: 13, fontWeight: '600', color: FÄRG.textSvag, textTransform: 'capitalize' },
  hälsning: { fontSize: 24, fontWeight: '700', color: FÄRG.text, marginTop: 2, marginBottom: 20, letterSpacing: -0.3 },

  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  summeringsKort: {
    width: '48%',
    backgroundColor: FÄRG.yta,
    borderRadius: 14,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: FÄRG.kant,
    shadowColor: '#0f172a',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  kortEtikett: { fontSize: 12, fontWeight: '700', color: FÄRG.textSvag, textTransform: 'uppercase', letterSpacing: 0.5 },
  kortVärde: { fontSize: 30, fontWeight: '700', color: FÄRG.text, marginTop: 8, letterSpacing: -0.5 },
  kortUnder: { fontSize: 12, color: FÄRG.textDämpad, marginTop: 6 },

  sektionsRubrik: { fontSize: 17, fontWeight: '700', color: FÄRG.text, marginTop: 20, marginBottom: 10 },

  kort: {
    backgroundColor: FÄRG.yta,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: FÄRG.kant,
    overflow: 'hidden',
  },
  rad: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, gap: 12 },
  radKant: { borderBottomWidth: 1, borderBottomColor: FÄRG.kant },
  radTitel: { flex: 1, fontSize: 15, fontWeight: '600', color: FÄRG.text },
  radUnder: { fontSize: 13, color: FÄRG.textDämpad, marginTop: 2 },
  radHöger: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  radDatum: { fontSize: 13, fontWeight: '600', color: FÄRG.primär },

  statusBricka: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  statusText: { fontSize: 12, fontWeight: '700' },

  tomRad: {
    backgroundColor: FÄRG.yta,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: FÄRG.kant,
    padding: 20,
    alignItems: 'center',
    gap: 6,
  },
  tomText: { fontSize: 14, color: FÄRG.textDämpad },
  tomLänk: { fontSize: 14, fontWeight: '700', color: FÄRG.primär },
});
