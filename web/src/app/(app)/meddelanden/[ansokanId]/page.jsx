'use client';

// Chatt-tråd mellan företaget och en sökande. SAMMANSLAGEN per motpart precis som appen:
// URL:en bär en ansökan-id, men vi slår upp motparten ur den (GET /ansokningar/:id/detaljer)
// och hämtar sedan hela konversationen (GET /ansokningar/konversation/:medAnvandareId) – alla
// pass mellan företaget och personen i en och samma tråd. Nya meddelanden postas mot
// aktivAnsokanId (senast aktiva ansökan), som appen gör. Realtid via Supabase Broadcast:
// useRealtidsPing triggar en refetch. Tidrapporterna visas i en egen sektion sist.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Besked from '@/components/ui/Besked';
import JobbförfråganKort from '@/components/chatt/JobbförfråganKort';
import TidrapportSektionFöretag from '@/components/app/TidrapportSektionFöretag';
import ErbjudPassModal from '@/components/app/ErbjudPassModal';
import { useAuth } from '@/context/AuthContext';
import { useRealtidsPing } from '@/context/RealtidsContext';
import { api, felText } from '@/lib/api';

export default function ChattTråd() {
  const { ansokanId } = useParams();
  const { användare } = useAuth();
  const queryClient = useQueryClient();

  const [meddelanden, setMeddelanden] = useState([]);
  const [pass, setPass] = useState([]);
  const [motpartId, setMotpartId] = useState(null); // sökandens user-id
  const [motpartNamn, setMotpartNamn] = useState('');
  const [aktivAnsokanId, setAktivAnsokanId] = useState(null);
  const [text, setText] = useState('');
  const [fel, setFel] = useState('');
  const [laddar, setLaddar] = useState(true);
  const [skickar, setSkickar] = useState(false);
  const [erbjudVisas, setErbjudVisas] = useState(false);

  const bottenRef = useRef(null);

  // Jobbförfrågningar via React Query, nycklat på motpartens user-id (per konversation) så de
  // delar cache och inte rå-hämtas per rendering. Fyrar när motpartId satts i hämta() nedan.
  const { data: förfråganData } = useQuery({
    queryKey: ['jobbforfragan-konversation', String(motpartId)],
    queryFn: () => api.hämtaJobbförfrågningar(motpartId),
    enabled: motpartId != null,
    staleTime: 60 * 1000,
  });
  const förfrågningar = Array.isArray(förfråganData) ? förfråganData : [];

  // Slår upp motparten ur ansökan och hämtar sedan den sammanslagna konversationen.
  const hämta = useCallback(async () => {
    try {
      const mp = motpartId ?? (await api.hämtaAnsökanDetaljer(ansokanId))?.sokande_id ?? null;
      if (mp == null) {
        setFel('Kunde inte hitta konversationen');
        return;
      }
      if (mp !== motpartId) setMotpartId(mp);

      const k = await api.hämtaKonversation(mp);
      setMeddelanden(Array.isArray(k?.meddelanden) ? k.meddelanden : []);
      setPass(Array.isArray(k?.pass) ? k.pass : []);
      setMotpartNamn(k?.motpartNamn ?? '');
      setAktivAnsokanId(k?.aktivAnsokanId ?? null);
      setFel('');
    } catch (f) {
      setFel(felText(f));
    } finally {
      setLaddar(false);
    }
  }, [ansokanId, motpartId]);

  useEffect(() => {
    hämta();
    // Avsiktligt bara vid montering/route-byte; hämta är stabil nog för vårt behov.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ansokanId]);

  useRealtidsPing(() => {
    hämta();
    if (motpartId != null) {
      queryClient.invalidateQueries({ queryKey: ['jobbforfragan-konversation', String(motpartId)] });
    }
  });

  // Autoskroll till botten när innehållet ändras.
  useEffect(() => {
    bottenRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [meddelanden, förfrågningar, pass]);

  async function skicka(e) {
    e.preventDefault();
    const innehall = text.trim();
    if (!innehall || aktivAnsokanId == null) return;
    setSkickar(true);
    setFel('');
    try {
      const nytt = await api.skicka(aktivAnsokanId, { innehall });
      // Optimistiskt append; dedupe på id ifall en realtidsrefetch hinner före.
      setMeddelanden((prev) => (prev.some((m) => m.id === nytt.id) ? prev : [...prev, nytt]));
      setText('');
    } catch (f) {
      setFel(felText(f));
    } finally {
      setSkickar(false);
    }
  }

  // Skickar en jobbförfrågan (passerbjudande) till motparten. Modalen stängs och
  // förfrågningarna hämtas om så att det nya kortet dyker upp i tidslinjen direkt.
  // Fel kastas vidare så att modalen kan visa det och behålla inmatningen.
  async function skickaFörfrågan(data) {
    if (motpartId == null) return;
    await api.skapaJobbförfrågan({ till_anvandare_id: motpartId, ...data });
    setErbjudVisas(false);
    queryClient.invalidateQueries({ queryKey: ['jobbforfragan-konversation', String(motpartId)] });
  }

  const minId = String(användare?.id);

  const rubrik = motpartNamn || 'Konversation';

  // Slår ihop textmeddelanden (created_at) och jobbförfrågningar (skapad_datum) kronologiskt.
  const tidslinje = useMemo(() => {
    const tid = (v) => {
      const t = new Date(v).getTime();
      return Number.isNaN(t) ? 0 : t;
    };
    const poster = [
      ...meddelanden.map((m) => ({ typ: 'meddelande', tid: tid(m.created_at), data: m, key: `m-${m.id}` })),
      ...förfrågningar.map((f) => ({ typ: 'förfrågan', tid: tid(f.skapad_datum), data: f, key: `f-${f.id}` })),
    ];
    poster.sort((a, b) => a.tid - b.tid);
    return poster;
  }, [meddelanden, förfrågningar]);

  // Tidrapporterna från konversationens pass (alla pass mellan parterna). Sektionen filtrerar
  // själv bort godkända utom den senaste.
  const rapporter = useMemo(
    () => pass.flatMap((p) => p.tidrapporter ?? (p.tidrapport ? [p.tidrapport] : [])),
    [pass],
  );

  return (
    <div className="mx-auto flex h-[calc(100vh-7rem)] max-w-2xl flex-col">
      <div className="shrink-0">
        <Link href="/meddelanden" className="block text-[14px] font-semibold text-text-dämpad hover:text-text">
          ← Meddelanden
        </Link>
        <div className="mt-2 flex items-center justify-between gap-3">
          {/* Namnet är klickbart och leder till den sökandes profil. */}
          {motpartId != null ? (
            <Link href={`/sokande/${motpartId}`} className="text-[20px] font-bold text-text hover:underline">
              {rubrik}
            </Link>
          ) : (
            <h1 className="text-[20px] font-bold text-text">{rubrik}</h1>
          )}
          {/* Företaget kan erbjuda ett pass direkt i chatten (jobbförfrågan). */}
          {motpartId != null && (
            <button
              type="button"
              onClick={() => setErbjudVisas(true)}
              className="shrink-0 rounded-sm bg-gradient-primär px-4 py-2 text-[14px] font-bold text-white shadow-mjuk transition-all hover:shadow-lyft"
            >
              Erbjud pass
            </button>
          )}
        </div>
      </div>

      {fel && (
        <div className="mt-3 shrink-0">
          <Besked typ="fel">{fel}</Besked>
        </div>
      )}

      {/* Meddelandelista */}
      <div className="mt-4 flex-1 space-y-2 overflow-y-auto rounded-lg border border-kant bg-bakgrund p-4">
        {laddar ? (
          <div className="flex justify-center py-10">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-kant border-t-primär" />
          </div>
        ) : tidslinje.length === 0 ? (
          <p className="py-10 text-center text-[14px] text-text-dämpad">
            Inga meddelanden än. Skriv något för att börja prata.
          </p>
        ) : (
          tidslinje.map((post) => {
            if (post.typ === 'förfrågan') {
              return (
                <JobbförfråganKort
                  key={post.key}
                  förfrågan={post.data}
                  ärPrivatperson={false}
                  onHanterad={() => queryClient.invalidateQueries({ queryKey: ['jobbforfragan-konversation', String(motpartId)] })}
                />
              );
            }
            const m = post.data;
            const ärJag = String(m.avsandare_id) === minId;
            return (
              <div key={post.key} className={`flex ${ärJag ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[78%] rounded-2xl px-3.5 py-2 text-[14px] shadow-mjuk ${
                    ärJag
                      ? 'rounded-br-md bg-gradient-primär text-white'
                      : 'rounded-bl-md bg-yta text-text'
                  }`}
                >
                  <p className="whitespace-pre-wrap">{m.innehall}</p>
                  <p className={`mt-1 text-[11px] ${ärJag ? 'text-white/70' : 'text-text-svag'}`}>
                    {m.created_at
                      ? new Date(m.created_at).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })
                      : ''}
                  </p>
                </div>
              </div>
            );
          })
        )}
        {/* Tidrapportskort sist i tidslinjen – renderar null utan rapporter. */}
        {!laddar && <TidrapportSektionFöretag rapporter={rapporter} onKlar={hämta} />}
        <div ref={bottenRef} />
      </div>

      {/* Inmatning */}
      <form onSubmit={skicka} className="mt-3 flex shrink-0 items-end gap-2">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // Enter skickar, Shift+Enter ny rad.
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              skicka(e);
            }
          }}
          rows={1}
          placeholder="Skriv ett meddelande…"
          className="max-h-32 min-h-[46px] flex-1 resize-none rounded-sm border border-kant bg-yta-dämpad px-3.5 py-3 text-[15px] text-text outline-none placeholder:text-text-svag focus:border-primär focus:bg-yta"
        />
        <button
          type="submit"
          disabled={skickar || !text.trim() || aktivAnsokanId == null}
          className="h-[46px] shrink-0 rounded-sm bg-gradient-primär px-5 text-[15px] font-bold text-white shadow-mjuk transition-all hover:shadow-lyft disabled:opacity-50"
        >
          Skicka
        </button>
      </form>

      {erbjudVisas && (
        <ErbjudPassModal onStäng={() => setErbjudVisas(false)} onSkicka={skickaFörfrågan} />
      )}
    </div>
  );
}
