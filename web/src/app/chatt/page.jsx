'use client';

// Privatpersonens Meddelanden: två flikar – Konversationer (grupperade PER MOTPART via
// api.konversationer, precis som appen – alla pass med samma företag slås ihop till en chatt)
// och Förfrågningar (inkomna inbjudningar via länk/mejl + jobbförfrågningar). Ligger UTANFÖR
// (app)-gruppen med egen auth-gate; realtid kommer från RealtidsProvider i root-layouten.
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import PrivatSkal from '@/components/privat/PrivatSkal';
import Besked from '@/components/ui/Besked';
import JobbförfråganKort from '@/components/chatt/JobbförfråganKort';
import { useAuth } from '@/context/AuthContext';
import { useRealtidsPing } from '@/context/RealtidsContext';
import { useFördröjdCallback } from '@/lib/useFordrojdCallback';
import { api, felText } from '@/lib/api';

// Statusbricka härledd ur den grupperade postens flaggor (speglar appens statusEtikett).
function gruppStatus(k) {
  if (k.harVäntandeFörfragan) return { etikett: 'Ny förfrågan', bg: '#eff6ff', text: '#2563eb' };
  if (k.harTidrapportAttHantera || k.harVäntandeTidrapport) return { etikett: 'Tidrapport', bg: '#fff7ed', text: '#c2410c' };
  if (k.harAktivtPass) return { etikett: 'Aktivt pass', bg: '#ecfdf5', text: '#059669' };
  if (k.harAvslutat) return { etikett: 'Avslutat', bg: '#f3f4f6', text: '#6b7280' };
  return { etikett: 'Aktiv', bg: '#f3f4f6', text: '#6b7280' };
}

// Samma dag → klockslag, annars datum. Speglar företagsinkorgens tidKort.
function tidKort(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const idag = new Date();
  const sammaDag = d.toDateString() === idag.toDateString();
  return sammaDag
    ? d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' });
}

