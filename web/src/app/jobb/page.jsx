'use client';

// Jobblista för privatpersoner: bläddra bland öppna enstaka pass och filtrera.
// Kräver inloggning – utloggade skickas till /logga-in?next=/jobb (guard nedan, speglar
// mina-pass m.fl.). Filtreringen är klient-sidig och speglar appens JobbScreen (ort =
// substräng mot Plats, bransch = flerval mot Kategori, min-lön mot Lon, min-dagar mot
// antal_dagar, sortering). Backend GET /jobb har redan rensat bort schema-jobb, tillsatta
// och passerade pass.
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/context/AuthContext';
import PrivatSkal from '@/components/privat/PrivatSkal';
import { useJobblistaPing } from '@/context/RealtidsContext';
import AvtalBanner from '@/components/privat/AvtalBanner';
import Input from '@/components/ui/Input';
import Knapp from '@/components/ui/Knapp';
import Besked from '@/components/ui/Besked';
import JobbListKort from '@/components/JobbListKort';
import { api, felText } from '@/lib/api';
import { KATEGORIER, normalisera } from '@/utils/konstanter';
import { förstaArbetsdatum } from '@/utils/datumHelper';
import { SVENSKA_ORTER } from '@/utils/svenskaOrter';

const SORTERINGAR = [
  { värde: 'nyast', etikett: 'Nyast' },
  { värde: 'datum', etikett: 'Närmast datum' },
  { värde: 'lon', etikett: 'Högst lön' },
  { värde: 'dagar', etikett: 'Flest dagar' },
];

