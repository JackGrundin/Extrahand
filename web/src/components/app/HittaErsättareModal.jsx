'use client';

// Företaget hittar en ersättare för ett frånvaroanmält schemapass på webben. Formuläret
// förifylls från passets data – titel och beskrivning är redigerbara, lön/datum/tid/adress
// ärvs oförändrade. Publiceringen skapar ett HELT VANLIGT enstaka Jobb (schema_id NULL) via
// api.publicera, varpå jobbet kopplas till passet (kopplaErsättare) så att en återställning
// blockeras tills annonsen tagits bort. Speglar frontend/src/components/HittaErsättareModal.js.
//
// data: { schemaId, passId, titel, kategori, timlon, datum, starttid, sluttid, adress, plats, obTillagg }
import { useEffect, useState } from 'react';
import Input from '@/components/ui/Input';
import Textfält from '@/components/ui/Textfält';
import Knapp from '@/components/ui/Knapp';
import Besked from '@/components/ui/Besked';
import { api, felText } from '@/lib/api';
import { veckodagsNamn, formatDagDatum } from '@/utils/datumHelper';

export default function HittaErsättareModal({ öppen, onStäng, onKlar, data }) {
  const [titel, setTitel] = useState('');
  const [beskrivning, setBeskrivning] = useState('');
  const [publicerar, setPublicerar] = useState(false);
  const [fel, setFel] = useState('');

  useEffect(() => {
    if (!öppen || !data) return;
    const grund = (data.kategori || data.titel || 'Pass').trim();
    setTitel(`${grund} ${veckodagsNamn(data.datum)} ${formatDagDatum(data.datum)}`.trim());
    setBeskrivning(`Ersättare sökes för ett pass ${formatDagDatum(data.datum)}, ${data.starttid}–${data.sluttid}.`);
    setFel('');
  }, [öppen, data]);

  if (!öppen || !data) return null;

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
    if (!titel.trim()) return setFel('Ange en titel.');
    if (!beskrivning.trim()) return setFel('Ange en beskrivning.');
    setFel('');
    setPublicerar(true);
    try {
      await publicera(acceptera);
      onKlar();
    } catch (f) {
      // Gratisplanens tak nått – låt företaget bekräfta högre påslag, som i appen.
      if (f?.kod === 'KRAVER_PLANVAL') {
        setPublicerar(false);
        const ja = window.confirm(
          'Ni har redan publicerat två pass denna månad. Vill ni publicera ersättarannonsen ändå (med högre påslag)?'
        );
        if (ja) hanteraPublicera(true);
        return;
      }
      setFel(felText(f));
    } finally {
      setPublicerar(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 bg-black/40" onClick={onStäng} aria-hidden="true" />
      <div className="relative flex max-h-[90vh] w-full max-w-md flex-col overflow-auto rounded-t-lg bg-yta p-6 shadow-lyft sm:rounded-lg">
        <div className="mb-4 flex items-start justify-between">
          <h2 className="text-[18px] font-bold text-text">Hitta ersättare</h2>
          <button
            type="button"
            onClick={onStäng}
            aria-label="Stäng"
            className="-mr-1 -mt-1 flex h-8 w-8 items-center justify-center rounded-sm text-text-dämpad hover:bg-yta-dämpad hover:text-text"
          >
            ✕
          </button>
        </div>

        {fel && <Besked typ="fel">{fel}</Besked>}

        <div className="flex flex-col gap-4">
          <Input
            id="ersattare-titel"
            etikett="Titel *"
            value={titel}
            onChange={(e) => setTitel(e.target.value)}
            placeholder="t.ex. Servitör lördag 14 juni"
            maxLength={100}
          />
          <Textfält
            id="ersattare-beskrivning"
            etikett="Beskrivning *"
            value={beskrivning}
            onChange={(e) => setBeskrivning(e.target.value)}
            placeholder="Beskriv passet..."
            rows={4}
            maxLength={1000}
          />
        </div>

        <dl className="mt-4 space-y-2.5 rounded-sm border border-kant bg-yta-dämpad p-4 text-[14px]">
          <div className="flex justify-between gap-3">
            <dt className="font-semibold text-text-dämpad">Datum</dt>
            <dd className="text-right font-semibold text-text">{veckodagsNamn(data.datum)} {formatDagDatum(data.datum)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="font-semibold text-text-dämpad">Tid</dt>
            <dd className="text-right font-semibold text-text">{data.starttid} – {data.sluttid}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="font-semibold text-text-dämpad">Timlön</dt>
            <dd className="text-right font-semibold text-text">{data.timlon != null ? `${Math.round(Number(data.timlon))} kr/h` : '–'}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="font-semibold text-text-dämpad">Adress</dt>
            <dd className="text-right font-semibold text-text">{data.adress || '–'}</dd>
          </div>
        </dl>
        <p className="mt-2 text-[12px] text-text-svag">
          Publiceras som en vanlig annons. Lön, datum, tid och adress hämtas från passet.
        </p>

        <div className="mt-6 flex gap-3">
          <Knapp variant="kontur" full onClick={onStäng} disabled={publicerar}>
            Avbryt
          </Knapp>
          <Knapp variant="primär" full laddar={publicerar} onClick={() => hanteraPublicera(false)}>
            Publicera
          </Knapp>
        </div>
      </div>
    </div>
  );
}
