import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Modal, ScrollView, KeyboardAvoidingView, Platform, TextInput, ActivityIndicator, Alert } from 'react-native';
import { api, felText } from '../api/klient';
import { formatDagDatum, veckodagsNamnLång } from '../utils/datumHelper';
import { haptik } from '../utils/haptik';

// Företaget hittar en ersättare för ett frånvaroanmält pass. Formuläret förifylls från passets
// data – schemat kan heta "Sommarpersonal" men ersättarannonsen bör ha en beskrivande titel,
// så titel och beskrivning är redigerbara. Lön, datum, tid och adress ärvs oförändrade.
//
// Publiceringen skapar ett HELT VANLIGT enstaka Jobb (schema_id NULL) via api.publicera –
// samma väg som en vanlig annons, så påslag och gratisräkning fungerar precis som annars.
// Direkt efteråt kopplas jobbet till passet (kopplaErsättare) så att återställning blockeras
// tills annonsen tagits bort.
//
// data: { schemaId, passId, titel, kategori, timlon, datum, starttid, sluttid, adress, plats, obTillagg }
export default function HittaErsättareModal({ visible, onStäng, onKlar, data }) {
  const [titel, setTitel] = useState('');
  const [beskrivning, setBeskrivning] = useState('');
  const [publicerar, setPublicerar] = useState(false);

  useEffect(() => {
    if (!visible || !data) return;
    const grund = (data.kategori || data.titel || 'Pass').trim();
    setTitel(`${grund} ${veckodagsNamnLång(data.datum)} ${formatDagDatum(data.datum)}`.trim());
    setBeskrivning(`Ersättare sökes för ett pass ${formatDagDatum(data.datum)}, ${data.starttid}–${data.sluttid}.`);
  }, [visible, data]);

  async function publicera(acceptera) {
    const arbetstider = JSON.stringify([{ datum: data.datum, start: data.starttid, slut: data.sluttid }]);
    const skapat = await api.publicera({
      titel: titel.trim(),
      beskrivning: beskrivning.trim(),
      plats: data.plats || undefined,
      adress: data.adress,
      lon: data.timlon ? Math.round(Number(data.timlon)) : undefined,
      typ: 'gig',
      kategori: data.kategori || undefined,
      antal_dagar: 1,
      arbetstider,
      ob_tillagg: Array.isArray(data.obTillagg) ? data.obTillagg : [],
      ...(acceptera ? { acceptera_hogre_paslag: true } : {}),
    });
    // Länka annonsen till passet så att återställning av frånvaron kräver att den tas bort först.
    await api.kopplaErsättare(data.schemaId, data.passId, skapat.id);
    return skapat;
  }

  async function hanteraPublicera(acceptera = false) {
    if (!titel.trim()) return Alert.alert('Fel', 'Ange en titel.');
    if (!beskrivning.trim()) return Alert.alert('Fel', 'Ange en beskrivning.');
    setPublicerar(true);
    try {
      await publicera(acceptera);
      haptik.lyckat();
      onKlar();
    } catch (fel) {
      // Gratisplanens tak nått – låt företaget bekräfta högre påslag, som i PubliceraJobbScreen.
      if (fel.kod === 'KRAVER_PLANVAL') {
        Alert.alert(
          'Högre påslag',
          'Ni har redan publicerat två pass denna månad. Vill ni publicera ersättarannonsen ändå (med högre påslag)?',
          [
            { text: 'Avbryt', style: 'cancel' },
            { text: 'Fortsätt', onPress: () => hanteraPublicera(true) },
          ]
        );
        return;
      }
      haptik.fel();
      Alert.alert('Fel', felText(fel));
    } finally {
      setPublicerar(false);
    }
  }

  if (!data) return null;

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onStäng}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onStäng} accessibilityRole="button" accessibilityLabel="Stäng" />
        <View style={styles.panel}>
          <View style={styles.handtag} />
          <Text style={styles.rubrik}>Hitta ersättare</Text>

          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <Text style={styles.etikett}>Titel *</Text>
            <TextInput style={styles.input} value={titel} onChangeText={setTitel} placeholder="t.ex. Servitör lördag 14 juni" maxLength={100} />

            <Text style={styles.etikett}>Beskrivning *</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              value={beskrivning}
              onChangeText={setBeskrivning}
              placeholder="Beskriv passet..."
              multiline
              numberOfLines={4}
              textAlignVertical="top"
              maxLength={1000}
            />

            <View style={styles.faktaKort}>
              <FaktaRad etikett="Datum" värde={`${veckodagsNamnLång(data.datum)} ${formatDagDatum(data.datum)}`} />
              <FaktaRad etikett="Tid" värde={`${data.starttid} – ${data.sluttid}`} />
              <FaktaRad etikett="Timlön" värde={data.timlon != null ? `${Math.round(Number(data.timlon))} kr/h` : '–'} />
              <FaktaRad etikett="Adress" värde={data.adress || '–'} />
            </View>
            <Text style={styles.hjälp}>Publiceras som en vanlig annons. Lön, datum, tid och adress hämtas från passet.</Text>

            <View style={styles.knappRad}>
              <TouchableOpacity style={styles.avbryt} onPress={onStäng} disabled={publicerar}>
                <Text style={styles.avbrytText}>Avbryt</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.publicera, publicerar && styles.publiceraInaktiv]}
                onPress={() => hanteraPublicera(false)}
                disabled={publicerar}
                accessibilityRole="button"
                accessibilityLabel="Publicera ersättarannons"
              >
                {publicerar ? <ActivityIndicator color="#fff" /> : <Text style={styles.publiceraText}>Publicera</Text>}
              </TouchableOpacity>
            </View>
            <View style={{ height: 20 }} />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function FaktaRad({ etikett, värde }) {
  return (
    <View style={styles.faktaRad}>
      <Text style={styles.faktaEtikett}>{etikett}</Text>
      <Text style={styles.faktaVärde}>{värde}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  panel: { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 20, maxHeight: '88%' },
  handtag: { width: 40, height: 4, backgroundColor: '#ddd', borderRadius: 2, alignSelf: 'center', marginBottom: 14 },
  rubrik: { fontSize: 18, fontWeight: '700', color: '#1a1a1a', textAlign: 'center', marginBottom: 12 },

  etikett: { fontSize: 14, fontWeight: '600', color: '#444', marginBottom: 6, marginTop: 14 },
  input: { borderWidth: 1, borderColor: '#ddd', borderRadius: 10, padding: 14, fontSize: 15, backgroundColor: '#fafafa' },
  textArea: { minHeight: 90 },

  faktaKort: { backgroundColor: '#f9fafb', borderRadius: 12, padding: 14, marginTop: 16, gap: 10 },
  faktaRad: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  faktaEtikett: { fontSize: 13, color: '#6b7280', fontWeight: '600' },
  faktaVärde: { fontSize: 14, color: '#1a1a1a', fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  hjälp: { fontSize: 12, color: '#9ca3af', marginTop: 8 },

  knappRad: { flexDirection: 'row', gap: 10, marginTop: 22 },
  avbryt: { flex: 1, borderWidth: 1, borderColor: '#d1d5db', borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  avbrytText: { fontSize: 15, color: '#666', fontWeight: '600' },
  publicera: { flex: 1, backgroundColor: '#2563eb', borderRadius: 12, paddingVertical: 14, alignItems: 'center', justifyContent: 'center' },
  publiceraInaktiv: { opacity: 0.5 },
  publiceraText: { fontSize: 15, color: '#fff', fontWeight: '600' },
});
