import { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert, ScrollView, ActivityIndicator, TextInput, Modal, Linking, Platform, KeyboardAvoidingView } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useHeaderHeight } from '@react-navigation/elements';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { useRealtidsPing } from '../context/RealtidsContext';
import { useAttAvsluta } from '../context/AttAvslutaContext';
import { api, felText } from '../api/klient';
import { parsaObTillagg, beräknaObBelopp, formatDagDatum, veckodagsNamnLång, sökStängd, datumTillIso } from '../utils/datumHelper';
import { beräknaFakturapris, ansökanStatusVisning, KROCK_ANSOKAN_TEXT, UTBETALNING_SCHEMA, FRÅNVARO_FÄRG, frånvaroOrsakEtikett } from '../utils/konstanter';
import { normaliseraKrav, saknadeKrav } from '../utils/behorighet';
import BehörighetsKrav from '../components/BehörighetsKrav';
import IntygandeRad from '../components/IntygandeRad';
import { useLoggaRefresh } from '../components/LoggaRefresh';
import { useJobbPåslag } from '../utils/useJobbPåslag';
import RollBrickor from '../components/RollBrickor';
import BjudInModal from '../components/BjudInModal';
import AnmälFrånvaroModal from '../components/AnmälFrånvaroModal';
import HittaErsättareModal from '../components/HittaErsättareModal';
import { haptik } from '../utils/haptik';

const PASSFÄRGER = {
  planerad: { bg: '#eff6ff', text: '#2563eb', etikett: 'Planerad' },
  rapporterad: { bg: '#dcfce7', text: '#16a34a', etikett: 'Genomförd' },
  installt: { bg: '#f3f4f6', text: '#9ca3af', etikett: 'Inställd' },
  frånvaro: FRÅNVARO_FÄRG,
};

