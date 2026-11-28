import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

interface OfflineIndicatorProps {
  cachedNotebookCount: number;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  cachedNotebookCount,
}) => {
  const { isOnline } = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="offline-indicator"
      className="card-3d rounded-xl px-3.5 py-2.5 bg-amber-50 border-amber-400 text-amber-950 flex flex-wrap items-center justify-between gap-2 text-xs"
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className="w-6 h-6 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0">
          <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
        </span>
        <span className="font-semibold">
          Modo Offline —{' '}
          {cachedNotebookCount > 0
            ? `${cachedNotebookCount} ${cachedNotebookCount === 1 ? 'caderno já carregado segue acessível' : 'cadernos já carregados seguem acessíveis'} sem internet.`
            : 'Navegando no cache local. Cadernos carregados ficam acessíveis offline.'}
        </span>
      </div>
      <span className="text-[11px] font-medium text-amber-800">
        Recursos de IA online retomam ao reconectar
      </span>
    </div>
  );
};
