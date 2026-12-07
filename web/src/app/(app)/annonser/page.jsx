'use client';

// Mina annonser: tre flikar som speglar appens MinaJobbScreen – Pass (aktiva enstaka jobb,
// med pass som behöver avslutas pinnade överst), Scheman och Historik (tidrapporter).
import { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Besked from '@/components/ui/Besked';
import JobbKort from '@/components/app/JobbKort';
import SchemaKort from '@/components/app/SchemaKort';
import { api, felText } from '@/lib/api';
import { useFördröjdCallback } from '@/lib/useFordrojdCallback';
import { useRealtidsPing } from '@/context/RealtidsContext';
import { behöverAvslutas } from '@/utils/datumHelper';
import { STATUSFÄRGER_TIDRAPPORT, formateraPris } from '@/utils/konstanter';

const FLIKAR = [
  { nyckel: 'pass', etikett: 'Pass' },
  { nyckel: 'scheman', etikett: 'Scheman' },
  { nyckel: 'historik', etikett: 'Historik' },
];

function TomRad({ text, länkText, href }) {
  return (
    <div className="rounded-lg border border-dashed border-kant p-8 text-center">
      <p className="text-[14px] text-text-dämpad">{text}</p>
      {länkText && href && (
        <Link href={href} className="mt-3 inline-block text-[14px] font-semibold text-primär hover:underline">
          {länkText}
        </Link>
      )}
    </div>
  );
}

export default function MinaAnnonser() {
  const [flik, setFlik] = useState('pass');
  const [klart, setKlart] = useState('');

  // Delade React Query-hämtningar (per endpoint-nyckel → delas med oversikt/avsluta, körs
  // inte om vid navigering). Rekonstruerar samma `data`-form som sidan konsumerar nedan.
  const queryClient = useQueryClient();
  const gemensamt = { staleTime: 60 * 1000 };
  const jobbQ = useQuery({ queryKey: ['foretag-jobb'], queryFn: () => api.minaJobb(), ...gemensamt, staleTime: 2 * 60 * 1000 });
  const tidigareQ = useQuery({ queryKey: ['foretag-tidigare-jobb'], queryFn: () => api.minaTidigareJobb(), ...gemensamt });
  const schemanQ = useQuery({ queryKey: ['foretag-scheman'], queryFn: () => api.minaScheman(), ...gemensamt, staleTime: 2 * 60 * 1000 });
  const rapporterQ = useQuery({ queryKey: ['foretag-tidrapporter'], queryFn: () => api.tidrapporterFörFöretag(), ...gemensamt });
  const laddar = jobbQ.isLoading || tidigareQ.isLoading || schemanQ.isLoading || rapporterQ.isLoading;
  const felQ = [jobbQ, tidigareQ, schemanQ, rapporterQ].find((q) => q.error)?.error;
  const fel = felQ ? felText(felQ) : '';
  const data = laddar
    ? null
    : { jobb: jobbQ.data, tidigare: tidigareQ.data, scheman: schemanQ.data, rapporter: rapporterQ.data };

  // Invalidera de fyra delade nycklarna (efter en ändring i ett kort eller en realtidssignal).
  const uppdatera = useCallback(() => {
    ['foretag-jobb', 'foretag-tidigare-jobb', 'foretag-scheman', 'foretag-tidrapporter'].forEach((k) =>
      queryClient.invalidateQueries({ queryKey: [k] }),
    );
  }, [queryClient]);

  // Realtid: uppdatera annonserna när en ansökan kommer in eller en tidrapport ändras.
  // Filtrera på typ och coalesca skurar (meddelande-pings är frekventa).
  const uppdateraFördröjt = useFördröjdCallback(uppdatera);
  useRealtidsPing((p) => {
    if (p?.typ === 'ansokan' || p?.typ === 'tidrapport') uppdateraFördröjt();
  });

  // Jobb som redan har en tidrapport – styr både pinningen nedan och om passkortet ska
  // visa "Avsluta pass".
  const avslutadeJobbIds = useMemo(
    () => new Set((data?.rapporter ?? []).map((r) => r.jobbId).filter(Boolean)),
    [data]
  );

  // Pass-fliken: aktiva jobb plus tidigare jobb som behöver avslutas (ej redan rapporterade),
  // med de som behöver avslutas pinnade överst – precis som appen.
  const passlista = useMemo(() => {
    if (!data) return [];
    const attAvsluta = (data.tidigare ?? []).filter(
      (j) => !avslutadeJobbIds.has(j.id) && j.harGodkänd && behöverAvslutas(j.arbetstider)
    );
    const aktiva = (data.jobb ?? []).filter((j) => !attAvsluta.some((a) => a.id === j.id));
    return [...attAvsluta, ...aktiva];
  }, [data, avslutadeJobbIds]);

  const schemalista = useMemo(
    () => (data?.scheman ?? []).filter((s) => s.status !== 'avbrutet'),
    [data]
  );

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="rubrik-l text-text">Mina annonser</h1>
        <div className="flex gap-2">
          <Link
            href="/publicera/jobb"
            className="rounded-sm bg-gradient-primär px-4 py-2 text-[14px] font-bold text-white shadow-mjuk hover:shadow-lyft"
          >
            Nytt pass
          </Link>
          <Link
            href="/publicera/schema"
            className="rounded-sm border border-kant bg-yta px-4 py-2 text-[14px] font-bold text-text hover:border-kant-stark"
          >
            Nytt schema
          </Link>
        </div>
      </div>

      {/* Flikar – segmented control */}
      <div className="mb-6 flex rounded-lg border border-kant bg-yta-dämpad p-1">
        {FLIKAR.map((f) => (
          <button
            key={f.nyckel}
            type="button"
            onClick={() => setFlik(f.nyckel)}
            className={`flex-1 rounded-md px-4 py-2 text-[15px] font-semibold transition-all ${
              flik === f.nyckel
                ? 'bg-yta text-text shadow-mjuk'
                : 'text-text-dämpad hover:text-text'
            }`}
          >
            {f.etikett}
          </button>
        ))}
      </div>

      {fel && <Besked typ="fel">{fel}</Besked>}

      {laddar ? (
        <div className="flex justify-center py-20">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-kant border-t-primär" />
        </div>
      ) : (
        <>
          {flik === 'pass' && (
            <>
              {klart && <Besked typ="framgång">{klart}</Besked>}
              {passlista.length === 0 ? (
                <TomRad text="Du har inga aktiva jobb." länkText="Publicera ett pass →" href="/publicera/jobb" />
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  {passlista.map((j) => (
                    <JobbKort
                      key={j.id}
                      jobb={j}
                      redanAvslutad={avslutadeJobbIds.has(j.id)}
                      onÄndrad={uppdatera}
                      onAvslutat={(titel) =>
                        setKlart(`Passet "${titel}" avslutades – tidrapporten skickades till arbetstagaren för godkännande.`)
                      }
                    />
                  ))}
                </div>
              )}
            </>
          )}

          {flik === 'scheman' &&
            (schemalista.length === 0 ? (
              <TomRad text="Inga scheman än. Publicera ett schema för längre uppdrag." />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {schemalista.map((s) => (
                  <SchemaKort key={s.id} schema={s} onÄndrad={uppdatera} />
                ))}
              </div>
            ))}

          {flik === 'historik' &&
            ((data?.rapporter ?? []).length === 0 ? (
              <TomRad text="Ingen historik än. Avslutade pass dyker upp här." />
            ) : (
              <ul className="space-y-2">
                {data.rapporter.map((r) => {
                  const färg = STATUSFÄRGER_TIDRAPPORT[r.status] ?? STATUSFÄRGER_TIDRAPPORT.väntar;
                  return (
                    <li
                      key={r.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-kant bg-yta p-4 shadow-mjuk"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[15px] font-semibold text-text">{r.jobbTitel || 'Pass'}</p>
                        <p className="truncate text-[13px] text-text-dämpad">
                          {r.privatpersonNamn} · {r.datum} · {r.timmar} h
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <span
                          className="inline-block rounded-pill px-2.5 py-0.5 text-[12px] font-bold"
                          style={{ backgroundColor: färg.bg, color: färg.text }}
                        >
                          {färg.etikett}
                        </span>
                        <p className="mt-1 text-[14px] font-bold text-text">
                          {formateraPris(Number(r.totalt_belopp) || 0)} kr
                        </p>
                        {Number(r.avdrag_belopp) > 0 && (
                          <p className="text-[12px] text-fel">−{formateraPris(Number(r.avdrag_belopp))} kr</p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ))}
        </>
      )}
    </div>
  );
}
