import type { AppView, AuthUser } from '../types/rail';

interface TopNavProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  user: AuthUser | null;
  onOpenAuth: () => void;
  onLogout: () => void;
  unreadAlertCount: number;
}

const NAV_ITEMS: Array<{ id: AppView; label: string }> = [
  { id: 'search', label: 'Search' },
  { id: 'board', label: 'Live Board' },
  { id: 'map', label: 'Network Map' },
  { id: 'trips', label: 'My Trips' },
];

export function TopNav({
  activeView,
  onNavigate,
  user,
  onOpenAuth,
  onLogout,
  unreadAlertCount,
}: TopNavProps) {
  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-[#E2E6EC]">
      {/* Exact 3-zone single-row Top Bar Contract */}
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single text wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('search')}
          className="font-display text-xl font-bold tracking-tight text-[#0F2942] whitespace-nowrap shrink-0 cursor-pointer"
        >
          RailPulse
        </button>

        {/* Zone 2: 4 concise single-line text nav links (desktop) */}
        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7">
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`relative py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isActive ? 'text-[#0F2942]' : 'text-[#5A6577] hover:text-[#0F2942]'
                }`}
                aria-current={isActive ? 'page' : undefined}
              >
                {item.label}
                {item.id === 'board' && unreadAlertCount > 0 && (
                  <span className="ml-1.5 font-mono text-[11px] font-semibold text-[#D9381E] tabular-nums">
                    ({unreadAlertCount})
                  </span>
                )}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 right-0 -bottom-[21px] h-[2px] bg-[#0F2942]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center shrink-0">
          {user ? (
            <button
              type="button"
              onClick={onLogout}
              title={`Signed in as ${user.email}. Click to sign out.`}
              className="px-4 py-2 text-xs font-semibold text-[#0F2942] border border-[#CBD2DC] rounded-md hover:bg-[#F1F4F8] transition-colors whitespace-nowrap shrink-0 cursor-pointer max-w-[160px] truncate"
            >
              {user.fullName.split(' ')[0]} · Sign Out
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-md hover:bg-[#173B5E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In
            </button>
          )}
        </div>
      </div>

      {/* Compact mobile horizontal nav strip (kept small to stay well below 15% viewport height) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden border-t border-[#ECEFF3] bg-white px-1"
      >
        <div className="grid grid-cols-4 items-center h-10">
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            const mobileLabel =
              item.id === 'board'
                ? 'Board'
                : item.id === 'map'
                  ? 'Map'
                  : item.id === 'trips'
                    ? 'Trips'
                    : 'Search';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`px-1 h-10 text-xs font-medium whitespace-nowrap text-center transition-colors border-b-2 cursor-pointer ${
                  isActive
                    ? 'border-[#0F2942] text-[#0F2942] font-semibold'
                    : 'border-transparent text-[#5A6577]'
                }`}
                aria-current={isActive ? 'page' : undefined}
              >
                {mobileLabel}
                {item.id === 'board' && unreadAlertCount > 0 ? ` (${unreadAlertCount})` : ''}
              </button>
            );
          })}
        </div>
      </nav>
    </header>
  );
}
