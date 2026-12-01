import Toppnav from '@/components/Toppnav';
import Sidfot from '@/components/Sidfot';
import Knapp from '@/components/ui/Knapp';
import TelefonMockup from '@/components/TelefonMockup';

// Sidspecifik metadata för startsidan – mer sökordsrik än root-metadatan i layout.jsx,
// som bara är fallback för övriga sidor. canonical pekar ut '/' som kanonisk URL.
export const metadata = {
  title: 'FastGig – Säsongsjobb, extrapass & enkel bemanning utan pappersstrul',
  description:
    'Hitta extrajobb och säsongsjobb eller bemanna ditt företag enkelt. Signera anställningsavtal en gång, få lön direkt eller den 25:e. Företag betalar först efter utfört jobb.',
  alternates: { canonical: '/' },
};

// Prissiffror speglar frontend/src/utils/konstanter.js (PRO_PRIS_KR 299, påslag 0.20/0.40).
const PRO_PRIS = 299;

// "Så funkar det" – stegen för den som söker jobb.
const PRIVAT_STEG = [
  {
    titel: 'Skapa konto & signera avtal en gång',
    text: 'När du skapar konto får du direkt ett digitalt anställningsavtal via vår samarbetspartner. Signera en gång så är du försäkrad på alla pass och scheman du tar via FastGig.',
  },
  {
    titel: 'Sök pass eller hela säsongsscheman',
    text: 'Välj själv vilka jobb du vill söka utan CV, eller ta emot pass direkt från arbetsgivare.',
  },
  {
    titel: 'Godkänn tidrapport & välj lönedag',
    text: 'Efter passet godkänner du din automatiska tidrapport och väljer om du vill ha lönen direkt eller den 25:e.',
  },
];

// "Så funkar det" – stegen för företaget.
const FÖRETAG_STEG = [
  {
    titel: 'Skapa konto gratis & lägg ut pass/scheman',
    text: 'Lägg upp obegränsat med enstaka pass och hela säsongsscheman helt kostnadsfritt.',
  },
  {
    titel: 'Välj personal eller skicka direkt (och få rabatt)',
    text: 'Välj fritt bland ansökningar, eller skicka pass/schema direkt till personal ni redan känner. Bjuder ni in er befintliga extrapersonal via inbjudningslänk får ni rabatt när de registrerar sig.',
  },
  {
    titel: 'Godkänd tidrapport & en enkel faktura',
    text: 'Ni betalar först efter att ni faktiskt hyrt någon och tidrapporten är godkänd. Vi sköter avtal, försäkringar och löneutbetalning och skickar en samlad faktura till er.',
  },
];

// FAQ-frågor, renderade som utfällbara <details> längst ner på sidan.
const FAQ = [
  {
    fraga: 'Hur fungerar anställningsavtal och försäkring för mig som jobbar?',
    svar: 'När du skapar konto får du direkt ett digitalt anställningsavtal via vår samarbetspartner. Du signerar det bara en enda gång – sedan är du försäkrad på alla jobb du tar via FastGig.',
  },
  {
    fraga: 'När får jag min lön utbetald?',
    svar: 'Du väljer själv! Efter avslutat pass godkänner du din automatiska tidrapport i appen och väljer om du vill ha lönen utbetald direkt eller den 25:e.',
  },
  {
    fraga: 'Hur fungerar tidrapporterna?',
    svar: 'Efter avslutat pass skapas din tidrapport och du kan enkelt godkänna den – eller bestrida den om tiderna behöver justeras – innan lönen betalas ut.',
  },
  {
    fraga: 'Vad kostar det för företag och hur sköts det administrativa?',
    svar: 'Det är helt kostnadsfritt att skapa konto och lägga ut hur många pass och scheman ni vill. Ni betalar först efter att ni faktiskt hyrt någon. Vi betalar ut lönen till personen som jobbat och fakturerar er i efterhand – ni slipper all löne- och avtalsadministration.',
  },
  {
    fraga: 'Kan företag skicka pass direkt till personal de redan känner?',
    svar: 'Ja! Ni kan antingen välja bland ansökningar på ert pass eller skicka ett pass eller schema direkt till valfri person. Dessutom kan ni generera en inbjudningslänk till er befintliga extrapersonal och få rabatt när de registrerar sig.',
  },
];

