'use client';

// Dashboard-skal för företagsvyerna: fast sidomeny på desktop, hopfällbar drawer på mobil.
// Hämtar en lätt sammanställning (nya ansökningar) för sidomenyns badge. Sidorna hämtar
// sin egen data – den här hämtningen är bara till för badgen och blockerar aldrig vyn.
import { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import Image from 'next/image';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Sidomeny from '@/components/app/Sidomeny';
import { useAuth } from '@/context/AuthContext';
import { useRealtidsPing } from '@/context/RealtidsContext';
import { useFördröjdCallback } from '@/lib/useFordrojdCallback';
import { useToaster } from '@/components/ui/Toast';
import { api } from '@/lib/api';

// Backend saknar läs-status för chatt, så "oläst" härleds klient-sidigt (precis som i
// PrivatSkal): en konversation är oläst om dess senaste meddelande kom från motparten efter
// att inboxen senast öppnades. Tidpunkten lagras i localStorage och seedas till nu vid första
// besöket (ingen retroaktiv badge).
const SEDD_NYCKEL = 'fastgig.foretag.chatt.sedd';

function läsSedd() {
  if (typeof window === 'undefined') return Date.now();
  const rått = window.localStorage.getItem(SEDD_NYCKEL);
  if (rått == null) {
    const nu = Date.now();
    try { window.localStorage.setItem(SEDD_NYCKEL, String(nu)); } catch {}
    return nu;
  }
  return Number(rått) || 0;
}

function sättSedd(ts) {
  if (typeof window === 'undefined') return;
  try { window.localStorage.setItem(SEDD_NYCKEL, String(ts)); } catch {}
}

export default function AppSkal({ children }) {
  const { användare } = useAuth();
  const queryClient = useQueryClient();
  const [menyÖppen, setMenyÖppen] = useState(false);
  const [badges, setBadges] = useState({ annonser: 0, meddelanden: 0, inkorg: 0 });
  const sökväg = usePathname();
  const { visa, toaster } = useToaster();
  const minId = String(användare?.id ?? '');

  // Nya ansökningar på både jobb och scheman. Fel sväljs: en trasig badge får aldrig
  // sänka hela vyn. (Egen badge – ej bland de delade queryKeys sidorna äger.)
  const laddaBadges = useCallback(async () => {
    try {
      const [jobb, scheman] = await Promise.all([api.minaJobb(), api.minaScheman()]);
      const summa = (arr) =>
        (Array.isArray(arr) ? arr : []).reduce((s, x) => s + (Number(x?.nyaAnsökningar) || 0), 0);
      setBadges((prev) => ({ ...prev, annonser: summa(jobb) + summa(scheman) }));
    } catch {
      /* ignoreras med flit */
    }
  }, []);

  // Delade React Query-hämtningar (samma queryKeys som sidorna → dedupliceras och körs inte
  // om vid navigering). Badgarna härleds fetch-fritt nedan.
  const { data: grupper } = useQuery({
    queryKey: ['konversationer'],
    queryFn: () => api.konversationer().then((d) => (Array.isArray(d) ? d : [])),
    enabled: !!användare,
    staleTime: 60 * 1000,
  });
  const { data: inkorgData } = useQuery({
    queryKey: ['inkorg'],
    queryFn: () => api.hämtaInkorg(),
    enabled: !!användare,
    staleTime: 60 * 1000,
  });

  // Ladda annons-badgen en gång vid montering. Meddelande-/inkorg-badgarna härleds ur
  // query-datan i effekten längre ned.
  useEffect(() => {
    laddaBadges();
  }, [laddaBadges]);

  // Härled meddelande- och inkorg-badgarna fetch-fritt ur cachad data. Oläst-härledningen
  // speglar privatpersonens inbox (senaste meddelandet från motparten efter senast sedd).
  useEffect(() => {
    const sedd = läsSedd();
    const olästa = (Array.isArray(grupper) ? grupper : []).filter((k) => {
      const sm = k.senasteMeddelande;
      if (!sm?.created_at) return false;
      if (String(sm.avsandare_id) === minId) return false; // mitt eget sista meddelande
      return new Date(sm.created_at).getTime() > sedd;
    }).length;
    setBadges((prev) => ({
      ...prev,
      meddelanden: olästa,
      inkorg: Array.isArray(inkorgData?.poster) ? inkorgData.poster.length : 0,
    }));
  }, [grupper, inkorgData, minId]);

  // Riktade badge-uppdateringar vid sidbyte – bara där en badge faktiskt kan ha nollats:
  // • öppnar man inboxen är allt sett → stämpla sedd och nolla meddelande-badgen lokalt
  //   (ingen fetch, allt fram till nu räknas som läst).
  // • tittar man på ansökningar nollar detaljsidan dem server-sidigt (markera-ansokningar-
  //   sedda), så annons-badgen räknas om när man rör sig i /annonser-delen igen.
  useEffect(() => {
    if (sökväg?.startsWith('/meddelanden')) {
      sättSedd(Date.now());
      setBadges((prev) => ({ ...prev, meddelanden: 0 }));
    } else if (sökväg?.startsWith('/annonser')) {
      laddaBadges();
    }
  }, [sökväg, laddaBadges]);

  // Realtid: en ny ansökan uppdaterar annons-badgen, ett nytt meddelande invaliderar den
  // delade konversations-cachen och visar en toast. Allt coalescas så en skur av signaler
  // ger ett anrop var; toasten visas direkt så den inte fördröjs.
  const laddaBadgesFördröjt = useFördröjdCallback(laddaBadges);
  const invalideraKonversationer = useFördröjdCallback(() =>
    queryClient.invalidateQueries({ queryKey: ['konversationer'] }),
  );
  const invalideraInkorg = useFördröjdCallback(() =>
    queryClient.invalidateQueries({ queryKey: ['inkorg'] }),
  );
  useRealtidsPing((p) => {
    if (p?.typ === 'ansokan') laddaBadgesFördröjt();
    if (p?.typ === 'meddelande') {
      invalideraKonversationer();
      visa({ titel: 'Nytt meddelande', text: 'Du har fått ett nytt meddelande.', href: '/meddelanden' });
    }
    // Inkorgen reagerar på allt som kan skapa eller lösa en åtgärd (ansökan, tidrapport,
    // bestridande). Billigare att räkna om på relevanta signaler än att polla.
    if (['ansokan', 'tidrapport', 'pass-status'].includes(p?.typ)) invalideraInkorg();
  });

  // Stäng mobildrawern vid sidbyte.
  useEffect(() => {
    setMenyÖppen(false);
  }, [sökväg]);

  return (
    <div className="min-h-screen bg-bakgrund">
      {/* Fast sidomeny – desktop */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 border-r border-kant bg-yta md:block">
        <Sidomeny badges={badges} />
      </aside>

      {/* Mobil topprad */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-kant bg-yta/90 px-4 py-3 backdrop-blur md:hidden">
        <Image src="/logotyp.png" alt="FastGig" width={132} height={34} priority className="h-8 w-auto" />
        <button
          type="button"
          onClick={() => setMenyÖppen(true)}
          aria-label="Öppna meny"
          className="flex h-9 w-9 flex-col items-center justify-center gap-[5px] rounded-sm border border-kant"
        >
          <span className="h-[2px] w-4 bg-text" />
          <span className="h-[2px] w-4 bg-text" />
          <span className="h-[2px] w-4 bg-text" />
        </button>
      </header>

      {/* Mobil drawer */}
      {menyÖppen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            className="absolute inset-0 bg-black/30"
            onClick={() => setMenyÖppen(false)}
            aria-hidden="true"
          />
          <div className="absolute inset-y-0 left-0 w-72 bg-yta shadow-lyft">
            <Sidomeny badges={badges} onNavigera={() => setMenyÖppen(false)} />
          </div>
        </div>
      )}

      {/* Innehåll */}
      <main className="md:pl-64">
        <div className="mx-auto max-w-5xl px-5 py-8 sm:py-10">{children}</div>
      </main>

      {/* Realtids-toasts */}
      {toaster}
    </div>
  );
}
