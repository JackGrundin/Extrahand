import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Modal, ScrollView, KeyboardAvoidingView, Platform, TextInput, ActivityIndicator } from 'react-native';
import { FRÅNVARO_ORSAKER } from '../utils/konstanter';

// Privatpersonen anmäler frånvaro för ett kommande schemapass. Väljer en orsak (Sjuk /
// Nödsituation / Annat) och kan skriva en kort kommentar. onSkicka får { orsak, kommentar }
// och ägs av skärmen (API-anrop + felhantering där), precis som onSpara i SchemaPassModal.
export default function AnmälFrånvaroModal({ visible, onStäng, onSkicka, skickar = false, passText = '' }) {
  const [orsak, setOrsak] = useState(null);
  const [kommentar, setKommentar] = useState('');

  // Nollställ varje gång modalen öppnas.
  useEffect(() => {
    if (!visible) return;
    setOrsak(null);
    setKommentar('');
  }, [visible]);

  function skicka() {
    if (!orsak) return;
    onSkicka({ orsak, kommentar: kommentar.trim() });
  }

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onStäng}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onStäng} accessibilityRole="button" accessibilityLabel="Stäng" />
        <View style={styles.panel}>
          <View style={styles.handtag} />
          <Text style={styles.rubrik}>Anmäl frånvaro</Text>
          {passText ? <Text style={styles.underrubrik}>{passText}</Text> : null}

          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <Text style={styles.etikett}>Orsak *</Text>
            <View style={styles.orsakRad}>
              {FRÅNVARO_ORSAKER.map((o) => {
                const vald = orsak === o.värde;
                return (
                  <TouchableOpacity
                    key={o.värde}
                    style={[styles.orsakChip, vald && styles.orsakChipVald]}
                    onPress={() => setOrsak(o.värde)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: vald }}
                  >
                    <Text style={[styles.orsakChipText, vald && styles.orsakChipTextVald]}>{o.etikett}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.etikett}>Kommentar (valfritt)</Text>
            <TextInput
              style={styles.textArea}
              placeholder="Beskriv kort om du vill..."
              value={kommentar}
              onChangeText={setKommentar}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
              maxLength={500}
            />

            <View style={styles.knappRad}>
              <TouchableOpacity style={styles.avbryt} onPress={onStäng} disabled={skickar}>
                <Text style={styles.avbrytText}>Avbryt</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.skicka, (!orsak || skickar) && styles.skickaInaktiv]}
                onPress={skicka}
                disabled={!orsak || skickar}
                accessibilityRole="button"
                accessibilityLabel="Skicka frånvaroanmälan"
              >
                {skickar ? <ActivityIndicator color="#fff" /> : <Text style={styles.skickaText}>Anmäl frånvaro</Text>}
              </TouchableOpacity>
            </View>
            <View style={{ height: 20 }} />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  panel: { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 20, maxHeight: '88%' },
  handtag: { width: 40, height: 4, backgroundColor: '#ddd', borderRadius: 2, alignSelf: 'center', marginBottom: 14 },
  rubrik: { fontSize: 18, fontWeight: '700', color: '#1a1a1a', textAlign: 'center', marginBottom: 4 },
  underrubrik: { fontSize: 13, color: '#6b7280', textAlign: 'center', marginBottom: 8 },

  etikett: { fontSize: 14, fontWeight: '600', color: '#444', marginBottom: 8, marginTop: 14 },
  orsakRad: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  orsakChip: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 10, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: '#fafafa' },
  orsakChipVald: { borderColor: '#2563eb', backgroundColor: '#eff6ff' },
  orsakChipText: { fontSize: 14, color: '#444', fontWeight: '600' },
  orsakChipTextVald: { color: '#2563eb' },

  textArea: { borderWidth: 1, borderColor: '#ddd', borderRadius: 10, padding: 14, fontSize: 15, backgroundColor: '#fafafa', minHeight: 90 },

  knappRad: { flexDirection: 'row', gap: 10, marginTop: 22 },
  avbryt: { flex: 1, borderWidth: 1, borderColor: '#d1d5db', borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  avbrytText: { fontSize: 15, color: '#666', fontWeight: '600' },
  skicka: { flex: 1, backgroundColor: '#2563eb', borderRadius: 12, paddingVertical: 14, alignItems: 'center', justifyContent: 'center' },
  skickaInaktiv: { opacity: 0.5 },
  skickaText: { fontSize: 15, color: '#fff', fontWeight: '600' },
});
