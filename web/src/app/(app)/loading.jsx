import Laddare from '@/components/ui/Laddare';

// Fallback under route-övergången för alla företagssidor som saknar en egen loading.jsx
// (profil, kalender, avsluta, publicera, detaljsidor ...). Visar en spinner i stället för
// att den förra vyn ligger kvar eller blinkar blankt medan nästa segments kod/data laddas.
export default function Loading() {
  return <Laddare className="min-h-[400px]" />;
}
