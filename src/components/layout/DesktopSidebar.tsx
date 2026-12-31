import { FolderKanban, Home, Inbox, Plus, Settings } from 'lucide-react';
import type { Route } from '../../navigation/routes';
import { SyncStatusButton, type SyncStatusKind } from '../ui/SyncStatusButton';

interface DesktopSidebarProps {
  routeName: Route['name'];
  unprocessedInboxCount: number;
  isSignedIn: boolean;
  syncStatus: SyncStatusKind;
  isInstallable: boolean;
  isInstalled: boolean;
  onSetRootRoute: (route: Route) => void;
  onNavigate: (route: Route) => void;
  onInstall: () => void;
}

export function DesktopSidebar({
  routeName,
  unprocessedInboxCount,
  isSignedIn,
  syncStatus,
  isInstallable,
  isInstalled,
  onSetRootRoute,
  onNavigate,
  onInstall,
}: DesktopSidebarProps) {
  return (
    <aside
      aria-label="Primary navigation"
      className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between lg:border-r lg:border-white/[0.06] lg:bg-[#111114]/92 lg:p-6 lg:backdrop-blur-sm"
    >
      <div className="space-y-8">
        <button
          type="button"
          onClick={() => onSetRootRoute({ name: 'home' })}
          className="flex items-center gap-3 text-left"
        >
          <span className="flex items-center gap-1" aria-hidden="true">
            <span className="h-3.5 w-3.5 rounded-full bg-[#42C5EB] shadow-[0_0_10px_rgba(66,197,235,0.45)]" />
            <span className="h-4.5 w-4.5 rounded-full bg-[#FF4B1F] shadow-[0_0_12px_rgba(255,75,31,0.5)]" />
            <span className="h-3.5 w-3.5 rounded-full bg-[#C1F000] shadow-[0_0_10px_rgba(193,240,0,0.45)]" />
          </span>
          <span className="font-display text-2xl tracking-tight text-[#F5F4F1]">Trakr</span>
        </button>

        <nav className="space-y-2">
          <button
            type="button"
            onClick={() => onSetRootRoute({ name: 'home' })}
            className={`flex min-h-[48px] w-full items-center gap-3 rounded-full px-5 text-sm font-semibold transition-colors ${
              routeName === 'home'
                ? 'bg-[#F5F4F1] text-[#111114]'
                : 'text-[#D8D7DC] hover:bg-[#1B1B20]'
            }`}
          >
            <Home className="h-4.5 w-4.5" />
            <span>Home</span>
          </button>

          <button
            type="button"
            onClick={() => onSetRootRoute({ name: 'projects' })}
            className={`flex min-h-[48px] w-full items-center gap-3 rounded-full px-5 text-sm font-semibold transition-colors ${
              routeName === 'projects' ||
              routeName === 'project_details' ||
              routeName === 'milestones' ||
              routeName === 'tasks'
                ? 'bg-[#F5F4F1] text-[#111114]'
                : 'text-[#D8D7DC] hover:bg-[#1B1B20]'
            }`}
          >
            <FolderKanban className="h-4.5 w-4.5" />
            <span>Projects</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate({ name: 'inbox' })}
            className={`flex min-h-[48px] w-full items-center justify-between rounded-full px-5 text-sm font-semibold transition-colors ${
              routeName === 'inbox'
                ? 'bg-[#F5F4F1] text-[#111114]'
                : 'text-[#D8D7DC] hover:bg-[#1B1B20]'
            }`}
          >
            <span className="flex items-center gap-3">
              <Inbox className="h-4.5 w-4.5" />
              <span>Inbox</span>
            </span>
            <span
              className={`tabular-nums font-bold ${
                routeName === 'inbox'
                  ? 'text-[#111114]'
                  : unprocessedInboxCount > 0
                    ? 'text-[#C1F000]'
                    : 'text-[#A5A3AA]'
              }`}
            >
              {unprocessedInboxCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate({ name: 'settings' })}
            className={`flex min-h-[48px] w-full items-center gap-3 rounded-full px-5 text-sm font-semibold transition-colors ${
              routeName === 'settings'
                ? 'bg-[#F5F4F1] text-[#111114]'
                : 'text-[#D8D7DC] hover:bg-[#1B1B20]'
            }`}
          >
            <Settings className="h-4.5 w-4.5" />
            <span>Settings</span>
          </button>
        </nav>
      </div>

      <div className="space-y-3">
        {isSignedIn && (
          <SyncStatusButton
            status={syncStatus}
            variant="sidebar"
            onClick={() => onNavigate({ name: 'settings' })}
          />
        )}
        {!isInstalled && isInstallable && (
          <button
            type="button"
            onClick={onInstall}
            className="min-h-[44px] w-full rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-xs font-semibold text-[#F5F4F1] hover:bg-[#34343C]"
          >
            Install app
          </button>
        )}
        <button
          type="button"
          onClick={() => onNavigate({ name: 'capture' })}
          className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-[#FF4B1F] px-5 text-sm font-bold text-[#111114] shadow-[0_10px_24px_rgba(255,75,31,0.3)] transition-colors hover:bg-[#FF633B]"
        >
          <Plus className="h-5 w-5 stroke-[2.5]" />
          <span>Capture</span>
        </button>
      </div>
    </aside>
  );
}
