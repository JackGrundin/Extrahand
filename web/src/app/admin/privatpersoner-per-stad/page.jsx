'use client';

// Admin: antal aktiva privatpersoner per stad (fallande). Grupperingen görs i databasen
// (RPC antal_privatpersoner_per_stad). "Ej angiven" täcker befintliga konton utan stad.
// Sökbar på stadsnamn.
import { useCallback, useEffect, useMemo, useState } from 'react';
import Besked from '@/components/ui/Besked';
import Input from '@/components/ui/Input';
import { api, felText } from '@/lib/api';

function antal(n) {
  return (Math.round(Number(n) || 0)).toLocaleString('sv-SE');
}

export default function AdminPrivatpersonerPerStad() {
  const [data, setData] = useState(null);
  const [fel, setFel] = useState('');
  const [sök, setSök] = useState('');

  const hämta = useCallback(async () => {
    setFel('');
    try {
      const svar = await api.adminPrivatpersonerPerStad();
      setData(svar && Array.isArray(svar.städer) ? svar : { totalt: 0, städer: [] });
    } catch (f) {
      setData({ totalt: 0, städer: [] });
      setFel(felText(f));
    }
  }, []);

  useEffect(() => {
    hämta();
  }, [hämta]);

  const filtrerade = useMemo(() => {
    if (!data) return [];
    const q = sök.trim().toLowerCase();
    if (!q) return data.städer;
    return data.städer.filter((s) => s.stad?.toLowerCase().includes(q));
  }, [data, sök]);

  return (
    <div>
      <h1 className="rubrik-l text-text">Privatpersoner per stad</h1>

      <div className="mt-5 max-w-sm">
        <Input
          id="sok"
          placeholder="Sök på stad…"
          value={sök}
          onChange={(e) => setSök(e.target.value)}
        />
      </div>

      {fel && <div className="mt-6"><Besked typ="fel">{fel}</Besked></div>}

      {!data ? (
        <div className="flex justify-center py-20">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-kant border-t-primär" />
        </div>
      ) : (
        <>
          <div className="mt-6 rounded-lg border border-kant bg-yta p-5 shadow-mjuk">
            <p className="text-[28px] font-bold text-text">{antal(data.totalt)}</p>
            <p className="text-[12px] font-semibold uppercase text-text-svag">Privatpersoner totalt</p>
          </div>

          {filtrerade.length === 0 ? (
            <p className="mt-6 rounded-lg border border-dashed border-kant p-8 text-center text-[14px] text-text-dämpad">
              Inga privatpersoner att visa.
            </p>
          ) : (
            <ul className="mt-6 space-y-2">
              {filtrerade.map((s) => (
                <li
                  key={s.stad}
                  className="flex items-center justify-between rounded-lg border border-kant bg-yta px-5 py-4 shadow-mjuk"
                >
                  <span className="min-w-0 truncate text-[15px] font-semibold text-text">{s.stad}</span>
                  <span className="ml-3 text-[16px] font-bold text-primär">{antal(s.antal)}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
