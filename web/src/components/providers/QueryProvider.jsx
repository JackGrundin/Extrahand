'use client';

// React Query-provider för webben: ett cachinglager ovanpå API-anropen i lib/api.js.
// Cachad data visas direkt vid återbesök (ingen tom snurra) och refetchas i bakgrunden.
// Monteras ytterst i root-layouten så alla sidor och kontext ligger inom klienten.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';

export function QueryProvider({ children }) {
  // En instans per webbläsarsession (useState-initiering körs bara en gång), aldrig
  // en modulnivå-singleton – då skulle data kunna delas mellan serverrenderingar.
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 2 * 60 * 1000, // 2 min – realtid invaliderar via Supabase Broadcast
            gcTime: 5 * 60 * 1000, // behåll oanvänd cache i 5 min
            retry: 1,
            refetchOnWindowFocus: false, // realtid sköts av Supabase Broadcast-invalidering
          },
        },
      })
  );

  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
