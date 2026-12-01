import { useCallback, useEffect, useState } from 'react';
import { NavigationContainer, useNavigationContainerRef } from '@react-navigation/native';
import * as Notifications from 'expo-notifications';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { AppState, Image, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';

import { useAuth } from '../context/AuthContext';
import { useNotifikationer } from '../context/NotifikationsContext';
import { useAttAvsluta } from '../context/AttAvslutaContext';
import { useNyaPass } from '../context/NyaPassContext';
import { useInkorg } from '../context/InkorgsContext';
import { useRealtidsPing } from '../context/RealtidsContext';
import { api } from '../api/klient';
import LoggaInScreen from '../screens/LoggaInScreen';
import RegistreraScreen from '../screens/RegistreraScreen';
import JobbScreen from '../screens/JobbScreen';
import ÖversiktScreen from '../screens/ÖversiktScreen';
import JobbDetaljScreen from '../screens/JobbDetaljScreen';
import ProfilScreen from '../screens/ProfilScreen';
import MinaAnsokningarScreen from '../screens/MinaAnsokningarScreen';
import ChattScreen from '../screens/ChattScreen';
import ChattListaScreen from '../screens/ChattListaScreen';
import PubliceraJobbScreen from '../screens/PubliceraJobbScreen';
import MinaJobbScreen from '../screens/MinaJobbScreen';
import RedigeraJobbScreen from '../screens/RedigeraJobbScreen';
import SökandeProfilScreen from '../screens/SökandeProfilScreen';
import JobbAnsokningarScreen from '../screens/JobbAnsokningarScreen';
import BetygsattScreen from '../screens/BetygsattScreen';
import RedigeraProfilScreen from '../screens/RedigeraProfilScreen';
import MinaPassScreen from '../screens/MinaPassScreen';
import FöretagsProfilScreen from '../screens/FöretagsProfilScreen';
import RapporterScreen from '../screens/RapporterScreen';
import VerifieraEmailScreen from '../screens/VerifieraEmailScreen';
import PubliceraSchemaScreen from '../screens/PubliceraSchemaScreen';
import SchemaDetaljScreen from '../screens/SchemaDetaljScreen';
import RedigeraSchemaScreen from '../screens/RedigeraSchemaScreen';
import SchemaKalenderScreen from '../screens/SchemaKalenderScreen';
import InkorgsScreen from '../screens/InkorgsScreen';
import GlömtLösenordScreen from '../screens/GlömtLösenordScreen';
import OfflineBanner from '../components/OfflineBanner';
import OnboardingGate from '../components/OnboardingGate';
import { FÄRG } from '../utils/tema';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

// Delad header-stil för alla stacknavigatorer: ljus yta, dämpad underkant i stället för
// tung skugga, indigo tint och svensk slide-övergång. Innehållsytan får appens bakgrund så
// att skärmar utan egen bakgrundsfärg inte blir gråa/vita om vartannat.
const headerTema = {
  headerStyle: { backgroundColor: FÄRG.yta },
  headerTitleStyle: { fontSize: 17, fontWeight: '700', color: FÄRG.text },
  headerTintColor: FÄRG.primär,
  headerShadowVisible: false,
  contentStyle: { backgroundColor: FÄRG.bakgrund },
  animation: 'slide_from_right',
};

function ChatKnapp({ navigation }) {
  const { totalOlästa } = useNotifikationer();
  return (
    <TouchableOpacity
      onPress={() => navigation.getParent()?.navigate('ChattTab')}
      style={badgeStyles.knapp}
      hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel="Öppna chattar"
    >
      <Ionicons name="chatbubble-ellipses" size={22} color={FÄRG.primär} />
      {totalOlästa > 0 && (
        <View style={badgeStyles.badge}>
          <Text style={badgeStyles.badgeText}>
            {totalOlästa > 9 ? '9+' : String(totalOlästa)}
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

function AuthNavigator() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="LoggaIn" component={LoggaInScreen} />
      <Stack.Screen name="Registrera" component={RegistreraScreen} />
      <Stack.Screen name="GlömtLösenord" component={GlömtLösenordScreen} />
      <Stack.Screen name="VerifieraEmail" component={VerifieraEmailScreen} />
    </Stack.Navigator>
  );
}

function JobbNavigator() {
  return (
    <Stack.Navigator
      screenOptions={({ navigation }) => ({
        ...headerTema,
        headerRight: () => <ChatKnapp navigation={navigation} />,
      })}
    >
      <Stack.Screen name="Jobb" component={JobbScreen} options={{ title: 'Lediga jobb' }} />
      <Stack.Screen name="JobbDetalj" component={JobbDetaljScreen} options={{ title: 'Jobbdetaljer' }} />
      <Stack.Screen name="SchemaDetalj" component={SchemaDetaljScreen} options={{ title: 'Schema' }} />
      <Stack.Screen name="FöretagsProfil" component={FöretagsProfilScreen} options={{ title: 'Företagsprofil' }} />
      <Stack.Screen name="JobbAnsokningar" component={JobbAnsokningarScreen} options={({ route }) => ({ title: route.params?.titel ?? 'Ansökningar' })} />
      <Stack.Screen name="Chatt" component={ChattScreen} options={{ title: 'Chatt' }} />
    </Stack.Navigator>
  );
}

function AnsökningarNavigator() {
  return (
    <Stack.Navigator
      screenOptions={({ navigation }) => ({
        ...headerTema,
        headerRight: () => <ChatKnapp navigation={navigation} />,
      })}
    >
      <Stack.Screen name="MinaAnsokningar" component={MinaAnsokningarScreen} options={{ title: 'Mina ansökningar' }} />
      <Stack.Screen name="Chatt" component={ChattScreen} options={{ title: 'Chatt' }} />
      {/* Chattens klickbara namn leder privatpersonen till företagsprofilen – måste finnas i stacken. */}
      <Stack.Screen name="FöretagsProfil" component={FöretagsProfilScreen} options={{ title: 'Företagsprofil' }} />
      <Stack.Screen name="Betygsatt" component={BetygsattScreen} options={{ title: 'Betygsätt' }} />
    </Stack.Navigator>
  );
}

function InkorgNavigator() {
  return (
    <Stack.Navigator
      screenOptions={({ navigation }) => ({
        ...headerTema,
        headerRight: () => <ChatKnapp navigation={navigation} />,
      })}
    >
      <Stack.Screen name="Inkorg" component={InkorgsScreen} options={{ title: 'Inkorg' }} />
      {/* Posterna öppnar dessa skärmar; de måste finnas i stacken för att navigeringen
          ska stanna kvar i Inkorg-fliken. */}
      <Stack.Screen name="Chatt" component={ChattScreen} options={{ title: 'Chatt' }} />
      <Stack.Screen name="JobbAnsokningar" component={JobbAnsokningarScreen} options={({ route }) => ({ title: route.params?.titel ?? 'Ansökningar' })} />
      <Stack.Screen name="JobbDetalj" component={JobbDetaljScreen} options={{ title: 'Jobbdetaljer' }} />
      <Stack.Screen name="SchemaDetalj" component={SchemaDetaljScreen} options={{ title: 'Schema' }} />
      <Stack.Screen name="SökanadeProfil" component={SökandeProfilScreen} options={{ title: 'Sökandes profil' }} />
      {/* Chattens klickbara namn leder privatpersonen till företagsprofilen – måste finnas i stacken. */}
      <Stack.Screen name="FöretagsProfil" component={FöretagsProfilScreen} options={{ title: 'Företagsprofil' }} />
      <Stack.Screen name="Betygsatt" component={BetygsattScreen} options={{ title: 'Betygsätt' }} />
    </Stack.Navigator>
  );
}

function MinaPassNavigator() {
  return (
    <Stack.Navigator
      screenOptions={({ navigation }) => ({
        ...headerTema,
        headerRight: () => <ChatKnapp navigation={navigation} />,
      })}
    >
      <Stack.Screen name="MinaPass" component={MinaPassScreen} options={{ title: 'Mina pass' }} />
      <Stack.Screen name="JobbDetalj" component={JobbDetaljScreen} options={{ title: 'Jobbdetaljer' }} />
      <Stack.Screen name="SchemaDetalj" component={SchemaDetaljScreen} options={{ title: 'Schema' }} />
      <Stack.Screen name="FöretagsProfil" component={FöretagsProfilScreen} options={{ title: 'Företagsprofil' }} />
      <Stack.Screen name="Chatt" component={ChattScreen} options={{ title: 'Chatt' }} />
    </Stack.Navigator>
  );
}

function ChattNavigator() {
  return (
    <Stack.Navigator screenOptions={headerTema}>
      <Stack.Screen name="ChattLista" component={ChattListaScreen} options={{ title: 'Chattar' }} />
      <Stack.Screen name="Chatt" component={ChattScreen} options={{ title: 'Chatt' }} />
      {/* Chattens klickbara namn leder till motpartens profil (företag→sökande, privat→företag).
          Båda roller når chatten härifrån, så båda skärmarna måste finnas i stacken. */}
      <Stack.Screen name="SökanadeProfil" component={SökandeProfilScreen} options={{ title: 'Sökandes profil' }} />
      <Stack.Screen name="FöretagsProfil" component={FöretagsProfilScreen} options={{ title: 'Företagsprofil' }} />
      <Stack.Screen name="Betygsatt" component={BetygsattScreen} options={{ title: 'Betygsätt' }} />
      <Stack.Screen name="JobbAnsokningar" component={JobbAnsokningarScreen} options={({ route }) => ({ title: route.params?.titel ?? 'Ansökningar' })} />
    </Stack.Navigator>
  );
}

function ProfilNavigator() {
  return (
    <Stack.Navigator
      screenOptions={({ navigation }) => ({
        ...headerTema,
        headerRight: () => <ChatKnapp navigation={navigation} />,
      })}
    >
      <Stack.Screen name="ProfilHuvud" component={ProfilScreen} options={{ title: 'Profil' }} />
      <Stack.Screen name="RedigeraProfil" component={RedigeraProfilScreen} options={{ title: 'Redigera profil' }} />
      <Stack.Screen name="SchemaKalender" component={SchemaKalenderScreen} options={{ title: 'Schemaöversikt' }} />
      {/* Kalenderns passkort öppnar schemat, och SchemaDetalj har i sin tur en
          redigeraknapp – båda måste finnas i den här stacken, annars leder de ingenstans.
          Redigeringen är fortfarande oåtkomlig för privatpersoner: ingången till kalendern
          är gated på !ärPrivatperson i ProfilScreen, och redigeraknappen renderas bara
          när ärFöretag. */}
      <Stack.Screen name="SchemaDetalj" component={SchemaDetaljScreen} options={{ title: 'Schema' }} />
      <Stack.Screen name="RedigeraSchema" component={RedigeraSchemaScreen} options={{ title: 'Redigera schema' }} />
      {/* Sökandelistan i SchemaDetalj är klickbar, och schemat nås härifrån via
          Schemaöversikt – utan registreringen leder namnet ingenstans i den här stacken. */}
      <Stack.Screen name="SökanadeProfil" component={SökandeProfilScreen} options={{ title: 'Sökandes profil' }} />
      {/* Schemaöversikten öppnar chatten direkt när man trycker på en person, och
          SökandeProfils "Öppna chatt"-knapp pekar också hit – måste finnas i stacken. */}
      <Stack.Screen name="Chatt" component={ChattScreen} options={{ title: 'Chatt' }} />
    </Stack.Navigator>
  );
}

function ÖversiktNavigator() {
  return (
    <Stack.Navigator
      screenOptions={({ navigation }) => ({
        ...headerTema,
        headerRight: () => <ChatKnapp navigation={navigation} />,
      })}
    >
      <Stack.Screen name="Översikt" component={ÖversiktScreen} options={{ title: 'Översikt' }} />
      {/* Kommande pass öppnar jobbets ansökningar; senaste ansökningar öppnar chatten. Båda
          (och chattens vidare vägar) måste finnas i stacken för att navigeringen ska stanna
          kvar i Översikt-fliken. */}
      <Stack.Screen name="JobbAnsokningar" component={JobbAnsokningarScreen} options={({ route }) => ({ title: route.params?.titel ?? 'Ansökningar' })} />
      <Stack.Screen name="SökanadeProfil" component={SökandeProfilScreen} options={{ title: 'Sökandes profil' }} />
      <Stack.Screen name="Chatt" component={ChattScreen} options={{ title: 'Chatt' }} />
      <Stack.Screen name="Betygsatt" component={BetygsattScreen} options={{ title: 'Betygsätt' }} />
    </Stack.Navigator>
  );
}

function MinaJobbNavigator() {
  return (
    <Stack.Navigator
      screenOptions={({ navigation }) => ({
        ...headerTema,
        headerRight: () => <ChatKnapp navigation={navigation} />,
      })}
    >
      <Stack.Screen name="MinaJobb" component={MinaJobbScreen} options={{ title: 'Mina annonser' }} />
      <Stack.Screen name="SchemaDetalj" component={SchemaDetaljScreen} options={{ title: 'Schema' }} />
      {/* Bara i företagets navigator – privatpersonernas vägar till SchemaDetalj ska inte
          kunna nå redigeringen. */}
      <Stack.Screen name="RedigeraSchema" component={RedigeraSchemaScreen} options={{ title: 'Redigera schema' }} />
      <Stack.Screen name="RedigeraJobb" component={RedigeraJobbScreen} options={{ title: 'Redigera annons' }} />
      <Stack.Screen name="JobbAnsokningar" component={JobbAnsokningarScreen} options={({ route }) => ({ title: route.params?.titel ?? 'Ansökningar' })} />
      <Stack.Screen name="SökanadeProfil" component={SökandeProfilScreen} options={{ title: 'Sökandes profil' }} />
      <Stack.Screen name="Chatt" component={ChattScreen} options={{ title: 'Chatt' }} />
      <Stack.Screen name="Betygsatt" component={BetygsattScreen} options={{ title: 'Betygsätt' }} />
    </Stack.Navigator>
  );
}

function PubliceraNavigator() {
  return (
    <Stack.Navigator
      screenOptions={({ navigation }) => ({
        ...headerTema,
        headerRight: () => <ChatKnapp navigation={navigation} />,
      })}
    >
      <Stack.Screen name="PubliceraJobb" component={PubliceraJobbScreen} options={{ title: 'Publicera jobb' }} />
      <Stack.Screen name="PubliceraSchema" component={PubliceraSchemaScreen} options={{ title: 'Publicera schema' }} />
    </Stack.Navigator>
  );
}

function RapporterNavigator() {
  return (
    <Stack.Navigator screenOptions={headerTema}>
      <Stack.Screen name="RapporterHuvud" component={RapporterScreen} options={{ title: 'Tidrapporter' }} />
      <Stack.Screen name="SökanadeProfil" component={SökandeProfilScreen} options={{ title: 'Sökandes profil' }} />
      <Stack.Screen name="FöretagsProfil" component={FöretagsProfilScreen} options={{ title: 'Företagsprofil' }} />
      <Stack.Screen name="JobbDetalj" component={JobbDetaljScreen} options={{ title: 'Jobbdetaljer' }} />
    </Stack.Navigator>
  );
}

function HuvudNavigator() {
  const { användare, återhämtaAnvändare } = useAuth();
  const { uppdateraOlästa } = useNotifikationer();
  const { antalAttAvsluta, antalNyaAnsökningar, uppdateraAttAvsluta } = useAttAvsluta();
  const { antalNyaPass, uppdateraNyaPass } = useNyaPass();
  const { antalInkorg, uppdateraInkorg } = useInkorg();
  const ärPrivatperson = användare?.typ === 'privatperson';
  const ärFöretag = användare?.typ === 'företag';
  const ärAdmin = användare?.email === 'info@fastgig.se';

  // Välkomstruta som visas en gång direkt efter att en ny privatperson kommit in i appen
  const [visaVälkomst, setVisaVälkomst] = useState(false);

  // Räknar om antalet olästa (röd prick + badge på chattikonen) från servern.
  const laddaOlästa = useCallback(async () => {
    if (!användare?.id) return;
    try {
      const data = await api.hämtaKonversationer();
      uppdateraOlästa(data, användare.id);
    } catch {}
  }, [användare?.id, uppdateraOlästa]);

  // Initialisera badge-räknaren direkt vid inloggning, innan chattlistan öppnats
  useEffect(() => { laddaOlästa(); }, [laddaOlästa]);

  // Seed:a antalet pass som behöver avslutas direkt vid inloggning, så badgen syns
  // även innan företaget öppnat Mina jobb-fliken.
  useEffect(() => {
    if (ärFöretag) uppdateraAttAvsluta();
  }, [användare?.id, ärFöretag]);

  // Seed:a antalet nyss godkända pass (orange prick på Mina pass) direkt vid inloggning, så
  // privatpersonen ser badgen även innan fliken öppnats.
  useEffect(() => {
    if (ärPrivatperson) uppdateraNyaPass();
  }, [användare?.id, ärPrivatperson]);

  // Seed:a antalet åtgärder i inkorgen (badge på Inkorg-fliken) direkt vid inloggning, för
  // både företag och privatperson.
  useEffect(() => {
    if (användare?.id) uppdateraInkorg();
  }, [användare?.id, uppdateraInkorg]);

  // Äkta realtid: en signal (utan innehåll) på användarens privata kanal räknar om olästa
  // (och pass-att-avsluta för företag) direkt när något nytt skapats i databasen.
  useRealtidsPing((payload) => {
    laddaOlästa();
    if (ärFöretag) uppdateraAttAvsluta();
    // Ett godkännande skickar 'pass-status'; räkna om den orangea Mina pass-pricken direkt.
    if (ärPrivatperson) uppdateraNyaPass();
    // Inkorgens badge räknas om på varje signal – billigt och alltid färskt för båda roller.
    uppdateraInkorg();
    // Admin har godkänt avtalet: hämta om profilen så att avtalGodkant blir true
    // och "Avtal krävs"-spärren släpper direkt, utan omstart. Bara denna typ
    // triggar en profilhämtning – vanliga pings (meddelande, tidrapport) ska inte.
    if (payload?.typ === 'avtal') återhämtaAnvändare();
  });

  // Fallback vid förgrund: om realtidskopplingen tappats medan appen legat i bakgrunden
  // (vanligt på mobil) hämtas färskt läge direkt när appen öppnas igen.
  useEffect(() => {
    const prenumeration = AppState.addEventListener('change', (status) => {
      if (status !== 'active') return;
      laddaOlästa();
      if (ärFöretag) uppdateraAttAvsluta();
      // Täcker fallet att admin godkände avtalet medan appen låg i bakgrunden och
      // realtidspingen missades: hämta om profilen när appen väcks.
      if (ärPrivatperson) återhämtaAnvändare();
      // Ett godkännande kan ha kommit medan appen låg i bakgrunden – räkna om pricken.
      if (ärPrivatperson) uppdateraNyaPass();
    });
    return () => prenumeration.remove();
  }, [laddaOlästa, ärFöretag, ärPrivatperson, uppdateraAttAvsluta, återhämtaAnvändare, uppdateraNyaPass]);

  // Kolla om välkomstrutan ska visas (flagga sätts vid e-postverifiering)
  useEffect(() => {
    async function kollaVälkomst() {
      const flagga = await AsyncStorage.getItem('visaVälkomst');
      if (flagga === 'true') setVisaVälkomst(true);
    }
    kollaVälkomst();
  }, []);

  async function stängVälkomst() {
    await AsyncStorage.removeItem('visaVälkomst');
    setVisaVälkomst(false);
  }

  return (
    <>
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: FÄRG.primär,
        tabBarInactiveTintColor: FÄRG.textSvag,
        tabBarStyle: { backgroundColor: FÄRG.yta, borderTopColor: FÄRG.kant, borderTopWidth: 1, height: 60, paddingBottom: 8, paddingTop: 6 },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        tabBarIcon: ({ color, size, focused }) => {
          const ikoner = {
            ÖversiktTab:    focused ? 'grid'            : 'grid-outline',
            JobbTab:        focused ? 'briefcase'       : 'briefcase-outline',
            AnsökningarTab: focused ? 'document-text'  : 'document-text-outline',
            MinaPassTab:    focused ? 'time'            : 'time-outline',
            MinaJobbTab:    focused ? 'list'            : 'list-outline',
            PubliceraTab:   focused ? 'add-circle'      : 'add-circle-outline',
            InkorgTab:      focused ? 'mail'            : 'mail-outline',
            RapporterTab:   focused ? 'bar-chart'       : 'bar-chart-outline',
            Profil:         focused ? 'person'          : 'person-outline',
          };
          return <Ionicons name={ikoner[route.name]} size={size} color={color} />;
        },
      })}
    >
      {ärPrivatperson && (
        <Tab.Screen name="JobbTab" component={JobbNavigator} options={{ tabBarLabel: 'Jobb' }} />
      )}
      {ärPrivatperson && (
        <Tab.Screen name="AnsökningarTab" component={AnsökningarNavigator} options={{ tabBarLabel: 'Ansökningar' }} />
      )}
      {ärPrivatperson && (
        <Tab.Screen
          name="MinaPassTab"
          component={MinaPassNavigator}
          options={{
            tabBarLabel: 'Mina pass',
            // Orange prick/badge när ett eller flera pass nyligen godkänts – släcks när
            // fliken öppnats (markeraPassSedda i MinaPassScreen).
            tabBarBadge: antalNyaPass > 0 ? (antalNyaPass > 9 ? '9+' : antalNyaPass) : undefined,
            tabBarBadgeStyle: { backgroundColor: FÄRG.varning },
          }}
        />
      )}
      {ärPrivatperson && (
        <Tab.Screen
          name="InkorgTab"
          component={InkorgNavigator}
          options={{
            tabBarLabel: 'Inkorg',
            // Antal åtgärder att hantera – nollas av sig själv när listan tömts.
            tabBarBadge: antalInkorg > 0 ? (antalInkorg > 9 ? '9+' : antalInkorg) : undefined,
            tabBarBadgeStyle: { backgroundColor: FÄRG.varning },
          }}
        />
      )}
      {ärFöretag && (
        <Tab.Screen
          name="ÖversiktTab"
          component={ÖversiktNavigator}
          options={{
            tabBarLabel: 'Översikt',
            // Samma badge som Mina annonser: pass att avsluta + nya ansökningar.
            tabBarBadge: (antalAttAvsluta + antalNyaAnsökningar) > 0
              ? ((antalAttAvsluta + antalNyaAnsökningar) > 9 ? '9+' : (antalAttAvsluta + antalNyaAnsökningar))
              : undefined,
            tabBarBadgeStyle: { backgroundColor: FÄRG.varning },
          }}
        />
      )}
      {ärFöretag && (
        <Tab.Screen
          name="MinaJobbTab"
          component={MinaJobbNavigator}
          options={{
            tabBarLabel: 'Mina annonser',
            // Summan av saker att hantera på Mina jobb: pass att avsluta + nya ansökningar.
            tabBarBadge: (antalAttAvsluta + antalNyaAnsökningar) > 0
              ? ((antalAttAvsluta + antalNyaAnsökningar) > 9 ? '9+' : (antalAttAvsluta + antalNyaAnsökningar))
              : undefined,
            tabBarBadgeStyle: { backgroundColor: FÄRG.varning },
          }}
        />
      )}
      {ärFöretag && (
        <Tab.Screen name="PubliceraTab" component={PubliceraNavigator} options={{ tabBarLabel: 'Publicera' }} />
      )}
      {ärFöretag && (
        <Tab.Screen
          name="InkorgTab"
          component={InkorgNavigator}
          options={{
            tabBarLabel: 'Inkorg',
            // Antal åtgärder att hantera – nollas av sig själv när listan tömts.
            tabBarBadge: antalInkorg > 0 ? (antalInkorg > 9 ? '9+' : antalInkorg) : undefined,
            tabBarBadgeStyle: { backgroundColor: FÄRG.varning },
          }}
        />
      )}
      <Tab.Screen
        name="ChattTab"
        component={ChattNavigator}
        options={{ tabBarButton: () => null, tabBarItemStyle: { display: 'none' } }}
      />
      {ärAdmin && (
        <Tab.Screen name="RapporterTab" component={RapporterNavigator} options={{ tabBarLabel: 'Rapporter' }} />
      )}
      <Tab.Screen name="Profil" component={ProfilNavigator} options={{ tabBarLabel: 'Profil' }} />
    </Tab.Navigator>

    <Modal visible={visaVälkomst} transparent animationType="fade" onRequestClose={() => {}}>
      <View style={styles.välkomstÖverlägg}>
        <View style={styles.välkomstRuta}>
          <Text style={styles.välkomstRubrik}>Välkommen till FastGig!</Text>
          <Text style={styles.välkomstText}>
            Du kommer inom 24 timmar att få ett anställningsavtal skickat till din mejl.
            Du behöver signera avtalet innan du kan söka jobb.
          </Text>
          <TouchableOpacity style={styles.välkomstKnapp} onPress={stängVälkomst}>
            <Text style={styles.välkomstKnappText}>OK</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  välkomstÖverlägg: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'center', alignItems: 'center', padding: 32 },
  välkomstRuta: { backgroundColor: FÄRG.yta, borderRadius: 20, padding: 28, width: '100%', maxWidth: 360, alignItems: 'center' },
  välkomstRubrik: { fontSize: 20, fontWeight: 'bold', color: FÄRG.text, marginBottom: 12, textAlign: 'center' },
  välkomstText: { fontSize: 15, color: FÄRG.textDämpad, textAlign: 'center', lineHeight: 22, marginBottom: 24 },
  välkomstKnapp: { backgroundColor: FÄRG.primär, borderRadius: 12, paddingVertical: 14, paddingHorizontal: 32, alignItems: 'center', width: '100%' },
  välkomstKnappText: { color: '#fff', fontWeight: '700', fontSize: 16 },
});