// Minimal, tunn check för prislistorna (ren linje, inte en "generisk ikon").
function Check() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className="mt-0.5 h-4 w-4 shrink-0 text-primär"
    >
      <path
        d="M4 10.5l3.5 3.5L16 5.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SektionsIntro({ överlinje, titel, text }) {
  return (
    <div className="mx-auto mb-16 max-w-2xl text-center">
      <p className="text-[13px] font-semibold uppercase tracking-wider text-primär">
        {överlinje}
      </p>
      <h2 className="rubrik-l mt-3 text-text">{titel}</h2>
      {text && (
        <p className="mx-auto mt-4 max-w-xl text-[17px] leading-relaxed text-text-dämpad">
          {text}
        </p>
      )}
    </div>
  );
}

// Funktionsblock utan ikon – en diskret numrerad etikett, rubrik och text, med en
// tunn topphårlinje (Linear-stil).
function Funktion({ nr, titel, text }) {
  return (
    <div className="border-t border-kant pt-5">
      <span className="text-[13px] font-semibold tabular-nums text-primär">
        {nr}
      </span>
      <h3 className="rubrik-m mt-2 text-text">{titel}</h3>
      <p className="mt-2 text-[15px] leading-relaxed text-text-dämpad">{text}</p>
    </div>
  );
}

// Utfällbar FAQ-fråga byggd på native <details>/<summary> – ingen klient-JS, sidan
// förblir en server-komponent. Plusset roteras till ett kryss när frågan är öppen.
function Fraga({ fraga, svar }) {
  return (
    <details className="group border-t border-kant py-5">
      <summary className="flex cursor-pointer items-center justify-between gap-4 text-[16px] font-semibold text-text [&::-webkit-details-marker]:hidden">
        {fraga}
        <span className="text-[22px] leading-none text-text-svag transition-transform group-open:rotate-45">
          +
        </span>
      </summary>
      <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-text-dämpad">
        {svar}
      </p>
    </details>
  );
}

function PunktRad({ children }) {
  return (
    <li className="flex items-start gap-2.5 text-[15px] text-text">
      <Check />
      <span>{children}</span>
    </li>
  );
}

