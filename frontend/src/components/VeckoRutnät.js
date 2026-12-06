import { useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { rollFärg, beräknaFakturapris, påslagEller40, formateraPris } from '../utils/konstanter';
import { datumTillIso, veckodagsNamn } from '../utils/datumHelper';

// Veckorutnät för Schemaöversikt: en rad per bemannad person, en kolumn per dag (Mån–Sön)
// i vald vecka. Visar tider, roller, obesatta pass och en kostnadsrad (fakturakostnad).
// Speglar web/src/components/app/VeckoRutnät.jsx – håll hjälparna identiska så siffror och
// veckonummer stämmer mellan app och webb. Datan är hela pass-arrayen från
// GET /scheman/kalender; vi filtrerar till vald vecka här.
//
// Mobil-layout: personkolumnen ligger FAST till vänster och dagkolumnerna scrollar i sidled.
// Radhöjderna delas mellan den fasta kolumnen och den scrollande delen (radHöjder nedan),
// annars glider raderna isär.

const MÅNAD_KORT = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

const PERSON_BREDD = 140;
const DAG_BREDD = 104;
const HEADER_HÖJD = 46;
const PASS_HÖJD = 30;   // höjd per passblock i en cell
const BAS_RAD = 58;     // minsta radhöjd (en person med ett pass)
const INFO_RAD = 42;    // öppna pass / kostnad / veckototal

// Måndagen i samma vecka som ett Date (ISO-vecka, måndag = veckostart). Kopierar datumet
// så anroparens objekt inte muteras, och nollar tiden så dygnsstegningen blir ren.
export function måndagIVeckan(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const vardag = (d.getDay() + 6) % 7; // 0 = måndag ... 6 = söndag
  d.setDate(d.getDate() - vardag);
  return d;
}

// ISO-8601-veckonummer (torsdagsregeln): veckan tillhör det år dess torsdag ligger i.
function isoVeckonummer(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dag = (d.getUTCDay() + 6) % 7; // ISO: mån=0 ... sön=6
  d.setUTCDate(d.getUTCDate() - dag + 3); // flytta till veckans torsdag
  const årsStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const diffDagar = Math.round((d - årsStart) / 86400000);
  return Math.floor(diffDagar / 7) + 1;
}

// Timmar för ett pass. Sluttid <= starttid tolkas som över midnatt (+24 h), samma regel som
// planeradeTimmar i datumHelper.js och slutEpochFörPass i backend. 0 om tider saknas.
// (planeradeTimmar tar en arbetstider-array med {start,slut} – kalenderpasset är platt med
// {starttid,sluttid}, därför en egen liten funktion med exakt samma midnattsregel.)
function passTimmar(p) {
  if (!p?.starttid || !p?.sluttid) return 0;
  const [sh = 0, sm = 0] = p.starttid.split(':').map(Number);
  const [eh = 0, em = 0] = p.sluttid.split(':').map(Number);
  const start = sh * 60 + sm;
  let slut = eh * 60 + em;
  if (slut <= start) slut += 24 * 60;
  return (slut - start) / 60;
}

// Fakturakostnad för ett pass: timlön × timmar × BRUTTO_KOEFFICIENT × (1 + påslag).
// Återanvänder beräknaFakturapris/påslagEller40 – ingen egen formel eller konstant.
function passKostnad(p) {
  const belopp = (Number(p.timlon) || 0) * passTimmar(p);
  if (!(belopp > 0)) return 0;
  return beräknaFakturapris(belopp, påslagEller40(p.paslag));
}

// Två initialer ur ett namn, t.ex. 'Anna Berg' → 'AB'. Faller tillbaka på '?' för tomt namn.
function initialer(namn) {
  const delar = (namn || '').trim().split(/\s+/).filter(Boolean);
  if (!delar.length) return '?';
  const första = delar[0][0] || '';
  const sista = delar.length > 1 ? delar[delar.length - 1][0] || '' : '';
  return (första + sista).toUpperCase();
}

function dagRubrik(iso) {
  const [, m, d] = iso.split('-').map(Number);
  return `${d}/${m}`;
}

// Etikett för veckonavigationen, t.ex. '24 – 30 nov 2025'. Håller ihop om veckan spänner
// över en månadsgräns ('29 nov – 5 dec 2025').
function veckoEtikett(veckodagar) {
  const första = new Date(veckodagar[0] + 'T12:00:00');
  const sista = new Date(veckodagar[6] + 'T12:00:00');
  const d = (date) => date.getDate();
  const år = sista.getFullYear();
  if (första.getMonth() === sista.getMonth()) {
    return `${d(första)} – ${d(sista)} ${MÅNAD_KORT[sista.getMonth()]} ${år}`;
  }
  return `${d(första)} ${MÅNAD_KORT[första.getMonth()]} – ${d(sista)} ${MÅNAD_KORT[sista.getMonth()]} ${år}`;
}

// Avatar för en person: profilbild via expo-image (diskcache) när den finns och laddar,
// annars en färgad initial-cirkel. Bakgrunden härleds ur personId (samma palett som rollerna).
function Avatar({ personId, namn, profilbild }) {
  const [fel, setFel] = useState(false);
  if (profilbild && !fel) {
    return (
      <Image
        source={{ uri: profilbild }}
        onError={() => setFel(true)}
        style={styles.avatar}
        contentFit="cover"
      />
    );
  }
  return (
    <View style={[styles.avatar, styles.avatarFallback, { backgroundColor: rollFärg(String(personId)) }]}>
      <Text style={styles.avatarText}>{initialer(namn)}</Text>
    </View>
  );
}

export default function VeckoRutnät({ pass, valdVecka, onBytVecka, onTryckPass, idagIso }) {
  const idag = idagIso ?? datumTillIso(new Date());

  // De sju ISO-datumen i vald vecka (måndag → söndag).
  const veckodagar = useMemo(() => {
    const dagar = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(valdVecka.getFullYear(), valdVecka.getMonth(), valdVecka.getDate() + i);
      dagar.push(datumTillIso(d));
    }
    return dagar;
  }, [valdVecka]);

  const veckansPass = useMemo(() => {
    const iVeckan = new Set(veckodagar);
    return (pass || []).filter((p) => p.datum && iVeckan.has(p.datum));
  }, [pass, veckodagar]);

  // Unika roller i veckan (vanligast först) för färgförklaringen. Speglar rollerIMånaden
  // i SchemaKalenderScreen – samma sortering, men ur veckans pass.
  const rollerIVeckan = useMemo(() => {
    const antal = {};
    for (const p of veckansPass) {
      if (!p.kategori) continue;
      antal[p.kategori] = (antal[p.kategori] || 0) + 1;
    }
    return Object.entries(antal)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'sv'))
      .map(([namn, n]) => ({ namn, antal: n, färg: rollFärg(namn) }));
  }, [veckansPass]);

  // En rad per bemannad person, med passen grupperade per datum. Sorterade på namn.
  const personRader = useMemo(() => {
    const karta = new Map();
    for (const p of veckansPass) {
      if (p.personId == null) continue;
      if (!karta.has(p.personId)) {
        karta.set(p.personId, { personId: p.personId, personNamn: p.personNamn, profilbild: p.profilbild ?? null, passPerDatum: {} });
      }
      (karta.get(p.personId).passPerDatum[p.datum] ??= []).push(p);
    }
    return [...karta.values()].sort((a, b) =>
      (a.personNamn || '').localeCompare(b.personNamn || '', 'sv')
    );
  }, [veckansPass]);

  // Obesatta pass grupperade per datum – matar "Öppna pass"-raden.
  const öppnaPerDatum = useMemo(() => {
    const karta = {};
    let antal = 0;
    for (const p of veckansPass) {
      if (p.personId != null) continue;
      (karta[p.datum] ??= []).push(p);
      antal += 1;
    }
    return { karta, antal };
  }, [veckansPass]);

  const bemannade = veckansPass.filter((p) => p.personId != null).length;
  const väntande = veckansPass.filter((p) => p.personId == null).length;

  // Kostnad per dag + veckototal, ur de bemannade passen (personraderna).
  const kostnadPerDatum = useMemo(() => {
    const karta = {};
    for (const rad of personRader) {
      for (const [datum, dagensPass] of Object.entries(rad.passPerDatum)) {
        karta[datum] = (karta[datum] || 0) + dagensPass.reduce((s, p) => s + passKostnad(p), 0);
      }
    }
    return karta;
  }, [personRader]);

  const veckoKostnad = Object.values(kostnadPerDatum).reduce((s, v) => s + v, 0);

  // Radhöjd per person: en dag kan ha flera pass som delar cellen vertikalt. Höjden styrs av
  // den dag i raden som har flest pass, så fast kolumn och scrolldel hamnar på samma höjd.
  const radHöjder = useMemo(
    () => personRader.map((rad) => {
      const mest = veckodagar.reduce((m, iso) => Math.max(m, (rad.passPerDatum[iso] || []).length), 1);
      return Math.max(BAS_RAD, mest * PASS_HÖJD);
    }),
    [personRader, veckodagar]
  );
  const öppnaRadHöjd = useMemo(() => {
    const mest = veckodagar.reduce((m, iso) => Math.max(m, (öppnaPerDatum.karta[iso] || []).length), 1);
    return Math.max(INFO_RAD, mest * PASS_HÖJD);
  }, [öppnaPerDatum, veckodagar]);

  const bytVecka = (steg) => {
    const ny = new Date(valdVecka.getFullYear(), valdVecka.getMonth(), valdVecka.getDate() + steg * 7);
    onBytVecka(ny);
  };

  const tomVecka = personRader.length === 0 && öppnaPerDatum.antal === 0;

  // En passblock-cell (bemannad eller obesatt). Blocken delar cellhöjden via flex.
  function renderCell(dagensPass, iso, höjd, { öppet = false } = {}) {
    const ärIdag = iso === idag;
    return (
      <View key={iso} style={[styles.cell, { width: DAG_BREDD, height: höjd }, ärIdag && styles.cellIdag]}>
        {dagensPass.length === 0 ? (
          <View style={styles.tomCell}>
            <View style={styles.tomPlatshållare} />
          </View>
        ) : (
          dagensPass.map((p, i) => {
            const innehåll = öppet ? (
              <View style={styles.öppetBlock}>
                <Text style={styles.öppetTid} numberOfLines={1}>
                  {p.starttid && p.sluttid ? `${p.starttid}–${p.sluttid}` : 'Tid ej satt'}
                </Text>
                <Text style={styles.öppetText}>Sökes</Text>
              </View>
            ) : (
              <View style={[styles.passBlock, { backgroundColor: rollFärg(p.kategori) }]}>
                <Text style={styles.passTid} numberOfLines={1}>
                  {p.starttid && p.sluttid ? `${p.starttid}–${p.sluttid}` : 'Tid ej satt'}
                </Text>
                {p.kategori ? (
                  <Text style={styles.passKategori} numberOfLines={1}>{p.kategori}</Text>
                ) : null}
              </View>
            );
            return (
              <TouchableOpacity
                key={`${p.datum}-${p.personId ?? 'öppen'}-${i}`}
                style={styles.blockKnapp}
                activeOpacity={0.7}
                onPress={() => onTryckPass?.(p)}
              >
                {innehåll}
              </TouchableOpacity>
            );
          })
        )}
      </View>
    );
  }

  return (
    <View>
      {/* Veckonavigation */}
      <View style={styles.navRad}>
        <TouchableOpacity onPress={() => bytVecka(-1)} hitSlop={12} style={styles.navPil} accessibilityRole="button" accessibilityLabel="Föregående vecka">
          <Ionicons name="chevron-back" size={22} color="#2563eb" accessible={false} importantForAccessibility="no" />
        </TouchableOpacity>
        <View style={styles.navMitt}>
          <Text style={styles.navEtikett}>{veckoEtikett(veckodagar)}</Text>
          <View style={styles.veckoBricka}>
            <Text style={styles.veckoBrickaText}>V.{isoVeckonummer(valdVecka)}</Text>
          </View>
        </View>
        <TouchableOpacity onPress={() => bytVecka(1)} hitSlop={12} style={styles.navPil} accessibilityRole="button" accessibilityLabel="Nästa vecka">
          <Ionicons name="chevron-forward" size={22} color="#2563eb" accessible={false} importantForAccessibility="no" />
        </TouchableOpacity>
      </View>

      {/* Statistik-chips */}
      <View style={styles.chipRad}>
        <View style={[styles.chip, styles.chipGrön]}>
          <Text style={styles.chipGrönText}>{bemannade} {bemannade === 1 ? 'tillsatt pass' : 'tillsatta pass'}</Text>
        </View>
        <View style={[styles.chip, styles.chipGul]}>
          <Text style={styles.chipGulText}>{väntande} {väntande === 1 ? 'öppet pass' : 'öppna pass'}</Text>
        </View>
      </View>

      {/* Färgförklaring: roll → färg. Utan den säger passblockens färger ingenting, och
          färgen får aldrig vara enda signalen. */}
      {rollerIVeckan.length > 0 && (
        <View style={styles.förklaring}>
          {rollerIVeckan.map((r) => (
            <View key={r.namn} style={styles.förklaringPost}>
              <View style={[styles.förklaringPrick, { backgroundColor: r.färg }]} />
              <Text style={styles.förklaringText}>{r.namn}</Text>
              <Text style={styles.förklaringAntal}>{r.antal}</Text>
            </View>
          ))}
        </View>
      )}

      {tomVecka ? (
        <Text style={styles.tomText}>Inga pass den här veckan.</Text>
      ) : (
        <View style={styles.rutnät}>
          {/* Fast personkolumn */}
          <View style={styles.fastKolumn}>
            <View style={[styles.personHeader, { height: HEADER_HÖJD }]}>
              <Text style={styles.headerText}>Person</Text>
            </View>
            {personRader.map((rad, i) => (
              <TouchableOpacity
                key={rad.personId}
                style={[styles.personCell, { height: radHöjder[i] }]}
                activeOpacity={0.7}
                onPress={() => onTryckPass?.(Object.values(rad.passPerDatum).flat()[0])}
              >
                <Avatar personId={rad.personId} namn={rad.personNamn} profilbild={rad.profilbild} />
                <View style={styles.personInfo}>
                  <Text style={styles.personNamn} numberOfLines={1}>{rad.personNamn || 'Okänd'}</Text>
                  <Text style={styles.personMeta} numberOfLines={1}>
                    {(() => {
                      const alla = Object.values(rad.passPerDatum).flat();
                      const timmar = alla.reduce((s, p) => s + passTimmar(p), 0);
                      const kostnad = alla.reduce((s, p) => s + passKostnad(p), 0);
                      return `${Math.round(timmar * 10) / 10} h · ${formateraPris(kostnad)} kr`;
                    })()}
                  </Text>
                </View>
              </TouchableOpacity>
            ))}
            {öppnaPerDatum.antal > 0 && (
              <View style={[styles.infoEtikett, { height: öppnaRadHöjd }]}>
                <Text style={styles.öppnaRubrik}>Öppna pass</Text>
                <Text style={styles.öppnaAntal}>{öppnaPerDatum.antal} {öppnaPerDatum.antal === 1 ? 'obesatt' : 'obesatta'}</Text>
              </View>
            )}
            <View style={[styles.infoEtikett, { height: INFO_RAD }]}>
              <Text style={styles.kostnadRubrik}>Kostnad</Text>
            </View>
            {veckoKostnad > 0 && (
              <View style={[styles.infoEtikett, { height: INFO_RAD }]}>
                <Text style={styles.totalRubrik}>Veckototal</Text>
              </View>
            )}
          </View>

          {/* Scrollbara dagkolumner */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View>
              {/* Dagrubriker */}
              <View style={styles.rad}>
                {veckodagar.map((iso) => (
                  <View key={iso} style={[styles.dagHeader, { width: DAG_BREDD, height: HEADER_HÖJD }, iso === idag && styles.cellIdag]}>
                    <Text style={styles.dagHeaderVeckodag}>{veckodagsNamn(iso)}</Text>
                    <Text style={styles.dagHeaderDatum}>{dagRubrik(iso)}</Text>
                  </View>
                ))}
              </View>

              {/* Personrader */}
              {personRader.map((rad, i) => (
                <View key={rad.personId} style={styles.rad}>
                  {veckodagar.map((iso) => renderCell(rad.passPerDatum[iso] || [], iso, radHöjder[i]))}
                </View>
              ))}

              {/* Öppna pass */}
              {öppnaPerDatum.antal > 0 && (
                <View style={styles.rad}>
                  {veckodagar.map((iso) => renderCell(öppnaPerDatum.karta[iso] || [], iso, öppnaRadHöjd, { öppet: true }))}
                </View>
              )}

              {/* Kostnadsrad */}
              <View style={styles.rad}>
                {veckodagar.map((iso) => (
                  <View key={iso} style={[styles.kostnadCell, { width: DAG_BREDD, height: INFO_RAD }, iso === idag && styles.cellIdag]}>
                    <Text style={styles.kostnadText}>{kostnadPerDatum[iso] ? `${formateraPris(kostnadPerDatum[iso])} kr` : '–'}</Text>
                  </View>
                ))}
              </View>

              {/* Veckototal */}
              {veckoKostnad > 0 && (
                <View style={styles.rad}>
                  <View style={[styles.totalCell, { width: DAG_BREDD * 7, height: INFO_RAD }]}>
                    <Text style={styles.totalText}>{formateraPris(veckoKostnad)} kr</Text>
                  </View>
                </View>
              )}
            </View>
          </ScrollView>
        </View>
      )}
    </View>
  );
}

