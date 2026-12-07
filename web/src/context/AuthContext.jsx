'use client';

// Auth-context för webben – speglar frontend/src/context/AuthContext.js.
// Token lagras i localStorage. Vid sidladdning återställs sessionen via GET /users/profil;
// ett 401 från ett autentiserat anrop loggar ut centralt (via lyssnaPåAuthFel).
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useCallback,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  api,
  sparaToken,
  rensaToken,
  hämtaToken,
  lyssnaPåAuthFel,
} from '@/lib/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const [användare, setAnvändare] = useState(null);
  const [laddar, setLaddar] = useState(true);

  const loggaUt = useCallback(() => {
    rensaToken();
    setAnvändare(null);
    // Hård omladdning garanterar att ALL state (context, React Query-cache) rensas – säkrare
    // än router.push, och täcker även publika sidor utan egen route-guard. rensaToken() körs
    // först, så efter omladdningen finns ingen token → inget profil-anrop → ingen 401-loop.
    // (Den gamla in-memory-cachen är borttagen; omladdningen tömmer allt.)
    if (typeof window !== 'undefined') window.location.href = '/';
  }, []);

  // Återställ sessionen vid sidladdning. Ta INTE bort token vid tillfälligt fel –
  // bara ett riktigt 401 (via lyssnaren nedan) ska logga ut.
  useEffect(() => {
    async function kontrolleraToken() {
      try {
        if (hämtaToken()) {
          // Gå via React Query-cachen (delad nyckel ['min-profil']): fetchQuery dedupar
          // samtidiga anrop på samma nyckel – så Strict Modes dubbel-körning i dev ger EN
          // /users/profil-request – och fyller cachen så min-profil-sidan slipper hämta om.
          const profil = await queryClient.fetchQuery({
            queryKey: ['min-profil'],
            queryFn: () => api.hämtaProfil(),
            staleTime: 10 * 60 * 1000,
          });
          setAnvändare(profil);
        }
      } catch {
        // Lämna token orörd vid nät-/serverfel; 401 hanteras centralt.
      } finally {
        setLaddar(false);
      }
    }
    kontrolleraToken();
  }, [queryClient]);

  // Central utloggning när ett autentiserat anrop avvisas med 401.
  useEffect(() => lyssnaPåAuthFel(() => loggaUt()), [loggaUt]);

  async function loggaIn(email, lösenord) {
    const svar = await api.loggaIn({ email, lösenord });
    sparaToken(svar.token);
    setAnvändare(svar.användare);
    return svar;
  }

  // Registrering loggar inte in direkt – backend svarar { väntarVerifiering: true }
  // och användaren måste ange e-postkoden först. Returneras uppåt så sidan kan routa
  // vidare till verifieringssteget.
  async function registrera(data) {
    return api.registrera(data);
  }

  // Verifierar e-postkoden och loggar in (svaret innehåller token + användare).
  async function verifieraKod(email, kod) {
    const svar = await api.verifieraKod({ email, kod });
    sparaToken(svar.token);
    setAnvändare(svar.användare);
    return svar;
  }

  // Slår ihop fält i den inloggade användaren (t.ex. efter profiländring eller ny
  // profilbild) så att sidomeny/profil visar det nya direkt utan omladdning. Synkar även
  // ['min-profil']-cachen in-place så den inte blir inaktuell OCH inte triggar ett nätverksanrop.
  const uppdateraAnvändare = useCallback((delar) => {
    setAnvändare((nuvarande) => (nuvarande ? { ...nuvarande, ...delar } : nuvarande));
    queryClient.setQueryData(['min-profil'], (gammal) => (gammal ? { ...gammal, ...delar } : gammal));
  }, [queryClient]);

  const värde = useMemo(
    () => ({
      användare,
      laddar,
      inloggad: Boolean(användare),
      loggaIn,
      registrera,
      verifieraKod,
      loggaUt,
      uppdateraAnvändare,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [användare, laddar, loggaUt, uppdateraAnvändare]
  );

  return <AuthContext.Provider value={värde}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
