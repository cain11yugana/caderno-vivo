import React, { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label="Instalar aplicativo Caderno Vivo"
        className="btn-3d-emerald inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">Instalar App</span>
        <span className="sm:hidden">Instalar</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="Instalar aplicativo no iPhone ou iPad"
          className="btn-3d-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
        >
          <Smartphone className="w-3.5 h-3.5 text-orange-600 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">Instalar no iOS</span>
          <span className="sm:hidden">iOS App</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4"
          >
            <div className="card-3d w-full max-w-sm rounded-2xl bg-[#fffdf8] p-5 space-y-4 max-h-[90dvh] overflow-y-auto">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-9 h-9 rounded-xl bg-orange-100 text-orange-700 flex items-center justify-center shrink-0">
                    <Smartphone className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h2
                      id="ios-install-title"
                      className="font-display text-base font-bold text-slate-900"
                    >
                      Instalar no iPhone / iPad
                    </h2>
                    <p className="text-[11px] text-slate-600">
                      Acesse seus cadernos direto da Tela de Início
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Fechar guia de instalação iOS"
                  className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <ol className="space-y-2.5 text-xs text-slate-700 leading-relaxed">
                <li className="flex items-start gap-2.5 p-2.5 rounded-xl bg-amber-50/70 border border-amber-200/80">
                  <span className="font-mono font-bold text-orange-700 shrink-0">1.</span>
                  <span>
                    Toque no botão <strong className="inline-flex items-center gap-1 text-slate-900"><Share className="w-3.5 h-3.5 inline text-sky-600" aria-hidden="true" /> Compartilhar</strong> na barra do Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2.5 p-2.5 rounded-xl bg-amber-50/70 border border-amber-200/80">
                  <span className="font-mono font-bold text-orange-700 shrink-0">2.</span>
                  <span>
                    Role para baixo e toque em <strong className="text-slate-900">Adicionar à Tela de Início</strong>.
                  </span>
                </li>
              </ol>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="btn-3d-primary w-full py-2.5 text-xs font-semibold rounded-xl"
              >
                Entendi
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
