'use client';

// Tidrapportsektion för privatpersonens chatt/"Mina pass" – visas under genomförda pass.
// För ett enstaka pass hämtas rapporten för ansökan; för ett schema (schemaId satt) hämtas
// ALLA passens tidrapporter samlat, eftersom de hänger på pass-jobbens ansökningar och inte
// på annons-ansökan som chatten öppnas mot. Varje rapport visas som ett eget kort med
// godkänn/bestrid. Speglar ChattScreens tidrapportskort i appen.
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Knapp from '@/components/ui/Knapp';
import Besked from '@/components/ui/Besked';
import { useAuth } from '@/context/AuthContext';
import { api, felText } from '@/lib/api';
import { utbetalningstextFörInstallning } from '@/utils/konstanter';

function formatBelopp(kr) {
  if (kr == null) return '–';
  return new Intl.NumberFormat('sv-SE', {
    style: 'currency',
    currency: 'SEK',
    maximumFractionDigits: 0,
  }).format(kr);
}

function formatDatum(datum) {
  if (!datum) return null;
  const d = new Date(datum);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('sv-SE', { weekday: 'short', day: 'numeric', month: 'short' }).format(d);
}

// Ett enskilt tidrapportskort med egen status och godkänn/bestrid. visaDatum sätts för
// schemalistan så att personen kan skilja passen åt.
function TidrapportKort({ rapport: initial, visaDatum }) {
  const { användare } = useAuth();
  const [rapport, setRapport] = useState(initial);
  const [fel, setFel] = useState('');
  const [besked, setBesked] = useState('');
  const [bestriderVis, setBestriderVis] = useState(false);
  const [orsak, setOrsak] = useState('');
  const [skickar, setSkickar] = useState(false);

  // Håll kortet i synk om föräldern hämtar om listan.
  useEffect(() => { setRapport(initial); }, [initial]);

  async function godkänn() {
    setSkickar(true);
    setFel('');
    try {
      await api.godkännRapport(rapport.id);
      setBesked('Tidrapporten är godkänd! 🎉');
      setRapport((prev) => ({ ...prev, status: 'godkänd' }));
    } catch (f) {
      setFel(felText(f));
    } finally {
      setSkickar(false);
    }
  }

  async function bestrida() {
    if (!orsak.trim()) {
      setFel('Du måste skriva en förklaring till bestridandet.');
      return;
    }
    setSkickar(true);
    setFel('');
    try {
      await api.bestridaRapport(rapport.id, orsak.trim());
      setBesked('Bestridandet är skickat. Företaget får ett meddelande.');
      setRapport((prev) => ({ ...prev, status: 'bestridd' }));
      setBestriderVis(false);
    } catch (f) {
      setFel(felText(f));
    } finally {
      setSkickar(false);
    }
  }

  // Netto = brutto minus löneavdrag
  const netto =
    rapport.totalt_belopp != null && rapport.avdrag_belopp != null
      ? rapport.totalt_belopp - rapport.avdrag_belopp
      : rapport.totalt_belopp;

  const statusFärg = {
    väntar: 'text-varning',
    godkänd: 'text-framgång',
    bestridd: 'text-fel',
  }[rapport.status] ?? 'text-text-dämpad';

  const statusText = {
    väntar: 'Väntar på ditt svar',
    godkänd: 'Godkänd av dig',
    bestridd: 'Bestridd – väntar på ny rapport',
  }[rapport.status] ?? rapport.status;

  const datumText = visaDatum ? formatDatum(rapport.datum) : null;

  return (
    <div>
      {datumText && (
        <p className="text-[13px] font-bold text-text">{datumText}</p>
      )}

      {/* Belopps-rad */}
      <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
        <div>
          <p className="text-[12px] text-text-svag">Timmar</p>
          <p className="text-[15px] font-bold text-text">{rapport.timmar} h</p>
        </div>
        <div>
          <p className="text-[12px] text-text-svag">Timlön</p>
          <p className="text-[15px] font-bold text-text">{rapport.timlon} kr/h</p>
        </div>
        {rapport.ob_belopp > 0 && (
          <div>
            <p className="text-[12px] text-text-svag">OB-tillägg</p>
            <p className="text-[15px] font-bold text-text">{formatBelopp(rapport.ob_belopp)}</p>
          </div>
        )}
        {rapport.avdrag_belopp > 0 && (
          <div>
            <p className="text-[12px] text-text-svag">Löneavdrag</p>
            <p className="text-[15px] font-bold text-fel">−{formatBelopp(rapport.avdrag_belopp)}</p>
          </div>
        )}
        <div>
          <p className="text-[12px] text-text-svag">Utbetalning</p>
          <p className="text-[17px] font-bold text-primär">{formatBelopp(netto)}</p>
        </div>
      </div>

      {/* Status */}
      <p className={`mt-2 text-[13px] font-semibold ${statusFärg}`}>{statusText}</p>

      {/* Tydlig utbetalningsregel utifrån personens utbetalningsinställning. Inget faktiskt
          datum visas – bara den generella texten. */}
      {rapport.status === 'godkänd' && (
        <p className="mt-1 text-[13px] text-text-svag">
          {utbetalningstextFörInstallning(användare?.utbetalningInstallning)}
        </p>
      )}

      {/* Feedback */}
      {fel && <div className="mt-3"><Besked typ="fel">{fel}</Besked></div>}
      {besked && <div className="mt-3"><Besked typ="framgång">{besked}</Besked></div>}

      {/* Knappar – bara om rapporten väntar */}
      {rapport.status === 'väntar' && !besked && (
        <>
          {!bestriderVis ? (
            <div className="mt-4 flex gap-3">
              <Knapp
                variant="primär"
                storlek="liten"
                onClick={godkänn}
                laddar={skickar}
              >
                Godkänn
              </Knapp>
              <Knapp
                variant="kontur"
                storlek="liten"
                onClick={() => { setBestriderVis(true); setFel(''); }}
              >
                Bestrida
              </Knapp>
            </div>
          ) : (
            <div className="mt-4">
              <label className="text-[13px] font-semibold text-text-dämpad">
                Förklaring till bestridandet
              </label>
              <textarea
                value={orsak}
                onChange={(e) => setOrsak(e.target.value)}
                rows={3}
                placeholder="Beskriv vad som är fel – t.ex. fel antal timmar eller att du inte jobbade detta pass."
                className="mt-1.5 w-full rounded-sm border border-kant bg-yta-dämpad px-3.5 py-3 text-[14px] text-text outline-none focus:border-primär focus:border-[1.5px] focus:bg-yta"
              />

              <div className="mt-3 flex gap-3">
                <Knapp
                  variant="fara"
                  storlek="liten"
                  onClick={bestrida}
                  laddar={skickar}
                >
                  Skicka bestridande
                </Knapp>
                <Knapp
                  variant="kontur"
                  storlek="liten"
                  onClick={() => { setBestriderVis(false); setFel(''); }}
                >
                  Avbryt
                </Knapp>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// rapporter kan skickas in direkt (från en redan hämtad konversation, t.ex. /chatt-tråden);
// utan den self-fetchar komponenten via ansökanId/schemaId (t.ex. /mina-pass).
export default function TidrapportSektion({ ansökanId, schemaId, rapporter: rapporterProp }) {
  const egenHämtning = rapporterProp === undefined;

  // Self-fetch via React Query (delade nycklar per pass/schema). Prop-vägen (chatt-trådar
  // som redan hämtat konversationen) fetchar inte – då är enabled false.
  const { data, isLoading, error } = useQuery({
    queryKey: schemaId ? ['schema-tidrapporter', schemaId] : ['pass-tidrapport', ansökanId],
    queryFn: async () => {
      try {
        if (schemaId) {
          // Schemachatten: alla passens tidrapporter samlat.
          const lista = await api.hämtaSchemaTidrapporter(schemaId);
          return Array.isArray(lista) ? lista : [];
        }
        const r = await api.hämtaTidrapport(ansökanId);
        return r ? [r] : [];
      } catch (f) {
        // 404 = ingen rapport ännu, det är OK → tom lista (inte fel).
        if (f?.message?.includes('404')) return [];
        throw f;
      }
    },
    enabled: egenHämtning && (!!schemaId || !!ansökanId),
    staleTime: 60 * 1000,
  });

  const rapporter = egenHämtning ? data ?? [] : rapporterProp;
  const laddar = egenHämtning && isLoading;
  const fel = error ? felText(error) : '';

  if (egenHämtning && laddar) {
    return (
      <div className="mt-3 border-t border-kant pt-3">
        <div className="h-4 w-32 animate-pulse rounded bg-yta-dämpad" />
      </div>
    );
  }

  if (fel) return <div className="mt-3"><Besked typ="fel">{fel}</Besked></div>;
  if (!rapporter.length) return null;

  // Sortera stigande på tid så den senaste hamnar sist (datan kan komma blandad från
  // flera pass/ansökningar i den sammanslagna konversationen).
  const sorterade = [...rapporter].sort(
    (a, b) => new Date(a.created_at ?? a.datum) - new Date(b.created_at ?? b.datum),
  );

  // Godkända tidrapporter som inte är den senaste döljs – de är klara och klottrar annars
  // ned ett schema med många pass. Den allra senaste rapporten visas oavsett status.
  const senasteId = sorterade[sorterade.length - 1]?.id;
  // Senaste rapporten per ansökan – ett bestridande som fått en nyare rapport i samma
  // ansökan är redan åtgärdat och ska inte ligga kvar. Speglar ChattScreen + företagsvyn.
  const senasteIAnsökan = {};
  for (const r of sorterade) senasteIAnsökan[r.ansokan_id] = r.id; // stigande → sista vinner
  const synliga = sorterade.filter(
    (r) => (r.status !== 'godkänd' || r.id === senasteId)
      && !(r.status === 'bestridd' && r.id !== senasteIAnsökan[r.ansokan_id]),
  );

  if (!synliga.length) return null;

  const flera = synliga.length > 1;

  return (
    <div className="mt-3 border-t border-kant pt-4">
      <p className="text-[13px] font-bold uppercase tracking-wide text-text-svag">
        {flera ? 'Tidrapporter' : 'Tidrapport'}
      </p>
      <div className="mt-2 flex flex-col divide-y divide-kant">
        {synliga.map((r) => (
          <div key={r.id} className="py-4 first:pt-0 last:pb-0">
            <TidrapportKort rapport={r} visaDatum={flera} />
          </div>
        ))}
      </div>
    </div>
  );
}
