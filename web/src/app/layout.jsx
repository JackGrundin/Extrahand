import './globals.css';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { AuthProvider } from '@/context/AuthContext';
import { RealtidsProvider } from '@/context/RealtidsContext';
import BetaModal from '@/components/app/BetaModal';
import BetygsModal from '@/components/BetygsModal';
import CookieBanner from '@/components/CookieBanner';

export const metadata = {
  title: 'FastGig – Flexibla jobb, enkelt',
  description:
    'En enkel app för extrajobb och extrapersonal. Företag lägger upp pass, privatpersoner söker, ni chattar och sätter betyg. Inga bemanningsavtal, gratis att börja.',
  icons: {
    icon: '/favicon.png',
    apple: '/logotyp.png',
  },
  openGraph: {
    images: [{ url: '/logotyp.png' }],
  },
  // Verifierar ägarskap av fastgig.se i Google Search Console. Renderas som
  // <meta name="google-site-verification" ...> i <head>.
  verification: {
    google: '8FDw5SD8laMSUea6ozj6yFMUh8LJbcWvIQ0DkY6AoQM',
  },
};

// Explicit viewport så att sidan skalar rätt på telefon (Next sätter detta som default,
// men vi är tydliga). initialScale 1 = ingen inzoomning, device-width = mobil-först.
export const viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }) {
  return (
    <html lang="sv">
      <body>
        {/* React Query ytterst, så att både AuthProvider, RealtidsProvider och alla sidor
            kan nå queryClient (useQuery/useQueryClient). */}
        <QueryProvider>
          <AuthProvider>
            {/* Realtid (Supabase Broadcast) för hela den inloggade produkten. Providern guardar
                på inloggad användare, så den är ofarlig på publika/utloggade sidor. Monterad här
                (inte per route-grupp) så att både skalens badgar/toasts OCH sidornas egna
                useRealtidsPing-anrop ligger inom samma provider. */}
            <RealtidsProvider>
              {children}
              <BetaModal />
              {/* Global betygsprompt för både företag och privatpersoner. Self-guardar på
                  inloggad användare, så den är ofarlig på publika/utloggade sidor. */}
              <BetygsModal />
              {/* GDPR-samtyckesbanner. Laddar Google Analytics (gtag) först när besökaren
                  godkänner – avböjer man laddas inga analys-skript. Valet sparas i localStorage. */}
              <CookieBanner />
            </RealtidsProvider>
          </AuthProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
