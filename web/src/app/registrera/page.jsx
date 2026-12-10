'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import AuthSkal from '@/components/AuthSkal';
import Input from '@/components/ui/Input';
import DatumVäljare from '@/components/app/DatumVäljare';
import StadInput from '@/components/app/StadInput';
import Knapp from '@/components/ui/Knapp';
import Besked from '@/components/ui/Besked';
import { useAuth } from '@/context/AuthContext';
import { felText } from '@/lib/api';
import { ärGiltigStad } from '@/utils/stad';

// Speglar MIN_LÖSENORD_LÄNGD i backend/utils/losenord.js – sidan får inte släppa igenom
// ett lösenord som servern sedan avvisar.
const MIN_LÖSENORD = 8;
const ORGNR_FORMAT = /^\d{6}-\d{4}$/;

// Dagens datum i ISO (lokalt) – spärr för födelsedatum: ingen får vara född i framtiden.
function dagensIso() {
  const d = new Date();
  const år = d.getFullYear();
  const mån = String(d.getMonth() + 1).padStart(2, '0');
  const dag = String(d.getDate()).padStart(2, '0');
  return `${år}-${mån}-${dag}`;
}

export default function Registrera() {
  const router = useRouter();
  const { registrera } = useAuth();

  // ?next= bärs vidare genom verifieringen så en inbjuden person landar på schemat.
  const [nästa, setNästa] = useState('');
  useEffect(() => {
    setNästa(new URLSearchParams(window.location.search).get('next') || '');
  }, []);

  const [typ, setTyp] = useState('privatperson');
  const [form, setForm] = useState({
    namn: '',
    email: '',
    lösenord: '',
    lösenordUpprepa: '',
    telefonnummer: '',
    fodelsedatum: '',
    stad: '',
    organisationsnummer: '',
    fakturaadress: '',
    postnummer: '',
    ort: '',
    fakturamail: '',
    referensperson: '',
  });
  const [fältFel, setFältFel] = useState({});
  const [fel, setFel] = useState('');
  const [laddar, setLaddar] = useState(false);
  const [visaLösenord, setVisaLösenord] = useState(false);

  const ärFöretag = typ === 'företag';

  function sätt(nyckel, värde) {
    setForm((f) => ({ ...f, [nyckel]: värde }));
  }

  // Klientvalidering som matchar backendens krav (routes/auth.js). Backend är sista
  // försvaret – men inline-fel ger snabbare återkoppling.
  function validera() {
    const f = {};
    if (!form.namn.trim()) f.namn = ärFöretag ? 'Företagsnamn krävs' : 'För- och efternamn krävs';
    if (!form.email.trim()) f.email = 'E-post krävs';
    if (!form.lösenord) f.lösenord = 'Lösenord krävs';
    else if (form.lösenord.length < MIN_LÖSENORD)
      f.lösenord = `Lösenordet måste vara minst ${MIN_LÖSENORD} tecken`;
    // Bekräftelsefältet kontrolleras bara här på klienten – det skickas aldrig till
    // servern. Utan det hashas en felstavning ordagrant och går inte att verifiera.
    if (form.lösenord && form.lösenord !== form.lösenordUpprepa)
      f.lösenordUpprepa = 'Lösenorden matchar inte';
    // Telefonnummer krävs för båda kontotyper – speglar appens RegistreraScreen.
    if (!form.telefonnummer.trim()) f.telefonnummer = 'Telefonnummer krävs';

    if (!ärFöretag) {
      // Födelsedatum krävs för privatpersoner. DatumVäljare committar bara reella datum,
      // men värdet kan vara tomt eller (teoretiskt) i framtiden – spärra båda.
      if (!form.fodelsedatum) f.fodelsedatum = 'Födelsedatum krävs';
      else if (form.fodelsedatum > dagensIso()) f.fodelsedatum = 'Födelsedatum kan inte vara i framtiden';
      // Staden måste väljas ur SVENSKA_ORTER. StadInput tvingar inte val av sig själv, så
      // kontrollen ligger här (fri text splittrar stadsmatchningen i backend).
      if (!ärGiltigStad(form.stad)) f.stad = 'Välj en stad ur listan';
    }

    if (ärFöretag) {
      if (!form.organisationsnummer.trim())
        f.organisationsnummer = 'Organisationsnummer krävs';
      else if (!ORGNR_FORMAT.test(form.organisationsnummer.trim()))
        f.organisationsnummer = 'Format: XXXXXX-XXXX';
      if (!form.fakturaadress.trim()) f.fakturaadress = 'Fakturaadress krävs';
      if (!form.postnummer.trim()) f.postnummer = 'Postnummer krävs';
      if (!form.ort.trim()) f.ort = 'Ort krävs';
      if (!form.fakturamail.trim()) f.fakturamail = 'Fakturamail krävs';
      if (!form.referensperson.trim()) f.referensperson = 'Referensperson krävs';
    }
    return f;
  }

  async function skicka(e) {
    e.preventDefault();
    setFel('');
    const f = validera();
    setFältFel(f);
    if (Object.keys(f).length > 0) return;

    setLaddar(true);
    try {
      const data = {
        namn: form.namn.trim(),
        email: form.email.trim(),
        lösenord: form.lösenord,
        telefonnummer: form.telefonnummer.trim(),
        typ,
      };
      if (!ärFöretag) {
        data.fodelsedatum = form.fodelsedatum;
        data.stad = form.stad.trim();
      }
      if (ärFöretag) {
        data.organisationsnummer = form.organisationsnummer.trim();
        data.fakturaadress = form.fakturaadress.trim();
        data.postnummer = form.postnummer.trim();
        data.ort = form.ort.trim();
        data.fakturamail = form.fakturamail.trim();
        data.referensperson = form.referensperson.trim();
      }
      const svar = await registrera(data);
      const nextDel = nästa ? `&next=${encodeURIComponent(nästa)}` : '';
      if (svar?.väntarVerifiering) {
        router.push(`/verifiera?email=${encodeURIComponent(data.email)}${nextDel}`);
      } else {
        // Oväntat (backend svarar normalt alltid väntarVerifiering), men var robust.
        router.push(nästa || '/');
      }
    } catch (fe) {
      setFel(felText(fe));
    } finally {
      setLaddar(false);
    }
  }

  return (
    <AuthSkal
      titel="Skapa konto"
      underrubrik="Samma konto fungerar i både appen och på webben."
      bredd="max-w-lg"
    >
      {/* Typväljare */}
      <div className="mb-6 grid grid-cols-2 gap-2 rounded-sm bg-yta-dämpad p-1">
        <TypKnapp
          aktiv={typ === 'privatperson'}
          onClick={() => setTyp('privatperson')}
        >
          Privatperson
        </TypKnapp>
        <TypKnapp aktiv={typ === 'företag'} onClick={() => setTyp('företag')}>
          Företag
        </TypKnapp>
      </div>

      <Besked typ="fel">{fel}</Besked>

      <form onSubmit={skicka} className="flex flex-col gap-4">
        <div>
          <Input
            id="namn"
            etikett={ärFöretag ? 'Företagsnamn' : 'För- och efternamn'}
            placeholder={ärFöretag ? undefined : 'T.ex. Anna Andersson'}
            required
            value={form.namn}
            fel={fältFel.namn}
            onChange={(e) => sätt('namn', e.target.value)}
          />
          {!ärFöretag && (
            <p className="mt-1.5 text-[12px] text-text-svag">
              Skriv ditt fullständiga namn
            </p>
          )}
        </div>
        <Input
          id="email"
          etikett="E-post"
          type="email"
          autoComplete="email"
          required
          value={form.email}
          fel={fältFel.email}
          onChange={(e) => sätt('email', e.target.value)}
        />
        <Input
          id="losenord"
          etikett="Lösenord"
          type={visaLösenord ? 'text' : 'password'}
          autoComplete="new-password"
          required
          value={form.lösenord}
          fel={fältFel.lösenord}
          onChange={(e) => sätt('lösenord', e.target.value)}
          placeholder={`Minst ${MIN_LÖSENORD} tecken`}
        />
        <Input
          id="losenord-upprepa"
          etikett="Upprepa lösenord"
          type={visaLösenord ? 'text' : 'password'}
          autoComplete="new-password"
          required
          value={form.lösenordUpprepa}
          fel={fältFel.lösenordUpprepa}
          onChange={(e) => sätt('lösenordUpprepa', e.target.value)}
        />
        <button
          type="button"
          onClick={() => setVisaLösenord((v) => !v)}
          className="-mt-1 self-end text-[14px] font-semibold text-primär"
        >
          {visaLösenord ? 'Dölj lösenord' : 'Visa lösenord'}
        </button>
        <Input
          id="telefonnummer"
          etikett="Telefonnummer"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          required
          value={form.telefonnummer}
          fel={fältFel.telefonnummer}
          onChange={(e) => sätt('telefonnummer', e.target.value)}
        />

        {!ärFöretag && (
          <>
            <DatumVäljare
              etikett="Födelsedatum"
              värde={form.fodelsedatum}
              onÄndra={(v) => sätt('fodelsedatum', v)}
              fel={fältFel.fodelsedatum}
              max={dagensIso()}
            />
            <StadInput
              etikett="Vilken stad bor du i?"
              värde={form.stad}
              onVälj={(v) => sätt('stad', v)}
              fel={fältFel.stad}
            />
          </>
        )}

        {ärFöretag && (
          <>
            <div className="mt-2 border-t border-kant pt-4">
              <p className="överlinje mb-1">Faktureringsuppgifter</p>
            </div>
            <Input
              id="orgnr"
              etikett="Organisationsnummer"
              placeholder="XXXXXX-XXXX"
              required
              value={form.organisationsnummer}
              fel={fältFel.organisationsnummer}
              onChange={(e) => sätt('organisationsnummer', e.target.value)}
            />
            <Input
              id="fakturaadress"
              etikett="Fakturaadress"
              required
              value={form.fakturaadress}
              fel={fältFel.fakturaadress}
              onChange={(e) => sätt('fakturaadress', e.target.value)}
            />
            <div className="grid grid-cols-2 gap-3">
              <Input
                id="postnummer"
                etikett="Postnummer"
                required
                value={form.postnummer}
                fel={fältFel.postnummer}
                onChange={(e) => sätt('postnummer', e.target.value)}
              />
              <Input
                id="ort"
                etikett="Ort"
                required
                value={form.ort}
                fel={fältFel.ort}
                onChange={(e) => sätt('ort', e.target.value)}
              />
            </div>
            <Input
              id="fakturamail"
              etikett="Fakturamail"
              type="email"
              required
              value={form.fakturamail}
              fel={fältFel.fakturamail}
              onChange={(e) => sätt('fakturamail', e.target.value)}
            />
            <Input
              id="referensperson"
              etikett="Referensperson"
              required
              value={form.referensperson}
              fel={fältFel.referensperson}
              onChange={(e) => sätt('referensperson', e.target.value)}
            />
          </>
        )}

        <Knapp type="submit" full laddar={laddar} className="mt-2">
          Skapa konto
        </Knapp>
      </form>

      <p className="mt-6 text-center text-[14px] text-text-dämpad">
        Har du redan ett konto?{' '}
        <Link
          href={nästa ? `/logga-in?next=${encodeURIComponent(nästa)}` : '/logga-in'}
          className="font-semibold text-primär hover:underline"
        >
          Logga in
        </Link>
      </p>
    </AuthSkal>
  );
}

function TypKnapp({ aktiv, children, ...props }) {
  return (
    <button
      type="button"
      className={`rounded-[7px] py-2.5 text-[14px] font-bold transition-colors ${
        aktiv
          ? 'bg-yta text-primär shadow-mjuk'
          : 'text-text-dämpad hover:text-text'
      }`}
      {...props}
    >
      {children}
    </button>
  );
}
