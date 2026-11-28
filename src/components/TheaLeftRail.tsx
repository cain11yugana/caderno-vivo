import React from 'react';
import {
  BookOpen,
  BookOpenCheck,
  BookPlus,
  Calendar,
  Compass,
  FileText,
  Headphones,
  Home,
  Layers,
  ListChecks,
  LogOut,
  Mail,
  Music2,
  NotebookPen,
  ScanSearch,
  X,
  Zap,
} from 'lucide-react';
import type { StudyNotebook } from '../types/study';

export type TheaWorkspaceTab =
  | 'home'
  | 'materials'
  | 'smart'
  | 'summary'
  | 'flashcards'
  | 'quiz'
  | 'notes'
  | 'notebook_org'
  | 'image_repasso'
  | 'podcast'
  | 'music'
  | 'calendar';

interface TheaLeftRailProps {
  activeTab: TheaWorkspaceTab;
  activeNotebook: StudyNotebook | null;
  isCreatingKit: boolean;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
  onSelectTab: (tab: TheaWorkspaceTab) => void;
  onOpenCreator: () => void;
  quickFireDueCount?: number;
  quickFireDoneToday?: boolean;
  onOpenQuickFire?: () => void;
  syncUserEmail?: string | null;
  syncUserName?: string | null;
  isSigningIn?: boolean;
  onSignInGoogle?: () => void;
  onSignInGoogleRedirect?: () => void;
  onSignOutGoogle?: () => void;
}

const PRIMARY_ITEMS: Array<{
  id: TheaWorkspaceTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  activeIconClass: string;
  activeBgClass: string;
  requiresNotebook?: boolean;
}> = [
  {
    id: 'home',
    label: 'Início',
    icon: Home,
    activeIconClass: 'text-amber-300',
    activeBgClass: 'bg-amber-400/18 text-white border-amber-400/40',
  },
  {
    id: 'materials',
    label: 'Materiais',
    icon: FileText,
    activeIconClass: 'text-sky-300',
    activeBgClass: 'bg-sky-400/18 text-white border-sky-400/40',
    requiresNotebook: true,
  },
  {
    id: 'smart',
    label: 'Estudo Guiado',
    icon: Compass,
    activeIconClass: 'text-emerald-300',
    activeBgClass: 'bg-emerald-400/18 text-white border-emerald-400/40',
    requiresNotebook: true,
  },
  {
    id: 'summary',
    label: 'Guia de Estudo',
    icon: BookOpen,
    activeIconClass: 'text-orange-300',
    activeBgClass: 'bg-orange-400/18 text-white border-orange-400/40',
    requiresNotebook: true,
  },
  {
    id: 'flashcards',
    label: 'Flashcards',
    icon: Layers,
    activeIconClass: 'text-teal-300',
    activeBgClass: 'bg-teal-400/18 text-white border-teal-400/40',
    requiresNotebook: true,
  },
  {
    id: 'quiz',
    label: 'Teste',
    icon: ListChecks,
    activeIconClass: 'text-blue-300',
    activeBgClass: 'bg-blue-400/18 text-white border-blue-400/40',
    requiresNotebook: true,
  },
];

const EXTRA_TOOLS: Array<{
  id: TheaWorkspaceTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  activeIconClass: string;
  activeBgClass: string;
  requiresNotebook?: boolean;
}> = [
  {
    id: 'notes',
    label: 'Bloco de Notas',
    icon: NotebookPen,
    activeIconClass: 'text-amber-300',
    activeBgClass: 'bg-amber-400/18 text-white border-amber-400/40',
    requiresNotebook: true,
  },
  {
    id: 'notebook_org',
    label: 'Organização em Caderno',
    icon: BookOpenCheck,
    activeIconClass: 'text-teal-300',
    activeBgClass: 'bg-teal-400/18 text-white border-teal-400/40',
    requiresNotebook: true,
  },
  {
    id: 'image_repasso',
    label: 'Repasso por Imagem',
    icon: ScanSearch,
    activeIconClass: 'text-amber-300',
    activeBgClass: 'bg-amber-400/18 text-white border-amber-400/40',
    requiresNotebook: true,
  },
  {
    id: 'podcast',
    label: 'Podcast MP3',
    icon: Headphones,
    activeIconClass: 'text-orange-300',
    activeBgClass: 'bg-orange-400/18 text-white border-orange-400/40',
    requiresNotebook: true,
  },
  {
    id: 'music',
    label: 'Música Foco',
    icon: Music2,
    activeIconClass: 'text-rose-300',
    activeBgClass: 'bg-rose-400/18 text-white border-rose-400/40',
  },
  {
    id: 'calendar',
    label: 'Agenda',
    icon: Calendar,
    activeIconClass: 'text-emerald-300',
    activeBgClass: 'bg-emerald-400/18 text-white border-emerald-400/40',
    requiresNotebook: true,
  },
];

