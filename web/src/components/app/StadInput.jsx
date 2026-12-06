'use client';

// Stadsfält med autocomplete mot SVENSKA_ORTER. Staden MÅSTE väljas ur listan (fri text
// splittrar stadsmatchningen i backend så att jobbnotiser missar folk). Sök är accent-
// okänslig via normalisera() så "malmo" hittar "Malmö", och matchar på PREFIX (startsWith)
// precis som appens StadInput – annars begravs kortnamnade orter som "Åre" av delsträngs-
// träffar och klipps bort av .slice(0, 8). Speglar appens StadInput.
import { useMemo, useRef, useState } from 'react';
import FältFel from '@/components/ui/FältFel';
import { SVENSKA_ORTER } from '@/utils/svenskaOrter';
import { normalisera } from '@/utils/konstanter';

// Förberäknad normaliserad lista (som appen) så filtreringen inte normaliserar om allt
// vid varje tangenttryck. Tredje fältet är det locale-gemena namnet, använt för att ranka
// literala å/ä/ö-prefixträffar först.
const NORMALISERADE = SVENSKA_ORTER.map((ort) => [normalisera(ort), ort, ort.toLocaleLowerCase('sv')]);

export default function StadInput({ etikett = 'Stad', värde, onVälj, fel, placeholder = 't.ex. Stockholm' }) {
  const [öppen, setÖppen] = useState(false);
  const [fokus, setFokus] = useState(false);
  const stängTimer = useRef(null);

  const förslag = useMemo(() => {
    const q = normalisera(värde);
    if (!q) return [];
    const råQ = (värde ?? '').trim().toLocaleLowerCase('sv');
    // Ingen exakt-träff-vakt: appens StadInput visar orten även när hela namnet skrivits,
    // så att man ser och kan klicka "Åre" i stället för en tom lista. Döljs i stället när
    // man valt ett förslag (setÖppen(false) i välj) eller lämnar fältet (fokus/blur).
    return NORMALISERADE.filter(([n]) => n.startsWith(q))
      .sort((a, b) => {
        // Exakt (accent-vikt) träff först (före .slice) så att en kort ort som "Vä" inte
        // begravs av de 45 orterna på "va" och klipps bort – då skulle den aldrig gå att välja.
        const exakt = (b[0] === q) - (a[0] === q);
        if (exakt) return exakt;
        // Sedan: literal å/ä/ö-prefixträff före ren accent-vikt träff, så "å" visar
        // Åre/Åmål före a-städerna och de inte klipps bort av .slice(0, 8). "malmo" hittar
        // ändå Malmö – den ligger kvar i den filtrerade mängden, bara rankad efter.
        return b[2].startsWith(råQ) - a[2].startsWith(råQ);
      })
      .slice(0, 8)
      .map(([, ort]) => ort);
  }, [värde]);

  const visaFörslag = öppen && fokus && förslag.length > 0;
  const felläge = Boolean(fel);

  function välj(ort) {
    onVälj(ort);
    setÖppen(false);
  }

  return (
    <div className="flex flex-col gap-1.5">
      {etikett && <label className="text-[13px] font-semibold text-text-dämpad">{etikett}</label>}
      <div className="relative">
        <input
          value={värde ?? ''}
          onChange={(e) => {
            onVälj(e.target.value);
            setÖppen(true);
          }}
          onFocus={() => {
            setFokus(true);
            setÖppen(true);
          }}
          // Liten fördröjning så ett klick på ett förslag hinner registreras före blur.
          onBlur={() => {
            stängTimer.current = setTimeout(() => setFokus(false), 150);
          }}
          placeholder={placeholder}
          aria-invalid={felläge}
          className={`w-full rounded-sm border px-3.5 py-3.5 text-[15px] text-text outline-none transition-colors placeholder:text-text-svag ${
            felläge
              ? 'border-fel border-[1.5px] bg-[#fef2f2]'
              : 'border-kant bg-yta-dämpad focus:border-primär focus:border-[1.5px] focus:bg-yta'
          }`}
        />
        {visaFörslag && (
          <ul className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-sm border border-kant bg-yta shadow-lyft">
            {förslag.map((ort) => (
              <li key={ort}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => välj(ort)}
                  className="block w-full px-3.5 py-2.5 text-left text-[15px] text-text hover:bg-yta-dämpad"
                >
                  {ort}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <FältFel>{fel}</FältFel>
    </div>
  );
}