export default function SchemaDetaljScreen({ route, navigation }) {
  const { schemaId } = route.params;
  const { användare } = useAuth();
  const [schema, setSchema] = useState(null);
  const [laddar, setLaddar] = useState(true);
  const [sparar, setSparar] = useState(false);
  const [meddelande, setMeddelande] = useState('');
  const [sökt, setSökt] = useState(false);
  // Privatpersonens inbjudningar – en aktiv schemainbjudan döljer "Ansök".
  const [inbjudningar, setInbjudningar] = useState([]);
  const [ikryssade, setIkryssade] = useState(() => new Set());
  const [avtalsModalSynlig, setAvtalsModalSynlig] = useState(false);
  // "Bjud in"-modalen (bara relevant för företaget).
  const [bjudInSynlig, setBjudInSynlig] = useState(false);
  const { uppdateraAttAvsluta } = useAttAvsluta();
  // Höjden på navigationsrubriken – KeyboardAvoidingView behöver den som offset,
  // annars räknar iOS fel och lämnar en lucka eller låter tangentbordet ligga kvar över fältet.
  const rubrikHöjd = useHeaderHeight();

  const ärFöretag = användare?.typ === 'företag';
  // Företaget öppnar schemat för att se sökande, den godkända personen för att se sina pass.
  // Därför olika utgångsläge – inte ett godtyckligt default. ärFöretag härleds ur
  // användare?.typ och finns redan vid första renderingen, så ingen effekt behövs.
  const [passUtfällt, setPassUtfällt] = useState(!ärFöretag);
  const påslag = useJobbPåslag(schema?.paslag, ärFöretag);

  const hämta = useCallback(async () => {
    try {
      // Privatpersonen får även sina inbjudningar – en aktiv schemainbjudan döljer
      // "Ansök" och hänvisar i stället till Förfrågningar-fliken.
      const [schemaData, inbj] = await Promise.all([
        api.hämtaSchema(schemaId),
        ärFöretag ? Promise.resolve([]) : api.hämtaMinaInbjudningar().catch(() => []),
      ]);
      setSchema(schemaData);
      setInbjudningar(Array.isArray(inbj) ? inbj : []);
    } catch (fel) {
      Alert.alert('Fel', felText(fel));
    } finally {
      setLaddar(false);
    }
  }, [schemaId, ärFöretag]);

  const refresh = useLoggaRefresh(hämta);

  // Frånvaroflöde: passet personen anmäler frånvaro för (modalen), passet företaget söker
  // ersättare till (modalen), och id:t på det pass vars ångra/godkänn/neka-åtgärd pågår.
  const [anmälPass, setAnmälPass] = useState(null);
  const [anmälSkickar, setAnmälSkickar] = useState(false);
  const [ersättarePass, setErsättarePass] = useState(null);
  const [passÅtgärdId, setPassÅtgärdId] = useState(null);

  async function skickaFrånvaro({ orsak, kommentar }) {
    if (!anmälPass) return;
    setAnmälSkickar(true);
    try {
      await api.anmälFrånvaro(schemaId, anmälPass.id, { orsak, kommentar });
      haptik.lyckat();
      setAnmälPass(null);
      await hämta();
    } catch (fel) {
      haptik.fel();
      Alert.alert('Fel', felText(fel));
    } finally {
      setAnmälSkickar(false);
    }
  }

  async function kör(passId, anrop, felrubrik = 'Fel') {
    setPassÅtgärdId(passId);
    try {
      await anrop();
      haptik.lyckat();
      await hämta();
    } catch (fel) {
      haptik.fel();
      Alert.alert(felrubrik, felText(fel));
    } finally {
      setPassÅtgärdId(null);
    }
  }

  function öppnaErsättare(p) {
    setErsättarePass({
      schemaId,
      passId: p.id,
      titel: schema.titel,
      kategori: p.kategori,
      timlon: schema.timlon,
      datum: p.datum,
      starttid: p.starttid,
      sluttid: p.sluttid,
      adress: schema.adress,
      plats: schema.plats,
      obTillagg: p.ob_tillagg,
    });
  }

  useFocusEffect(useCallback(() => { hämta(); }, [hämta]));


  useRealtidsPing(() => { hämta(); });

  // Att företaget öppnar schemat räknas som att ansökningarna setts – de visas här nere på
  // sidan. Nollställ räknaren och uppdatera badgen direkt, i stället för att vänta på nästa
  // hämtning. Bara för företag: backend avvisar ändå andra, så anropet vore meningslöst.
  useFocusEffect(useCallback(() => {
    if (!ärFöretag) return;
    api.markeraSchemaAnsökningarSedda(schemaId)
      .then(() => uppdateraAttAvsluta())
      .catch(() => {});
  }, [schemaId, ärFöretag, uppdateraAttAvsluta]));

  function öppnaKarta() {
    if (!schema?.adress) return;
    const q = encodeURIComponent(schema.adress);
    Linking.openURL(Platform.OS === 'ios' ? `maps://maps.apple.com/?q=${q}` : `geo:0,0?q=${q}`);
  }

  // Ansökan går mot schemats annons-jobb, så den befintliga ansökningsvägen (och därmed
  // chatten) fungerar oförändrat.
  async function hanteraSökan() {
    if (!användare?.avtalGodkant) {
      setAvtalsModalSynlig(true);
      return;
    }
    if (!schema?.annons_jobb_id) {
      Alert.alert('Det gick inte att söka', 'Schemat är inte tillgängligt just nu. Ladda om sidan och försök igen om en stund.');
      return;
    }
    setSparar(true);
    try {
      const svar = await api.sökaJobb(schema.annons_jobb_id, {
        meddelande: meddelande.trim() || null,
        intygade_krav: [...ikryssade],
      });
      haptik.lyckat();
      setSökt(true);
      // Krockar något av schemats pass i tid med något personen redan sökt/fått? Varna (blockerar inte).
      if (svar?.krock) {
        Alert.alert('Din ansökan har skickats', KROCK_ANSOKAN_TEXT);
      } else {
        Alert.alert('Klart!', 'Din ansökan om hela schemat har skickats.');
      }
    } catch (fel) {
      haptik.fel();
      Alert.alert('Fel', felText(fel));
    } finally {
      setSparar(false);
    }
  }

  async function godkänn(ansökan) {
    Alert.alert(
      'Godkänn för hela schemat?',
      `${ansökan.sökandeNamn ?? 'Personen'} tilldelas samtliga ${schema.antalPass} pass. Priset (påslaget) fryses nu.`,
      [
        { text: 'Avbryt', style: 'cancel' },
        {
          text: 'Godkänn',
          onPress: async () => {
            setSparar(true);
            try {
              await api.uppdateraStatus(ansökan.id, 'godkänd');
              haptik.lyckat();
              await hämta();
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

  async function återkalla(ansökan) {
    Alert.alert(
      'Ta tillbaka godkännandet?',
      'Framtida pass frigörs och schemat blir sökbart igen. Redan genomförda pass påverkas inte.',
      [
        { text: 'Avbryt', style: 'cancel' },
        {
          text: 'Ta tillbaka',
          style: 'destructive',
          onPress: async () => {
            setSparar(true);
            try {
              await api.uppdateraStatus(ansökan.id, 'väntande');
              haptik.lyckat();
              await hämta();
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

  async function ersätt(ansökan) {
    Alert.alert(
      'Ersätt person?',
      `${ansökan.sökandeNamn ?? 'Personen'} tar över alla framtida pass. Genomförda pass behåller den tidigare personen.`,
      [
        { text: 'Avbryt', style: 'cancel' },
        {
          text: 'Ersätt',
          onPress: async () => {
            setSparar(true);
            try {
              await api.ersättPersonISchema(schema.id, ansökan.sokande_id);
              haptik.lyckat();
              await hämta();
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

  // Avdrag läggs till och tas bort i RedigeraSchemaScreen. Den här vyn visar dem bara, och
  // bara för den sökande – se avdragsblocket längre ned.

  async function avbryt() {
    Alert.alert(
      'Avbryt schemat?',
      'Alla framtida pass ställs in. Genomförda pass och deras tidrapporter behålls.',
      [
        { text: 'Nej', style: 'cancel' },
        {
          text: 'Avbryt schemat',
          style: 'destructive',
          onPress: async () => {
            setSparar(true);
            try {
              await api.avbrytSchema(schema.id);
              haptik.lyckat();
              navigation.goBack();
            } catch (fel) {
              haptik.fel();
              Alert.alert('Fel', felText(fel));
              setSparar(false);
            }
          },
        },
      ]
    );
  }

  // Företaget ska kunna läsa CV och erfarenheter innan de godkänner någon – samma väg som
  // från JobbAnsokningarScreen. SökanadeProfil är registrerad i MinaJobbNavigator och
  // ProfilNavigator, de två stackar där ett företag når SchemaDetalj.
  function visaProfil(ansökan) {
    if (!ansökan?.sokande_id) return;
    navigation.navigate('SökanadeProfil', { sokandeId: ansökan.sokande_id, ansokningId: ansökan.id });
  }

  async function hoppaAv() {
    Alert.alert(
      'Hoppa av schemat?',
      'Dina framtida pass frigörs. Redan genomförda pass och deras tidrapporter påverkas inte.',
      [
        { text: 'Nej', style: 'cancel' },
        {
          text: 'Hoppa av',
          style: 'destructive',
          onPress: async () => {
            setSparar(true);
            try {
              await api.hoppaAvSchema(schema.id);
              haptik.lyckat();
              await hämta();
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

  if (laddar) return <ActivityIndicator style={{ flex: 1 }} size="large" />;
  if (!schema) return null;

  const ärTilldelad = schema.anvandare_id != null;
  const ärMitt = String(schema.anvandare_id ?? '') === String(användare?.id ?? '');
  const avdrag = schema.avdrag ?? [];
  const ansökningar = schema.ansokningar ?? [];
  const godkändAnsökan = ansökningar.find(a => a.status === 'godkänd');
  const övrigaAnsökningar = ansökningar.filter(a => a.status !== 'godkänd');
  const krav = normaliseraKrav(schema.behorighets_krav);
  // Inbjudna ska acceptera via Förfrågningar-fliken, inte ansöka här. En befintlig ansökan
  // (väntande/godkänd/avvisad) döljer också knappen – backend blockerar ändå en dubblett.
  // Båda ersätter "Ansök" med en statustext (inbjudan har prioritet).
  const harInbjudan = inbjudningar.some(
    i => i.typ === 'schema' && String(i.schema_id) === String(schemaId)
  );
  const minAnsökan = schema.minAnsökan;
  const harBefintligAnsökan = !!minAnsökan;
  const ansökanStatusText =
    minAnsökan?.status === 'godkänd' ? 'Du är godkänd för det här schemat'
      : minAnsökan?.status === 'väntande' ? 'Du har en väntande ansökan'
        : minAnsökan?.status === 'avvisad'
          ? (minAnsökan.avhoppad_at ? 'Du har hoppat av schemat' : 'Din ansökan nekades')
          : null;
  const kanIntyga = !ärFöretag && !ärTilldelad && !sökt && !harInbjudan && !harBefintligAnsökan;
  // Mot kravlistan, inte mot antalet kryss: ett gammalt kryss som inte längre motsvarar
  // något krav ska inte kunna låsa upp knappen.
  const kvarAttKryssa = kanIntyga ? saknadeKrav(krav, [...ikryssade]).length : 0;
  // Antalsbrickan säger "så här många kan du välja bland". Avvisade och avhoppade hör
  // inte dit, även om de fortfarande listas nedanför med sin status.
  const antalVäntande = övrigaAnsökningar.filter(a => a.status === 'väntande').length;
  const obTillagg = parsaObTillagg(schema.ob_tillagg);
  // Ansökan stänger när sista ansökningsdagen passerat. Backend är sista försvaret (se
  // routes/ansokningar.js), det här är spegeln som inaktiverar knappen i appen.
  const ansökningarStängda = sökStängd(schema.sista_ansokningsdag);
  // Schemat har startat när startdatum nått (eller passerat) dagens datum.
  // Används för att dölja ansökningslistan – rekryteringen är över när passen börjat.
  const schemaHarStartat = !!schema.startdatum && schema.startdatum <= datumTillIso(new Date());

  return (
    <>
      {refresh.LoggaOverlay}
      <KeyboardAvoidingView
        style={styles.kavContainer}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={rubrikHöjd}
      >
      <ScrollView
        style={styles.container}
        keyboardShouldPersistTaps="handled"
        refreshControl={refresh.refreshControl}
        onScroll={refresh.onScroll}
        scrollEventThrottle={refresh.scrollEventThrottle}
        onLayout={refresh.onListLayout}
      >
        {schema.foretagNamn && <Text style={styles.foretagNamn}>{schema.foretagNamn}</Text>}
        <Text style={styles.titel}>{schema.titel}</Text>
        {schema.privat && (
          <View style={styles.privatBricka}>
            <Ionicons name="lock-closed" size={12} color="#b45309" accessible={false} importantForAccessibility="no" />
            <Text style={styles.privatBrickaText}>Privat</Text>
          </View>
        )}
        {/* Huvudkategorin är valfri sedan rollen flyttades till passnivå – utan villkoret
            blir det en hängande " · " på nya scheman. */}
        <Text style={styles.info}>
          {[schema.plats, schema.kategori].filter(Boolean).join(' · ')}
        </Text>
        {schema.kategorier?.length > 0 && <RollBrickor roller={schema.kategorier} style={{ marginBottom: 8 }} />}
        <Text style={styles.lön}>{Number(schema.timlon).toLocaleString('sv-SE')} kr/tim</Text>

        <View style={styles.periodKort}>
          <Ionicons name="calendar" size={16} color="#2563eb" accessible={false} importantForAccessibility="no" />
          <View style={{ flex: 1 }}>
            <Text style={styles.periodText}>
              {formatDagDatum(schema.startdatum)} – {formatDagDatum(schema.slutdatum)} · {schema.antalPass} pass
            </Text>
            {/* Totalen kommer färdigräknad från servern (GET /api/scheman/:id). Räkna den
                aldrig här: pass över midnatt och sommartidsskiften måste ge exakt samma
                siffra som tidrapporterna, och telefonens tidszon behöver inte vara
                Europe/Stockholm. Villkoret tål att fältet saknas mot en äldre backend. */}
            {schema.totaltTimmar > 0 && (
              <Text style={styles.periodTimmar}>
                Totalt: {schema.totaltTimmar.toLocaleString('sv-SE', { maximumFractionDigits: 1 })} timmar
              </Text>
            )}
          </View>
        </View>

        {/* Frivilliga ansökningsdatum. "Sök senast" blir röd när den passerat, så den som
            tittar ser direkt att det inte längre går att ansöka. "Besked senast" är bara
            information om när företaget lovar att svara. */}
        {(schema.sista_ansokningsdag || schema.senast_besked) && (
          <View style={styles.datumInfoKort}>
            {schema.sista_ansokningsdag && (
              <View style={styles.datumInfoRad}>
                <Ionicons
                  name={ansökningarStängda ? 'lock-closed-outline' : 'time-outline'}
                  size={15}
                  color={ansökningarStängda ? '#dc2626' : '#b45309'}
                  accessible={false}
                  importantForAccessibility="no"
                />
                <Text style={[styles.datumInfoText, ansökningarStängda && styles.datumInfoStängd]}>
                  {ansökningarStängda
                    ? `Ansökan stängd (${formatDagDatum(schema.sista_ansokningsdag)})`
                    : `Sök senast ${formatDagDatum(schema.sista_ansokningsdag)}`}
                </Text>
              </View>
            )}
            {schema.senast_besked && (
              <View style={styles.datumInfoRad}>
                <Ionicons name="chatbox-ellipses-outline" size={15} color="#2563eb" accessible={false} importantForAccessibility="no" />
                <Text style={styles.datumInfoText}>Besked senast {formatDagDatum(schema.senast_besked)}</Text>
              </View>
            )}
          </View>
        )}

        {ärTilldelad && (
          <View style={styles.tilldeladKort}>
            <Ionicons name="person" size={16} color="#16a34a" accessible={false} importantForAccessibility="no" />
            <Text style={styles.tilldeladText}>
              {ärMitt ? 'Du är godkänd för det här schemat' : `${schema.personNamn ?? 'En person'} är godkänd för schemat`}
            </Text>
          </View>
        )}

        {/* Redigering bara för ägaren och bara så länge schemat lever. Ett avbrutet schema
            går inte att ändra – backend avvisar det ändå. */}
        {ärFöretag && schema.status !== 'avbrutet' && (
          <TouchableOpacity
            style={styles.redigeraKnapp}
            onPress={() => navigation.navigate('RedigeraSchema', { schemaId: schema.id })}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Redigera schema"
          >
            <Ionicons name="create-outline" size={16} color="#2563eb" accessible={false} importantForAccessibility="no" />
            <Text style={styles.redigeraText}>Redigera schema</Text>
          </TouchableOpacity>
        )}

        {/* En enda "Bjud in"-knapp öppnar modalen med båda flikarna (länk + e-post). Att bjuda
            in gör schemat privat, så vi hämtar om schemat efteråt via onÄndrad. */}
        {ärFöretag && schema.status !== 'avbrutet' && (
          <TouchableOpacity style={styles.bjudInKnapp} onPress={() => setBjudInSynlig(true)}>
            <Ionicons name="person-add-outline" size={18} color="#fff" />
            <Text style={styles.bjudInKnappText}>Bjud in</Text>
          </TouchableOpacity>
        )}

        {ärFöretag && (
          <>
            {godkändAnsökan && (
              <>
                <Text style={styles.sektionsRubrik}>Godkänd person</Text>
                <View style={styles.sökandeKort}>
                  <TouchableOpacity
                    style={styles.sökandeInfo}
                    onPress={() => visaProfil(godkändAnsökan)}
                    activeOpacity={0.7}
                  >
                    <View style={styles.avatar}>
                      <Text style={styles.avatarText}>{(godkändAnsökan.sökandeNamn ?? '?').charAt(0).toUpperCase()}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.sökandeNamn}>{godkändAnsökan.sökandeNamn ?? 'Okänd'}</Text>
                      <IntygandeRad ansökan={godkändAnsökan} style={{ marginTop: 4 }} />
                      <Text style={styles.profilLänk}>Visa profil →</Text>
                    </View>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.chattKnapp}
                    onPress={() => navigation.navigate('Chatt', { ansokningId: godkändAnsökan.id })}
                    accessibilityRole="button"
                    accessibilityLabel="Chatt"
                  >
                    <Ionicons name="chatbubble-outline" size={15} color="#2563eb" accessible={false} importantForAccessibility="no" />
                    <Text style={styles.chattKnappText}>Chatt</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.avvisaKnapp} onPress={() => återkalla(godkändAnsökan)} disabled={sparar}>
                    <Text style={styles.avvisaText}>Ta tillbaka</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}

            {/* Rekryteringen är över när schemat startat ELLER när någon är godkänd – dölj
                hela sökandelistan. Godkänd person ovanför berörs inte. */}
            {!schemaHarStartat && !godkändAnsökan && (
              <>
            <View style={styles.sökandeRubrikRad}>
              <Text style={styles.sektionsRubrik}>
                {godkändAnsökan ? 'Övriga sökande' : 'Sökande'}
              </Text>
              {antalVäntande > 0 && (
                <View style={styles.sökandeAntal}>
                  <Text style={styles.sökandeAntalText}>{antalVäntande}</Text>
                </View>
              )}
            </View>
            {övrigaAnsökningar.length === 0 ? (
              <Text style={styles.tomText}>Inga sökande ännu.</Text>
            ) : (
              övrigaAnsökningar.map(a => {
                const status = ansökanStatusVisning(a, { ärFöretag: true });
                // Bara den som fortfarande väntar går att godkänna. En avhoppare eller en
                // redan nekad ska inte ha en Godkänn-knapp som ser ut som alla andras.
                const kanGodkännas = a.status === 'väntande';
                return (
                  <View key={a.id} style={styles.sökandeKort}>
                    <TouchableOpacity
                      style={styles.sökandeInfo}
                      onPress={() => visaProfil(a)}
                      activeOpacity={0.7}
                    >
                      <View style={styles.avatar}>
                        <Text style={styles.avatarText}>{(a.sökandeNamn ?? '?').charAt(0).toUpperCase()}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={styles.namnRad}>
                          <Text style={styles.sökandeNamn}>{a.sökandeNamn ?? 'Okänd'}</Text>
                          {status && !kanGodkännas && (
                            <View style={[styles.sökandeStatusBricka, { backgroundColor: status.bg }]}>
                              <Text style={[styles.sökandeStatusText, { color: status.text }]}>{status.etikett}</Text>
                            </View>
                          )}
                        </View>
                        {a.meddelande ? <Text style={styles.sökandeMeddelande} numberOfLines={2}>{a.meddelande}</Text> : null}
                        <IntygandeRad ansökan={a} style={{ marginTop: 4 }} />
                        <Text style={styles.profilLänk}>Visa profil →</Text>
                      </View>
                    </TouchableOpacity>
                    {a.sökandeDokument?.length > 0 && (
                      <View style={{ marginTop: 8, gap: 4 }}>
                        <Text style={{ fontSize: 12, fontWeight: '700', color: '#6b7280' }}>Dokument</Text>
                        {a.sökandeDokument.map(dok => (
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
                    <TouchableOpacity
                      style={styles.chattKnapp}
                      onPress={() => navigation.navigate('Chatt', { ansokningId: a.id })}
                      accessibilityRole="button"
                      accessibilityLabel="Chatt"
                    >
                      <Ionicons name="chatbubble-outline" size={15} color="#2563eb" accessible={false} importantForAccessibility="no" />
                      <Text style={styles.chattKnappText}>Chatt</Text>
                    </TouchableOpacity>
                    {kanGodkännas && (
                      <TouchableOpacity
                        style={styles.godkännKnapp}
                        onPress={() => (godkändAnsökan ? ersätt(a) : godkänn(a))}
                        disabled={sparar}
                      >
                        <Text style={styles.godkännText}>{godkändAnsökan ? 'Ersätt' : 'Godkänn'}</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                );
              })
            )}
              </>
            )}
          </>
        )}

        {obTillagg.length > 0 && schema.timlon ? (
          <View style={styles.obSektion}>
            <View style={styles.obRubrikRad}>
              <View style={styles.obBadge}><Text style={styles.obBadgeText}>OB</Text></View>
              <Text style={styles.obRubrik}>Obekväm arbetstid</Text>
            </View>
            {obTillagg.map((o, i) => {
              const [sh = 0, sm = 0] = o.start.split(':').map(Number);
              const [eh = 0, em = 0] = o.slut.split(':').map(Number);
              const h = (eh * 60 + em - (sh * 60 + sm)) / 60;
              const brutto = o.typ === 'procent' ? h * schema.timlon * (o.värde / 100) : h * o.värde;
              const visat = ärFöretag ? beräknaFakturapris(brutto, påslag) : brutto;
              return (
                <View key={i} style={styles.obRad}>
                  <Text style={styles.obIntervall}>{o.start}–{o.slut}</Text>
                  <Text style={styles.obTillägg}>
                    {o.typ === 'procent' ? `${o.värde}%` : `${o.värde} kr/h`}
                    {' '}= <Text style={styles.obBelopp}>+{visat.toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kr</Text>
                  </Text>
                </View>
              );
            })}
          </View>
        ) : null}

        {schema.adress && (
          <View style={styles.adressKort}>
            <View style={styles.adressRad}>
              <Ionicons name="location-outline" size={16} color="#2563eb" accessible={false} importantForAccessibility="no" />
              <Text style={styles.adressText}>{schema.adress}</Text>
            </View>
            {/* Bara för den som överväger att söka – hen behöver veta om arbetsplatsen går
                att ta sig till. Företaget känner sin egen adress. */}
            {!ärFöretag && (
              <TouchableOpacity style={styles.kartaKnapp} onPress={öppnaKarta} accessibilityRole="button" accessibilityLabel="Visa på karta">
                <Ionicons name="map-outline" size={15} color="#2563eb" accessible={false} importantForAccessibility="no" />
                <Text style={styles.kartaKnappText}>Visa på karta</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {schema.beskrivning ? (
          <>
            <Text style={styles.sektionsRubrik}>Beskrivning</Text>
            <Text style={styles.beskrivning}>{schema.beskrivning}</Text>
          </>
        ) : null}

        {/* Löneavdrag – bara för den sökande. Hen MÅSTE se att t.ex. 200 kr/dag dras för
            boende innan hen ansöker, inte först när den första tidrapporten dyker upp.
            Företaget ser och redigerar avdragen i RedigeraSchemaScreen i stället. */}
        {!ärFöretag && avdrag.length > 0 && (
          <View style={styles.avdragKort}>
            <View style={styles.avdragRubrikRad}>
              <Ionicons name="remove-circle-outline" size={16} color="#dc2626" accessible={false} importantForAccessibility="no" />
              <Text style={styles.avdragRubrik}>Löneavdrag</Text>
            </View>
            {avdrag.map(a => (
              <View key={a.id} style={styles.avdragRad}>
                <Text style={styles.avdragNamn} numberOfLines={1}>{a.namn}</Text>
                <Text style={styles.avdragBelopp}>
                  −{Number(a.belopp).toLocaleString('sv-SE')} kr
                  <Text style={styles.avdragEnhet}>{a.typ === 'totalt' ? ' totalt' : ' /pass'}</Text>
                </Text>
              </View>
            ))}
          </View>
        )}

        {/* Tydlig utbetalningsinfo för den sökande – schema betalas ut runt den 25:e. */}
        {!ärFöretag && (
          <Text style={styles.utbetalningInfo}>{UTBETALNING_SCHEMA}</Text>
        )}

        {/* Passen fälls ihop för företaget, som öppnar schemat för att se sökande, men står
            utfällda för privatpersonen, för vilken passen är hela poängen med sidan. */}
        <TouchableOpacity
          style={styles.passRubrikRad}
          onPress={() => setPassUtfällt(v => !v)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Pass (${schema.pass?.length ?? 0})`}
          accessibilityState={{ expanded: passUtfällt }}
        >
          <Text style={styles.sektionsRubrik}>Pass ({schema.pass?.length ?? 0})</Text>
          <Ionicons name={passUtfällt ? 'chevron-up' : 'chevron-down'} size={18} color="#9ca3af" accessible={false} importantForAccessibility="no" />
        </TouchableOpacity>
        {passUtfällt && (
        <View style={styles.passLista}>
          {(schema.pass ?? []).map(p => {
            // Ett pass med installt_at (sjukdom/frånvaro) behåller status 'planerad' men
            // visas som inställt. Frånvaroanmälda pass har status 'frånvaro'.
            const färg = p.installt_at ? PASSFÄRGER.installt : (PASSFÄRGER[p.status] ?? PASSFÄRGER.planerad);
            const idag = datumTillIso(new Date());
            const kanAnmälaFrånvaro = ärMitt && p.status === 'planerad' && !p.installt_at && !p.tidrapport_id && p.datum >= idag;
            const ärFrånvaro = p.status === 'frånvaro';
            const åtgärdLaddar = passÅtgärdId === p.id;
            const visaÅtgärder = kanAnmälaFrånvaro || ärFrånvaro;
            return (
              <View key={p.id}>
                <View style={styles.passRad}>
                  <View style={styles.passDatumBlock}>
                    <Text style={styles.passVeckodag}>{veckodagsNamnLång(p.datum)}</Text>
                    <Text style={styles.passDatum}>{formatDagDatum(p.datum)}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.passTid}>{p.starttid} – {p.sluttid}</Text>
                    <View style={styles.passBrickor}>
                      {p.kategori ? (
                        <View style={styles.rollBricka}><Text style={styles.rollBrickaText}>{p.kategori}</Text></View>
                      ) : null}
                      {p.ob_tillagg?.length > 0 && (
                        <View style={styles.obBricka}><Text style={styles.obBrickaText}>OB</Text></View>
                      )}
                      {p.rast_minuter > 0 && (
                        <View style={styles.rastBricka}><Text style={styles.rastBrickaText}>{p.rast_minuter} min rast</Text></View>
                      )}
                    </View>
                  </View>
                  <View style={[styles.statusBricka, { backgroundColor: färg.bg }]}>
                    <Text style={[styles.statusText, { color: färg.text }]}>{färg.etikett}</Text>
                  </View>
                </View>

                {visaÅtgärder && (
                  <View style={styles.passÅtgärder}>
                    {/* Privatpersonen: anmäl frånvaro på ett kommande pass. */}
                    {kanAnmälaFrånvaro && (
                      <TouchableOpacity style={styles.frånvaroKnapp} onPress={() => setAnmälPass(p)} disabled={åtgärdLaddar}>
                        <Ionicons name="alert-circle-outline" size={16} color="#b45309" />
                        <Text style={styles.frånvaroKnappText}>Anmäl frånvaro</Text>
                      </TouchableOpacity>
                    )}

                    {ärFrånvaro && (
                      <>
                        <Text style={styles.frånvaroInfo}>
                          Frånvaro: {frånvaroOrsakEtikett(p.franvaro_orsak)}
                          {p.franvaro_kommentar ? ` · ${p.franvaro_kommentar}` : ''}
                        </Text>

                        {/* Personens vy: ångra frånvaron (kräver företagets godkännande). */}
                        {ärMitt && (
                          p.aterstallning_begard_at ? (
                            <Text style={styles.frånvaroVäntar}>Väntar på företagets godkännande</Text>
                          ) : (
                            <TouchableOpacity
                              style={styles.sekundärKnapp}
                              onPress={() => kör(p.id, () => api.ångraFrånvaro(schemaId, p.id))}
                              disabled={åtgärdLaddar}
                            >
                              {åtgärdLaddar ? <ActivityIndicator color="#2563eb" /> : <Text style={styles.sekundärKnappText}>Ångra frånvaro</Text>}
                            </TouchableOpacity>
                          )
                        )}

                        {/* Företagets vy: hitta ersättare + hantera en ångra-begäran. */}
                        {ärFöretag && (
                          <>
                            <TouchableOpacity style={styles.primärKnapp} onPress={() => öppnaErsättare(p)} disabled={åtgärdLaddar}>
                              <Ionicons name="person-add-outline" size={16} color="#fff" />
                              <Text style={styles.primärKnappText}>Hitta ersättare</Text>
                            </TouchableOpacity>

                            {p.aterstallning_begard_at && (
                              <>
                                <Text style={styles.frånvaroInfo}>Personen vill ångra sin frånvaro.</Text>
                                <View style={styles.åtgärdRad}>
                                  <TouchableOpacity
                                    style={styles.sekundärKnapp}
                                    onPress={() => kör(p.id, () => api.godkännÅterställning(schemaId, p.id), 'Kan inte godkänna')}
                                    disabled={åtgärdLaddar}
                                  >
                                    {åtgärdLaddar ? <ActivityIndicator color="#2563eb" /> : <Text style={styles.sekundärKnappText}>Godkänn återställning</Text>}
                                  </TouchableOpacity>
                                  <TouchableOpacity
                                    style={styles.nekaKnapp}
                                    onPress={() => kör(p.id, () => api.nekaÅterställning(schemaId, p.id))}
                                    disabled={åtgärdLaddar}
                                  >
                                    <Text style={styles.nekaKnappText}>Neka</Text>
                                  </TouchableOpacity>
                                </View>
                              </>
                            )}
                          </>
                        )}
                      </>
                    )}
                  </View>
                )}
              </View>
            );
          })}
        </View>
        )}

        {/* Kraven ligger ovanför ansökningsknappen av samma skäl som löneavdragen: den
            sökande ska se dem INNAN hen söker, inte efteråt. Och ovanför de destruktiva
            knapparna – ingenting ska stå under "Avbryt schemat". */}
        <BehörighetsKrav
          krav={krav}
          läge={kanIntyga ? 'intyga' : 'visning'}
          ikryssade={ikryssade}
          onÄndra={setIkryssade}
        />

        {/* Avbryt schemat står kvar sist, INTE uppe hos sökandelistan: den är destruktiv
            och ska inte ligga bredvid Godkänn-knapparna. */}
        {ärFöretag && schema.status !== 'avbrutet' && (
          <TouchableOpacity style={styles.avbrytSchemaKnapp} onPress={avbryt} disabled={sparar}>
            <Text style={styles.avbrytSchemaText}>Avbryt schemat</Text>
          </TouchableOpacity>
        )}

        {/* Privatpersonens vy: ansök eller hoppa av */}
        {!ärFöretag && ärMitt && (
          <TouchableOpacity style={styles.avbrytSchemaKnapp} onPress={hoppaAv} disabled={sparar}>
            <Text style={styles.avbrytSchemaText}>Hoppa av schemat</Text>
          </TouchableOpacity>
        )}

        {!ärFöretag && !ärTilldelad && harInbjudan && (
          <View style={styles.inbjudanKort}>
            <Ionicons name="mail-outline" size={18} color="#2563eb" accessible={false} importantForAccessibility="no" />
            <View style={{ flex: 1 }}>
              <Text style={styles.inbjudanText}>
                Du har en inbjudan till detta schema – se Förfrågningar under Meddelanden.
              </Text>
              <TouchableOpacity
                onPress={() => navigation.getParent()?.navigate('ChattTab', { screen: 'ChattLista', params: { flik: 'forfragningar' } })}
                accessibilityRole="button"
              >
                <Text style={styles.inbjudanLänk}>Gå till Förfrågningar</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {!ärFöretag && !ärTilldelad && !harInbjudan && harBefintligAnsökan && ansökanStatusText && (
          <View style={styles.ansökanStatusKort}>
            <Ionicons name="information-circle-outline" size={18} color="#2563eb" accessible={false} importantForAccessibility="no" />
            <Text style={styles.ansökanStatusText}>{ansökanStatusText}</Text>
          </View>
        )}

        {!ärFöretag && !ärTilldelad && !harInbjudan && !harBefintligAnsökan && (
          <>
            {!sökt && (
              <>
                <Text style={styles.sektionsRubrik}>Ansökningstext</Text>
                <TextInput
                  style={styles.textArea}
                  placeholder="Berätta kort varför du passar för uppdraget... (valfritt)"
                  value={meddelande}
                  onChangeText={setMeddelande}
                  multiline
                  numberOfLines={4}
                  textAlignVertical="top"
                  maxLength={500}
                />
              </>
            )}
            <TouchableOpacity
              style={[styles.knapp, (sökt || kvarAttKryssa > 0 || ansökningarStängda) && styles.knappInaktiv]}
              onPress={hanteraSökan}
              disabled={sparar || sökt || kvarAttKryssa > 0 || ansökningarStängda}
            >
              {sparar
                ? <ActivityIndicator color="#fff" />
                : (
                  <Text style={styles.knappText}>
                    {ansökningarStängda ? 'Ansökan stängd'
                      : sökt ? 'Ansökan skickad'
                      : kvarAttKryssa > 0 ? `${kvarAttKryssa} krav kvar att kryssa i`
                      : 'Sök hela schemat'}
                  </Text>
                )}
            </TouchableOpacity>
          </>
        )}

        <View style={{ height: 40 }} />
      </ScrollView>
      </KeyboardAvoidingView>

      <Modal visible={avtalsModalSynlig} transparent animationType="fade" onRequestClose={() => setAvtalsModalSynlig(false)}>
        <View style={styles.modalBakgrund}>
          <View style={styles.modalKort}>
            <Text style={styles.modalRubrik}>Avtal krävs</Text>
            <Text style={styles.modalText}>
              Du måste skriva på ditt anställningsavtal som skickats till din e-post. Det kan ta upp till 1 arbetsdag innan du får det.
            </Text>
            <TouchableOpacity style={styles.modalKnapp} onPress={() => setAvtalsModalSynlig(false)}>
              <Text style={styles.modalKnappText}>Stäng</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <BjudInModal
        visible={bjudInSynlig}
        onStäng={() => setBjudInSynlig(false)}
        typ="schema"
        id={schemaId}
        onÄndrad={hämta}
      />

      <AnmälFrånvaroModal
        visible={!!anmälPass}
        onStäng={() => setAnmälPass(null)}
        onSkicka={skickaFrånvaro}
        skickar={anmälSkickar}
        passText={anmälPass ? `${veckodagsNamnLång(anmälPass.datum)} ${formatDagDatum(anmälPass.datum)} · ${anmälPass.starttid}–${anmälPass.sluttid}` : ''}
      />

      <HittaErsättareModal
        visible={!!ersättarePass}
        onStäng={() => setErsättarePass(null)}
        onKlar={() => {
          setErsättarePass(null);
          Alert.alert('Publicerat', 'Ersättarannonsen har publicerats.');
          hämta();
        }}
        data={ersättarePass}
      />
    </>
  );
}

const styles = StyleSheet.create({
  kavContainer: { flex: 1 },
  container: { flex: 1, backgroundColor: '#fff', padding: 20 },
  foretagNamn: { fontSize: 15, color: '#2563eb', fontWeight: '600', marginBottom: 4 },
  titel: { fontSize: 24, fontWeight: 'bold', color: '#1a1a1a', marginBottom: 6 },
  privatBricka: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4, backgroundColor: '#fff7ed', borderWidth: 1, borderColor: '#fed7aa', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, marginBottom: 8 },
  privatBrickaText: { fontSize: 12, fontWeight: '700', color: '#b45309' },
  inbjudKort: { backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 14, padding: 16, marginTop: 8, marginBottom: 8 },
  inbjudText: { fontSize: 13, color: '#64748b', lineHeight: 18, marginBottom: 12 },
  inbjudRad: { flexDirection: 'row', gap: 8 },
  inbjudInput: { flex: 1, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 12, fontSize: 15, backgroundColor: '#fff', color: '#0f172a' },
  inbjudKnapp: { backgroundColor: '#2563eb', borderRadius: 10, paddingHorizontal: 18, justifyContent: 'center' },
  inbjudKnappText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  länkKnapp: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: '#2563eb', borderRadius: 10, paddingVertical: 11 },
  bjudInKnapp: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#2563eb', borderRadius: 10, paddingVertical: 13, marginTop: 8, marginBottom: 8 },
  bjudInKnappText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  länkKnappText: { color: '#2563eb', fontWeight: '600', fontSize: 14 },
  inbjudListRad: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#e2e8f0' },
  inbjudListEmail: { fontSize: 14, color: '#0f172a', flex: 1 },
  inbjudListStatus: { fontSize: 12, fontWeight: '600', color: '#64748b', marginLeft: 8 },
  info: { fontSize: 15, color: '#666', marginBottom: 4 },
  lön: { fontSize: 16, color: '#2563eb', fontWeight: '600', marginBottom: 12 },

  periodKort: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#f8faff', borderRadius: 12, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: '#bfdbfe' },
  periodText: { fontSize: 14, fontWeight: '600', color: '#2563eb' },
  periodTimmar: { fontSize: 13, fontWeight: '500', color: '#3b82f6', marginTop: 2 },

  datumInfoKort: { gap: 8, backgroundColor: '#fffbeb', borderRadius: 12, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: '#fde68a' },
  datumInfoRad: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  datumInfoText: { fontSize: 14, fontWeight: '600', color: '#92400e', flex: 1 },
  datumInfoStängd: { color: '#dc2626' },

  tilldeladKort: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#f0fdf4', borderRadius: 12, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: '#bbf7d0' },
  tilldeladText: { fontSize: 14, fontWeight: '600', color: '#15803d', flex: 1 },
  inbjudanKort: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, backgroundColor: '#eff6ff', borderRadius: 12, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: '#bfdbfe' },
  inbjudanText: { fontSize: 14, fontWeight: '600', color: '#1d4ed8' },
  inbjudanLänk: { fontSize: 14, fontWeight: '700', color: '#2563eb', marginTop: 8, textDecorationLine: 'underline' },
  ansökanStatusKort: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#eff6ff', borderRadius: 12, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: '#bfdbfe' },
  ansökanStatusText: { fontSize: 14, fontWeight: '600', color: '#1d4ed8', flex: 1 },

  adressKort: { backgroundColor: '#f8faff', borderRadius: 12, padding: 14, marginBottom: 16, borderWidth: 1, borderColor: '#bfdbfe' },
  adressRad: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  adressText: { fontSize: 15, color: '#1a1a1a', flex: 1 },
  kartaKnapp: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', borderWidth: 1, borderColor: '#2563eb', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 },
  kartaKnappText: { fontSize: 14, color: '#2563eb', fontWeight: '600' },

  sektionsRubrik: { fontSize: 16, fontWeight: '600', color: '#1a1a1a', marginBottom: 8, marginTop: 12 },
  passRubrikRad: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  redigeraKnapp: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1.5, borderColor: '#2563eb', borderRadius: 10, paddingVertical: 11, marginBottom: 4 },
  redigeraText: { fontSize: 14, color: '#2563eb', fontWeight: '600' },
  sökandeRubrikRad: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sökandeAntal: { backgroundColor: '#2563eb', borderRadius: 11, minWidth: 22, paddingHorizontal: 7, paddingVertical: 2, alignItems: 'center', marginTop: 4 },
  sökandeAntalText: { fontSize: 13, color: '#fff', fontWeight: '700' },
  beskrivning: { fontSize: 15, color: '#444', lineHeight: 22, marginBottom: 12 },
  utbetalningInfo: { fontSize: 13, color: '#666', marginTop: 12 },

  passLista: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, overflow: 'hidden' },
  passRad: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' },
  passDatumBlock: { width: 70 },
  passVeckodag: { fontSize: 11, color: '#9ca3af', fontWeight: '600' },
  passDatum: { fontSize: 14, color: '#1a1a1a', fontWeight: '500' },
  passTid: { fontSize: 14, color: '#374151' },
  passBrickor: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 3 },
  rollBricka: { backgroundColor: '#eff6ff', borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 },
  rollBrickaText: { fontSize: 11, color: '#2563eb', fontWeight: '700' },
  obBricka: { backgroundColor: '#fff7ed', borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 },
  obBrickaText: { fontSize: 11, color: '#c2410c', fontWeight: '700' },
  rastBricka: { backgroundColor: '#f3f4f6', borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 },
  rastBrickaText: { fontSize: 11, color: '#6b7280', fontWeight: '700' },

  // Neutral yta som resten av sidan, med rött bara på ikonen och beloppet. Kortet bar
  // tidigare rött på fem nivåer (bakgrund, ram, rubrik, namn, detaljrad) och skrek mer
  // än det informerade. Minustecknet och den röda summan räcker för att raden ska läsas
  // som ett avdrag.
  avdragKort: { backgroundColor: '#fff', borderRadius: 12, padding: 14, marginTop: 12, borderWidth: 1, borderColor: '#e5e7eb' },
  avdragRubrikRad: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  avdragRubrik: { fontSize: 14, fontWeight: '700', color: '#374151' },
  avdragRad: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 6 },
  avdragNamn: { fontSize: 14, color: '#374151', flexShrink: 1 },
  avdragBelopp: { fontSize: 14, fontWeight: '700', color: '#dc2626' },
  avdragEnhet: { fontSize: 12, fontWeight: '500', color: '#9ca3af' },
  statusBricka: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  statusText: { fontSize: 12, fontWeight: '700' },

  // Frånvaroåtgärder under en passrad.
  passÅtgärder: { paddingHorizontal: 12, paddingBottom: 12, gap: 8, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' },
  frånvaroInfo: { fontSize: 13, color: '#6b7280' },
  frånvaroVäntar: { fontSize: 13, color: '#b45309', fontStyle: 'italic' },
  frånvaroKnapp: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderColor: '#fed7aa', backgroundColor: '#fff7ed', borderRadius: 10, paddingVertical: 10 },
  frånvaroKnappText: { fontSize: 14, color: '#b45309', fontWeight: '700' },
  primärKnapp: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#2563eb', borderRadius: 10, paddingVertical: 11 },
  primärKnappText: { fontSize: 14, color: '#fff', fontWeight: '700' },
  sekundärKnapp: { flex: 1, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#2563eb', borderRadius: 10, paddingVertical: 10 },
  sekundärKnappText: { fontSize: 14, color: '#2563eb', fontWeight: '700' },
  åtgärdRad: { flexDirection: 'row', gap: 8 },
  nekaKnapp: { flex: 1, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#d1d5db', borderRadius: 10, paddingVertical: 10 },
  nekaKnappText: { fontSize: 14, color: '#6b7280', fontWeight: '700' },

  sökandeKort: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fafafa', borderRadius: 12, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: '#e5e7eb' },
  sökandeNamn: { fontSize: 15, fontWeight: '600', color: '#1a1a1a' },
  sökandeInfo: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: 10 },
  namnRad: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#eff6ff', justifyContent: 'center', alignItems: 'center' },
  avatarText: { color: '#2563eb', fontWeight: '700', fontSize: 15 },
  profilLänk: { fontSize: 12, color: '#2563eb', fontWeight: '600', marginTop: 3 },
  sökandeStatusBricka: { borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 },
  sökandeStatusText: { fontSize: 11, fontWeight: '700' },
  sökandeMeddelande: { fontSize: 13, color: '#6b7280', marginTop: 2 },
  chattKnapp: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: '#2563eb', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  chattKnappText: { fontSize: 13, color: '#2563eb', fontWeight: '600' },
  godkännKnapp: { backgroundColor: '#2563eb', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  godkännText: { fontSize: 13, color: '#fff', fontWeight: '600' },
  avvisaKnapp: { borderWidth: 1, borderColor: '#ef4444', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 },
  avvisaText: { fontSize: 13, color: '#ef4444', fontWeight: '600' },
  tomText: { fontSize: 14, color: '#9ca3af', fontStyle: 'italic', marginBottom: 8 },

  avbrytSchemaKnapp: { borderWidth: 1.5, borderColor: '#ef4444', borderRadius: 12, padding: 14, alignItems: 'center', marginTop: 20 },
  avbrytSchemaText: { color: '#ef4444', fontWeight: '600', fontSize: 15 },

  textArea: { borderWidth: 1, borderColor: '#ddd', borderRadius: 10, padding: 14, fontSize: 15, backgroundColor: '#fafafa', minHeight: 110, marginBottom: 16 },
  knapp: { backgroundColor: '#2563eb', borderRadius: 12, padding: 16, alignItems: 'center', marginTop: 12 },
  knappInaktiv: { backgroundColor: '#9ca3af' },
  knappText: { color: '#fff', fontWeight: '600', fontSize: 16 },

  obSektion: { backgroundColor: '#fff7ed', borderRadius: 12, padding: 14, marginBottom: 16, borderWidth: 1, borderColor: '#fed7aa' },
  obRubrikRad: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  obBadge: { backgroundColor: '#ea580c', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 },
  obBadgeText: { fontSize: 12, fontWeight: '700', color: '#fff' },
  obRubrik: { fontSize: 14, fontWeight: '700', color: '#9a3412' },
  obRad: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  obIntervall: { fontSize: 14, color: '#7c2d12', fontWeight: '600' },
  obTillägg: { fontSize: 14, color: '#9a3412' },
  obBelopp: { fontWeight: '700', color: '#c2410c' },

  modalBakgrund: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 32 },
  modalKort: { backgroundColor: '#fff', borderRadius: 16, padding: 24, width: '100%' },
  modalRubrik: { fontSize: 18, fontWeight: '700', color: '#1a1a1a', marginBottom: 12 },
  modalText: { fontSize: 15, color: '#555', lineHeight: 22, marginBottom: 24 },
  modalKnapp: { backgroundColor: '#2563eb', borderRadius: 10, padding: 14, alignItems: 'center' },
  modalKnappText: { color: '#fff', fontWeight: '600', fontSize: 15 },
});
