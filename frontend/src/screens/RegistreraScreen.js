import { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Alert, ScrollView, KeyboardAvoidingView, Platform, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { felText } from '../api/klient';
import Knapp from '../components/Knapp';
import DatumVäljare from '../components/DatumVäljare';
import StadInput, { ärGiltigStad } from '../components/StadInput';
import FältFel from '../components/FältFel';
import { FÄRG, TEXT, STIL, RADIE } from '../utils/tema';

export default function RegistreraScreen({ navigation }) {
  const { registrera } = useAuth();
  const [namn, setNamn] = useState('');
  const [email, setEmail] = useState('');
  const [lösenord, setLösenord] = useState('');
  const [lösenordUpprepa, setLösenordUpprepa] = useState('');
  const [visaLösenord, setVisaLösenord] = useState(false);
  const [typ, setTyp] = useState('privatperson');
  const [telefonnummer, setTelefonnummer] = useState('');
  const [fodelsedatum, setFodelsedatum] = useState('');
  const [beskrivning, setBeskrivning] = useState('');
  const [bransch, setBransch] = useState('');
  const [stad, setStad] = useState('');
  const [hemsida, setHemsida] = useState('');
  const [organisationsnummer, setOrganisationsnummer] = useState('');
  const [fakturaadress, setFakturaadress] = useState('');
  const [postnummer, setPostnummer] = useState('');
  const [ort, setOrt] = useState('');
  const [fakturamail, setFakturamail] = useState('');
  const [referensperson, setReferensperson] = useState('');
  const [godkantPolicy, setGodkantPolicy] = useState(false);
  const [stadFel, setStadFel] = useState('');
  const [laddar, setLaddar] = useState(false);

  async function hanteraRegistrering() {
    if (!namn || !email || !lösenord) {
      Alert.alert('Fel', 'Fyll i namn, email och lösenord');
      return;
    }
    // Bekräftelsefältet valideras bara här på klienten – det skickas aldrig till
    // servern. Utan det hashas en felstavning ordagrant och går inte att verifiera.
    if (lösenord !== lösenordUpprepa) {
      Alert.alert('Fel', 'Lösenorden matchar inte');
      return;
    }
    if (!telefonnummer.trim()) {
      Alert.alert('Fel', 'Telefonnummer krävs');
      return;
    }
    if (typ === 'privatperson' && !fodelsedatum) {
      Alert.alert('Fel', 'Ange ditt födelsedatum');
      return;
    }
    // Privatpersoner måste välja vilken stad de bor i ur listan (fri text tillåts aldrig –
    // splittrar stadsmatchningen i backend). Visas inline via FältFel, backend validerar också.
    if (typ === 'privatperson' && !ärGiltigStad(stad)) {
      setStadFel('Välj en stad ur listan');
      return;
    }
    if (typ === 'företag') {
      if (!organisationsnummer.trim() || !fakturaadress.trim() || !postnummer.trim() || !ort.trim() || !fakturamail.trim() || !referensperson.trim()) {
        Alert.alert('Fel', 'Alla fält för företag är obligatoriska');
        return;
      }
      if (!/^\d{6}-\d{4}$/.test(organisationsnummer.trim())) {
        Alert.alert('Fel', 'Organisationsnummer måste ha format XXXXXX-XXXX');
        return;
      }
    }
    setLaddar(true);
    try {
      const företagsInfo = typ === 'företag'
        ? {
            beskrivning: beskrivning.trim() || null,
            bransch: bransch.trim() || null,
            stad: stad.trim() || null,
            hemsida: hemsida.trim() || null,
            organisationsnummer: organisationsnummer.trim(),
            fakturaadress: fakturaadress.trim(),
            postnummer: postnummer.trim(),
            ort: ort.trim(),
            fakturamail: fakturamail.trim(),
            referensperson: referensperson.trim(),
          }
        : {};
      const extra = { ...företagsInfo, telefonnummer: telefonnummer.trim() || null, fodelsedatum: typ === 'privatperson' ? fodelsedatum || null : null };
      // Privatpersonens bostadsort. Företagets stad ligger redan i företagsInfo och är valfri.
      if (typ === 'privatperson') extra.stad = stad.trim() || null;
      const svar = await registrera(namn, email, lösenord, typ, extra);
      if (svar?.väntarVerifiering) {
        navigation.replace('VerifieraEmail', { email });
      }
    } catch (fel) {
      Alert.alert('Fel', felText(fel));
    } finally {
      setLaddar(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={styles.container} contentContainerStyle={styles.innehåll} keyboardShouldPersistTaps="handled">
        <Text style={styles.rubrik}>Skapa konto</Text>

        {typ === 'privatperson' && (
          <TextInput style={styles.input} placeholder="Namn" value={namn} onChangeText={setNamn} />
        )}
        <TextInput
          style={styles.input}
          placeholder="Email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
        />
        <TextInput
          style={styles.input}
          placeholder="Lösenord"
          value={lösenord}
          onChangeText={setLösenord}
          secureTextEntry={!visaLösenord}
          autoCapitalize="none"
        />
        <TextInput
          style={styles.input}
          placeholder="Upprepa lösenord"
          value={lösenordUpprepa}
          onChangeText={setLösenordUpprepa}
          secureTextEntry={!visaLösenord}
          autoCapitalize="none"
        />
        <TouchableOpacity onPress={() => setVisaLösenord((v) => !v)} style={styles.visaKnapp}>
          <Text style={styles.visaText}>{visaLösenord ? 'Dölj lösenord' : 'Visa lösenord'}</Text>
        </TouchableOpacity>

        {typ === 'privatperson' && (
          <>
            <TextInput
              style={styles.input}
              placeholder="Telefonnummer *"
              value={telefonnummer}
              onChangeText={setTelefonnummer}
              keyboardType="phone-pad"
            />
            <Text style={styles.label}>Födelsedatum *</Text>
            <DatumVäljare
              värde={fodelsedatum}
              onÄndra={setFodelsedatum}
              placeholder="Välj födelsedatum"
              maximumDate={new Date()}
              style={styles.datum}
            />
            <Text style={styles.label}>Vilken stad bor du i? *</Text>
            <StadInput
              värde={stad}
              onÄndra={(t) => { setStad(t); setStadFel(''); }}
              onVälj={() => setStadFel('')}
              fel={!!stadFel}
              containerStyle={styles.stad}
            />
            <FältFel text={stadFel} />
          </>
        )}

        <Text style={styles.label}>Kontotyp</Text>
        <View style={styles.typVäljare}>
          {['privatperson', 'företag'].map((t) => (
            <TouchableOpacity
              key={t}
              style={[styles.typKnapp, typ === t && styles.typKnappAktiv]}
              onPress={() => setTyp(t)}
            >
              <Text style={[styles.typText, typ === t && styles.typTextAktiv]}>
                {t.charAt(0).toUpperCase() + t.slice(1)}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {typ === 'företag' && (
          <>
            <Text style={styles.sektionsRubrik}>Företagsuppgifter *</Text>
            <TextInput
              style={styles.input}
              placeholder="Företagsnamn *"
              value={namn}
              onChangeText={setNamn}
            />
            <TextInput
              style={styles.input}
              placeholder="Telefonnummer *"
              value={telefonnummer}
              onChangeText={setTelefonnummer}
              keyboardType="phone-pad"
            />
            <TextInput
              style={styles.input}
              placeholder="Organisationsnummer (XXXXXX-XXXX) *"
              value={organisationsnummer}
              onChangeText={setOrganisationsnummer}
              keyboardType="numbers-and-punctuation"
              autoCapitalize="none"
            />
            <TextInput
              style={styles.input}
              placeholder="Fakturaadress (gatuadress) *"
              value={fakturaadress}
              onChangeText={setFakturaadress}
            />
            <View style={styles.rad}>
              <TextInput
                style={[styles.input, styles.radFältLitet]}
                placeholder="Postnummer *"
                value={postnummer}
                onChangeText={setPostnummer}
                keyboardType="numeric"
              />
              <TextInput
                style={[styles.input, styles.radFältStort]}
                placeholder="Ort *"
                value={ort}
                onChangeText={setOrt}
              />
            </View>
            <TextInput
              style={styles.input}
              placeholder="Fakturamail *"
              value={fakturamail}
              onChangeText={setFakturamail}
              autoCapitalize="none"
              keyboardType="email-address"
            />
            <TextInput
              style={styles.input}
              placeholder="Referensperson (kontaktperson) *"
              value={referensperson}
              onChangeText={setReferensperson}
            />
            <Text style={styles.sektionsRubrik}>Om företaget</Text>
            <TextInput
              style={styles.input}
              placeholder="Bransch (t.ex. Restaurang, Bygg)"
              value={bransch}
              onChangeText={setBransch}
            />
            <TextInput
              style={styles.input}
              placeholder="Stad"
              value={stad}
              onChangeText={setStad}
            />
            <TextInput
              style={styles.input}
              placeholder="Hemsida (t.ex. www.foretaget.se)"
              value={hemsida}
              onChangeText={setHemsida}
              autoCapitalize="none"
              keyboardType="url"
            />
            <TextInput
              style={[styles.input, styles.textArea]}
              placeholder="Berätta om företaget..."
              value={beskrivning}
              onChangeText={setBeskrivning}
              multiline
              textAlignVertical="top"
            />
          </>
        )}

        {/* GDPR: användaren måste aktivt godkänna integritetspolicyn innan konto skapas.
            Länken öppnar den publicerade webbsidan i extern webbläsare. */}
        <TouchableOpacity
          style={styles.policyRad}
          onPress={() => setGodkantPolicy((v) => !v)}
          activeOpacity={0.7}
          accessibilityRole="checkbox"
          accessibilityLabel="Jag har läst och godkänner integritetspolicyn"
          accessibilityState={{ checked: godkantPolicy }}
        >
          <View style={[styles.kryssRuta, godkantPolicy && styles.kryssRutaAktiv]}>
            {godkantPolicy && <Ionicons name="checkmark" size={14} color="#fff" accessible={false} importantForAccessibility="no" />}
          </View>
          <Text style={styles.policyRadText}>
            Jag har läst och godkänner{' '}
            <Text
              style={styles.policyLänk}
              onPress={() => Linking.openURL('https://fastgig.se/integritetspolicy')}
            >
              integritetspolicyn
            </Text>
          </Text>
        </TouchableOpacity>

        <Knapp text="Skapa konto" onPress={hanteraRegistrering} laddar={laddar} inaktiverad={!godkantPolicy} style={styles.knapp} />

        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.länkKnapp}>
          <Text style={styles.länk}>Har du redan ett konto? Logga in</Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: FÄRG.bakgrund },
  innehåll: { padding: 24, paddingBottom: 48 },
  rubrik: { ...TEXT.rubrikXL, textAlign: 'center', marginBottom: 28, color: FÄRG.text },
  input: { ...STIL.input, fontSize: 16, marginBottom: 12, letterSpacing: 0 },
  datum: { marginBottom: 12 },
  stad: { marginBottom: 12 },
  textArea: { height: 110, textAlignVertical: 'top' },
  rad: { flexDirection: 'row', gap: 10 },
  radFältLitet: { flex: 2 },
  radFältStort: { flex: 3 },
  visaKnapp: { alignSelf: 'flex-end', paddingVertical: 4, marginBottom: 8, marginTop: -4 },
  visaText: { color: FÄRG.primär, fontSize: 14, fontWeight: '600' },
  label: { fontSize: 15, color: FÄRG.textDämpad, marginBottom: 8, fontWeight: '600' },
  sektionsRubrik: { fontSize: 15, fontWeight: '700', color: FÄRG.text, marginBottom: 10, marginTop: 4 },
  typVäljare: { flexDirection: 'row', gap: 10, marginBottom: 20 },
  typKnapp: { flex: 1, padding: 13, borderRadius: RADIE.sm, borderWidth: 1.5, borderColor: FÄRG.kant, alignItems: 'center', backgroundColor: FÄRG.yta },
  typKnappAktiv: { backgroundColor: FÄRG.primärMjuk, borderColor: FÄRG.primär },
  typText: { color: FÄRG.textDämpad, fontWeight: '600' },
  typTextAktiv: { color: FÄRG.primär },
  knapp: { marginBottom: 16, marginTop: 8 },
  länkKnapp: { paddingVertical: 4 },
  länk: { textAlign: 'center', color: FÄRG.primär, fontSize: 15, fontWeight: '600' },
  policyRad: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 16, marginTop: 4 },
  kryssRuta: { width: 24, height: 24, borderRadius: 6, borderWidth: 1.5, borderColor: FÄRG.kant, backgroundColor: FÄRG.yta, justifyContent: 'center', alignItems: 'center' },
  kryssRutaAktiv: { backgroundColor: FÄRG.primär, borderColor: FÄRG.primär },
  policyRadText: { flex: 1, fontSize: 14, color: FÄRG.textDämpad, lineHeight: 20 },
  policyLänk: { color: FÄRG.primär, fontWeight: '600', textDecorationLine: 'underline' },
});
