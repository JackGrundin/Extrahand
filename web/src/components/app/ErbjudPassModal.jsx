'use client';

// Modal för att erbjuda ett pass direkt i chatten (jobbförfrågan). Speglar appens
// ErbjudPassModal (frontend/src/components/ErbjudPassModal.js). Företaget fyller i titel,
// datum, tider, timlön och ev. OB; onSkicka anropas med
// { titel, datum, starttid, sluttid, timlon, ob_tillagg }. Passet blir ett riktigt Jobb
// först när privatpersonen accepterar, och påslaget fryses då – här visas därför företagets
// nuvarande påslag i prisförhandsvisningen. Backend är sista försvaret (valideraObTillagg).
import { useEffect, useState } from 'react';
import Knapp from '@/components/ui/Knapp';
import Input from '@/components/ui/Input';
import Besked from '@/components/ui/Besked';
import DatumVäljare from '@/components/app/DatumVäljare';
import TidVäljare from '@/components/app/TidVäljare';
import OBTilläggRedigerare from '@/components/app/OBTilläggRedigerare';
import { api, felText } from '@/lib/api';
import { datumTillIso, beräknaObBelopp } from '@/utils/datumHelper';
import { saniteraObTillagg } from '@/utils/ob';
import {
  PÅSLAG_GRATIS,
  beräknaFakturapris,
  formateraPris,
  proBesparing,
} from '@/utils/konstanter';

export default function ErbjudPassModal({ onStäng, onSkicka }) {
  // Företagets aktuella påslag för prisförhandsvisningen. Fryses på jobbet först vid accept.
  const [påslag, setPåslag] = useState(PÅSLAG_GRATIS);
  useEffect(() => {
    api
      .prenumerationStatus()
      .then((status) => setPåslag(status?.paslag ?? PÅSLAG_GRATIS))
      .catch(() => {});
  }, []);

  const [titel, setTitel] = useState('');
  const [datum, setDatum] = useState('');
  const [starttid, setStarttid] = useState('');
  const [sluttid, setSluttid] = useState('');
  const [timlon, setTimlon] = useState('');
  const [ob, setOb] = useState([]);
  const [fel, setFel] = useState('');
  const [sparar, setSparar] = useState(false);

  const idag = datumTillIso(new Date());
  const lön = parseFloat(String(timlon).replace(',', '.')) || 0;

  // Uppskattad fakturakostnad (ex. moms) – speglar appens prisruta. Backend beräknar facit.
  const obBelopp = beräknaObBelopp(saniteraObTillagg(ob), lön);
  const visaPris = lön > 0;
  const kostnad = beräknaFakturapris(lön, påslag) + beräknaFakturapris(obBelopp, påslag);
  const besparing = proBesparing(lön, påslag);

  async function skicka() {
    if (!titel.trim()) return setFel('Ange vad passet gäller');
    if (!datum) return setFel('Välj ett datum');
    if (!starttid || !sluttid) return setFel('Ange start- och sluttid');
    if (!(lön > 0)) return setFel('Ange en giltig timlön');

    setFel('');
    setSparar(true);
    try {
      await onSkicka({
        titel: titel.trim(),
        datum,
        starttid,
        sluttid,
        timlon: lön,
        ob_tillagg: saniteraObTillagg(ob),
      });
    } catch (f) {
      setFel(felText(f));
    } finally {
      setSparar(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 bg-black/40" onClick={onStäng} aria-hidden="true" />
      <div className="relative flex max-h-[90vh] w-full max-w-md flex-col overflow-auto rounded-t-lg bg-yta p-6 shadow-lyft sm:rounded-lg">
        <h2 className="rubrik-m text-text">Erbjud pass</h2>
        <p className="mt-0.5 text-[14px] text-text-dämpad">
          Personen blir tillfrågad direkt i chatten och passet skapas när hen accepterar.
        </p>

        {fel && (
          <div className="mt-4">
            <Besked typ="fel">{fel}</Besked>
          </div>
        )}

        <div className="mt-4 flex flex-col gap-4">
          <Input
            etikett="Vad gäller passet?"
            id="erbjud-titel"
            value={titel}
            onChange={(e) => setTitel(e.target.value)}
            placeholder="t.ex. Servitör eller Lageransvarig"
          />

          <DatumVäljare etikett="Datum" värde={datum} onÄndra={setDatum} min={idag} />

          <div className="grid grid-cols-2 gap-2">
            <TidVäljare etikett="Starttid" värde={starttid} onÄndra={setStarttid} />
            <TidVäljare etikett="Sluttid" värde={sluttid} onÄndra={setSluttid} />
          </div>

          <Input
            etikett="Timlön (kr/tim)"
            id="erbjud-timlon"
            type="number"
            inputMode="decimal"
            min="0"
            value={timlon}
            onChange={(e) => setTimlon(e.target.value)}
            placeholder="t.ex. 160"
          />

          <OBTilläggRedigerare värde={ob} onÄndra={setOb} />
        </div>

        {/* Uppskattad kostnad (ex. moms) */}
        {visaPris && (
          <div className="mt-4 rounded-sm border border-kant bg-yta-dämpad p-3 text-[13px]">
            <div className="flex items-center justify-between">
              <span className="text-text-dämpad">Timlön för personen</span>
              <span className="font-semibold text-text">{lön} kr/tim</span>
            </div>
            <div className="mt-1 flex items-center justify-between">
              <span className="text-text-dämpad">Ni faktureras (ex. moms)</span>
              <span className="font-semibold text-primär">{formateraPris(kostnad)} kr/tim</span>
            </div>
            {besparing && (
              <p className="mt-1 text-[12px] text-text-dämpad">
                Med Pro: {formateraPris(besparing.proPris)} kr/tim – spara{' '}
                {formateraPris(besparing.besparing)} kr/tim.
              </p>
            )}
          </div>
        )}

        <div className="mt-6 flex gap-3">
          <Knapp variant="kontur" full onClick={onStäng}>
            Avbryt
          </Knapp>
          <Knapp variant="primär" full laddar={sparar} onClick={skicka}>
            Skicka förfrågan
          </Knapp>
        </div>
      </div>
    </div>
  );
}
