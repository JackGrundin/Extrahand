import { useCallback, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, StyleSheet, ActivityIndicator, Alert, Linking } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { api, felText } from '../api/klient';
import { harStartat, planeradeTimmar, parsaArbetstider } from '../utils/datumHelper';
import { ansökanStatusVisning } from '../utils/konstanter';
import AvslutaPassModal from '../components/AvslutaPassModal';
import BjudInModal from '../components/BjudInModal';
import HandlingsKnapp from '../components/HandlingsKnapp';
import IntygandeRad from '../components/IntygandeRad';
import TomtTillstånd from '../components/TomtTillstånd';
import { haptik } from '../utils/haptik';
import { useRealtidsPing } from '../context/RealtidsContext';
import { useAttAvsluta } from '../context/AttAvslutaContext';
import { useLoggaRefresh } from '../components/LoggaRefresh';

function StatusKnappar({ item, onUppdaterad, onGodkänd, onAvsluta, onAvvisad, navigation, tidigare, startat }) {
  const [sparar, setSparar] = useState(false);

  async function godkänn() {
    setSparar(true);
    // Optimistisk flip: kortet visar "Bekräftat pass" direkt. onUppdaterad() hämtar sedan om
    // listan så övriga sökande (som backend auto-avvisar) och lönedatum stämmer.
    onGodkänd?.(item.id);
    try {
      await api.uppdateraStatus(item.id, 'godkänd');
      haptik.lyckat();
      onUppdaterad();
    } catch (fel) {
      haptik.fel();
      Alert.alert('Fel', felText(fel));
      // Rulla tillbaka den optimistiska flippen genom att hämta om sanningen från servern.
      onUppdaterad();
    } finally {
      setSparar(false);
    }
  }

  // Avvisa en väntande ansökan. Backend tillåter 'avvisad' bara för väntande och notifierar
  // sökanden. Vi tar bort raden lokalt efteråt (onAvvisad) så listan uppdateras direkt.
  function avvisa() {
    Alert.alert(
      'Avvisa ansökan',
      'Vill du avvisa den här ansökan? Sökanden meddelas.',
      [
        { text: 'Avbryt', style: 'cancel' },
        {
          text: 'Avvisa',
          style: 'destructive',
          onPress: async () => {
            setSparar(true);
            try {
              await api.uppdateraStatus(item.id, 'avvisad');
              haptik.lyckat();
              onAvvisad(item.id);
            } catch (fel) {
              haptik.fel();
              Alert.alert('Fel', felText(fel));
            } finally {
              setSparar(false);
            }
          },
        },
      ]
    );
  }

  async function återkalla() {
    setSparar(true);
    try {
      await api.uppdateraStatus(item.id, 'väntande');
      onUppdaterad();
    } catch (fel) {
      Alert.alert('Fel', felText(fel));
    } finally {
      setSparar(false);
    }
  }

  if (item.status === 'godkänd') {
    // Etiketten ("Bekräftat pass") hämtas från den delade ansökanStatusVisning så att
    // texten är enhetlig överallt; den gröna badge-stilen behålls.
    const status = ansökanStatusVisning(item, { ärFöretag: true });
    return (
      <View style={styles.godkändContainer}>
        <View style={styles.godkändRad}>
          <View style={styles.godkändBadge}>
            <Text style={styles.godkändText}>{status.etikett}</Text>
          </View>
          {/* "Ta tillbaka godkännandet" döljs för tidigare/passerade pass och när passet startat */}
          {!tidigare && !startat && (
            <TouchableOpacity onPress={återkalla} disabled={sparar}>
              <Text style={styles.återkallaText}>Ta tillbaka godkännandet</Text>
            </TouchableOpacity>
          )}
        </View>
        <HandlingsKnapp
          text="Öppna chatt →"
          onPress={() => navigation.navigate('Chatt', { ansokningId: item.id })}
        />
        <TouchableOpacity style={styles.avsluteKnapp} onPress={() => onAvsluta(item.id)}>
          <Text style={styles.avsluteKnappText}>Avsluta pass</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (item.status === 'avvisad') {
    // Hoppade personen av själv ska det inte stå "Nekad" – det är fel besked om vad som hänt.
    const status = ansökanStatusVisning(item, { ärFöretag: true });
    return (
      <View style={[styles.avvisadBadge, { backgroundColor: status.bg }]}>
        <Text style={[styles.avvisadText, { color: status.text }]}>{status.etikett}</Text>
      </View>
    );
  }

  return (
    <View style={styles.knappRad}>
      <TouchableOpacity
        style={[styles.godkännKnapp, styles.knappFlex, sparar && { opacity: 0.5 }]}
        onPress={godkänn}
        disabled={sparar}
      >
        <Text style={styles.godkännKnappText}>Godkänn</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={[styles.avvisaKnapp, styles.knappFlex, sparar && { opacity: 0.5 }]}
        onPress={avvisa}
        disabled={sparar}
      >
        <Text style={styles.avvisaKnappText}>Avvisa</Text>
      </TouchableOpacity>
    </View>
  );
}

export default function JobbAnsokningarScreen({ route, navigation }) {
  const { jobbId, tidigare } = route.params;
  const { uppdateraAttAvsluta } = useAttAvsluta();
  const [ansökningar, setAnsökningar] = useState([]);
  const [avslutadeIds, setAvslutadeIds] = useState(new Set());
  const [jobb, setJobb] = useState(null);
  const [laddar, setLaddar] = useState(true);
  const [modalSynlig, setModalSynlig] = useState(false);
  const [valtAnsokningId, setValtAnsokningId] = useState(null);
  const [sparar, setSparar] = useState(false);
  const [bjudInSynlig, setBjudInSynlig] = useState(false);

  async function hämta() {
    try {
      const [ansökningarData, jobbData] = await Promise.all([
        api.ansökningarFörJobb(jobbId),
        api.hämtaJobbId(jobbId),
      ]);
      setAnsökningar(ansökningarData);
      setJobb(jobbData);

      const godkända = ansökningarData.filter(a => a.status === 'godkänd');
      const rapporter = await Promise.all(godkända.map(a => api.hämtaTidrapport(a.id).catch(() => null)));
      const avslutade = new Set(godkända.filter((_, i) => rapporter[i] != null).map(a => a.id));
      setAvslutadeIds(avslutade);
    } catch (fel) {
      console.error(fel);
    } finally {
      setLaddar(false);
    }
  }

  const refresh = useLoggaRefresh(hämta);

  useFocusEffect(useCallback(() => {
    hämta();
    // Att öppna jobbets ansökningslista räknas som att företaget sett ansökningarna –
    // nollställ räknaren och uppdatera badgen på Mina jobb-fliken.
    api.markeraAnsökningarSedda(jobbId)
      .then(() => uppdateraAttAvsluta())
      .catch(() => {});
  }, [jobbId, uppdateraAttAvsluta]));

  // Realtid: nya ansökningar och statusändringar visas direkt för företaget
  useRealtidsPing(() => { hämta(); });

  function öppnaAvsluta(ansokningId) {
    // Ett jobb = en tidrapport som täcker ALLA dagar i passet. Antalet dagar i
    // arbetstider är alltså antalet pass som avslutas – varna företaget explicit så
    // att ingen tror att bara ett av flera pass avslutas.
    const antal = parsaArbetstider(jobb?.arbetstider)?.length ?? jobb?.antal_dagar ?? 1;
    const text = antal > 1
      ? `Du är på väg att avsluta alla ${antal} pass för detta uppdrag. Är du säker?`
      : 'Du är på väg att avsluta passet. Är du säker?';
    Alert.alert('Avsluta pass', text, [
      { text: 'Avbryt', style: 'cancel' },
      {
        text: 'Ja, avsluta',
        onPress: () => {
          setValtAnsokningId(ansokningId);
          setModalSynlig(true);
        },
      },
    ]);
  }

  // Optimistisk favoritväxling: uppdatera kortet direkt och spara i databasen. Vid fel
  // rullas värdet tillbaka. favorit kommer från servern vid nästa hämta(), så det överlever
  // omladdning och följer med över enheter.
  async function växlaFavorit(item) {
    const nyttVärde = !item.favorit;
    setAnsökningar(prev => prev.map(a => (a.id === item.id ? { ...a, favorit: nyttVärde } : a)));
    try {
      await api.växlaFavoritAnsökan(item.id, nyttVärde);
    } catch (fel) {
      setAnsökningar(prev => prev.map(a => (a.id === item.id ? { ...a, favorit: item.favorit } : a)));
      Alert.alert('Fel', felText(fel));
    }
  }

  async function skickaRapport({ timmar, ob_tillagg }) {
    setSparar(true);
    try {
      await api.skapaRapport({ ansokan_id: valtAnsokningId, timmar, ob_tillagg });
      haptik.lyckat();
      setModalSynlig(false);
      setAvslutadeIds(prev => new Set([...prev, valtAnsokningId]));
      // Navigera tillbaka till "Mina jobb" direkt. Skärmens useFocusEffect hämtar då om
      // tidrapporterna, vilket flyttar det avslutade passet från "Aktiva" till "Tidigare
      // pass" utan att appen behöver laddas om.
      navigation.goBack();
      Alert.alert('Skickat!', 'Tidrapporten har skickats till arbetstagaren för godkännande.');
    } catch (fel) {
      haptik.fel();
      Alert.alert('Fel', felText(fel));
    } finally {
      setSparar(false);
    }
  }

  if (laddar) return <ActivityIndicator style={{ flex: 1 }} size="large" />;

  const timlön = jobb?.Lon ?? 0;
  // Favoriter fästs överst. Listan är redan ordnad created_at desc från servern och
  // Array.sort är stabil, så inbördes ordning bevaras inom varje grupp.
  const finnsGodkänd = ansökningar.some(a => a.status === 'godkänd');
  const aktivaAnsökningar = ansökningar
    .filter(a => !avslutadeIds.has(a.id))
    // Passet är tillsatt – visa bara den godkända personen, dölj övriga (som backend
    // redan avvisat vid godkännandet).
    .filter(a => !finnsGodkänd || a.status === 'godkänd')
    .sort((a, b) => (b.favorit ? 1 : 0) - (a.favorit ? 1 : 0));

  return (
    <>
      {refresh.LoggaOverlay}
      <FlatList
        style={styles.lista}
        data={aktivaAnsökningar}
        keyExtractor={(item) => item.id}
        removeClippedSubviews={true}
        maxToRenderPerBatch={10}
        windowSize={5}
        initialNumToRender={8}
        refreshControl={refresh.refreshControl}
        onScroll={refresh.onScroll}
        scrollEventThrottle={refresh.scrollEventThrottle}
        onLayout={refresh.onListLayout}
        ListEmptyComponent={
          <TomtTillstånd
            ikon="people-outline"
            rubrik="Inga ansökningar ännu"
            text="När någon söker det här passet dyker de upp här."
          />
        }
        ListFooterComponent={
          // Dölj inbjudan när passet redan är tillsatt (godkänd ansökan finns) eller är historiskt.
          tidigare || ansökningar.some(a => a.status === 'godkänd') ? null : (
            <View style={styles.inbjudanRuta}>
              <View style={styles.inbjudanRad}>
                <Text style={styles.inbjudanRubrik}>Bjud in</Text>
                {jobb?.privat && (
                  <View style={styles.privatBricka}><Text style={styles.privatBrickaText}>Privat</Text></View>
                )}
              </View>
              <Text style={styles.inbjudanText}>
                Bjud in en person direkt – via en delbar länk eller till deras app med e-post.
                Passet blir privat och syns inte i den öppna listan.
              </Text>
              <TouchableOpacity style={styles.bjudInKnapp} onPress={() => setBjudInSynlig(true)}>
                <Ionicons name="person-add-outline" size={18} color="#fff" />
                <Text style={styles.bjudInKnappText}>Bjud in</Text>
              </TouchableOpacity>
            </View>
          )
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.kort}
            onPress={() => navigation.navigate('SökanadeProfil', { sokandeId: item.sokande_id, ansokningId: item.id })}
          >
            <View style={styles.kortHuvud}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{(item.sökandeNamn ?? '?').charAt(0).toUpperCase()}</Text>
              </View>
              <View style={styles.info}>
                <Text style={styles.sökandeTitel}>{item.sökandeNamn ?? 'Okänd sökande'}</Text>
                <Text style={styles.datum}>{new Date(item.created_at).toLocaleDateString('sv-SE')}</Text>
                <IntygandeRad ansökan={item} style={{ marginTop: 4 }} />
              </View>
              {/* Egen träffyta så att stjärnan inte utlöser kortets navigering till profilen. */}
              <TouchableOpacity
                onPress={() => växlaFavorit(item)}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                style={styles.favoritKnapp}
                accessibilityRole="button"
                accessibilityLabel={item.favorit ? 'Ta bort favorit' : 'Markera som favorit'}
                accessibilityState={{ selected: !!item.favorit }}
              >
                <Ionicons
                  name={item.favorit ? 'star' : 'star-outline'}
                  size={24}
                  color={item.favorit ? '#f59e0b' : '#9ca3af'}
                  accessible={false}
                  importantForAccessibility="no"
                />
              </TouchableOpacity>
            </View>
            {item.meddelande ? (
              <Text style={styles.meddelande} numberOfLines={3}>{item.meddelande}</Text>
            ) : (
              <Text style={styles.ingetMeddelande}>Ingen ansökningstext</Text>
            )}
            <TouchableOpacity onPress={() => navigation.navigate('SökanadeProfil', { sokandeId: item.sokande_id, ansokningId: item.id })} style={styles.profilLänkRad}>
              <Text style={styles.chattLänk}>Visa profil →</Text>
            </TouchableOpacity>
            {item.sökandeDokument?.length > 0 && (
              <View style={{ marginTop: 8, gap: 4 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#6b7280' }}>Dokument</Text>
                {item.sökandeDokument.map(dok => (
                  <TouchableOpacity
                    key={dok.id}
                    onPress={() => Linking.openURL(dok.url)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 }}
                  >
                    <Ionicons name="document-outline" size={15} color="#2563eb" />
                    <Text style={{ fontSize: 13, color: '#2563eb', textDecorationLine: 'underline' }}>{dok.namn}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
            <StatusKnappar item={item} onUppdaterad={hämta} onGodkänd={(id) => setAnsökningar(prev => prev.map(a => (a.id === id ? { ...a, status: 'godkänd' } : a)))} onAvsluta={öppnaAvsluta} onAvvisad={(id) => setAnsökningar(prev => prev.filter(a => a.id !== id))} navigation={navigation} tidigare={tidigare} startat={harStartat(jobb?.arbetstider)} />
          </TouchableOpacity>
        )}
      />

      <AvslutaPassModal
        visible={modalSynlig}
        onClose={() => setModalSynlig(false)}
        timlön={timlön}
        paslag={jobb?.paslag}
        initialObTillagg={jobb?.ob_tillagg}
        planeradeTimmar={(() => {
          // Rasten dras av på klientsidan: visa planerade timmar netto (brutto − rast),
          // precis som webbens "Använd planerat". Backend rör inte de rapporterade timmarna.
          const brutto = planeradeTimmar(jobb?.arbetstider);
          if (brutto == null) return null;
          const rast = Math.max(0, Number(jobb?.rast_minuter) || 0);
          return Math.max(0, Math.round((brutto - rast / 60) * 100) / 100);
        })()}
        sparar={sparar}
        onSkicka={skickaRapport}
      />

      <BjudInModal
        visible={bjudInSynlig}
        onStäng={() => setBjudInSynlig(false)}
        typ="jobb"
        id={jobbId}
        onÄndrad={hämta}
      />
    </>
  );
}

const styles = StyleSheet.create({
  lista: { flex: 1, backgroundColor: '#f8fafc', padding: 16 },
  kort: { backgroundColor: '#fff', borderRadius: 12, padding: 16, marginBottom: 12, shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 4, elevation: 2 },
  kortHuvud: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#eff6ff', justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  avatarText: { color: '#2563eb', fontWeight: '700', fontSize: 16 },
  info: { flex: 1 },
  favoritKnapp: { paddingLeft: 8, alignSelf: 'flex-start' },
  sökandeTitel: { fontSize: 15, fontWeight: '600', color: '#1a1a1a' },
  datum: { fontSize: 13, color: '#999', marginTop: 2 },
  meddelande: { fontSize: 14, color: '#555', lineHeight: 20, marginBottom: 10 },
  ingetMeddelande: { fontSize: 14, color: '#aaa', fontStyle: 'italic', marginBottom: 10 },
  profilLänkRad: { marginBottom: 12 },
  chattLänk: { fontSize: 13, color: '#2563eb', fontWeight: '500' },
  godkännKnapp: { backgroundColor: '#16a34a', borderRadius: 8, paddingVertical: 10, alignItems: 'center', marginBottom: 12 },
  godkännKnappText: { color: '#fff', fontWeight: '600', fontSize: 14 },
  knappRad: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  knappFlex: { flex: 1, marginBottom: 0 },
  avvisaKnapp: { borderWidth: 1, borderColor: '#ef4444', borderRadius: 8, paddingVertical: 10, alignItems: 'center' },
  avvisaKnappText: { color: '#ef4444', fontWeight: '600', fontSize: 14 },
  godkändContainer: { marginBottom: 12 },
  godkändRad: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  godkändBadge: { backgroundColor: '#dcfce7', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 5 },
  godkändText: { color: '#16a34a', fontWeight: '700', fontSize: 13 },
  återkallaText: { fontSize: 12, color: '#9ca3af', textDecorationLine: 'underline' },
  avsluteKnapp: { backgroundColor: '#059669', borderRadius: 8, paddingVertical: 10, alignItems: 'center', marginTop: 8 },
  avsluteKnappText: { color: '#fff', fontWeight: '600', fontSize: 14 },
  avvisadBadge: { backgroundColor: '#fee2e2', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 5, alignSelf: 'flex-start', marginBottom: 12 },
  avvisadText: { color: '#dc2626', fontWeight: '600', fontSize: 13 },
  tom: { textAlign: 'center', color: '#999', marginTop: 40, fontSize: 16 },
  inbjudanRuta: { backgroundColor: '#fff', borderRadius: 12, padding: 16, marginTop: 4, marginBottom: 24, borderWidth: 1, borderColor: '#e5e7eb' },
  inbjudanRad: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  inbjudanRubrik: { fontSize: 16, fontWeight: '700', color: '#1a1a1a' },
  privatBricka: { backgroundColor: '#fef3c7', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  privatBrickaText: { color: '#92400e', fontWeight: '700', fontSize: 12 },
  inbjudanText: { fontSize: 13, color: '#666', lineHeight: 19, marginBottom: 12 },
  bjudInKnapp: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#2563eb', borderRadius: 8, paddingVertical: 12 },
  bjudInKnappText: { color: '#fff', fontWeight: '600', fontSize: 15 },
});
