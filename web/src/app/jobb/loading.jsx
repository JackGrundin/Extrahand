import Laddare from '@/components/ui/Laddare';

// Visas under segmentets RSC-/kodladdning vid navigering hit, så sidbytet ger direkt
// visuell respons i stället för en blank skärm.
export default function Loading() {
  return <Laddare className="min-h-[400px]" />;
}