export function TheaLeftRail({
  activeTab,
  activeNotebook,
  isCreatingKit,
  isOpenMobile,
  onCloseMobile,
  onSelectTab,
  onOpenCreator,
  quickFireDueCount = 0,
  quickFireDoneToday = false,
  onOpenQuickFire,
  syncUserEmail,
  syncUserName,
  isSigningIn = false,
  onSignInGoogle,
  onSignInGoogleRedirect,
  onSignOutGoogle,
}: TheaLeftRailProps) {
  const renderNavItem = (item: {
    id: TheaWorkspaceTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    activeIconClass: string;
    activeBgClass: string;
    requiresNotebook?: boolean;
  }) => {
    const Icon = item.icon;
    const isActive = !isCreatingKit && activeTab === item.id;
    const isDisabled = Boolean(item.requiresNotebook && !activeNotebook);

    return (
      <button
        key={item.id}
        type="button"
        disabled={isDisabled}
        onClick={() => {
          onSelectTab(item.id);
          onCloseMobile();
        }}
        className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-[13px] font-medium rounded-xl border transition-all text-left whitespace-nowrap ${
          isActive
            ? `${item.activeBgClass} font-semibold shadow-xs`
            : isDisabled
            ? 'border-transparent text-slate-500 cursor-not-allowed opacity-60'
            : 'border-transparent text-slate-200 hover:bg-white/10 hover:text-white'
        }`}
      >
        <Icon
          className={`w-4 h-4 shrink-0 ${isActive ? item.activeIconClass : 'text-slate-400'}`}
          aria-hidden="true"
        />
        <span className="truncate">{item.label}</span>
      </button>
    );
  };

  const railBody = (
    <div className="flex flex-col h-full bg-[#162336] text-slate-100 border-r border-[#0f1927] shadow-[4px_0_24px_-12px_rgba(15,23,42,0.35)]">
      <div className="p-3.5 border-b border-white/10 space-y-2.5">
        <button
          type="button"
          onClick={() => {
            onOpenCreator();
            onCloseMobile();
          }}
          className="btn-3d-coral w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-semibold rounded-xl whitespace-nowrap"
        >
          <BookPlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          + Crie um kit de estudo
        </button>

        {activeNotebook && (
          <div className="rounded-xl px-3 py-2 bg-white/8 border border-white/12">
            <p className="text-[11px] font-semibold text-amber-300 truncate">
              {activeNotebook.subject}
            </p>
            <p className="text-xs font-bold text-white truncate mt-0.5">
              {activeNotebook.title}
            </p>
          </div>
        )}
      </div>

      <nav aria-label="Menu do estúdio" className="flex-1 overflow-y-auto p-2.5 space-y-5">
        <div className="space-y-1">{PRIMARY_ITEMS.map(renderNavItem)}</div>

        <div className="pt-3 border-t border-white/10 space-y-1">
          <p className="px-3.5 pb-1 text-[11px] font-semibold text-slate-400">
            Recursos de Estudo
          </p>
          {EXTRA_TOOLS.map(renderNavItem)}

          {onOpenQuickFire && (
            <button
              type="button"
              onClick={() => {
                onOpenQuickFire();
                onCloseMobile();
              }}
              className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-sm font-medium rounded-xl border border-transparent text-slate-200 hover:bg-white/10 hover:text-white transition-all text-left whitespace-nowrap"
            >
              <span className="flex items-center gap-3 min-w-0">
                <Zap
                  className={`w-4 h-4 shrink-0 ${
                    quickFireDoneToday
                      ? 'text-emerald-300'
                      : quickFireDueCount > 0
                      ? 'text-amber-300'
                      : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">Quick-Fire</span>
              </span>
              {quickFireDoneToday ? (
                <span className="text-[11px] font-semibold text-emerald-300 shrink-0">Feito</span>
              ) : quickFireDueCount > 0 ? (
                <span className="text-[11px] font-mono font-bold text-amber-300 tabular-nums shrink-0">
                  {quickFireDueCount}
                </span>
              ) : null}
            </button>
          )}
        </div>
      </nav>

      {/* Gmail / Google Cloud Sync Footer (Desktop Sidebar & Mobile Drawer) */}
      {(onSignInGoogle || syncUserEmail) && (
        <div className="p-3 border-t border-white/10 bg-[#111b2b]/80 space-y-2">
          {syncUserEmail ? (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-white/8 border border-white/12 px-3 py-2">
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-emerald-300 truncate">
                  {syncUserName || 'Conta Gmail conectada'}
                </p>
                <p className="text-[11px] text-slate-300 truncate">{syncUserEmail}</p>
              </div>
              {onSignOutGoogle && (
                <button
                  type="button"
                  onClick={() => {
                    onSignOutGoogle();
                    onCloseMobile();
                  }}
                  aria-label="Sair da conta Gmail"
                  className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 shrink-0"
                >
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-1.5">
              <button
                type="button"
                disabled={isSigningIn}
                onClick={() => {
                  onSignInGoogle?.();
                  onCloseMobile();
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-xl bg-white text-slate-900 hover:bg-stone-100 transition-colors disabled:opacity-60"
              >
                <Mail className="w-3.5 h-3.5 text-rose-600 shrink-0" aria-hidden="true" />
                {isSigningIn ? 'Conectando Gmail...' : 'Entrar com Gmail'}
              </button>
              {onSignInGoogleRedirect && (
                <button
                  type="button"
                  disabled={isSigningIn}
                  onClick={() => {
                    onSignInGoogleRedirect();
                    onCloseMobile();
                  }}
                  className="w-full text-center text-[11px] font-medium text-slate-300 hover:text-white underline-offset-2 hover:underline py-0.5 disabled:opacity-50"
                >
                  Celular bloqueou pop-up? Entrar direto
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-64 shrink-0 h-[calc(100vh-64px)] sticky top-[64px]">
        {railBody}
      </aside>

      {isOpenMobile && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/55"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] h-full z-50 flex flex-col bg-[#162336]">
            <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 text-white">
              <span className="font-display text-sm font-bold">Caderno Vivo</span>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Fechar menu"
                className="p-1.5 text-slate-300 hover:text-white rounded-lg"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 overflow-hidden">{railBody}</div>
          </aside>
        </div>
      )}
    </>
  );
}
