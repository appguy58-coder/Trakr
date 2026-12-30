import React, { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';

interface MobileNavPillProps {
  activeRoute: 'home' | 'projects' | 'inbox';
  onGoHome: () => void;
  onGoProjects: () => void;
  onOpenCapture: () => void;
}

export const MobileNavPill: React.FC<MobileNavPillProps> = ({
  activeRoute,
  onGoHome,
  onGoProjects,
  onOpenCapture,
}) => {
  const prevTabRef = useRef<'home' | 'projects' | null>(
    activeRoute === 'home' || activeRoute === 'projects' ? activeRoute : null
  );
  const [dropState, setDropState] = useState<{
    tick: number;
    direction: 'right' | 'left' | 'none';
  }>({ tick: 0, direction: 'none' });

  const activeTab = activeRoute === 'home' || activeRoute === 'projects' ? activeRoute : null;

  useEffect(() => {
    if (!activeTab) return;
    const prev = prevTabRef.current;
    if (prev && prev !== activeTab) {
      setDropState((s) => ({
        tick: s.tick + 1,
        direction: activeTab === 'projects' ? 'right' : 'left',
      }));
    }
    prevTabRef.current = activeTab;
  }, [activeTab]);

  const isHome = activeTab === 'home';
  const isProjects = activeTab === 'projects';

  return (
    <div className="pointer-events-none fixed bottom-[calc(0.8rem+env(safe-area-inset-bottom))] left-0 right-0 z-30 flex justify-center px-4 lg:hidden">
      <nav
        aria-label="Mobile navigation"
        className="nav-glass-pill pointer-events-auto relative flex items-center gap-2 rounded-full p-1.5"
      >
        {/* Inner glass specular edge sweep */}
        <span aria-hidden="true" className="nav-glass-sheen pointer-events-none absolute inset-0 rounded-full" />

        {/* Recessed glass tab channel keeps the sliding droplet neatly clear of the + orb */}
        <div className="nav-glass-channel relative rounded-full p-0.5">
          <div className="relative grid grid-cols-2 items-center overflow-hidden rounded-full">
            {/* Sliding container handles horizontal spring travel */}
            <div
              aria-hidden="true"
              className="nav-drop-track pointer-events-none absolute inset-y-0 left-0 w-1/2"
              style={{
                transform: isProjects ? 'translateX(100%)' : 'translateX(0%)',
                opacity: activeTab ? 1 : 0,
              }}
            >
              {/* Inner droplet handles directional teardrop stretch/wobble + ripple independently */}
              <div
                key={dropState.tick}
                className={`nav-water-drop h-full w-full rounded-full ${
                  dropState.tick > 0
                    ? dropState.direction === 'right'
                      ? 'nav-drop-morph-right'
                      : 'nav-drop-morph-left'
                    : ''
                }`}
              >
                <span aria-hidden="true" className="nav-drop-glint pointer-events-none absolute inset-0 rounded-full" />
                {dropState.tick > 0 && (
                  <span className="nav-drop-ripple pointer-events-none absolute inset-0 rounded-full" />
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={onGoHome}
              aria-current={isHome ? 'page' : undefined}
              className={`relative z-10 min-h-[46px] min-w-[98px] rounded-full px-5 text-sm font-semibold transition-colors duration-200 ${
                isHome ? 'text-[#111114]' : 'text-[#F5F4F1]/82 hover:text-[#F5F4F1]'
              }`}
            >
              Home
            </button>

            <button
              type="button"
              onClick={onGoProjects}
              aria-current={isProjects ? 'page' : undefined}
              className={`relative z-10 min-h-[46px] min-w-[98px] rounded-full px-5 text-sm font-semibold transition-colors duration-200 ${
                isProjects ? 'text-[#111114]' : 'text-[#F5F4F1]/82 hover:text-[#F5F4F1]'
              }`}
            >
              Projects
            </button>
          </div>
        </div>

        {/* Glossy Neon Orange Quick Capture orb */}
        <button
          type="button"
          onClick={onOpenCapture}
          aria-label="Quick capture"
          className="nav-glass-orb relative z-10 flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-full bg-[#FF4B1F] text-[#111114] transition-[transform,scale,box-shadow] duration-150 active:scale-92"
        >
          <Plus className="h-6 w-6 stroke-[2.5]" />
        </button>
      </nav>
    </div>
  );
};
