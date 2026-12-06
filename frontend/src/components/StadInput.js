import { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SVENSKA_ORTER } from '../utils/svenskaOrter';
import { normalisera } from '../utils/konstanter';
import { FÄRG, RADIE, STIL } from '../utils/tema';

// Kontrollerar om ett värde är en giltig stad vald från listan
export function ärGiltigStad(värde) {
  return SVENSKA_ORTER.includes((värde ?? '').trim());
}

// Förberäknas en gång i stället för per tangenttryckning – listan är ~1400 orter och
// normalisera() gör en NFD-normalisering per post. Tredje fältet är det locale-gemena
// namnet, använt för att ranka literala å/ä/ö-prefixträffar först.
const NORMALISERADE = SVENSKA_ORTER.map(ort => [normalisera(ort), ort, ort.toLocaleLowerCase('sv')]);

// Återanvändbart sökfält för städer med autocomplete som tvingar val från listan
export default function StadInput({
  värde,
  onÄndra,
  placeholder = 't.ex. Stockholm',
  inputStyle,
  containerStyle,
  fel = false,
  absolutLista = false,
  autoCapitalize = 'words',
  // Valfri: anropas när användaren VÄLJER en stad ur listan (inte vid varje tangenttryck).
  // Utan prop är beteendet oförändrat – används bara av jobblistan för sökhistorik.
  onVälj,
  // Valfri: anropas när fältet får fokus. Parent kan då skrolla fram fältet så att
  // förslagslistan inte hamnar bakom tangentbordet. Utan prop är beteendet oförändrat.
  onFokus,
}) {
  const [förslag, setFörslag] = useState([]);
  const [öppen, setÖppen] = useState(false);
  const [fokuserad, setFokuserad] = useState(false);

  // Filtrerar fram matchande orter när användaren skriver. Jämförelsen är
  // diakritokänslig via normalisera(), samma hjälpare som kategorisökningen använder:
  // "malmo" hittar Malmö och "vaxjo" hittar Växjö. Utan detta skulle listan behöva
  // innehålla felstavade ASCII-varianter, som då blir valbara och sparas i databasen –
  // och splittrar stadsmatchningen så att jobbnotiser missar folk.
  function hanteraInput(text) {
    onÄndra(text);
    if (text.trim().length >= 1) {
      const sökterm = normalisera(text.trim());
      const råSökterm = text.trim().toLocaleLowerCase('sv');
      const träffar = NORMALISERADE
        .filter(([normaliserad]) => normaliserad.startsWith(sökterm))
        .sort((a, b) => {
          // Exakt (accent-vikt) träff först (före .slice) så att en kort ort som "Vä" inte
          // begravs av de 45 orterna på "va" och klipps bort – då skulle den aldrig gå att välja.
          const exakt = (b[0] === sökterm) - (a[0] === sökterm);
          if (exakt) return exakt;
          // Sedan: literal å/ä/ö-prefixträff före ren accent-vikt träff, så "å" visar
          // Åre/Åmål före a-städerna och de inte klipps bort av .slice(0, 8). "malmo" hittar
          // ändå Malmö – den ligger kvar i den filtrerade mängden, bara rankad efter.
          return b[2].startsWith(råSökterm) - a[2].startsWith(råSökterm);
        })
        .slice(0, 8)
        .map(([, ort]) => ort);
      setFörslag(träffar);
      setÖppen(träffar.length > 0);
    } else {
      setFörslag([]);
      setÖppen(false);
    }
  }

  // Användaren väljer en ort från listan
  function välj(ort) {
    onÄndra(ort);
    onVälj?.(ort);
    setFörslag([]);
    setÖppen(false);
  }

  return (
    <View style={[styles.wrapper, containerStyle]}>
      <TextInput
        style={[styles.input, fokuserad && styles.inputFokus, fel && styles.inputFel, inputStyle]}
        placeholder={placeholder}
        placeholderTextColor={FÄRG.textSvag}
        value={värde}
        onChangeText={hanteraInput}
        onFocus={() => { setFokuserad(true); onFokus?.(); }}
        onBlur={() => setFokuserad(false)}
        autoCorrect={false}
        autoCapitalize={autoCapitalize}
      />
      {öppen && förslag.length > 0 && (
        <View style={[styles.dropdown, absolutLista && styles.dropdownAbsolut]}>
          <View style={styles.dropdownHeader}>
            <Ionicons name="location" size={13} color={FÄRG.primär} style={{ marginRight: 6 }} accessible={false} importantForAccessibility="no" />
            <Text style={styles.dropdownHeaderText}>Välj en stad från listan</Text>
          </View>
          {förslag.map((ort, i) => (
            <TouchableOpacity
              key={ort}
              style={[styles.rad, i === förslag.length - 1 && styles.radSista]}
              onPress={() => välj(ort)}
              activeOpacity={0.6}
              accessibilityRole="button"
              accessibilityLabel={`Välj stad: ${ort}`}
            >
              <Ionicons name="location-outline" size={16} color={FÄRG.primär} style={{ marginRight: 10 }} accessible={false} importantForAccessibility="no" />
              <Text style={styles.radText}>{ort}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { position: 'relative', zIndex: 10 },
  input: { ...STIL.input, letterSpacing: 0 },
  inputFokus: STIL.inputFokus,
  inputFel: STIL.inputFel,
  dropdown: {
    borderWidth: 1.5,
    borderColor: FÄRG.primär,
    borderRadius: RADIE.md,
    backgroundColor: FÄRG.yta,
    marginTop: 6,
    overflow: 'hidden',
    shadowColor: '#1e3a8a',
    shadowOpacity: 0.22,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 12,
  },
  dropdownAbsolut: { position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 30 },
  dropdownHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 9, backgroundColor: FÄRG.primärMjuk, borderBottomWidth: 1, borderBottomColor: FÄRG.primärKant },
  dropdownHeaderText: { fontSize: 12, fontWeight: '700', color: FÄRG.primär, textTransform: 'uppercase', letterSpacing: 0.4 },
  rad: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: '#eef2f7', backgroundColor: FÄRG.yta },
  radSista: { borderBottomWidth: 0 },
  radText: { fontSize: 15, color: FÄRG.text, fontWeight: '500' },
});