export default function JobbLista() {
  const router = useRouter();
  const { laddar: authLaddar, inloggad } = useAuth();
  const queryClient = useQueryClient();

  // Filter
  const [ort, setOrt] = useState('');
  const [valdaKategorier, setValdaKategorier] = useState(() => new Set());
  const [minLön, setMinLön] = useState('');
  const [minDagar, setMinDagar] = useState('');
  const [sortering, setSortering] = useState('nyast');
  const [kategoriSök, setKategoriSök] = useState('');
  const [visaAllaBranscher, setVisaAllaBranscher] = useState(false);
  // Filterpanelen är hopfällbar på mobil (stängd från start); på desktop syns den alltid.
  const [filterÖppet, setFilterÖppet] = useState(false);

  // React Query cachar listan (queryKey ['jobb']). Hämtas först när auth är klar och
  // användaren är inloggad; backend GET /jobb har redan rensat bort schema/tillsatta/passerade.
  const { data, isLoading, error } = useQuery({
    queryKey: ['jobb'],
    queryFn: () => api.hämtaAllaJobb(),
    enabled: !authLaddar && inloggad,
    staleTime: 2 * 60 * 1000,
  });
  const jobb = Array.isArray(data) ? data : [];
  const fel = error ? felText(error) : '';

  // Kräver inloggning: utloggade skickas till inloggningen och tar sig tillbaka hit efteråt.
  useEffect(() => {
    if (authLaddar) return;
    if (!inloggad) router.replace('/logga-in?next=/jobb');
  }, [authLaddar, inloggad, router]);

  // Realtid: invalidera listan när ett jobb publiceras, ändras, tas bort eller blir
  // tillsatt/ledigt. Alla jobblista-signaler påverkar vilka jobb som är öppna, så ingen
  // filtrering på typ behövs.
  useJobblistaPing(() => queryClient.invalidateQueries({ queryKey: ['jobb'] }));

  function växlaKategori(kat) {
    setValdaKategorier((prev) => {
      const ny = new Set(prev);
      if (ny.has(kat)) ny.delete(kat);
      else ny.add(kat);
      return ny;
    });
  }

  function återställ() {
    setOrt('');
    setValdaKategorier(new Set());
    setMinLön('');
    setMinDagar('');
    setSortering('nyast');
    setKategoriSök('');
    setVisaAllaBranscher(false);
  }

  const synligaKategorier = useMemo(() => {
    const q = normalisera(kategoriSök.trim());
    if (!q) return KATEGORIER;
    return KATEGORIER.filter((k) => normalisera(k).includes(q));
  }, [kategoriSök]);

  // Visa max 12 chips som default – sökning eller "Fler branscher" visar alla.
  const sökAktiv = kategoriSök.trim().length > 0;
  const begränsaBranscher = !sökAktiv && !visaAllaBranscher && synligaKategorier.length > 12;
  const kategorierAttVisa = begränsaBranscher ? synligaKategorier.slice(0, 12) : synligaKategorier;
  const doldaBranscher = synligaKategorier.length - kategorierAttVisa.length;

  const filtrerade = useMemo(() => {
    const ortLc = ort.trim().toLowerCase();
    const minL = minLön ? parseInt(minLön, 10) : null;
    const minD = minDagar ? parseInt(minDagar, 10) : null;

    const träffar = jobb.filter((j) => {
      if (ortLc && !(j.Plats ?? '').toLowerCase().includes(ortLc)) return false;
      if (valdaKategorier.size > 0 && !valdaKategorier.has(j.Kategori)) return false;
      if (minL != null && !(j.Lon != null && j.Lon >= minL)) return false;
      if (minD != null && !(j.antal_dagar != null && j.antal_dagar >= minD)) return false;
      return true;
    });

    const sorterad = [...träffar];
    sorterad.sort((a, b) => {
      if (sortering === 'lon') return (b.Lon ?? 0) - (a.Lon ?? 0);
      if (sortering === 'dagar') return (b.antal_dagar ?? 0) - (a.antal_dagar ?? 0);
      if (sortering === 'datum') {
        const da = förstaArbetsdatum(a.arbetstider);
        const db = förstaArbetsdatum(b.arbetstider);
        // Jobb utan datum hamnar sist.
        if (!da && !db) return 0;
        if (!da) return 1;
        if (!db) return -1;
        return da.localeCompare(db);
      }
      // nyast
      return new Date(b.created_at ?? 0) - new Date(a.created_at ?? 0);
    });
    return sorterad;
  }, [jobb, ort, valdaKategorier, minLön, minDagar, sortering]);

  const antalFilter =
    (ort.trim() ? 1 : 0) +
    valdaKategorier.size +
    (minLön ? 1 : 0) +
    (minDagar ? 1 : 0);

  // Vänta in auth och redirect innan listan ritas, så den publika vyn aldrig blinkar till.
  if (authLaddar || !inloggad) {
    return (
      <PrivatSkal>
        <div className="flex min-h-[50vh] items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-kant border-t-primär" />
        </div>
      </PrivatSkal>
    );
  }

  return (
    <PrivatSkal>
      <div className="mx-auto max-w-3xl">
        <AvtalBanner />
        <h1 className="rubrik-l text-text">Hitta jobb</h1>
          <p className="mt-1 text-[15px] text-text-dämpad">
            Bläddra bland lediga pass och sök direkt på webben.
          </p>

          {fel && <Besked typ="fel">{fel}</Besked>}

          {/* Filterväxel – bara mobil. Fäller ut filterpanelen som annars tar hela skärmen. */}
          <button
            type="button"
            onClick={() => setFilterÖppet((o) => !o)}
            className="mt-6 mb-3 flex w-full items-center justify-center gap-2 rounded-lg border border-kant bg-yta px-4 py-2.5 text-[14px] font-semibold text-text shadow-mjuk md:hidden"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z" />
            </svg>
            {filterÖppet ? 'Dölj filter' : 'Filtrera'}
            {antalFilter > 0 && (
              <span className="rounded-pill bg-primär px-2 py-0.5 text-[12px] font-bold text-white">{antalFilter}</span>
            )}
          </button>

          {/* Filterpanel */}
          <div className={`${filterÖppet ? 'block' : 'hidden'} mt-3 rounded-lg border border-kant bg-yta p-5 shadow-mjuk md:mt-6 md:block`}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Input
                  id="ort"
                  etikett="Ort"
                  value={ort}
                  onChange={(e) => setOrt(e.target.value)}
                  placeholder="t.ex. Stockholm"
                  list="orter"
                />
                <datalist id="orter">
                  {SVENSKA_ORTER.map((o) => (
                    <option key={o} value={o} />
                  ))}
                </datalist>
              </div>
              <div>
                <label
                  htmlFor="sortering"
                  className="text-[13px] font-semibold text-text-dämpad"
                >
                  Sortering
                </label>
                <select
                  id="sortering"
                  value={sortering}
                  onChange={(e) => setSortering(e.target.value)}
                  className="mt-1.5 w-full rounded-sm border border-kant bg-yta-dämpad px-3.5 py-3.5 text-[15px] text-text outline-none focus:border-primär focus:border-[1.5px] focus:bg-yta"
                >
                  {SORTERINGAR.map((s) => (
                    <option key={s.värde} value={s.värde}>
                      {s.etikett}
                    </option>
                  ))}
                </select>
              </div>
              <Input
                id="minlon"
                etikett="Min timlön (kr)"
                type="number"
                inputMode="numeric"
                min="0"
                value={minLön}
                onChange={(e) => setMinLön(e.target.value)}
                placeholder="t.ex. 150"
              />
              <Input
                id="mindagar"
                etikett="Min antal dagar"
                type="number"
                inputMode="numeric"
                min="0"
                value={minDagar}
                onChange={(e) => setMinDagar(e.target.value)}
                placeholder="t.ex. 2"
              />
            </div>

            {/* Bransch (flerval) */}
            <div className="mt-4">
              <p className="text-[13px] font-semibold text-text-dämpad">Bransch</p>
              <input
                type="text"
                value={kategoriSök}
                onChange={(e) => setKategoriSök(e.target.value)}
                placeholder="Sök bransch…"
                className="mt-1.5 w-full rounded-sm border border-kant bg-yta-dämpad px-3.5 py-2.5 text-[14px] text-text outline-none focus:border-primär focus:border-[1.5px] focus:bg-yta"
              />
              <div className="mt-2 flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                {kategorierAttVisa.map((kat) => {
                  const vald = valdaKategorier.has(kat);
                  return (
                    <button
                      key={kat}
                      type="button"
                      onClick={() => växlaKategori(kat)}
                      className={`rounded-pill px-3 py-1 text-[13px] font-semibold transition-colors ${
                        vald
                          ? 'bg-primär text-white'
                          : 'bg-yta-dämpad text-text-dämpad hover:text-text'
                      }`}
                    >
                      {kat}
                    </button>
                  );
                })}
              </div>
              {doldaBranscher > 0 && (
                <button
                  type="button"
                  onClick={() => setVisaAllaBranscher(true)}
                  className="mt-2 text-[13px] font-semibold text-primär hover:underline"
                >
                  Fler branscher ({doldaBranscher})
                </button>
              )}
            </div>

            {antalFilter > 0 && (
              <button
                type="button"
                onClick={återställ}
                className="mt-4 text-[14px] font-semibold text-primär hover:underline"
              >
                Återställ filter ({antalFilter})
              </button>
            )}
          </div>

          {/* Resultat */}
          {isLoading ? (
            <div className="flex justify-center py-16">
              <div className="h-7 w-7 animate-spin rounded-full border-2 border-kant border-t-primär" />
            </div>
          ) : (
            <>
              <p className="mt-6 text-[14px] text-text-dämpad">
                {filtrerade.length} {filtrerade.length === 1 ? 'jobb' : 'jobb'}
              </p>
              <div className="mt-3 flex flex-col gap-3">
                {filtrerade.map((j) => (
                  <JobbListKort key={j.id} jobb={j} />
                ))}
              </div>
              {filtrerade.length === 0 && (
                <div className="py-10 text-center">
                  <p className="text-[15px] text-text-dämpad">
                    Inga jobb matchar dina filter just nu.
                  </p>
                  {antalFilter > 0 && (
                    <Knapp variant="kontur" onClick={återställ} className="mt-4">
                      Återställ filter
                    </Knapp>
                  )}
                </div>
              )}
            </>
          )}
      </div>
    </PrivatSkal>
  );
}