function formatDatum(datum) {
  if (!datum) return null;
  return new Date(`${datum}T12:00:00`).toLocaleDateString('sv-SE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

// Kompakt periodrad för en schemainbjudan: "15 jan – 28 feb · 14 pass". Dag + förkortat
// månadsnamn; år visas bara när start och slut ligger i olika år. Ett enda pass → ett datum.
function formatPeriod(start, slut, antalPass) {
  if (!start) return null;
  const d1 = new Date(`${start}T12:00:00`);
  const d2 = slut ? new Date(`${slut}T12:00:00`) : d1;
  const olikaÅr = d1.getFullYear() !== d2.getFullYear();
  const fmt = (d) =>
    d.toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', ...(olikaÅr ? { year: 'numeric' } : {}) });
  const passText = `${antalPass || 1} pass`;
  const sammaDag = d1.getTime() === d2.getTime();
  return sammaDag ? `${fmt(d1)} · ${passText}` : `${fmt(d1)} – ${fmt(d2)} · ${passText}`;
}

// Backend saknar läs-status för förfrågningar, så "ny" härleds klient-sidigt: en förfrågan
// är ny om den kom efter att Förfrågningar-fliken senast öppnades. Tidpunkten lagras i
// localStorage och seedas till nu vid första besöket (ingen retroaktiv flagga), precis som
// konversationspricken i PrivatSkal.
const FÖRFRÅGAN_SEDD_NYCKEL = 'fastgig.forfragan.sedd';

function läsFörfråganSedd() {
  if (typeof window === 'undefined') return Date.now();
  const rått = window.localStorage.getItem(FÖRFRÅGAN_SEDD_NYCKEL);
  if (rått == null) {
    const nu = Date.now();
    try { window.localStorage.setItem(FÖRFRÅGAN_SEDD_NYCKEL, String(nu)); } catch {}
    return nu;
  }
  return Number(rått) || 0;
}

function sättFörfråganSedd(ts) {
  if (typeof window === 'undefined') return;
  try { window.localStorage.setItem(FÖRFRÅGAN_SEDD_NYCKEL, String(ts)); } catch {}
}

// Tidpunkten en förfrågan "kom in". skapad_datum för både inbjudningar och jobbförfrågningar;
// faller tillbaka på passets datum om stämpel saknas.
function förfråganTid(post) {
  const iso = post?.data?.skapad_datum || post?.data?.datum || '';
  const t = iso ? new Date(iso).getTime() : 0;
  return Number.isFinite(t) ? t : 0;
}

// Kort för en inkommen inbjudan (länk/mejl). Acceptera skapar + godkänner ansökan direkt.
function InbjudanKort({ inbjudan, onAccepterad, onBorttagen }) {
  const [sparar, setSparar] = useState(false);
  const [fel, setFel] = useState('');

  async function acceptera() {
    setFel('');
    setSparar(true);
    try {
      const svar = await api.accepteraInbjudanViaId(inbjudan.id);
      onAccepterad(svar);
    } catch (f) {
      setFel(felText(f));
    } finally {
      setSparar(false);
    }
  }

  // Ta bort: soft-avböj mot backend så inbjudan försvinner ur Förfrågningar-fliken.
  async function taBort() {
    setFel('');
    setSparar(true);
    try {
      await api.avböjInbjudan(inbjudan.id);
      onBorttagen?.();
    } catch (f) {
      setFel(felText(f));
    } finally {
      setSparar(false);
    }
  }

  return (
    <div className="rounded-lg border border-kant bg-yta p-4 shadow-mjuk">
      <div className="flex items-center gap-2">
        <span className="text-[16px]" aria-hidden>✉️</span>
        <h3 className="flex-1 text-[15px] font-bold text-text">Inbjudan</h3>
        <span className="rounded-pill bg-primär-mjuk px-2.5 py-1 text-[12px] font-bold text-primär">
          {inbjudan.typ === 'schema' ? 'Schema' : 'Pass'}
        </span>
      </div>
      <dl className="mt-3 space-y-1.5 text-[14px]">
        {inbjudan.titel && (
          <div className="flex justify-between gap-3">
            <dt className="text-text-dämpad">{inbjudan.typ === 'schema' ? 'Schema' : 'Pass'}</dt>
            <dd className="font-semibold text-text">{inbjudan.titel}</dd>
          </div>
        )}
        {inbjudan.företagNamn && (
          <div className="flex justify-between gap-3">
            <dt className="text-text-dämpad">Företag</dt>
            <dd className="font-semibold text-text">{inbjudan.företagNamn}</dd>
          </div>
        )}
        {inbjudan.typ === 'schema' ? (
          (inbjudan.datum || inbjudan.passdatum?.length > 0) && (
            <div className="flex justify-between gap-3">
              <dt className="text-text-dämpad">Period</dt>
              <dd className="font-semibold text-text">
                {formatPeriod(
                  inbjudan.datum || inbjudan.passdatum?.[0],
                  inbjudan.passdatum?.[inbjudan.passdatum.length - 1],
                  inbjudan.antalPass,
                )}
              </dd>
            </div>
          )
        ) : (
          inbjudan.datum && (
            <div className="flex justify-between gap-3">
              <dt className="text-text-dämpad">Datum</dt>
              <dd className="font-semibold text-text">{formatDatum(inbjudan.datum)}</dd>
            </div>
          )
        )}
        {inbjudan.timlon != null && (
          <div className="flex justify-between gap-3">
            <dt className="text-text-dämpad">Timlön</dt>
            <dd className="font-semibold text-text">{Math.round(Number(inbjudan.timlon))} kr/tim</dd>
          </div>
        )}
      </dl>
      {fel && <p className="mt-2 text-[13px] text-fel">{fel}</p>}
      <div className="mt-4 flex gap-2">
        <button
          type="button"
          disabled={sparar}
          onClick={taBort}
          className="flex-1 rounded-sm border border-fel py-2.5 text-[14px] font-bold text-fel hover:bg-fel-mjuk disabled:opacity-50"
        >
          Ta bort
        </button>
        <button
          type="button"
          disabled={sparar}
          onClick={acceptera}
          className="flex-1 rounded-sm bg-framgång py-2.5 text-[14px] font-bold text-white hover:brightness-105 disabled:opacity-50"
        >
          Acceptera förfrågan
        </button>
      </div>
    </div>
  );
}

export default function ChattInkorg() {
  const router = useRouter();
  const { laddar: authLaddar, inloggad, användare } = useAuth();
  const queryClient = useQueryClient();

  const [flik, setFlik] = useState('konversationer');
  const [avtalVäntar, setAvtalVäntar] = useState(false); // accepterad men avtal ej godkänt
  const [förfråganSedd, setFörfråganSedd] = useState(() => läsFörfråganSedd());

  // Öppnas Förfrågningar-fliken via ?flik=forfragningar (t.ex. från inkorgen)? Läses client-
  // sidigt ur window.location.search – samma konvention som ?next= (ingen useSearchParams/Suspense).
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const flikParam = new URLSearchParams(window.location.search).get('flik');
    if (flikParam === 'forfragningar') setFlik('forfragningar');
  }, []);

  useEffect(() => {
    if (authLaddar) return;
    if (!inloggad) {
      router.replace(`/logga-in?next=${encodeURIComponent('/chatt')}`);
    } else if (användare?.typ === 'företag') {
      router.replace('/oversikt');
    }
  }, [authLaddar, inloggad, användare, router]);

  // Delade React Query-hämtningar: ['konversationer'] delas med menyns badge-cache och
  // /meddelanden, så inget körs om i onödan vid navigering. Förfrågningar (inbjudningar +
  // jobbförfrågningar) fail-silent – en trasig flik får inte sänka konversationsvyn.
  const gemensamt = {
    enabled: !authLaddar && inloggad && användare?.typ !== 'företag',
    staleTime: 60 * 1000,
  };
  const { data: konvData, isLoading: konvLaddar, error: konvFel } = useQuery({
    queryKey: ['konversationer'],
    queryFn: () => api.konversationer().then((d) => (Array.isArray(d) ? d : [])),
    ...gemensamt,
  });
  const { data: inbjData, isLoading: inbjLaddar } = useQuery({
    queryKey: ['mina-inbjudningar'],
    queryFn: () => api.hämtaMinaInbjudningar(),
    ...gemensamt,
  });
  const { data: vantandeData, isLoading: vantandeLaddar } = useQuery({
    queryKey: ['mina-vantande'],
    queryFn: () => api.minaJobbförfrågningar(),
    ...gemensamt,
  });
  const konversationer = Array.isArray(konvData) ? konvData : [];
  const inbjudningar = Array.isArray(inbjData) ? inbjData : [];
  const jobbförfrågningar = Array.isArray(vantandeData) ? vantandeData : [];
  const laddar = konvLaddar || inbjLaddar || vantandeLaddar;
  const fel = konvFel ? felText(konvFel) : '';

  // Invalidera de tre delade nycklarna efter en mutation (accept/avböj) eller realtidssignal.
  const uppdatera = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['konversationer'] });
    queryClient.invalidateQueries({ queryKey: ['mina-inbjudningar'] });
    queryClient.invalidateQueries({ queryKey: ['mina-vantande'] });
  }, [queryClient]);

  // Coalesca realtidsskurar till en invalidering (sidan är page-scopad).
  const uppdateraFördröjt = useFördröjdCallback(uppdatera);
  useRealtidsPing(() => uppdateraFördröjt());

  const lista = useMemo(
    () =>
      (konversationer ?? [])
        .slice()
        .sort((a, b) => {
          const ta = a.senasteMeddelande?.created_at || '';
          const tb = b.senasteMeddelande?.created_at || '';
          return tb.localeCompare(ta);
        }),
    [konversationer]
  );

  // Förfrågningar: inbjudningar + jobbförfrågningar, sorterade nyast först.
  const förfrågningar = useMemo(() => {
    const poster = [
      ...inbjudningar.map((i) => ({ sort: i.skapad_datum || i.datum || '', typ: 'inbjudan', data: i, key: `i-${i.id}` })),
      ...jobbförfrågningar.map((j) => ({ sort: j.skapad_datum || j.datum || '', typ: 'jobbforfragan', data: j, key: `j-${j.id}` })),
    ];
    poster.sort((a, b) => String(b.sort).localeCompare(String(a.sort)));
    return poster;
  }, [inbjudningar, jobbförfrågningar]);

  // Flik-badgen räknar bara förfrågningar som kommit sedan fliken senast öppnades, så
  // pricken försvinner när man "gått in och kollat" (till skillnad från ett rått totalantal).
  const nyaFörfrågningar = useMemo(
    () => förfrågningar.filter((p) => förfråganTid(p) > förfråganSedd).length,
    [förfrågningar, förfråganSedd]
  );

  // Markera förfrågningar som sedda när fliken öppnas → nollar badgen.
  useEffect(() => {
    if (flik !== 'forfragningar') return;
    const nu = Date.now();
    sättFörfråganSedd(nu);
    setFörfråganSedd(nu);
  }, [flik]);

  // Efter accept: avtal godkänt → till chatten; annars visa väntmeddelande + uppdatera listor.
  function efterAccept(svar) {
    if (svar?.avtalGodkant && svar.ansokanId) {
      router.push(`/chatt/${svar.ansokanId}`);
    } else {
      setAvtalVäntar(true);
      uppdatera();
    }
  }

  if (authLaddar || !inloggad || användare?.typ === 'företag' || laddar) {
    return (
      <PrivatSkal>
        <div className="flex min-h-[50vh] items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-kant border-t-primär" />
        </div>
      </PrivatSkal>
    );
  }

  const antalFörfrågningar = förfrågningar.length;

  return (
    <PrivatSkal>
      <div className="mx-auto max-w-2xl">
        <h1 className="rubrik-l text-text">Meddelanden</h1>

        {/* Flikar */}
        <div className="mt-4 mb-2 flex gap-1 border-b border-kant">
          <button
            type="button"
            onClick={() => setFlik('konversationer')}
            className={`-mb-px border-b-2 px-4 py-2.5 text-[15px] font-semibold transition-colors ${
              flik === 'konversationer'
                ? 'border-primär text-primär'
                : 'border-transparent text-text-dämpad hover:text-text'
            }`}
          >
            Konversationer
          </button>
          <button
            type="button"
            onClick={() => setFlik('forfragningar')}
            className={`-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-[15px] font-semibold transition-colors ${
              flik === 'forfragningar'
                ? 'border-primär text-primär'
                : 'border-transparent text-text-dämpad hover:text-text'
            }`}
          >
            Förfrågningar
            {nyaFörfrågningar > 0 && (
              <span className="rounded-pill bg-primär px-2 py-0.5 text-[11px] font-bold text-white">
                {nyaFörfrågningar}
              </span>
            )}
          </button>
        </div>

        {fel && <Besked typ="fel">{fel}</Besked>}

        {flik === 'konversationer' ? (
          lista.length === 0 ? (
            <div className="mt-10 rounded-lg border border-kant bg-yta p-8 text-center shadow-mjuk">
              <p className="text-[15px] font-semibold text-text">Inga konversationer än</p>
              <p className="mt-1 text-[14px] text-text-dämpad">Sök ett pass så kan ni chatta här.</p>
              <Link href="/jobb" className="mt-4 inline-block text-[14px] font-semibold text-primär hover:underline">
                Hitta jobb
              </Link>
            </div>
          ) : (
            <ul className="mt-6 space-y-2">
              {lista.map((k) => {
                const status = gruppStatus(k);
                const initial = (k.motpartNamn || '?').charAt(0).toUpperCase();
                const jobbTitel = (k.jobbTitlar ?? []).join(' · ');
                return (
                  <li key={k.id}>
                    <Link
                      href={`/chatt/${k.aktivAnsokanId}`}
                      prefetch={false}
                      className="flex items-center gap-3 rounded-lg border border-kant bg-yta p-4 shadow-mjuk transition-shadow hover:shadow-lyft"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-primär text-[15px] font-bold text-white">
                        {initial}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-[15px] font-bold text-text">{k.motpartNamn || 'Företag'}</p>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {/* Orange prick: en tidrapport som väntar behöver privatpersonens åtgärd. */}
                            {k.harTidrapportAttHantera && (
                              <span className="h-2 w-2 shrink-0 rounded-full bg-varning" aria-label="Tidrapport att granska" />
                            )}
                            <span className="text-[12px] text-text-svag">{tidKort(k.senasteMeddelande?.created_at)}</span>
                          </div>
                        </div>
                        {jobbTitel && <p className="truncate text-[13px] text-text-dämpad">{jobbTitel}</p>}
                        <p className="truncate text-[13px] text-text-svag">
                          {k.senasteMeddelande?.innehall || 'Ingen konversation än'}
                        </p>
                      </div>
                      <span
                        className="ml-1 hidden shrink-0 rounded-pill px-2.5 py-0.5 text-[12px] font-bold sm:inline"
                        style={{ backgroundColor: status.bg, color: status.text }}
                      >
                        {status.etikett}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )
        ) : avtalVäntar ? (
          <div className="mt-10 rounded-lg border border-kant bg-yta p-8 text-center shadow-mjuk">
            <div className="mb-2 text-[36px]" aria-hidden>🎉</div>
            <p className="text-[16px] font-bold text-text">Jobbet är ditt!</p>
            <p className="mt-2 text-[14px] leading-relaxed text-text-dämpad">
              Vi väntar bara på att ditt avtal godkänns av FastGig. Så fort det är klart kan du börja
              chatta med företaget.
            </p>
            <button
              type="button"
              onClick={() => setAvtalVäntar(false)}
              className="mt-4 text-[14px] font-semibold text-primär hover:underline"
            >
              Tillbaka till förfrågningar
            </button>
          </div>
        ) : antalFörfrågningar === 0 ? (
          <div className="mt-10 rounded-lg border border-kant bg-yta p-8 text-center shadow-mjuk">
            <p className="text-[15px] font-semibold text-text">Inga förfrågningar</p>
            <p className="mt-1 text-[14px] text-text-dämpad">
              Inbjudningar och passerbjudanden från företag dyker upp här.
            </p>
          </div>
        ) : (
          <div className="mt-6 space-y-3">
            {förfrågningar.map((post) =>
              post.typ === 'inbjudan' ? (
                <InbjudanKort key={post.key} inbjudan={post.data} onAccepterad={efterAccept} onBorttagen={uppdatera} />
              ) : (
                <JobbförfråganKort
                  key={post.key}
                  förfrågan={post.data}
                  företagNamn={post.data.företagNamn}
                  ärPrivatperson
                  onHanterad={uppdatera}
                />
              )
            )}
          </div>
        )}
      </div>
    </PrivatSkal>
  );
}
