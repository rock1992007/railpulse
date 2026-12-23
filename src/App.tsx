import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, ArrowRight, RotateCcw } from 'lucide-react';
import {
  INITIAL_ALERTS,
  INITIAL_ROUTES,
  RAIL_IMAGES,
  STATION_MAP,
  STATIONS,
} from './data/networkData';
import type {
  AppView,
  AuthUser,
  Booking,
  PlatformAlert,
  RouteSearchFilters,
  SortOption,
  TrainRoute,
} from './types/rail';
import {
  applyPlatformAlert,
  filterAndSortRoutes,
  formatCurrency,
  formatDuration,
  statusLabel,
} from './utils/railLogic';
import { TopNav } from './components/TopNav';
import { LiveAlertToast } from './components/LiveAlertToast';
import { SafeImage } from './components/SafeImage';
import { AuthModal } from './components/AuthModal';
import { SeatSelectionModal } from './components/SeatSelectionModal';
import { LiveBoardView } from './components/LiveBoardView';
import { NetworkMap } from './components/NetworkMap';
import { TripsView } from './components/TripsView';

const GUEST_BOOKINGS_KEY = 'railpulse_guest_bookings_v1';

function readGuestBookings(): Booking[] {
  try {
    const raw = localStorage.getItem(GUEST_BOOKINGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeGuestBookings(bookings: Booking[]): void {
  try {
    localStorage.setItem(GUEST_BOOKINGS_KEY, JSON.stringify(bookings));
  } catch {
    // ignore storage quota errors
  }
}

function getDefaultDate(): string {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return tomorrow.toISOString().slice(0, 10);
}

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('search');

  // Routes & real-time alerts
  const [routes, setRoutes] = useState<TrainRoute[]>(INITIAL_ROUTES);
  const [alerts, setAlerts] = useState<PlatformAlert[]>(INITIAL_ALERTS);
  const [toastAlert, setToastAlert] = useState<PlatformAlert | null>(null);
  const [unreadAlertCount, setUnreadAlertCount] = useState<number>(
    INITIAL_ALERTS.filter((a) => a.type === 'platform_change').length
  );
  const [simulatingAlert, setSimulatingAlert] = useState(false);

  // Auth state (Bearer token held strictly in memory)
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  // Bookings state
  const [accountBookings, setAccountBookings] = useState<Booking[]>([]);
  const [guestBookings, setGuestBookings] = useState<Booking[]>(() => readGuestBookings());

  // Booking modal state
  const [bookingRoute, setBookingRoute] = useState<TrainRoute | null>(null);

  // Search filters
  const [filters, setFilters] = useState<RouteSearchFilters>({
    originCode: 'ALL',
    destinationCode: 'ALL',
    travelDate: getDefaultDate(),
    passengers: 1,
    travelClass: 'all',
    directOnly: false,
    onTimeOnly: false,
    sortBy: 'earliest',
    searchQuery: '',
  });

  // Load current routes & alerts from backend
  useEffect(() => {
    let active = true;
    fetch('/api/routes')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { routes?: TrainRoute[]; alerts?: PlatformAlert[] } | null) => {
        if (!active || !data) return;
        if (Array.isArray(data.routes) && data.routes.length > 0) {
          setRoutes(data.routes);
        }
        if (Array.isArray(data.alerts) && data.alerts.length > 0) {
          setAlerts(data.alerts);
        }
      })
      .catch(() => {
        // Keep seeded routes available if offline
      });
    return () => {
      active = false;
    };
  }, []);

  // Subscribe to Server-Sent Events for live platform change alerts
  useEffect(() => {
    const source = new EventSource('/api/alerts/stream');

    const handlePlatformAlert = (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as {
          alert?: PlatformAlert;
          routes?: TrainRoute[];
        };
        if (payload.alert) {
          setAlerts((prev) => [payload.alert!, ...prev.filter((a) => a.id !== payload.alert!.id)].slice(0, 30));
          setToastAlert(payload.alert);
          setUnreadAlertCount((c) => c + 1);
          if (Array.isArray(payload.routes)) {
            setRoutes(payload.routes);
          } else {
            setRoutes((prev) => applyPlatformAlert(prev, payload.alert!));
          }
        }
      } catch {
        // Ignore malformed SSE event
      }
    };

    source.addEventListener('platform-alert', handlePlatformAlert);
    return () => {
      source.removeEventListener('platform-alert', handlePlatformAlert);
      source.close();
    };
  }, []);

  // Load authenticated user bookings whenever authToken changes
  useEffect(() => {
    if (!authToken) {
      setAccountBookings([]);
      return;
    }
    let active = true;
    fetch('/api/bookings', {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { bookings?: Booking[] } | null) => {
        if (!active || !data?.bookings) return;
        setAccountBookings(data.bookings);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [authToken]);

  const displayedRoutes = useMemo(
    () => filterAndSortRoutes(routes, filters, STATION_MAP),
    [routes, filters]
  );

  const activeBookings = user ? accountBookings : guestBookings;

  const summaryStats = useMemo(() => {
    const onTimeCount = routes.filter((r) => r.delayMinutes === 0).length;
    const onTimeRate = routes.length > 0 ? Math.round((onTimeCount / routes.length) * 100) : 100;
    const activeUpdates = routes.filter(
      (r) => r.status === 'platform_changed' || r.status === 'delayed'
    ).length;
    return {
      totalRoutes: routes.length,
      onTimeRate,
      activeUpdates,
      co2Percent: 91,
    };
  }, [routes]);

  const handleNavigate = useCallback((view: AppView) => {
    setActiveView(view);
    if (view === 'board') {
      setUnreadAlertCount(0);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleSwapStations = () => {
    setFilters((prev) => ({
      ...prev,
      originCode: prev.destinationCode,
      destinationCode: prev.originCode,
    }));
  };

  const handleResetFilters = () => {
    setFilters({
      originCode: 'ALL',
      destinationCode: 'ALL',
      travelDate: getDefaultDate(),
      passengers: 1,
      travelClass: 'all',
      directOnly: false,
      onTimeOnly: false,
      sortBy: 'earliest',
      searchQuery: '',
    });
  };

  const handleSimulateAlert = async (type: 'platform_change' | 'delay' | 'boarding' | 'resolved') => {
    setSimulatingAlert(true);
    try {
      const res = await fetch('/api/alerts/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { alert?: PlatformAlert; routes?: TrainRoute[] };
      if (data.alert) {
        setToastAlert(data.alert);
        setAlerts((prev) => [data.alert!, ...prev.filter((a) => a.id !== data.alert!.id)].slice(0, 30));
      }
      if (Array.isArray(data.routes)) {
        setRoutes(data.routes);
      }
    } finally {
      setSimulatingAlert(false);
    }
  };

  const handleAuthenticated = (nextUser: AuthUser, token: string) => {
    setUser(nextUser);
    setAuthToken(token);
  };

  const handleLogout = async () => {
    if (authToken) {
      fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      }).catch(() => {});
    }
    setUser(null);
    setAuthToken(null);
    setAccountBookings([]);
  };

  const handleBookingConfirmed = (booking: Booking, savedToAccount: boolean) => {
    if (savedToAccount) {
      setAccountBookings((prev) => [booking, ...prev]);
    } else {
      setGuestBookings((prev) => {
        const next = [booking, ...prev];
        writeGuestBookings(next);
        return next;
      });
    }
  };

  const handleCancelBooking = async (bookingId: string) => {
    if (user && authToken) {
      const res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}/cancel`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = (await res.json()) as { booking: Booking };
        setAccountBookings((prev) =>
          prev.map((b) => (b.id === bookingId ? data.booking : b))
        );
      }
      return;
    }

    setGuestBookings((prev) => {
      const next: Booking[] = prev.map((b) =>
        b.id === bookingId ? { ...b, status: 'cancelled' } : b
      );
      writeGuestBookings(next);
      return next;
    });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F9] text-[#111827]">
      <TopNav
        activeView={activeView}
        onNavigate={handleNavigate}
        user={user}
        onOpenAuth={() => setAuthModalOpen(true)}
        onLogout={handleLogout}
        unreadAlertCount={unreadAlertCount}
      />

      <LiveAlertToast
        alert={toastAlert}
        onDismiss={() => setToastAlert(null)}
        onInspect={() => {
          setToastAlert(null);
          handleNavigate('board');
        }}
      />

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-10">
        {activeView === 'search' && (
          <>
            {/* Balanced 2-Column Hero Split */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              <div className="lg:col-span-7 flex flex-col justify-between bg-white border border-[#E2E6EC] rounded-lg p-6 sm:p-8 space-y-6">
                <div className="space-y-3 max-w-xl">
                  <h1
                    className="text-3xl sm:text-4xl font-bold tracking-tight text-[#0F2942] leading-[1.15]"
                    style={{ textWrap: 'balance' }}
                  >
                    Find routes, track platforms, and board in minutes
                  </h1>
                  <p className="text-sm sm:text-base text-[#5A6577] leading-relaxed">
                    Compare high-speed rail departures, pick exact seats by coach, check live delays, and receive instant platform-change alerts.
                  </p>
                </div>

                {/* Route Search Form */}
                <div className="space-y-4 pt-2 border-t border-[#ECEFF3]">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    <div className="sm:col-span-5">
                      <label htmlFor="search-origin" className="block text-xs font-medium text-[#374151] mb-1">
                        From
                      </label>
                      <select
                        id="search-origin"
                        value={filters.originCode}
                        onChange={(e) => setFilters((prev) => ({ ...prev, originCode: e.target.value }))}
                        className="w-full px-3 py-2.5 text-sm bg-white border border-[#CBD2DC] rounded-md"
                      >
                        <option value="ALL">All Departure Stations</option>
                        {STATIONS.map((s) => (
                          <option key={s.code} value={s.code}>
                            {s.city} ({s.code})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-2 flex justify-center">
                      <button
                        type="button"
                        onClick={handleSwapStations}
                        aria-label="Swap departure and destination stations"
                        className="w-full sm:w-10 h-10 flex items-center justify-center rounded-md border border-[#CBD2DC] text-[#0F2942] hover:bg-[#F1F4F8] transition-colors cursor-pointer"
                      >
                        <ArrowLeftRight className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="sm:col-span-5">
                      <label htmlFor="search-dest" className="block text-xs font-medium text-[#374151] mb-1">
                        To
                      </label>
                      <select
                        id="search-dest"
                        value={filters.destinationCode}
                        onChange={(e) =>
                          setFilters((prev) => ({ ...prev, destinationCode: e.target.value }))
                        }
                        className="w-full px-3 py-2.5 text-sm bg-white border border-[#CBD2DC] rounded-md"
                      >
                        <option value="ALL">All Destinations</option>
                        {STATIONS.map((s) => (
                          <option key={s.code} value={s.code}>
                            {s.city} ({s.code})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    <div className="sm:col-span-4">
                      <label htmlFor="search-date" className="block text-xs font-medium text-[#374151] mb-1">
                        Travel Date
                      </label>
                      <input
                        id="search-date"
                        type="date"
                        value={filters.travelDate}
                        onChange={(e) => setFilters((prev) => ({ ...prev, travelDate: e.target.value }))}
                        className="w-full px-3 py-2.5 text-sm font-mono bg-white border border-[#CBD2DC] rounded-md"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label htmlFor="search-pax" className="block text-xs font-medium text-[#374151] mb-1">
                        Passengers
                      </label>
                      <select
                        id="search-pax"
                        value={filters.passengers}
                        onChange={(e) =>
                          setFilters((prev) => ({ ...prev, passengers: Number(e.target.value) }))
                        }
                        className="w-full px-3 py-2.5 text-sm bg-white border border-[#CBD2DC] rounded-md"
                      >
                        {[1, 2, 3, 4, 5, 6].map((n) => (
                          <option key={n} value={n}>
                            {n} {n === 1 ? 'Adult' : 'Adults'}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-5">
                      <a
                        href="#results"
                        className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0F2942] rounded-md hover:bg-[#173B5E] transition-colors flex items-center justify-center gap-2"
                      >
                        View {displayedRoutes.length} {displayedRoutes.length === 1 ? 'Route' : 'Routes'}
                        <ArrowRight className="h-4 w-4" />
                      </a>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Column Hero Photography */}
              <div className="lg:col-span-5 rounded-lg overflow-hidden border border-[#E2E6EC] min-h-[260px] lg:min-h-0">
                <SafeImage
                  src={RAIL_IMAGES.hero}
                  alt="Modern high-speed silver and navy express train departing a sunlit glass rail terminal"
                  className="w-full h-full object-cover"
                  fallbackTitle="RailPulse High-Speed Network"
                />
              </div>
            </section>

            {/* Full-width 4-column summary strip below hero */}
            <section
              aria-label="Network snapshot"
              className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-[#E2E6EC] rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-[#ECEFF3]"
            >
              <div className="p-5">
                <p className="text-xs text-[#5A6577]">Active Services</p>
                <p className="text-2xl font-bold font-mono text-[#0F2942] tabular-nums mt-1">
                  {summaryStats.totalRoutes}
                </p>
              </div>
              <div className="p-5 border-l border-[#ECEFF3] lg:border-l-0">
                <p className="text-xs text-[#5A6577]">On-Time Departures</p>
                <p className="text-2xl font-bold font-mono text-[#15803D] tabular-nums mt-1">
                  {summaryStats.onTimeRate}%
                </p>
              </div>
              <div className="p-5">
                <p className="text-xs text-[#5A6577]">Delay & Platform Alerts</p>
                <p className="text-2xl font-bold font-mono text-[#D9381E] tabular-nums mt-1">
                  {summaryStats.activeUpdates}
                </p>
              </div>
              <div className="p-5 border-l border-[#ECEFF3] lg:border-l-0">
                <p className="text-xs text-[#5A6577]">Lower CO₂ vs Short-Haul Air</p>
                <p className="text-2xl font-bold font-mono text-[#0F2942] tabular-nums mt-1">
                  {summaryStats.co2Percent}%
                </p>
              </div>
            </section>

            {/* Available Routes List */}
            <section id="results" className="space-y-4">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold tracking-tight text-[#0F2942]">
                    Available Departures
                  </h2>
                  <p className="text-xs text-[#5A6577] mt-0.5 tabular-nums">
                    Showing {displayedRoutes.length} scheduled service{displayedRoutes.length === 1 ? '' : 's'} for{' '}
                    {filters.travelDate} · Use promo code <span className="font-mono font-semibold text-[#0F2942]">RAIL15</span> at checkout for 15% off.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 text-xs text-[#374151] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={filters.directOnly}
                      onChange={(e) => setFilters((prev) => ({ ...prev, directOnly: e.target.checked }))}
                      className="rounded border-[#CBD2DC]"
                    />
                    Direct only
                  </label>

                  <label className="inline-flex items-center gap-1.5 text-xs text-[#374151] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={filters.onTimeOnly}
                      onChange={(e) => setFilters((prev) => ({ ...prev, onTimeOnly: e.target.checked }))}
                      className="rounded border-[#CBD2DC]"
                    />
                    On time only
                  </label>

                  <select
                    aria-label="Sort routes"
                    value={filters.sortBy}
                    onChange={(e) =>
                      setFilters((prev) => ({ ...prev, sortBy: e.target.value as SortOption }))
                    }
                    className="px-3 py-1.5 text-xs font-medium bg-white border border-[#CBD2DC] rounded-md"
                  >
                    <option value="earliest">Sort: Earliest</option>
                    <option value="fastest">Sort: Fastest</option>
                    <option value="cheapest">Sort: Lowest Fare</option>
                    <option value="reliability">Sort: Reliability</option>
                  </select>

                  {(filters.originCode !== 'ALL' ||
                    filters.destinationCode !== 'ALL' ||
                    filters.directOnly ||
                    filters.onTimeOnly) && (
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#5A6577] hover:text-[#0F2942] cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset
                    </button>
                  )}
                </div>
              </div>

              <div className="bg-white border border-[#E2E6EC] rounded-lg divide-y divide-[#ECEFF3]">
                {displayedRoutes.length === 0 ? (
                  <div className="p-10 text-center space-y-3">
                    <p className="text-sm font-medium text-[#0F2942]">
                      No direct departures match your selected stations and filters.
                    </p>
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-md hover:bg-[#173B5E] cursor-pointer"
                    >
                      Show All Routes
                    </button>
                  </div>
                ) : (
                  displayedRoutes.map((route) => {
                    const origin = STATION_MAP[route.originCode];
                    const dest = STATION_MAP[route.destinationCode];
                    const isAlert = route.status === 'delayed' || route.status === 'platform_changed';

                    return (
                      <article
                        key={route.id}
                        className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[#FAFBFD] transition-colors"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-8 min-w-0 flex-1">
                          {/* Times */}
                          <div className="flex items-center gap-4 shrink-0">
                            <div>
                              <p className="font-mono text-xl font-bold text-[#0F2942] tabular-nums">
                                {route.departureTime}
                              </p>
                              <p className="text-xs text-[#5A6577]">
                                {origin?.city ?? route.originCode}
                              </p>
                            </div>
                            <div className="text-center px-2">
                              <p className="font-mono text-[11px] text-[#64748B] tabular-nums">
                                {formatDuration(route.durationMinutes)}
                              </p>
                              <div className="w-16 h-px bg-[#CBD2DC] my-1" aria-hidden="true" />
                              <p className="text-[11px] text-[#64748B]">
                                {route.intermediateStops.length === 0
                                  ? 'Direct'
                                  : `${route.intermediateStops.length} ${
                                      route.intermediateStops.length === 1 ? 'stop' : 'stops'
                                    }`}
                              </p>
                            </div>
                            <div>
                              <p className="font-mono text-xl font-bold text-[#0F2942] tabular-nums">
                                {route.arrivalTime}
                              </p>
                              <p className="text-xs text-[#5A6577]">
                                {dest?.city ?? route.destinationCode}
                              </p>
                            </div>
                          </div>

                          {/* Clean unboxed inline metadata */}
                          <div className="space-y-1 min-w-0">
                            <p className="text-xs text-[#374151] font-medium truncate">
                              <span className="font-mono font-semibold text-[#0F2942]">
                                {route.trainNumber}
                              </span>
                              <span aria-hidden="true" className="mx-1.5 text-[#CBD2DC]">·</span>
                              <span>{route.operator}</span>
                              <span aria-hidden="true" className="mx-1.5 text-[#CBD2DC]">·</span>
                              <span className="font-mono tabular-nums">
                                Platform {route.platform}
                                {route.previousPlatform && route.previousPlatform !== route.platform
                                  ? ` (was ${route.previousPlatform})`
                                  : ''}
                              </span>
                            </p>
                            <p className="text-xs text-[#5A6577]">
                              <span
                                className={`font-semibold ${
                                  isAlert
                                    ? 'text-[#D9381E]'
                                    : route.status === 'boarding'
                                      ? 'text-[#0F2942]'
                                      : 'text-[#15803D]'
                                }`}
                              >
                                {statusLabel(route.status, route.delayMinutes)}
                              </span>
                              <span aria-hidden="true" className="mx-1.5 text-[#CBD2DC]">·</span>
                              <span className="tabular-nums">{route.onTimePercent}% on-time</span>
                              <span aria-hidden="true" className="mx-1.5 text-[#CBD2DC]">·</span>
                              <span className="tabular-nums">{route.co2Kg} kg CO₂</span>
                            </p>
                          </div>
                        </div>

                        {/* Price & Primary CTA */}
                        <div className="flex items-center justify-between lg:justify-end gap-5 pt-3 lg:pt-0 border-t lg:border-t-0 border-[#ECEFF3] shrink-0">
                          <div className="text-left lg:text-right">
                            <p className="text-[11px] text-[#5A6577]">From</p>
                            <p className="font-mono text-xl font-bold text-[#0F2942] tabular-nums">
                              {formatCurrency(route.baseFare)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setBookingRoute(route)}
                            className="px-4 py-2.5 text-xs font-semibold text-white bg-[#0F2942] rounded-md hover:bg-[#173B5E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Select Seats
                          </button>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            </section>

            {/* 3-Column Editorial Experience Cards */}
            <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <article className="bg-white border border-[#E2E6EC] rounded-lg overflow-hidden flex flex-col">
                <div className="aspect-[4/3] overflow-hidden">
                  <SafeImage
                    src={RAIL_IMAGES.stationHall}
                    alt="Sunlit European central train station concourse with timber and steel arches"
                    className="w-full h-full object-cover"
                    fallbackTitle="Station Departures"
                  />
                </div>
                <div className="p-5 flex-1 flex flex-col justify-between space-y-3">
                  <div>
                    <h3 className="text-base font-semibold text-[#0F2942]">Live Platform Updates</h3>
                    <p className="text-xs text-[#5A6577] mt-1 leading-relaxed">
                      Monitor delays and receive instant platform reassignment alerts before reaching the gate.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleNavigate('board')}
                    className="text-xs font-semibold text-[#0F2942] hover:underline self-start cursor-pointer"
                  >
                    Open Live Board →
                  </button>
                </div>
              </article>

              <article className="bg-white border border-[#E2E6EC] rounded-lg overflow-hidden flex flex-col">
                <div className="aspect-[4/3] overflow-hidden">
                  <SafeImage
                    src={RAIL_IMAGES.firstClass}
                    alt="Modern first-class train interior with charcoal wool seats and mountain views"
                    className="w-full h-full object-cover"
                    fallbackTitle="Interactive Seat Selection"
                  />
                </div>
                <div className="p-5 flex-1 flex flex-col justify-between space-y-3">
                  <div>
                    <h3 className="text-base font-semibold text-[#0F2942]">Interactive Coach Map</h3>
                    <p className="text-xs text-[#5A6577] mt-1 leading-relaxed">
                      Pick window or table seats across First Class, Quiet Car, and Standard coaches in real time.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setBookingRoute(routes[0])}
                    className="text-xs font-semibold text-[#0F2942] hover:underline self-start cursor-pointer"
                  >
                    Preview Coach Seats →
                  </button>
                </div>
              </article>

              <article className="bg-white border border-[#E2E6EC] rounded-lg overflow-hidden flex flex-col">
                <div className="aspect-[4/3] overflow-hidden">
                  <SafeImage
                    src={RAIL_IMAGES.lounge}
                    alt="Modern European rail dining car with walnut booths and brass table lamps at dusk"
                    className="w-full h-full object-cover"
                    fallbackTitle="My Trips & Boarding Passes"
                  />
                </div>
                <div className="p-5 flex-1 flex flex-col justify-between space-y-3">
                  <div>
                    <h3 className="text-base font-semibold text-[#0F2942]">Instant QR Boarding Passes</h3>
                    <p className="text-xs text-[#5A6577] mt-1 leading-relaxed">
                      Access your confirmed tickets, seat numbers, and live platform updates anytime in My Trips.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleNavigate('trips')}
                    className="text-xs font-semibold text-[#0F2942] hover:underline self-start cursor-pointer"
                  >
                    Open My Trips →
                  </button>
                </div>
              </article>
            </section>
          </>
        )}

        {activeView === 'board' && (
          <LiveBoardView
            routes={routes}
            alerts={alerts}
            onSimulateAlert={handleSimulateAlert}
            onSelectRoute={(route) => setBookingRoute(route)}
            simulating={simulatingAlert}
          />
        )}

        {activeView === 'map' && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F2942]">
                Network Corridor Map
              </h1>
              <p className="text-sm text-[#5A6577] mt-1">
                Inspect major hubs, direct high-speed links, and active delay or platform-change corridors.
              </p>
            </div>
            <NetworkMap
              routes={routes}
              selectedOrigin={filters.originCode}
              selectedDestination={filters.destinationCode}
              onSelectStationPair={(originCode, destCode) => {
                setFilters((prev) => ({ ...prev, originCode, destinationCode: destCode }));
                handleNavigate('search');
              }}
              onBookRoute={(route) => setBookingRoute(route)}
            />
          </div>
        )}

        {activeView === 'trips' && (
          <TripsView
            user={user}
            bookings={activeBookings}
            onOpenAuth={() => setAuthModalOpen(true)}
            onCancelBooking={handleCancelBooking}
            onFindRoutes={() => handleNavigate('search')}
          />
        )}
      </main>

      {/* Clean Minimal Footer */}
      <footer className="border-t border-[#E2E6EC] bg-white mt-12">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#5A6577]">
          <p>© 2026 RailPulse · Seamless rail route planning and booking</p>
          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={() => handleNavigate('search')}
              className="hover:text-[#0F2942] cursor-pointer"
            >
              Search Routes
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('board')}
              className="hover:text-[#0F2942] cursor-pointer"
            >
              Live Board
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('map')}
              className="hover:text-[#0F2942] cursor-pointer"
            >
              Network Map
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('trips')}
              className="hover:text-[#0F2942] cursor-pointer"
            >
              My Trips
            </button>
          </div>
        </div>
      </footer>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />

      <SeatSelectionModal
        route={bookingRoute}
        travelDate={filters.travelDate}
        passengers={filters.passengers}
        user={user}
        authToken={authToken}
        onClose={() => setBookingRoute(null)}
        onBookingConfirmed={handleBookingConfirmed}
      />
    </div>
  );
}
