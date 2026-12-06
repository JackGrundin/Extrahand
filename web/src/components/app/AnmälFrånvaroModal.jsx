'use client';

// Privatpersonen anmäler frånvaro för ett kommande schemapass på webben. Väljer en orsak
// (Sjuk / Nödsituation / Annat) och kan skriva en kort kommentar. onSkicka får { orsak,
// kommentar } och ägs av sidan (API-anrop + felhantering där), precis som app-modalen.
// Speglar frontend/src/components/AnmälFrånvaroModal.js; mönstret följer BjudInModal.
import { useEffect, useState } from 'react';
import Knapp from '@/components/ui/Knapp';
import { FRÅNVARO_ORSAKER } from '@/utils/konstanter';

export default function AnmälFrånvaroModal({ öppen, onStäng, onSkicka, skickar = false, passText = '' }) {
  const [orsak, setOrsak] = useState(null);
  const [kommentar, setKommentar] = useState('');

  // Nollställ varje gång modalen öppnas.
  useEffect(() => {
    if (!öppen) return;
    setOrsak(null);
    setKommentar('');
  }, [öppen]);

  if (!öppen) return null;

  function skicka() {
    if (!orsak) return;
    onSkicka({ orsak, kommentar: kommentar.trim() });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 bg-black/40" onClick={onStäng} aria-hidden="true" />
      <div className="relative flex max-h-[90vh] w-full max-w-md flex-col overflow-auto rounded-t-lg bg-yta p-6 shadow-lyft sm:rounded-lg">
        <div className="mb-1 flex items-start justify-between">
          <h2 className="text-[18px] font-bold text-text">Anmäl frånvaro</h2>
          <button
            type="button"
            onClick={onStäng}
            aria-label="Stäng"
            className="-mr-1 -mt-1 flex h-8 w-8 items-center justify-center rounded-sm text-text-dämpad hover:bg-yta-dämpad hover:text-text"
          >
            ✕
          </button>
        </div>
        {passText && <p className="mb-4 text-[14px] text-text-dämpad">{passText}</p>}

        <p className="text-[14px] font-semibold text-text-dämpad">Orsak *</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {FRÅNVARO_ORSAKER.map((o) => {
            const vald = orsak === o.värde;
            return (
              <button
                key={o.värde}
                type="button"
                onClick={() => setOrsak(o.värde)}
                aria-pressed={vald}
                className={`rounded-sm border px-4 py-2.5 text-[14px] font-semibold transition-colors ${
                  vald
                    ? 'border-primär bg-primär-mjuk text-primär'
                    : 'border-kant bg-yta-dämpad text-text-dämpad hover:text-text'
                }`}
              >
                {o.etikett}
              </button>
            );
          })}
        </div>

        <p className="mt-5 text-[14px] font-semibold text-text-dämpad">Kommentar (valfritt)</p>
        <textarea
          value={kommentar}
          onChange={(e) => setKommentar(e.target.value)}
          placeholder="Beskriv kort om du vill..."
          rows={4}
          maxLength={500}
          className="mt-2 w-full resize-y rounded-sm border border-kant bg-yta-dämpad px-3.5 py-2.5 text-[14px] text-text"
        />

        <div className="mt-6 flex gap-3">
          <Knapp variant="kontur" full onClick={onStäng} disabled={skickar}>
            Avbryt
          </Knapp>
          <Knapp variant="primär" full laddar={skickar} disabled={!orsak} onClick={skicka}>
            Anmäl frånvaro
          </Knapp>
        </div>
      </div>
    </div>
  );
}
