'use client';

// Inkorgen (åtgärdslista) på webben – delad av både företag och privatperson. Innehållet
// är en HÄRLEDD lista från GET /api/inkorg; poster försvinner automatiskt när åtgärden är
// utförd. Rutten (/inkorg) väljer skal efter användartyp och renderar denna komponent.
// Varje rad länkar till rätt vy; målrutten skiljer sig per användartyp (se länkFör).
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Besked from '@/components/ui/Besked';
import { useAuth } from '@/context/AuthContext';
import { useRealtidsPing } from '@/context/RealtidsContext';
import { useFördröjdCallback } from '@/lib/useFordrojdCallback';
import { api, felText } from '@/lib/api';

// Händelsetyper som faktiskt kan ändra inkorgen (åtgärdslistan). Ett rent meddelande eller
// en jobbförfrågan rör inte inkorgen, så de ska inte trigga den tunga /inkorg-omhämtningen.
const INKORG_HÄNDELSER = [
  'ansokan',
  'tidrapport',
  'bestridande',
  'pass-status',
  'betyg',
  'avtal',
  'godkänd_ansökan',
];

// Inline-SVG-ikoner (Lucide-stil, currentColor) – projektet drar egna SVG:er i stället för
// ett ikonbibliotek. Färgen sätts via text-* på föräldern.
function Ikon({ typ }) {
  const gemensamt = {
    width: 20,
    height: 20,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
  };
  switch (typ) {
    case 'tidrapport':
      return (
        <svg {...gemensamt}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case 'ansokningar':
      return (
        <svg {...gemensamt}>
          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
          <circle cx="12" cy="7" r="4" />
        </svg>
      );
    case 'betyg':
      return (
        <svg {...gemensamt}>
          <path d="M12 2l3 6.5 7 .6-5.3 4.6 1.6 6.8L12 17l-6.9 3.5 1.6-6.8L1.4 9.1l7-.6z" />
        </svg>
      );
    case 'avtal':
      return (
        <svg {...gemensamt}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6M9 13h6M9 17h6" />
        </svg>
      );
    case 'bestridande':
      return (
        <svg {...gemensamt}>
          <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
          <path d="M12 9v4M12 17h.01" />
        </svg>
      );
    case 'godkänd_ansökan':
      return (
        <svg {...gemensamt}>
          <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
          <path d="M22 4 12 14.01l-3-3" />
        </svg>
      );
    case 'schema_inbjudan':
      return (
        <svg {...gemensamt}>
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M16 2v4M8 2v4M3 10h18" />
        </svg>
      );
    case 'jobb_inbjudan':
      return (
        <svg {...gemensamt}>
          <rect x="2" y="4" width="20" height="16" rx="2" />
          <path d="m22 7-10 5L2 7" />
        </svg>
      );
    case 'jobbforfragan':
      return (
        <svg {...gemensamt}>
          <rect x="2" y="7" width="20" height="14" rx="2" />
          <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
        </svg>
      );
    default:
      return (
        <svg {...gemensamt}>
          <path d="M4 4h16v16H4z" />
        </svg>
      );
  }
}

// Bygger målrutten för en post. Rutterna skiljer sig per användartyp: företag chattar på
// /meddelanden, privatpersoner på /chatt.
function länkFör(post, ärFöretag) {
  switch (post.typ) {
    case 'tidrapport':
    case 'bestridande':
    case 'betyg':
    case 'godkänd_ansökan':
      if (!post.ansokanId) return null;
      return ärFöretag ? `/meddelanden/${post.ansokanId}` : `/chatt/${post.ansokanId}`;
    case 'ansokningar':
      if (post.schemaId) return `/annonser/schema/${post.schemaId}`;
      return post.jobbId ? `/annonser/jobb/${post.jobbId}/ansokningar` : null;
    case 'schema_inbjudan':
      // Schemainbjudan löses in på Förfrågningar-fliken (Acceptera/Avböj), inte på schemats
      // ansökningsvy – inbjudningar går bara till privatpersoner, som chattar på /chatt.
      return '/chatt?flik=forfragningar';
    case 'jobb_inbjudan':
      return post.jobbId ? `/jobb/${post.jobbId}` : null;
    case 'jobbforfragan':
      // Jobbförfrågan hanteras av JobbförfråganKort på Förfrågningar-fliken i /chatt.
      return '/chatt?flik=forfragningar';
    case 'avtal':
      return '/min-profil';
    default:
      return null;
  }
}

// Schemats pass-tidrapporter ger en post var (ett pass-jobb per pass), alla med samma
// schematitel. Kollapsa dem till ETT kort per schema som öppnar schemats annons-chatt via
// annonsAnsokanId. Enstaka pass (schemaId saknas) passerar oförändrade.
function grupperaPoster(poster) {
  const resultat = [];
  const grupper = new Map(); // schemaId → index i resultat

  for (const post of poster) {
    const ärTidrapport = post.typ === 'tidrapport' || post.typ === 'bestridande';
    if (ärTidrapport && post.schemaId != null) {
      const index = grupper.get(post.schemaId);
      if (index != null) {
        resultat[index]._antal += 1;
        continue;
      }
      grupper.set(post.schemaId, resultat.length);
      resultat.push({ ...post, ansokanId: post.annonsAnsokanId ?? null, _antal: 1 });
      continue;
    }
    resultat.push(post);
  }

  return resultat.map((p) =>
    p._antal
      ? { ...p, undertext: `${p._antal} tidrapport${p._antal === 1 ? '' : 'er'} väntar godkännande` }
      : p,
  );
}

export default function InkorgsSida() {
  const { användare } = useAuth();
  const queryClient = useQueryClient();
  const router = useRouter();
  const ärFöretag = användare?.typ === 'företag';

  // React Query cachar inkorgen (queryKey ['inkorg']); hämtaInkorg svarar { poster: [...] }.
  const { data, isLoading, error } = useQuery({
    queryKey: ['inkorg'],
    queryFn: () => api.hämtaInkorg(),
    enabled: !!användare,
    staleTime: 2 * 60 * 1000,
  });
  const poster = Array.isArray(data?.poster) ? data.poster : [];
  const fel = error ? felText(error) : '';

  // Realtid: invalidera listan när en inkorgs-relevant händelse kommer in – typ-guardat så
  // orelaterade pingar inte triggar den tunga /inkorg, och coalescat så en skur ger EN refetch.
  const invalideraInkorg = useFördröjdCallback(() =>
    queryClient.invalidateQueries({ queryKey: ['inkorg'] }),
  );
  useRealtidsPing((p) => {
    if (INKORG_HÄNDELSER.includes(p?.typ)) invalideraInkorg();
  });

  function öppna(post) {
    // Betyg öppnar den globala prompten direkt (slår igenom en tidigare "Hoppa över") i
    // stället för att navigera till chatten – navigering triggar inte om betygsmodalen.
    if (post.typ === 'betyg' && post.ansokanId != null) {
      window.dispatchEvent(new CustomEvent('fastgig:betyg', { detail: { ansokanId: post.ansokanId } }));
      return;
    }
    // "Du är godkänd" är rent informativt och försvinner inte av en åtgärd – markera det läst
    // vid klick (optimistiskt ur listan + backend-stämpel) så det inte dyker upp igen.
    if (post.typ === 'godkänd_ansökan' && post.ansokanId != null) {
      // Optimistiskt ur cachen – bevara objektformen { poster }.
      queryClient.setQueryData(['inkorg'], (gammal) =>
        gammal
          ? {
              ...gammal,
              poster: (gammal.poster ?? []).filter(
                (p) => !(p.typ === 'godkänd_ansökan' && p.ansokanId === post.ansokanId),
              ),
            }
          : gammal,
      );
      api.markeraGodkändSedd(post.ansokanId).catch(() => {});
    }
    const väg = länkFör(post, ärFöretag);
    if (väg) router.push(väg);
  }

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="rubrik-l text-text">Inkorg</h1>

      {fel && <div className="mt-4"><Besked typ="fel">{fel}</Besked></div>}

      {isLoading ? (
        <div className="mt-10 flex justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-kant border-t-primär" />
        </div>
      ) : poster.length === 0 ? (
        <div className="mt-10 rounded-lg border border-kant bg-yta p-8 text-center shadow-mjuk">
          <p className="text-[15px] font-semibold text-text">Inget att göra just nu 🎉</p>
        </div>
      ) : (
        <div className="mt-6 flex flex-col gap-3">
          {grupperaPoster(poster).map((post, i) => (
            <button
              key={`${post.typ}-${post.ansokanId ?? post.jobbId ?? post.schemaId ?? i}`}
              type="button"
              onClick={() => öppna(post)}
              className="flex w-full items-center gap-3 rounded-lg border border-kant bg-yta p-4 text-left shadow-mjuk transition-colors hover:bg-yta-dämpad"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primär-mjuk text-primär">
                <Ikon typ={post.typ} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-bold text-text">{post.titel}</span>
                <span className="block truncate text-[13px] text-text-svag">{post.undertext}</span>
              </span>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-text-svag" aria-hidden="true">
                <path d="M9 18l6-6-6-6" />
              </svg>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
