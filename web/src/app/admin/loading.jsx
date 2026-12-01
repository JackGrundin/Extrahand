import Laddare from '@/components/ui/Laddare';

// Fallback under route-övergången för admin-sidorna (dashboard + flikar). Visar en spinner
// medan nästa segments kod/data laddas i stället för en blank yta.
export default function Loading() {
  return <Laddare className="min-h-[400px]" />;
}
