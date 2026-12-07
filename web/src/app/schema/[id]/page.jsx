'use client';

// Privatpersons-schemavy på webben (invite-vägen): se ett schema och ansöka. Ligger UTANFÖR
// (app)-gruppen (som gatear till företag) och har en egen enkel auth-gate: utloggad skickas
// till inloggning med ?next tillbaka hit. Ansökan går mot schemats annons-jobb, precis som i
// appen – backend fryser kravlistan och är sista försvaret.
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/context/AuthContext';
import Knapp from '@/components/ui/Knapp';
import Besked from '@/components/ui/Besked';
import Textfält from '@/components/ui/Textfält';
import RollBrickor from '@/components/app/RollBrickor';
import AnmälFrånvaroModal from '@/components/app/AnmälFrånvaroModal';
import { api, felText } from '@/lib/api';
import { formatPeriod, formatDatumMedVeckodag, datumTillIso } from '@/utils/datumHelper';
import { schematypEtikett, formateraPris, frånvaroOrsakEtikett, KROCK_ANSOKAN_TEXT, UTBETALNING_SCHEMA } from '@/utils/konstanter';
import { normaliseraKrav, saknadeKrav } from '@/utils/behorighet';

export default function PrivatSchemaVy() {
  const { id } = useParams();
  const router = useRouter();
  const { laddar: authLaddar, inloggad, användare } = useAuth();
  const queryClient = useQueryClient();

  const [fel, setFel] = useState('');

  const [meddelande, setMeddelande] = useState('');
  const [ikryssade, setIkryssade] = useState(() => new Set());
  const [ansöker, setAnsöker] = useState(false);
  const [sökt, setSökt] = useState(false);
  const [krock, setKrock] = useState(false);
  // Frånvaroflöde: passet personen anmäler frånvaro för (modalen), skickastatus och id:t på
  // det pass vars ångra-åtgärd pågår.
  const [frånvaroPass, setFrånvaroPass] = useState(null);
  const [anmälSkickar, setAnmälSkickar] = useState(false);
  const [passÅtgärdId, setPassÅtgärdId] = useState(null);

  // Auth-gate: utloggad → inloggning med next tillbaka hit.
  useEffect(() => {
    if (!authLaddar && !inloggad) {
      router.replace(`/logga-in?next=${encodeURIComponent(`/schema/${id}`)}`);
    }
  }, [authLaddar, inloggad, id, router]);

  const schemaQ = useQuery({
    queryKey: ['schema', id],
    queryFn: () => api.hämtaSchema(id),
    enabled: inloggad && !!id,
    staleTime: 60 * 1000,
  });
  // Privatpersonens inbjudningar via DELAD nyckel (dedupas med /chatt) – en aktiv
  // schemainbjudan döljer "Ansök" och hänvisar i stället till Förfrågningar.
  const { data: inbjData } = useQuery({
    queryKey: ['mina-inbjudningar'],
    queryFn: () => api.hämtaMinaInbjudningar(),
    enabled: inloggad && användare?.typ !== 'företag',
    staleTime: 60 * 1000,
  });
  const schema = schemaQ.data ?? null;
  const laddar = schemaQ.isLoading;
  const inbjudningar = Array.isArray(inbjData) ? inbjData : [];
  const hämtFel = schemaQ.error ? felText(schemaQ.error) : '';

  const uppdatera = () => queryClient.invalidateQueries({ queryKey: ['schema', id] });

  const krav = useMemo(() => normaliseraKrav(schema?.behorighets_krav), [schema]);
  const allaIntygade = saknadeKrav(krav, [...ikryssade]).length === 0;
  const ärPrivatperson = användare?.typ === 'privatperson';

  // Inbjudna ska acceptera via Förfrågningar, inte ansöka här. En befintlig ansökan
  // (väntande/godkänd/avvisad) döljer också knappen – backend blockerar ändå en dubblett.
  // Inbjudan har prioritet över ansökningsstatus.
  const harInbjudan = useMemo(
    () => inbjudningar.some((i) => i.typ === 'schema' && String(i.schema_id) === String(id)),
    [inbjudningar, id]
  );
  const minAnsökan = schema?.minAnsökan;
  const harBefintligAnsökan = !!minAnsökan;
  const ansökanStatusText =
    minAnsökan?.status === 'godkänd' ? 'Du är godkänd för det här schemat'
      : minAnsökan?.status === 'väntande' ? 'Du har en väntande ansökan'
        : minAnsökan?.status === 'avvisad'
          ? (minAnsökan.avhoppad_at ? 'Du har hoppat av schemat' : 'Din ansökan nekades')
          : null;

  function växlaKrav(k) {
    setIkryssade((prev) => {
      const ny = new Set(prev);
      if (ny.has(k)) ny.delete(k);
      else ny.add(k);
      return ny;
    });
  }

  async function ansök() {
    if (!schema?.annons_jobb_id) {
      setFel('Schemat går inte att ansöka till just nu.');
      return;
    }
    setFel('');
    setAnsöker(true);
    try {
      const svar = await api.sökSchema(schema.annons_jobb_id, {
        meddelande: meddelande.trim() || null,
        intygade_krav: [...ikryssade],
      });
      setSökt(true);
      // Krockar något av schemats pass i tid med något personen redan sökt/fått? Varna (blockerar inte).
      if (svar?.krock) setKrock(true);
    } catch (f) {
      // 409 = redan sökt/tillsatt räknas också som "klar".
      if (f?.status === 409) setSökt(true);
      else setFel(felText(f));
    } finally {
      setAnsöker(false);
    }
  }

  // Delad körhjälpare för per-pass-åtgärder (speglar appens `kör`): sätt laddning på raden,
  // anropa, ladda om schemat och visa ev. fel.
  async function kör(passId, anrop) {
    setPassÅtgärdId(passId);
    setFel('');
    try {
      await anrop();
      uppdatera();
    } catch (f) {
      setFel(felText(f));
    } finally {
      setPassÅtgärdId(null);
    }
  }

  async function skickaFrånvaro({ orsak, kommentar }) {
    if (!frånvaroPass) return;
    setAnmälSkickar(true);
    setFel('');
    try {
      await api.anmälFrånvaro(schema.id, frånvaroPass.id, { orsak, kommentar });
      setFrånvaroPass(null);
      uppdatera();
    } catch (f) {
      setFel(felText(f));
    } finally {
      setAnmälSkickar(false);
    }
  }

  if (authLaddar || (inloggad && laddar)) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-bakgrund">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-kant border-t-primär" />
      </main>
    );
  }

  if (!inloggad) return null; // effekten skickar vidare
  if (!schema) {
    return (
      <main className="mx-auto max-w-2xl px-5 py-10">
        {(fel || hämtFel) && <Besked typ="fel">{fel || hämtFel}</Besked>}
      </main>
    );
  }

  const period = formatPeriod((schema.pass ?? []).map((p) => p.datum).filter(Boolean));
  // Är den inloggade den tilldelade personen? (schemat tilldelas som helhet.)
  const ärMitt = String(schema.anvandare_id ?? '') === String(användare?.id ?? '');
  const idag = datumTillIso(new Date());

  return (
    <main className="mx-auto max-w-2xl px-5 py-8">
      <h1 className="text-[28px] font-bold leading-tight text-text">{schema.titel}</h1>
      <div className="mt-2 flex flex-wrap items-center gap-3 text-[15px] text-text-dämpad">
        {schema.företagNamn && <span className="font-semibold text-primär">{schema.företagNamn}</span>}
        <span>{schematypEtikett(schema.typ)}</span>
        <span>·</span>
        <span>{Math.round(Number(schema.timlon))} kr/tim</span>
        {period && (
          <>
            <span>·</span>
            <span>{period}</span>
          </>
        )}
      </div>
      <div className="mt-3">
        <RollBrickor kategorier={schema.kategorier} />
      </div>

      {(fel || hämtFel) && <Besked typ="fel">{fel || hämtFel}</Besked>}

      {schema.beskrivning && (
        <p className="mt-5 whitespace-pre-wrap text-[15px] leading-relaxed text-text-dämpad">{schema.beskrivning}</p>
      )}

      {/* Adress – bara för den som överväger att söka (precis som appens SchemaDetaljScreen).
          Klickbar länk som öppnar adressen i Google Maps i en ny flik. */}
      {ärPrivatperson && schema.adress && (
        <section className="mt-6">
          <h2 className="mb-1 text-[17px] font-bold text-text">Adress</h2>
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(schema.adress)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[15px] text-primär hover:underline"
          >
            {schema.adress}
          </a>
        </section>
      )}

      {/* Löneavdrag visas INNAN ansökan – den sökande ska se avdragen först. */}
      {Array.isArray(schema.avdrag) && schema.avdrag.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-[17px] font-bold text-text">Löneavdrag</h2>
          <ul className="space-y-1">
            {schema.avdrag.map((a) => (
              <li key={a.id} className="flex justify-between rounded-sm border border-kant bg-yta px-4 py-2.5 text-[14px]">
                <span className="text-text">{a.namn}</span>
                <span className="font-semibold text-text">
                  {formateraPris(Number(a.belopp) || 0)} kr {a.typ === 'totalt' ? '(totalt)' : '(per pass)'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Tydlig utbetalningsinfo för den sökande – schema betalas ut runt den 25:e. */}
      {ärPrivatperson && (
        <p className="mt-6 text-[13px] text-text-svag">{UTBETALNING_SCHEMA}</p>
      )}

      {/* Pass */}
      <section className="mt-6">
        <h2 className="mb-2 text-[17px] font-bold text-text">Pass ({schema.antalPass})</h2>
        <ul className="space-y-1">
          {(schema.pass ?? []).map((p, i) => {
            const kanAnmälaFrånvaro =
              ärMitt && p.status === 'planerad' && !p.installt_at && !p.tidrapport_id && p.datum >= idag;
            const ärFrånvaro = p.status === 'frånvaro';
            const åtgärdLaddar = passÅtgärdId === p.id;
            return (
              <li key={p.id ?? i} className="rounded-sm border border-kant bg-yta px-4 py-2.5 text-[14px]">
                <div className="flex items-center justify-between">
                  <span className="text-text">
                    {formatDatumMedVeckodag(p.datum)}
                    {p.kategori ? ` · ${p.kategori}` : ''}
                    {p.rast_minuter > 0 ? ` · ${p.rast_minuter} min rast` : ''}
                  </span>
                  <span className="font-semibold text-text-dämpad">
                    {p.starttid}–{p.sluttid}
                    {p.status === 'installt' || p.installt_at ? ' (inställt)' : ''}
                  </span>
                </div>

                {kanAnmälaFrånvaro && (
                  <button
                    type="button"
                    onClick={() => setFrånvaroPass(p)}
                    className="mt-1.5 text-[13px] font-semibold text-text-dämpad underline hover:text-text"
                  >
                    Anmäl frånvaro
                  </button>
                )}

                {ärFrånvaro && ärMitt && (
                  <div className="mt-1.5 text-[13px]">
                    <p className="font-semibold text-varning-text">
                      Frånvaro: {frånvaroOrsakEtikett(p.franvaro_orsak)}
                      {p.franvaro_kommentar ? ` · ${p.franvaro_kommentar}` : ''}
                    </p>
                    {p.aterstallning_begard_at ? (
                      <p className="mt-0.5 text-text-svag">Väntar på företagets godkännande</p>
                    ) : (
                      <button
                        type="button"
                        onClick={() => kör(p.id, () => api.ångraFrånvaro(schema.id, p.id))}
                        disabled={åtgärdLaddar}
                        className="mt-0.5 font-semibold text-primär underline hover:brightness-110 disabled:opacity-60"
                      >
                        {åtgärdLaddar ? 'Vänta…' : 'Ångra frånvaro'}
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {/* Ansökan */}
      <section className="mt-8 rounded-lg border border-kant bg-yta-dämpad p-5">
        {harInbjudan ? (
          <Besked typ="info">
            Du har en inbjudan till detta schema – se{' '}
            <Link href="/chatt?flik=forfragningar" className="font-bold underline">Förfrågningar</Link>{' '}
            under Meddelanden.
          </Besked>
        ) : harBefintligAnsökan && ansökanStatusText ? (
          <Besked typ="info">{ansökanStatusText}</Besked>
        ) : sökt ? (
          <>
            <Besked typ="framgång">Du har ansökt till schemat. Företaget hör av sig.</Besked>
            {krock && <Besked typ="info">{KROCK_ANSOKAN_TEXT}</Besked>}
          </>
        ) : !ärPrivatperson ? (
          <p className="text-[14px] text-text-dämpad">Logga in som privatperson för att ansöka.</p>
        ) : (
          <>
            <h2 className="text-[17px] font-bold text-text">Ansök till schemat</h2>

            {krav.length > 0 && (
              <div className="mt-3">
                <p className="text-[14px] font-semibold text-text-dämpad">Intyga att du uppfyller kraven:</p>
                <div className="mt-2 space-y-2">
                  {krav.map((k) => (
                    <label key={k} className="flex cursor-pointer items-center gap-2.5 text-[15px] text-text">
                      <input
                        type="checkbox"
                        checked={ikryssade.has(k)}
                        onChange={() => växlaKrav(k)}
                        className="h-5 w-5 accent-[#1d4ed8]"
                      />
                      {k}
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-3">
              <Textfält
                etikett="Meddelande (valfritt)"
                value={meddelande}
                onChange={(e) => setMeddelande(e.target.value)}
                placeholder="Berätta kort varför du passar för uppdraget."
                rows={4}
              />
            </div>

            <Knapp
              variant="primär"
              full
              laddar={ansöker}
              disabled={krav.length > 0 && !allaIntygade}
              onClick={ansök}
              className="mt-2"
            >
              Skicka ansökan
            </Knapp>
            {krav.length > 0 && !allaIntygade && (
              <p className="mt-2 text-[13px] text-text-svag">Kryssa i alla krav för att kunna ansöka.</p>
            )}
          </>
        )}
      </section>

      <div className="mt-6">
        <button
          type="button"
          onClick={() => router.back()}
          className="text-[14px] font-semibold text-text-dämpad hover:text-text"
        >
          ← Gå tillbaka
        </button>
      </div>

      <AnmälFrånvaroModal
        öppen={!!frånvaroPass}
        onStäng={() => setFrånvaroPass(null)}
        onSkicka={skickaFrånvaro}
        skickar={anmälSkickar}
        passText={frånvaroPass ? `${formatDatumMedVeckodag(frånvaroPass.datum)} · ${frånvaroPass.starttid}–${frånvaroPass.sluttid}` : ''}
      />
    </main>
  );
}
