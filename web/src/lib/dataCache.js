'use client';

// Lättviktig stale-while-revalidate-cache i minnet, delad mellan sidorna under sessionen.
// Syfte (Fas 2 i prestandaarbetet): när man navigerar tillbaka till en sida inom TTL:en
// visas senast hämtade data DIREKT – ingen spinner och inget nytt nätverksanrop – i stället
// för en full omhämtning varje gång. Realtids-pingar håller monterade sidor färska genom
// att tvinga en omhämtning via uppdatera().
//
// Medvetet enkel: nyckeln är en sträng per datamängd (t.ex. 'oversikt'), värdet är exakt
// den payload sidan sätter i sin state. Ingen cross-page-delning per endpoint – det vore
// mer felbenäget och vinsten (instant back-navigering + färre anrop) nås ändå per sida.
// Butiken ligger i modulminnet och töms vid full omladdning (t.ex. utloggning).
import { useCallback, useEffect, useRef, useState } from 'react';

const STANDARD_TTL = 30000; // 30 s – inom detta hämtas inte om vid navigering

const butik = new Map(); // nyckel -> { data, tid }
const pågående = new Map(); // nyckel -> Promise (avduplicerar samtidiga anrop för samma nyckel)

// Töm cachen (hela eller en nyckel). Anropas vid utloggning för att inte läcka data
// mellan konton om en framtida utloggning inte längre gör full omladdning.
export function rensaCache(nyckel) {
  if (nyckel) butik.delete(nyckel);
  else butik.clear();
}

// hämtare fångas via ref så att den alltid är aktuell utan att starta om effekten – sidan
// kan skicka en inline-funktion utan att behöva memoisera den.
export function useCachadData(nyckel, hämtare, { ttl = STANDARD_TTL } = {}) {
  const befintlig = butik.get(nyckel);
  const [data, setData] = useState(befintlig ? befintlig.data : null);
  const [fel, setFel] = useState('');
  const [laddar, setLaddar] = useState(!befintlig);
  const hämtareRef = useRef(hämtare);
  hämtareRef.current = hämtare;
  const avbrutenRef = useRef(false);

  const kör = useCallback(
    async (tvinga) => {
      const cachad = butik.get(nyckel);
      if (cachad) {
        // Visa cachad data direkt (ingen spinner vid back-navigering).
        setData(cachad.data);
        setLaddar(false);
      }
      const färsk = cachad && Date.now() - cachad.tid < ttl;
      if (färsk && !tvinga) return; // inom TTL och ingen påtvingad omhämtning → inget anrop

      // Avduplicera samtidiga anrop. En påtvingad omhämtning (realtids-ping) startar alltid
      // ett nytt anrop så att resultatet säkert speglar händelsen som utlöste den.
      let p = tvinga ? null : pågående.get(nyckel);
      if (!p) {
        p = Promise.resolve()
          .then(() => hämtareRef.current())
          .finally(() => {
            if (pågående.get(nyckel) === p) pågående.delete(nyckel);
          });
        pågående.set(nyckel, p);
      }
      if (!cachad) setLaddar(true);
      try {
        const resultat = await p;
        butik.set(nyckel, { data: resultat, tid: Date.now() });
        if (!avbrutenRef.current) {
          setData(resultat);
          setFel('');
        }
      } catch (f) {
        if (!avbrutenRef.current) setFel(f?.message || 'Kunde inte hämta data');
      } finally {
        if (!avbrutenRef.current) setLaddar(false);
      }
    },
    [nyckel, ttl]
  );

  useEffect(() => {
    avbrutenRef.current = false;
    kör(false);
    return () => {
      avbrutenRef.current = true;
    };
  }, [kör]);

  const uppdatera = useCallback(() => kör(true), [kör]);

  return { data, fel, laddar, uppdatera };
}