export default function Marknadsforing() {
  // JSON-LD: ett Organization-block (företagsinfo för Google) + ett FAQPage-block som
  // byggs ur samma FAQ-array som renderas längst ner – så att den strukturerade datan och
  // den synliga texten aldrig kan glida isär. Låter Google visa frågorna som rich results.
  const organizationJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'FastGig',
    url: 'https://fastgig.se',
    logo: 'https://fastgig.se/logotyp.png',
    description:
      'Plattform för säsongsjobb, extrapass och enkel bemanning utan pappersstrul.',
    contactPoint: {
      '@type': 'ContactPoint',
      email: 'info@fastgig.se',
      contactType: 'customer support',
      availableLanguage: 'Swedish',
    },
  };

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQ.map((f) => ({
      '@type': 'Question',
      name: f.fraga,
      acceptedAnswer: { '@type': 'Answer', text: f.svar },
    })),
  };

  return (
    <>
      {/* Server-renderat JSON-LD – ingen klient-JS, sidan förblir server-komponent.
          Båda scheman levereras som ett JSON-array i samma ld+json-tagg. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify([organizationJsonLd, faqJsonLd]),
        }}
      />

      <Toppnav />

      <main>
        {/* ── Hero (vit, luftig) ─────────────────────────────────────── */}
        <section className="relative overflow-hidden bg-yta">
          {/* Mycket subtil ljus wash högst upp. */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[460px] bg-gradient-to-b from-[#f5f7ff] to-transparent"
          />
          <div className="relative mx-auto max-w-innehåll px-5 py-20 sm:py-24 lg:py-32">
            <div className="grid items-center gap-14 lg:grid-cols-2">
              <div className="text-center lg:text-left">
                <p className="anim-fade-up text-[13px] font-semibold uppercase tracking-wider text-primär">
                  Jobb och bemanning
                </p>
                <h1 className="anim-fade-up d-1 rubrik-hero mt-4 text-text">
                  Flexibla jobb och enkel bemanning – utan pappersstrul.
                </h1>
                <p className="anim-fade-up d-2 mx-auto mt-6 max-w-xl text-[18px] leading-relaxed text-text-dämpad lg:mx-0">
                  Signera ditt anställningsavtal en gång i appen och
                  jobba på alla pass – välj själv om du vill ha lönen direkt eller
                  den 25:e. Företag betalar först efter utfört jobb och slipper all
                  löneadministration.
                </p>
                <div className="anim-fade-up d-3 mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row lg:justify-start">
                  <Knapp variant="primär" href="/registrera">
                    Skapa konto
                  </Knapp>
                  <Knapp variant="kontur" href="/logga-in">
                    Logga in
                  </Knapp>
                </div>
                <p className="anim-fade-up d-4 mt-6 text-[14px] text-text-svag">
                  Anställningsavtal & försäkring ingår · Lön direkt eller den 25:e
                  · Ingen bindningstid
                </p>
              </div>

              <div className="anim-fade-up d-2 flex justify-center lg:justify-end">
                <div className="relative">
                  <div
                    aria-hidden="true"
                    className="absolute left-1/2 top-1/2 -z-0 h-[380px] w-[380px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-bakgrund"
                  />
                  <div className="relative">
                    <TelefonMockup />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ── Väntlista (lansering snart) ────────────────────────────── */}
        <section className="border-t border-kant bg-bakgrund">
          <div className="mx-auto max-w-innehåll px-5 py-24">
            <div className="mx-auto max-w-2xl rounded-2xl border border-kant bg-yta px-6 py-14 text-center shadow-mjuk">
              <p className="text-[13px] font-semibold uppercase tracking-wider text-primär">
                Lansering
              </p>
              <h2 className="rubrik-l mt-3 text-text">FastGig lanserar snart 🚀</h2>
              <p className="mx-auto mt-4 max-w-lg text-[17px] leading-relaxed text-text-dämpad">
                Vi bygger den enklaste plattformen för flexibla jobb, säsongsjobb och extrapass.
                Skriv upp dig på vår väntlista så är du först att få veta när vi öppnar.
              </p>
              <div className="mt-8 flex justify-center">
                <Knapp
                  variant="primär"
                  href="https://fastgig-vantlista.netlify.app"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Håll mig uppdaterad
                </Knapp>
              </div>
            </div>
          </div>
        </section>

        {/* ── Så funkar det ──────────────────────────────────────────── */}
        <section className="border-y border-kant bg-yta">
          <div className="mx-auto max-w-innehåll px-5 py-24">
            <SektionsIntro
              överlinje="Så funkar det"
              titel="Enkelt från konto till lön"
              text="Signera en gång, jobba på alla pass och scheman – eller bemanna ditt företag utan avtals- och lönekrångel."
            />

            {/* För dig som söker jobb */}
            <p className="text-[13px] font-semibold uppercase tracking-wider text-primär">
              För dig som söker jobb
            </p>
            <div className="mt-6 grid gap-x-8 gap-y-10 sm:grid-cols-3">
              {PRIVAT_STEG.map((s, i) => (
                <Funktion key={s.titel} nr={`0${i + 1}`} {...s} />
              ))}
            </div>

            {/* För företag */}
            <p className="mt-16 text-[13px] font-semibold uppercase tracking-wider text-primär">
              För företag
            </p>
            <div className="mt-6 grid gap-x-8 gap-y-10 sm:grid-cols-3">
              {FÖRETAG_STEG.map((s, i) => (
                <Funktion key={s.titel} nr={`0${i + 1}`} {...s} />
              ))}
            </div>

            <div className="mt-12 flex justify-center">
              <Knapp variant="primär" href="/registrera">
                Skapa konto
              </Knapp>
            </div>
          </div>
        </section>

        {/* ── Priser ─────────────────────────────────────────────────── */}
        <section className="bg-yta">
          <div className="mx-auto max-w-innehåll px-5 py-24">
            <SektionsIntro
              överlinje="Priser för företag"
              titel="Enkla priser, inga överraskningar"
              text="Privatpersoner betalar aldrig något. För företag är det gratis att börja – uppgradera bara om du bemannar ofta."
            />

            <div className="mx-auto grid max-w-3xl items-stretch gap-6 sm:grid-cols-2">
              {/* Gratis */}
              <div className="flex flex-col rounded-xl border border-kant bg-yta p-8 shadow-mjuk">
                <h3 className="rubrik-m text-text">Gratis</h3>
                <p className="mt-1 text-[14px] text-text-dämpad">
                  Bra för att testa
                </p>
                <div className="my-6">
                  <span className="text-[44px] font-bold tracking-tight text-text">
                    0 kr
                  </span>
                  <span className="text-[15px] text-text-dämpad"> /mån</span>
                </div>
                <ul className="flex flex-1 flex-col gap-3">
                  <PunktRad>2 pass i månaden</PunktRad>
                  <PunktRad>Lägg upp hur många annonser du vill</PunktRad>
                  <PunktRad>Chatt, tidrapporter och betyg ingår</PunktRad>
                </ul>
                <Knapp variant="kontur" href="/logga-in" full className="mt-8">
                  Logga in
                </Knapp>
              </div>

              {/* Pro */}
              <div className="flex flex-col rounded-xl border border-primär bg-yta p-8 shadow-lyft">
                <p className="text-[12px] font-semibold uppercase tracking-wider text-primär">
                  Populärast
                </p>
                <h3 className="rubrik-m mt-1 text-text">Pro</h3>
                <p className="mt-1 text-[14px] text-text-dämpad">
                  För dig som bemannar ofta
                </p>
                <div className="my-6">
                  <span className="text-[44px] font-bold tracking-tight text-text">
                    {PRO_PRIS} kr
                  </span>
                  <span className="text-[15px] text-text-dämpad"> /mån</span>
                </div>
                <ul className="flex flex-1 flex-col gap-3">
                  <PunktRad>Obegränsat med pass och annonser</PunktRad>
                  <PunktRad>Chatt, tidrapporter och betyg ingår</PunktRad>
                  <PunktRad>Säg upp när du vill</PunktRad>
                </ul>
                <Knapp variant="primär" href="/logga-in" full className="mt-8">
                  Logga in
                </Knapp>
              </div>
            </div>
          </div>
        </section>

        {/* ── Avslutande CTA ─────────────────────────────────────────── */}
        <section className="border-t border-kant bg-bakgrund">
          <div className="mx-auto max-w-innehåll px-5 py-24">
            <div className="mx-auto max-w-2xl rounded-2xl border border-kant bg-yta px-6 py-14 text-center shadow-mjuk">
              <h2 className="rubrik-l text-text">Redan med i FastGig?</h2>
              <p className="mx-auto mt-4 max-w-lg text-[17px] leading-relaxed text-text-dämpad">
                Logga in med ditt konto – samma inloggning funkar både i appen och
                här på webben.
              </p>
              <div className="mt-8 flex justify-center">
                <Knapp variant="primär" href="/logga-in">
                  Logga in
                </Knapp>
              </div>
            </div>
          </div>
        </section>

        {/* ── Vanliga frågor (FAQ) ───────────────────────────────────── */}
        <section className="border-t border-kant bg-yta">
          <div className="mx-auto max-w-innehåll px-5 py-24">
            <SektionsIntro överlinje="Frågor & svar" titel="Vanliga frågor" />
            <div className="mx-auto max-w-2xl border-b border-kant">
              {FAQ.map((f) => (
                <Fraga key={f.fraga} {...f} />
              ))}
            </div>
          </div>
        </section>
      </main>

      <Sidfot />
    </>
  );
}
