import { useVisitCount } from "../lib/visits";

export function VisitCounter() {
  const count = useVisitCount();

  return (
    <div className="w-full h-full flex flex-col items-center justify-center gap-2 p-2">
      <div className="text-xs uppercase tracking-widest text-gray-600">Visitors</div>
      <div className="font-mono text-3xl tracking-widest bg-black text-[#39ff14] px-3 py-2 win98-inset">
        {count ?? "0000000"}
      </div>
      <div className="text-[10px] text-gray-500">since the desktop opened</div>
    </div>
  );
}
