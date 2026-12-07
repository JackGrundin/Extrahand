'use client';

// Schemadetalj för företaget: grunddata, pass, roller, löneavdrag och schemats ansökningar
// (mot annons-jobbet) med samma godkännandeflöde som enstaka pass. Att godkänna en sökande
// materialiserar schemats framtida pass (backend). Chatt/avsluta-pass ligger utanför v1.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Besked from '@/components/ui/Besked';
import RollBrickor from '@/components/app/RollBrickor';
import AnsökningsKort from '@/components/app/AnsökningsKort';
import BjudInModal from '@/components/app/BjudInModal';
import HittaErsättareModal from '@/components/app/HittaErsättareModal';
import { api, felText } from '@/lib/api';
import { useRealtidsPing } from '@/context/RealtidsContext';
import { formatPeriod, veckodagsNamn, formatDagDatum } from '@/utils/datumHelper';
import { schematypEtikett, formateraPris, frånvaroOrsakEtikett, FRÅNVARO_FÄRG } from '@/utils/konstanter';

export default function SchemaDetalj() {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const [fel, setFel] = useState('');
  const [bjudInÖppen, setBjudInÖppen] = useState(false);
  // Frånvaroflöde: passet företaget söker ersättare till (modalen) och id:t på det pass vars
  // godkänn/neka-åtgärd pågår.
  const [ersättarePass, setErsättarePass] = useState(null);
  const [passÅtgärdId, setPassÅtgärdId] = useState(null);

  const { data: schema, isLoading: laddar, error } = useQuery({
    queryKey: ['foretag-schema', id],
    queryFn: () => api.hämtaSchema(id),
    enabled: !!id,
    staleTime: 30 * 1000,
  });
  const hämtFel = error ? felText(error) : '';

  const uppdatera = () => queryClient.invalidateQueries({ queryKey: ['foretag-schema', id] });

  // Nolla badgen vid mount; fel här ska inte störa vyn.
  useEffect(() => {
    api.markeraSchemaAnsökningarSedda(id).catch(() => {});
  }, [id]);

  // Realtid: en ny ansökan eller ändrad bemanning invaliderar schemat automatiskt.
  useRealtidsPing((p) => {
    if (p?.typ === 'ansokan' || p?.typ === 'pass-status') uppdatera();
  });

  async function sättStatus(ansökningId, status) {
    try {
      await api.uppdateraStatus(ansökningId, status);
      uppdatera();
    } catch (f) {
      setFel(felText(f));
    }
  }

  async function sättFavorit(ansökningId, favorit) {
    const flip = (v) => (prev) =>
      prev
        ? { ...prev, ansokningar: (prev.ansokningar ?? []).map((a) => (a.id === ansökningId ? { ...a, favorit: v } : a)) }
        : prev;
    queryClient.setQueryData(['foretag-schema', id], flip(favorit));
    try {
      await api.växlaFavoritAnsökan(ansökningId, favorit);
    } catch {
      queryClient.setQueryData(['foretag-schema', id], flip(!favorit));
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

  // Förifyll ersättarannonsen ur passets och schemats data (speglar appens öppnaErsättare).
  function öppnaErsättare(p) {
    setErsättarePass({
      schemaId: id,
      passId: p.id,
      titel: schema.titel,
      kategori: p.kategori,
      timlon: schema.timlon,
      datum: p.datum,
      starttid: p.starttid,
      sluttid: p.sluttid,
      adress: schema.adress,
      plats: schema.plats,
      obTillagg: p.ob_tillagg,
    });
  }

  if (laddar) {
    return (
      <div className="flex justify-center py-20">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-kant border-t-primär" />
      </div>
    );
  }

  if (!schema) {
    return (
      <div className="mx-auto max-w-2xl">
        <Link href="/annonser" className="text-[14px] font-semibold text-text-dämpad hover:text-text">← Mina annonser</Link>
        {(fel || hämtFel) && <Besked typ="fel">{fel || hämtFel}</Besked>}
      </div>
    );
  }

  const period = formatPeriod((schema.pass ?? []).map((p) => p.datum).filter(Boolean));
  const ansökningar = schema.ansokningar ?? [];
  // Schemat är tillsatt när en godkänd ansökan finns – visa då bara den godkända personen
  // och dölj övriga sökande.
  const finnsGodkänd = ansökningar.some((a) => a.status === 'godkänd');
  const synligaAnsökningar = finnsGodkänd ? ansökningar.filter((a) => a.status === 'godkänd') : ansökningar;

  return (
    <div className="mx-auto max-w-2xl">
      <Link href="/annonser" className="text-[14px] font-semibold text-text-dämpad hover:text-text">← Mina annonser</Link>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <h1 className="rubrik-l text-text">{schema.titel}</h1>
        {schema.privat && (
          <span className="rounded-pill border border-varning-kant bg-varning-mjuk px-2.5 py-1 text-[12px] font-bold text-varning-text">
            Privat
          </span>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3 text-[15px] text-text-dämpad">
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

      <div className="mt-6">
        <button
          type="button"
          onClick={() => setBjudInÖppen(true)}
          className="rounded-sm bg-gradient-primär px-5 py-2.5 text-[14px] font-bold text-white shadow-mjuk transition-shadow hover:shadow-lyft"
        >
          Bjud in
        </button>
      </div>

      <BjudInModal
        typ="schema"
        id={id}
        öppen={bjudInÖppen}
        onStäng={() => setBjudInÖppen(false)}
        onÄndrad={uppdatera}
      />

      <HittaErsättareModal
        öppen={!!ersättarePass}
        onStäng={() => setErsättarePass(null)}
        onKlar={() => { setErsättarePass(null); uppdatera(); }}
        data={ersättarePass}
      />

      {schema.beskrivning && (
        <p className="mt-5 whitespace-pre-wrap text-[15px] leading-relaxed text-text-dämpad">{schema.beskrivning}</p>
      )}

      {/* Löneavdrag */}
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

      {/* Pass */}
      <section className="mt-6">
        <h2 className="mb-2 text-[17px] font-bold text-text">Pass ({schema.antalPass})</h2>
        <ul className="space-y-1">
          {(schema.pass ?? []).map((p, i) => {
            const ärInställt = p.status === 'installt' || p.installt_at;
            const ärFrånvaro = p.status === 'frånvaro';
            const åtgärdLaddar = passÅtgärdId === p.id;
            return (
              <li key={p.id ?? i} className="rounded-sm border border-kant bg-yta px-4 py-2.5 text-[14px]">
                <div className="flex items-center justify-between">
                  <span className="text-text">
                    {veckodagsNamn(p.datum)} {formatDagDatum(p.datum)}
                    {p.kategori ? ` · ${p.kategori}` : ''}
                    {p.rast_minuter > 0 ? ` · ${p.rast_minuter} min rast` : ''}
                  </span>
                  <span className="font-semibold text-text-dämpad">
                    {p.starttid}–{p.sluttid}
                    {ärInställt && (
                      <span className="text-varning-text"> · Inställt{p.installt_orsak ? ` · ${p.installt_orsak}` : ''}</span>
                    )}
                  </span>
                </div>

                {ärFrånvaro && (
                  <div className="mt-1.5 text-[13px]">
                    <span
                      className="inline-block rounded-pill px-2.5 py-1 font-bold"
                      style={{ backgroundColor: FRÅNVARO_FÄRG.bg, color: FRÅNVARO_FÄRG.text }}
                    >
                      Frånvaro: {frånvaroOrsakEtikett(p.franvaro_orsak)}
                    </span>
                    {p.franvaro_kommentar && (
                      <p className="mt-1 text-text-dämpad">{p.franvaro_kommentar}</p>
                    )}

                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => öppnaErsättare(p)}
                        disabled={åtgärdLaddar}
                        className="rounded-sm bg-gradient-primär px-3.5 py-2 font-bold text-white shadow-mjuk transition-shadow hover:shadow-lyft disabled:opacity-60"
                      >
                        Hitta ersättare
                      </button>
                    </div>

                    {p.aterstallning_begard_at && (
                      <div className="mt-2">
                        <p className="text-text-dämpad">Personen vill ångra sin frånvaro.</p>
                        <div className="mt-1.5 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => kör(p.id, () => api.godkännÅterställning(id, p.id))}
                            disabled={åtgärdLaddar}
                            className="rounded-sm border border-kant bg-yta px-3.5 py-2 font-semibold text-primär hover:border-kant-stark disabled:opacity-60"
                          >
                            {åtgärdLaddar ? 'Vänta…' : 'Godkänn återställning'}
                          </button>
                          <button
                            type="button"
                            onClick={() => kör(p.id, () => api.nekaÅterställning(id, p.id))}
                            disabled={åtgärdLaddar}
                            className="rounded-sm border border-fel bg-white px-3.5 py-2 font-semibold text-fel hover:bg-fel-mjuk disabled:opacity-60"
                          >
                            Neka
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {/* Ansökningar */}
      <section className="mt-8">
        <h2 className="mb-3 text-[17px] font-bold text-text">Ansökningar ({synligaAnsökningar.length})</h2>
        {synligaAnsökningar.length === 0 ? (
          <p className="rounded-lg border border-dashed border-kant p-8 text-center text-[14px] text-text-dämpad">
            Inga ansökningar än.
          </p>
        ) : (
          <div className="space-y-3">
            {synligaAnsökningar.map((a) => (
              <AnsökningsKort key={a.id} ansökan={a} jobbStartat={false} onStatus={sättStatus} onFavorit={sättFavorit} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