const KANT = '#e5e7eb';

const styles = StyleSheet.create({
  navRad: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12 },
  navPil: { padding: 4 },
  navMitt: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  navEtikett: { fontSize: 15, fontWeight: '700', color: '#1a1a1a' },
  veckoBricka: { backgroundColor: '#eff6ff', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  veckoBrickaText: { fontSize: 12, fontWeight: '700', color: '#2563eb' },

  chipRad: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: 16, paddingBottom: 12 },
  chip: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 },
  chipGrön: { backgroundColor: '#dcfce7' },
  chipGrönText: { fontSize: 13, fontWeight: '700', color: '#16a34a' },
  chipGul: { backgroundColor: '#fef9c3' },
  chipGulText: { fontSize: 13, fontWeight: '700', color: '#a16207' },

  förklaring: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: 16, paddingBottom: 12 },
  förklaringPost: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  förklaringPrick: { width: 8, height: 8, borderRadius: 4 },
  förklaringText: { fontSize: 12, color: '#374151', fontWeight: '600' },
  förklaringAntal: { fontSize: 11, color: '#9ca3af' },

  tomText: { fontSize: 14, color: '#9ca3af', fontStyle: 'italic', paddingHorizontal: 16, paddingVertical: 24, textAlign: 'center' },

  rutnät: { flexDirection: 'row', borderTopWidth: 1, borderColor: KANT },
  fastKolumn: { width: PERSON_BREDD, borderRightWidth: 1, borderColor: KANT },
  rad: { flexDirection: 'row' },

  personHeader: { justifyContent: 'center', paddingHorizontal: 8, backgroundColor: '#f8fafc', borderBottomWidth: 1, borderColor: KANT },
  headerText: { fontSize: 12, fontWeight: '700', color: '#6b7280' },

  personCell: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, borderBottomWidth: 1, borderColor: KANT, backgroundColor: '#fff' },
  personInfo: { flex: 1, minWidth: 0 },
  personNamn: { fontSize: 13, fontWeight: '600', color: '#1a1a1a' },
  personMeta: { fontSize: 11, color: '#9ca3af', marginTop: 1 },

  avatar: { width: 32, height: 32, borderRadius: 16 },
  avatarFallback: { alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 12, fontWeight: '700', color: '#fff' },

  infoEtikett: { justifyContent: 'center', paddingHorizontal: 8, backgroundColor: '#f8fafc', borderBottomWidth: 1, borderColor: KANT },
  öppnaRubrik: { fontSize: 13, fontWeight: '600', color: '#1a1a1a' },
  öppnaAntal: { fontSize: 11, color: '#9ca3af', marginTop: 1 },
  kostnadRubrik: { fontSize: 13, fontWeight: '700', color: '#1a1a1a' },
  totalRubrik: { fontSize: 12, fontWeight: '700', color: '#6b7280', textAlign: 'right' },

  dagHeader: { alignItems: 'center', justifyContent: 'center', borderRightWidth: 1, borderBottomWidth: 1, borderColor: KANT, backgroundColor: '#f8fafc' },
  dagHeaderVeckodag: { fontSize: 12, fontWeight: '700', color: '#1a1a1a', textTransform: 'capitalize' },
  dagHeaderDatum: { fontSize: 11, color: '#9ca3af' },

  cell: { borderRightWidth: 1, borderBottomWidth: 1, borderColor: KANT },
  cellIdag: { backgroundColor: '#eff6ff' },
  tomCell: { flex: 1, justifyContent: 'center', padding: 6 },
  tomPlatshållare: { height: 24, borderRadius: 4, backgroundColor: '#f1f5f9' },

  blockKnapp: { flex: 1 },
  passBlock: { flex: 1, justifyContent: 'center', paddingHorizontal: 6, paddingVertical: 2 },
  passTid: { fontSize: 11, fontWeight: '700', color: '#fff' },
  passKategori: { fontSize: 10, color: 'rgba(255,255,255,0.9)' },
  öppetBlock: { flex: 1, justifyContent: 'center', margin: 4, paddingHorizontal: 6, borderWidth: 1, borderStyle: 'dashed', borderColor: KANT, borderRadius: 4 },
  öppetTid: { fontSize: 11, fontWeight: '700', color: '#6b7280' },
  öppetText: { fontSize: 10, color: '#9ca3af' },

  kostnadCell: { alignItems: 'center', justifyContent: 'center', borderRightWidth: 1, borderBottomWidth: 1, borderColor: KANT, backgroundColor: '#f8fafc' },
  kostnadText: { fontSize: 12, fontWeight: '600', color: '#1a1a1a' },
  totalCell: { alignItems: 'flex-end', justifyContent: 'center', paddingHorizontal: 12, borderBottomWidth: 1, borderColor: KANT, backgroundColor: '#f8fafc' },
  totalText: { fontSize: 14, fontWeight: '700', color: '#1a1a1a' },
});