const badgeStyles = StyleSheet.create({
  // Fast, rund tryckyta – ändrar aldrig storlek (hitSlop utökar bara träffytan)
  knapp: {
    width: 40,
    height: 40,
    borderRadius: 20,
    marginRight: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  // Liten röd notis-bubbla i övre högra hörnet, fast storlek
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#ef4444',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '700' },
});

const laddningsStyles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: FÄRG.bakgrund },
  // resizeMode 'contain' i JSX:en gör att märket behåller sina proportioner även om
  // filen inte är kvadratisk – rutan här är bara en övre gräns.
  logga: { width: 96, height: 96, marginBottom: 20 },
  logotyp: { fontSize: 52, fontWeight: 'bold', color: FÄRG.primär, letterSpacing: -1, marginBottom: 8 },
  tagline: { fontSize: 15, color: FÄRG.textSvag },
});

export default function Navigation() {
  const { användare, laddar } = useAuth();
  const [visaSplash, setVisaSplash] = useState(true);
  // Ref mot navigationscontainern. Behövs för att navigera från notis-lyssnaren, som ligger
  // utanför navigatorträdet (HuvudNavigator renderas direkt i NavigationContainer, så
  // useNavigation finns inte där).
  const navigationRef = useNavigationContainerRef();

  useEffect(() => {
    const timer = setTimeout(() => setVisaSplash(false), 1500);
    return () => clearTimeout(timer);
  }, []);

  // Tryck på en notis öppnar rätt vy i appen. Inbjudningar öppnar jobbet/schemat; en
  // jobbförfrågan öppnar chatten med företaget. Privatpersonens SchemaDetalj/JobbDetalj
  // ligger i JobbTab → JobbNavigator, chatten i ChattTab → ChattNavigator.
  // getLastNotificationResponseAsync täcker kallstart (appen var helt stängd när notisen
  // trycktes); lyssnaren täcker appen igång/i bakgrunden. Gatead på privatperson eftersom
  // företagets vyer ligger i andra flikar.
  useEffect(() => {
    if (användare?.typ !== 'privatperson') return undefined;

    function öppna(skärm, params, { flik = 'JobbTab', försök = 0 } = {}) {
      if (navigationRef.isReady()) {
        navigationRef.navigate(flik, { screen: skärm, params });
      } else if (försök < 10) {
        // Kallstart: containern kan vara omonterad en kort stund efter att svaret lästs.
        setTimeout(() => öppna(skärm, params, { flik, försök: försök + 1 }), 300);
      }
    }
    async function hanteraSvar(svar) {
      const data = svar?.notification?.request?.content?.data;
      if (!data?.typ) return;

      // Jobbförfrågan via chatten: inget jobb finns ännu (skapas vid accept), så öppna
      // chatten med företaget där JobbforfraganKort visar Acceptera/Avböj.
      if (data.typ === 'jobbforfragan') {
        if (data.medAnvandareId != null) {
          öppna('Chatt', { medAnvandareId: data.medAnvandareId }, { flik: 'ChattTab' });
        }
        return;
      }

      // 'schema_inbjudan' behålls som alias för äldre notiser; nya använder 'inbjudan'.
      if (data.typ !== 'inbjudan' && data.typ !== 'schema_inbjudan') return;
      if (data.schemaId) {
        öppna('SchemaDetalj', { schemaId: data.schemaId });
      } else if (data.jobbId) {
        // JobbDetalj tar hela jobb-objektet (ingen hämtning per id där), så vi hämtar det här.
        try {
          const jobb = await api.hämtaJobbId(data.jobbId);
          öppna('JobbDetalj', { jobb });
        } catch {
          /* kunde inte hämta jobbet – ignorera tyst, personen kan öppna det via Förfrågningar */
        }
      }
    }

    const sub = Notifications.addNotificationResponseReceivedListener(hanteraSvar);
    Notifications.getLastNotificationResponseAsync().then(svar => { if (svar) hanteraSvar(svar); });
    return () => sub.remove();
  }, [användare?.typ, navigationRef]);

  if (laddar || visaSplash) {
    return (
      <View style={laddningsStyles.container}>
        <Image
          source={require('../../assets/logotyp.png')}
          style={laddningsStyles.logga}
          resizeMode="contain"
          accessibilityIgnoresInvertColors
        />
        <Text style={laddningsStyles.logotyp}>FastGig</Text>
        <Text style={laddningsStyles.tagline}>Flexibla jobb, enkelt</Text>
      </View>
    );
  }

  return (
    // Bannern ligger utanför NavigationContainer och överlever därför skärmbyten.
    // Den renderas efter navigationen så att den hamnar överst i staplingsordningen.
    <View style={{ flex: 1 }}>
      <NavigationContainer ref={navigationRef}>
        {användare ? <HuvudNavigator /> : <AuthNavigator />}
      </NavigationContainer>
      {/* Onboarding-guiden ritas ovanför navigatorn (Modal) och visas en gång för nya
          privatpersoner. Gaten avgör själv om något ska synas. */}
      {användare && <OnboardingGate användare={användare} />}
      <OfflineBanner />
    </View>
  );
}
