'use client';

// Företagsprofil: skapa/redigera den information som visas för sökande (och på den publika
// profilen i appen). Fälten speglar appens RedigeraProfilScreen för företag: beskrivning,
// bransch, stad och hemsida. Profilbilden laddas upp som base64 via backend-proxyn
// (POST /users/profil-bild → Supabase Storage). Namn och e-post sätts vid registrering och
// visas här skrivskyddat. Fakturauppgifter ändras inte via profil-API:t.
import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Input from '@/components/ui/Input';
import Textfält from '@/components/ui/Textfält';
import Knapp from '@/components/ui/Knapp';
import Besked from '@/components/ui/Besked';
import StadInput from '@/components/app/StadInput';
import { useAuth } from '@/context/AuthContext';
import { api, felText } from '@/lib/api';
import { ärGiltigStad } from '@/utils/stad';

const MAX_BILD_BYTES = 3 * 1024 * 1024;

export default function Profil() {
  const { uppdateraAnvändare, användare } = useAuth();
  const queryClient = useQueryClient();
  const filInput = useRef(null);

  // Seed direkt från den redan hämtade profilen i AuthContext → ingen blockerande spinner
  // vid varje besök. En bakgrundshämtning uppdaterar sedan fält som kan saknas i den cachade
  // användaren (t.ex. direkt efter inloggning) utan att skriva över egna ändringar.
  const [form, setForm] = useState({
    beskrivning: användare?.beskrivning ?? '',
    bransch: användare?.bransch ?? '',
    stad: användare?.stad ?? '',
    hemsida: användare?.hemsida ?? '',
  });
  const [namn, setNamn] = useState(användare?.namn ?? '');
  const [email, setEmail] = useState(användare?.email ?? '');
  const [profilBild, setProfilBild] = useState(användare?.profilBild ?? null);

  const [sparar, setSparar] = useState(false);
  const [laddarBild, setLaddarBild] = useState(false);
  const [fel, setFel] = useState('');
  const [stadFel, setStadFel] = useState('');
  const [sparat, setSparat] = useState(false);
  const [harSeedat, setHarSeedat] = useState(false);
  const rörd = useRef(false); // true så fort användaren redigerat ett formulärfält

  // Profil via React Query (queryKey ['min-profil'], staleTime 10 min – ändras sällan).
  const { data: profil, isLoading, error } = useQuery({
    queryKey: ['min-profil'],
    queryFn: () => api.hämtaProfil(),
    staleTime: 10 * 60 * 1000,
  });
  const hämtFel = error ? felText(error) : '';
  const laddar = !användare && !profil;

  // Seeda EN gång när profilen kommit: namn/email/bild sätts alltid, men formuläret skrivs
  // bara över om användaren inte redan börjat redigera (bevarar pågående ändringar).
  useEffect(() => {
    if (!profil || harSeedat) return;
    setNamn(profil.namn ?? '');
    setEmail(profil.email ?? '');
    setProfilBild(profil.profilBild ?? null);
    if (!rörd.current) {
      setForm({
        beskrivning: profil.beskrivning ?? '',
        bransch: profil.bransch ?? '',
        stad: profil.stad ?? '',
        hemsida: profil.hemsida ?? '',
      });
    }
    setHarSeedat(true);
  }, [profil, harSeedat]);

  function sätt(nyckel, värde) {
    rörd.current = true;
    setForm((f) => ({ ...f, [nyckel]: värde }));
    setSparat(false);
  }

  async function spara(e) {
    e.preventDefault();
    setFel('');
    setStadFel('');
    // Validera staden bara om den faktiskt ändrats från det inladdade värdet – ett gammalt
    // konto med en fritextstad ska kunna spara övriga fält utan stadsfel. En ändrad (ifylld)
    // stad måste väljas ur SVENSKA_ORTER (fri text splittrar stadsmatchningen i backend).
    const ursprungligStad = (profil?.stad ?? användare?.stad ?? '').trim();
    const stadÄndrad = form.stad.trim() !== ursprungligStad;
    if (stadÄndrad && form.stad.trim() && !ärGiltigStad(form.stad)) {
      setStadFel('Välj en stad från listan');
      return;
    }
    setSparat(false);
    setSparar(true);
    try {
      // Utelämna stad när den är oförändrad – PUT /users/profil är partiell och lämnar då
      // det lagrade (ev. stale) värdet orört.
      const payload = {
        beskrivning: form.beskrivning,
        bransch: form.bransch,
        hemsida: form.hemsida,
      };
      if (stadÄndrad) payload.stad = form.stad;
      await api.uppdateraProfil(payload);
      queryClient.invalidateQueries({ queryKey: ['min-profil'] });
      setSparat(true);
    } catch (f) {
      setFel(felText(f));
    } finally {
      setSparar(false);
    }
  }

  async function väljBild(e) {
    const fil = e.target.files?.[0];
    if (!fil) return;
    if (fil.size > MAX_BILD_BYTES) {
      setFel('Bilden är för stor (max 3 MB)');
      return;
    }
    setFel('');
    setLaddarBild(true);
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const läsare = new FileReader();
        läsare.onload = () => resolve(läsare.result);
        läsare.onerror = () => reject(new Error('Kunde inte läsa filen'));
        läsare.readAsDataURL(fil);
      });
      const { url } = await api.laddaUppProfilBild(dataUrl);
      // Cache-bust: filnamnet är <id>.jpg med upsert, så URL:en är oförändrad – utan detta
      // visar webbläsaren den gamla bilden.
      const visningsUrl = url ? `${url}?t=${Date.now()}` : url;
      setProfilBild(visningsUrl);
      uppdateraAnvändare({ profilBild: visningsUrl });
      queryClient.invalidateQueries({ queryKey: ['min-profil'] });
    } catch (f) {
      setFel(felText(f));
    } finally {
      setLaddarBild(false);
      if (filInput.current) filInput.current.value = '';
    }
  }

  if (laddar) {
    return (
      <div className="flex justify-center py-20">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-kant border-t-primär" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="rubrik-l text-text">Företagsprofil</h1>
      <p className="mt-1 text-[15px] text-text-dämpad">Det här ser sökande när de tittar på era annonser.</p>

      {(fel || hämtFel) && <Besked typ="fel">{fel || hämtFel}</Besked>}
      {sparat && <Besked typ="framgång">Profilen är sparad.</Besked>}

      <form onSubmit={spara} className="mt-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[280px_1fr]">
          {/* Vänsterkolumn: profilkort med avatar, namn, e-post och bildbyte */}
          <div className="h-fit rounded-lg border border-kant bg-yta p-6 shadow-mjuk">
            {profilBild ? (
              <Image
                src={profilBild}
                alt="Profilbild"
                width={112}
                height={112}
                className="mx-auto h-28 w-28 rounded-full object-cover"
              />
            ) : (
              <span className="mx-auto flex h-28 w-28 items-center justify-center rounded-full bg-gradient-primär text-[40px] font-bold text-white">
                {(namn || '?').charAt(0).toUpperCase()}
              </span>
            )}

            <div className="mt-4 text-center">
              <p className="text-[18px] font-bold text-text">{namn}</p>
              {form.stad && (
                <p className="mt-0.5 text-[14px] text-text-dämpad">{form.stad}</p>
              )}
              {/* truncate: en lång e-post får inte bryta ut ur kortet på smala skärmar. */}
              <p className="mt-0.5 truncate text-[13px] text-text-svag">{email}</p>
            </div>

            <div className="mt-4 flex flex-col items-center">
              <input ref={filInput} type="file" accept="image/*" onChange={väljBild} className="hidden" />
              <Knapp
                variant="kontur"
                storlek="liten"
                laddar={laddarBild}
                onClick={() => filInput.current?.click()}
              >
                Byt bild
              </Knapp>
              <p className="mt-1 text-[12px] text-text-svag">JPG eller PNG, max 3 MB</p>
            </div>
          </div>

          {/* Mittkolumn: Om företaget */}
          <div className="flex min-w-0 flex-col gap-6">
            <div className="rounded-lg border border-kant bg-yta p-6 shadow-mjuk">
              <h2 className="överlinje mb-4">Om företaget</h2>
              <div className="flex flex-col gap-5">
                <Textfält
                  etikett="Om företaget"
                  value={form.beskrivning}
                  onChange={(e) => sätt('beskrivning', e.target.value)}
                  placeholder="Berätta om företaget – vad ni gör och hur det är att jobba hos er."
                />
                <Input
                  etikett="Bransch"
                  value={form.bransch}
                  onChange={(e) => sätt('bransch', e.target.value)}
                  placeholder="t.ex. Restaurang, Bygg, Städ"
                />
                <StadInput
                  värde={form.stad}
                  onVälj={(v) => { sätt('stad', v); setStadFel(''); }}
                  fel={stadFel}
                />
                {/* Ingen type="url": webbläsarens inbyggda url-validering kräver ett schema (https://)
                    och blockerar HELA formulärets submit för vanliga värden som "www.foretaget.se",
                    så profilen gick inte att spara. Hemsidan är fri text; backend är validerare. */}
                <Input
                  etikett="Hemsida"
                  inputMode="url"
                  value={form.hemsida}
                  onChange={(e) => sätt('hemsida', e.target.value)}
                  placeholder="t.ex. www.foretaget.se"
                />
              </div>
            </div>

            <Knapp type="submit" variant="primär" laddar={sparar}>
              Spara profil
            </Knapp>
          </div>
        </div>
      </form>
    </div>
  );
}
