'use client';

// Meddelande-inkorg: konversationer grupperade PER MOTPART (ett kort per person), precis
// som appen. Bygger på konversationer() (GET /ansokningar/konversationer): alla pass mellan
// företaget och en person slås ihop till en konversation, så två pass ger inte två chattar.
// Varje kort länkar till gruppens aktivAnsokanId; chattvyn slår upp motparten därifrån.
// Realtidsping hämtar om listan så nya meddelanden/ansökningar dyker upp utan omladdning.
import { useMemo } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Besked from '@/components/ui/Besked';
import { useRealtidsPing } from '@/context/RealtidsContext';
import { api, felText } from '@/lib/api';
import { useFördröjdCallback } from '@/lib/useFordrojdCallback';

function tidKort(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const idag = new Date();
  const sammaDag = d.toDateString() === idag.toDateString();
  return sammaDag
    ? d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' });
}

// Statusbricka härledd ur den grupperade postens flaggor (speglar appens statusEtikett).
// Webbdelen är företag-only, så etiketterna är företagets vy.
function gruppStatus(k) {
  if (k.harVäntandeFörfragan) return { etikett: 'Ny förfrågan', bg: '#eff6ff', text: '#2563eb' };
  if (k.harTidrapportAttHantera || k.harVäntandeTidrapport) return { etikett: 'Tidrapport', bg: '#fff7ed', text: '#c2410c' };
  if (k.harAktivtPass) return { etikett: 'Aktivt pass', bg: '#ecfdf5', text: '#059669' };
  if (k.harAvslutat) return { etikett: 'Avslutat', bg: '#f3f4f6', text: '#6b7280' };
  return { etikett: 'Aktiv', bg: '#f3f4f6', text: '#6b7280' };
}

export default function MeddelandeInkorg() {
  // Cachad lista (React Query, queryKey ['konversationer']): back-navigering till inkorgen
  // visar senaste konversationerna direkt. Ingen enabled-gate – (app)-layouten garanterar
  // inloggat företag innan sidan ritas.
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ['konversationer'],
    queryFn: () => api.konversationer().then((d) => (Array.isArray(d) ? d : [])),
    staleTime: 2 * 60 * 1000,
  });
  const konversationer = data ?? [];
  const fel = error ? felText(error) : '';

  // Bara inkorgs-relevanta signaler: ett nytt/ändrat meddelande (ordning + oläst) eller en ny
  // ansökan (skapar en ny konversation per motpart). Tidrapporter/betyg m.m. rör inte inkorgen.
  // Coalesca skurar till en invalidering.
  const invalideraFördröjt = useFördröjdCallback(() =>
    queryClient.invalidateQueries({ queryKey: ['konversationer'] })
  );
  useRealtidsPing((p) => {
    if (p?.typ === 'meddelande' || p?.typ === 'ansokan') invalideraFördröjt();
  });

  const lista = useMemo(() => {
    return (konversationer ?? [])
      .slice()
      .sort((a, b) => {
        const ta = a.senasteMeddelande?.created_at || '';
        const tb = b.senasteMeddelande?.created_at || '';
        return tb.localeCompare(ta);
      });
  }, [konversationer]);

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="rubrik-l text-text">Meddelanden</h1>
      <p className="mt-1 text-[15px] text-text-dämpad">Dina konversationer med sökande.</p>

      {fel && <Besked typ="fel">{fel}</Besked>}

      {isLoading ? (
        <div className="flex justify-center py-20">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-kant border-t-primär" />
        </div>
      ) : lista.length === 0 ? (
        <p className="mt-6 rounded-lg border border-dashed border-kant p-8 text-center text-[14px] text-text-dämpad">
          Inga konversationer än. Så fort någon söker ett pass kan ni chatta här.
        </p>
      ) : (
        <ul className="mt-6 space-y-2">
          {lista.map((k) => {
            const status = gruppStatus(k);
            const initial = (k.motpartNamn || '?').charAt(0).toUpperCase();
            const jobbTitel = (k.jobbTitlar ?? []).join(' · ');
            return (
              <li key={k.id}>
                <Link
                  href={`/meddelanden/${k.aktivAnsokanId}`}
                  prefetch={false}
                  className="flex items-center gap-3 rounded-lg border border-kant bg-yta p-4 shadow-mjuk transition-shadow hover:shadow-lyft"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-primär text-[15px] font-bold text-white">
                    {initial}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-[15px] font-bold text-text">{k.motpartNamn || 'Sökande'}</p>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {/* Orange prick: tidrapport som väntar eller är bestridd behöver företagets åtgärd. */}
                        {k.harTidrapportAttHantera && (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-varning" aria-label="Tidrapport att hantera" />
                        )}
                        <span className="text-[12px] text-text-svag">{tidKort(k.senasteMeddelande?.created_at)}</span>
                      </div>
                    </div>
                    {jobbTitel && <p className="truncate text-[13px] text-text-dämpad">{jobbTitel}</p>}
                    <p className="truncate text-[13px] text-text-svag">
                      {k.senasteMeddelande?.innehall || 'Ingen konversation än'}
                    </p>
                  </div>
                  <span
                    className="ml-1 hidden shrink-0 rounded-pill px-2.5 py-0.5 text-[12px] font-bold sm:inline"
                    style={{ backgroundColor: status.bg, color: status.text }}
                  >
                    {status.etikett}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
