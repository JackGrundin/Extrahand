'use client';

// Tidrapportsektion för FÖRETAGETS chatt-tråd (/meddelanden/[ansokanId]). Speglar
// appens ChattScreen: företaget ser tidrapporten, och vid bestridande både orsaken och
// de föreslagna korrigerade tiderna, samt en knapp för att skicka en korrigerad rapport.
// För ett enstaka pass hämtas rapporten för ansökan; för ett schema (schemaId satt) hämtas
// ALLA passens tidrapporter samlat, eftersom de hänger på pass-jobbens ansökningar och inte
// på annons-ansökan som chatten öppnas mot. Refetchar på realtidssignal (Supabase Broadcast).
import { useCallback, useEffect, useState } from 'react';
import Knapp from '@/components/ui/Knapp';
import AvslutaPassModal from '@/components/app/AvslutaPassModal';
import { useRealtidsPing } from '@/context/RealtidsContext';
import { api, felText } from '@/lib/api';
import { formatDagDatum } from '@/utils/datumHelper';

function formatBelopp(kr) {
  if (kr == null) return '–';
  return new Intl.NumberFormat('sv-SE', { style: 'currency', currency: 'SEK', maximumFractionDigits: 0 }).format(kr);
}

// Ett enskilt tidrapportskort. visaDatum sätts för schemalistan så att företaget kan skilja
// passen åt. onKlar hämtar om listan efter en korrigering.
function TidrapportKortFöretag({ rapport, jobbTitel, visaDatum, onKlar }) {
  const [modalVisas, setModalVisas] = useState(false);

  const netto = rapport.totalt_belopp != null && rapport.avdrag_belopp != null
    ? rapport.totalt_belopp - rapport.avdrag_belopp
    : rapport.totalt_belopp;

  const statusFärg = { väntar: 'text-varning', godkänd: 'text-framgång', bestridd: 'text-fel' }[rapport.status] ?? 'text-text-dämpad';
  const statusText = {
    väntar: 'Väntar på svar från personen',
    godkänd: 'Godkänd av personen',
    bestridd: 'Bestridd – skicka en korrigerad rapport',
  }[rapport.status] ?? rapport.status;

  // En bestriden rapport rättas med en NY rapport (POST). En auto-skapad som fortfarande
  // väntar rättas på plats (korrigera). Annars finns ingen åtgärd.
  const kanKorrigeraPåPlats = rapport.auto_skapad && rapport.status === 'väntar';
  const kanSkickaKorrigerad = rapport.status === 'bestridd';

  // Syntetiserat jobb-objekt till modalen – backend räknar om alla belopp från ansökan.
  const jobbFörModal = {
    Titel: jobbTitel,
    Lon: rapport.timlon,
    paslag: rapport.paslag,
    ob_tillagg: rapport.ob_tillagg,
  };

  const datumText = visaDatum ? formatDagDatum(rapport.datum) : null;

  return (
    <div>
      {datumText && (
        <p className="text-[13px] font-bold text-text">{datumText}</p>
      )}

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

      <p className={`mt-2 text-[13px] font-semibold ${statusFärg}`}>{statusText}</p>

      {rapport.status === 'godkänd' && rapport.lonedatum && (
        <p className="mt-1 text-[13px] font-semibold text-framgång">
          Lön betalas ut {formatDagDatum(rapport.lonedatum)}
        </p>
      )}

      {/* Bestridande: visa orsaken (fritext), precis som appens BestriddKort. */}
      {rapport.status === 'bestridd' && (
        <div className="mt-3 rounded-sm border border-fel/30 bg-[#fef2f2] p-3">
          <p className="text-[13px] font-bold text-fel">Tidrapport bestriden</p>
          {rapport.bestridande_orsak && (
            <p className="mt-1 whitespace-pre-wrap text-[14px] text-[#7f1d1d]">{rapport.bestridande_orsak}</p>
          )}
        </div>
      )}

      {(kanSkickaKorrigerad || kanKorrigeraPåPlats) && (
        <div className="mt-4">
          <Knapp variant="primär" storlek="liten" onClick={() => setModalVisas(true)}>
            {kanKorrigeraPåPlats ? 'Justera timmar' : 'Skicka korrigerad rapport'}
          </Knapp>
        </div>
      )}

      {modalVisas && (
        <AvslutaPassModal
          jobb={jobbFörModal}
          ansokanId={rapport.ansokan_id}
          rubrik="Korrigerad tidrapport"
          knappText="Skicka rapport"
          // Auto-väntar rättas på plats (korrigera); en bestriden blir en ny rapport (default POST).
          onSkicka={kanKorrigeraPåPlats ? ((kropp) => api.korrigeraTidrapport(rapport.id, kropp)) : undefined}
          onStäng={() => setModalVisas(false)}
          onKlar={() => { setModalVisas(false); onKlar(); }}
        />
      )}
    </div>
  );
}

export default function TidrapportSektionFöretag({ ansökanId, jobbTitel, schemaId }) {
  const [rapporter, setRapporter] = useState([]);
  const [laddar, setLaddar] = useState(true);
  const [fel, setFel] = useState('');

  const hämta = useCallback(async () => {
    try {
      if (schemaId) {
        // Schemachatten: alla passens tidrapporter samlat.
        const lista = await api.hämtaSchemaTidrapporter(schemaId);
        setRapporter(Array.isArray(lista) ? lista : []);
      } else {
        const r = await api.hämtaTidrapport(ansökanId);
        setRapporter(r ? [r] : []);
      }
      setFel('');
    } catch (f) {
      if (!f?.message?.includes('404')) setFel(felText(f));
      setRapporter([]);
    } finally {
      setLaddar(false);
    }
  }, [ansökanId, schemaId]);

  useEffect(() => { hämta(); }, [hämta]);
  // Privatpersonen godkänner/bestrider → backend pingar företaget → hämta om rapporterna.
  useRealtidsPing(() => { hämta(); });

  if (laddar) {
    return (
      <div className="mt-3 border-t border-kant pt-3">
        <div className="h-4 w-32 animate-pulse rounded bg-yta-dämpad" />
      </div>
    );
  }

  if (!rapporter.length) return null;

  // Godkända tidrapporter som inte är den senaste döljs – de är klara och klottrar annars
  // ned ett schema med många pass. Väntande/bestridda visas alltid, och den allra senaste
  // rapporten visas oavsett status så att nuläget alltid syns. Listan är sorterad stigande
  // på datum, så den sista posten är den senaste.
  const senasteId = rapporter[rapporter.length - 1]?.id;
  const synliga = rapporter.filter((r) => r.status !== 'godkänd' || r.id === senasteId);

  const flera = synliga.length > 1;

  return (
    <div className="mt-3 border-t border-kant pt-4">
      <p className="text-[13px] font-bold uppercase tracking-wide text-text-svag">
        {flera ? 'Tidrapporter' : 'Tidrapport'}
      </p>

      {fel && <p className="mt-2 text-[13px] text-fel">{fel}</p>}

      <div className="mt-2 flex flex-col divide-y divide-kant">
        {synliga.map((r) => (
          <div key={r.id} className="py-4 first:pt-0 last:pb-0">
            <TidrapportKortFöretag rapport={r} jobbTitel={jobbTitel} visaDatum={flera} onKlar={hämta} />
          </div>
        ))}
      </div>
    </div>
  );
}
