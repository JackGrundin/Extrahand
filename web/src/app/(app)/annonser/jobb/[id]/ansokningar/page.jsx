'use client';

// Ansökningar för ett enstaka jobb. Vid mount hämtas ansökningarna + jobbet och räknaren
// nollas (markeraAnsökningarSedda). Godkännande avvisar automatiskt övriga sökande (sköts
// av backend) – vi hämtar om listan efteråt så statusarna stämmer.
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Besked from '@/components/ui/Besked';
import AnsökningsKort from '@/components/app/AnsökningsKort';
import BjudInModal from '@/components/app/BjudInModal';
import { api, felText } from '@/lib/api';
import { useRealtidsPing } from '@/context/RealtidsContext';
import { harStartat } from '@/utils/datumHelper';

export default function JobbAnsökningar() {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const [fel, setFel] = useState('');
  const [bjudInÖppen, setBjudInÖppen] = useState(false);

  // Jobbet delar nyckel med /jobb/[id]; ansökningarna har egen nyckel per jobb.
  const jobbQ = useQuery({
    queryKey: ['jobb', String(id)],
    queryFn: () => api.hämtaJobb(id),
    enabled: !!id,
    staleTime: 2 * 60 * 1000,
  });
  const ansökQ = useQuery({
    queryKey: ['foretag-ansokningar', id],
    queryFn: () => api.ansökningarFörJobb(id),
    enabled: !!id,
    staleTime: 2 * 60 * 1000,
  });
  const jobb = jobbQ.data ?? null;
  const ansökningar = Array.isArray(ansökQ.data) ? ansökQ.data : [];
  const laddar = jobbQ.isLoading || ansökQ.isLoading;
  const hämtFel = jobbQ.error || ansökQ.error ? felText(jobbQ.error || ansökQ.error) : '';

  // Nolla badgen vid mount; fel här ska inte störa vyn.
  useEffect(() => {
    api.markeraAnsökningarSedda(id).catch(() => {});
  }, [id]);

  const uppdatera = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ['foretag-ansokningar', id] }),
    [queryClient, id],
  );

  // Realtid: en ny/ändrad ansökan invaliderar listan automatiskt.
  useRealtidsPing((p) => {
    if (p?.typ === 'ansokan') uppdatera();
  });

  async function sättStatus(ansökningId, status) {
    // Optimistisk flip så godkännandet/återtaget syns direkt i kortet; invalideringen
    // reconcilierar efteråt (backend auto-avvisar t.ex. övriga sökande vid godkännande) och
    // ['jobb', String(id)] eftersom tillsatt-status kan ändras.
    queryClient.setQueryData(['foretag-ansokningar', id], (gammal) =>
      (Array.isArray(gammal) ? gammal : []).map((a) => (a.id === ansökningId ? { ...a, status } : a)),
    );
    try {
      await api.uppdateraStatus(ansökningId, status);
    } catch (f) {
      setFel(felText(f));
    } finally {
      queryClient.invalidateQueries({ queryKey: ['foretag-ansokningar', id] });
      queryClient.invalidateQueries({ queryKey: ['jobb', String(id)] });
    }
  }

  async function sättFavorit(ansökningId, favorit) {
    // Optimistisk uppdatering – stjärnan ska kännas direkt; rulla tillbaka vid fel.
    const flip = (v) => (gammal) =>
      (Array.isArray(gammal) ? gammal : []).map((a) => (a.id === ansökningId ? { ...a, favorit: v } : a));
    queryClient.setQueryData(['foretag-ansokningar', id], flip(favorit));
    try {
      await api.växlaFavoritAnsökan(ansökningId, favorit);
    } catch {
      queryClient.setQueryData(['foretag-ansokningar', id], flip(!favorit));
    }
  }

  const jobbStartat = jobb ? harStartat(jobb.arbetstider) : false;
  // Passet är tillsatt när en godkänd ansökan finns – visa då bara den godkända personen
  // och dölj övriga sökande (som backend redan avvisat vid godkännandet).
  const finnsGodkänd = ansökningar.some((a) => a.status === 'godkänd');
  const synligaAnsökningar = finnsGodkänd ? ansökningar.filter((a) => a.status === 'godkänd') : ansökningar;

  return (
    <div className="mx-auto max-w-2xl">
      <Link href="/annonser" className="text-[14px] font-semibold text-text-dämpad hover:text-text">
        ← Mina annonser
      </Link>

      <h1 className="mt-3 rubrik-l text-text">{jobb?.Titel || 'Ansökningar'}</h1>
      {jobb && (
        <p className="mt-1 text-[15px] text-text-dämpad">
          {jobb.Plats} · {Math.round(Number(jobb.Lon))} kr/tim
        </p>
      )}

      {(fel || hämtFel) && <Besked typ="fel">{fel || hämtFel}</Besked>}

      {laddar ? (
        <div className="flex justify-center py-20">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-kant border-t-primär" />
        </div>
      ) : ansökningar.length === 0 ? (
        <p className="mt-6 rounded-lg border border-dashed border-kant p-8 text-center text-[14px] text-text-dämpad">
          Inga ansökningar än. De dyker upp här när någon söker.
        </p>
      ) : (
        <div className="mt-6 space-y-3">
          {synligaAnsökningar.map((a) => (
            <AnsökningsKort key={a.id} ansökan={a} jobbStartat={jobbStartat} onStatus={sättStatus} onFavorit={sättFavorit} />
          ))}
        </div>
      )}

      {/* Dölj inbjudan när passet redan är tillsatt – en godkänd ansökan betyder att det inte
          finns något att bjuda in till längre. */}
      {jobb && !ansökningar.some((a) => a.status === 'godkänd') && (
        <div className="mt-6">
          <button
            type="button"
            onClick={() => setBjudInÖppen(true)}
            className="rounded-sm bg-gradient-primär px-5 py-2.5 text-[14px] font-bold text-white shadow-mjuk transition-shadow hover:shadow-lyft"
          >
            Bjud in
          </button>
        </div>
      )}

      <BjudInModal
        typ="jobb"
        id={id}
        öppen={bjudInÖppen}
        onStäng={() => setBjudInÖppen(false)}
        onÄndrad={uppdatera}
      />
    </div>
  );
}
