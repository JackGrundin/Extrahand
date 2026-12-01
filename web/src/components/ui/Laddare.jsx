// Centrerad laddningssnurra – samma uttryck som spinnern i (app)-layouten och på
// dashboarden. Används av route-segmentens loading.jsx samt inline medan data hämtas,
// så att övergångar och datahämtning ser identiska ut (ingen blink mellan de två).
export default function Laddare({ className = 'py-20' }) {
  return (
    <div className={`flex items-center justify-center ${className}`}>
      <div className="h-7 w-7 animate-spin rounded-full border-2 border-kant border-t-primär" />
    </div>
  );
}
