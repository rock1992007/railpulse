import { useMemo, useState } from 'react';
import { BellRing, RefreshCw, Search } from 'lucide-react';
import type { PlatformAlert, RouteStatus, TrainRoute } from '../types/rail';
import { STATION_MAP } from '../data/networkData';
import { formatDuration, statusLabel } from '../utils/railLogic';

interface LiveBoardViewProps {
  routes: TrainRoute[];
  alerts: PlatformAlert[];
  onSimulateAlert: (type: 'platform_change' | 'delay' | 'boarding' | 'resolved') => Promise<void>;
  onSelectRoute: (route: TrainRoute) => void;
  simulating: boolean;
}

type StatusFilter = 'all' | RouteStatus;

export function LiveBoardView({
  routes,
  alerts,
  onSimulateAlert,
  onSelectRoute,
  simulating,
}: LiveBoardViewProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [query, setQuery] = useState('');

  const filteredRoutes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return routes.filter((route) => {
      if (statusFilter !== 'all' && route.status !== statusFilter) return false;
      if (q) {
        const origin = STATION_MAP[route.originCode]?.city ?? '';
        const dest = STATION_MAP[route.destinationCode]?.city ?? '';
        const hay = `${route.trainNumber} ${route.operator} ${route.originCode} ${route.destinationCode} ${origin} ${dest} ${route.platform}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [routes, statusFilter, query]);

  const counts = useMemo(() => {
    return {
      all: routes.length,
      on_time: routes.filter((r) => r.status === 'on_time').length,
      delayed: routes.filter((r) => r.status === 'delayed').length,
      platform_changed: routes.filter((r) => r.status === 'platform_changed').length,
      boarding: routes.filter((r) => r.status === 'boarding').length,
    };
  }, [routes]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F2942]">
            Live Departure Board
          </h1>
          <p className="text-sm text-[#5A6577] mt-1">
            Real-time departure times, delays, and platform assignments synced across all open sessions.
          </p>
        </div>

        <button
          type="button"
          disabled={simulating}
          onClick={() => onSimulateAlert('platform_change')}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#0F2942] rounded-md hover:bg-[#173B5E] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {simulating ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <BellRing className="h-3.5 w-3.5" />}
          Push Platform Update
        </button>
      </div>

      {/* Filters and search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#EBF0F5] rounded-md overflow-x-auto no-scrollbar" role="tablist">
          {(
            [
              { id: 'all', label: `All (${counts.all})` },
              { id: 'on_time', label: `On Time (${counts.on_time})` },
              { id: 'delayed', label: `Delayed (${counts.delayed})` },
              { id: 'platform_changed', label: `Platform Changed (${counts.platform_changed})` },
              { id: 'boarding', label: `Boarding (${counts.boarding})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.id}
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-white text-[#0F2942] shadow-sm'
                  : 'text-[#5A6577] hover:text-[#0F2942]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="h-4 w-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by train, city, or platform…"
            aria-label="Filter live departure board"
            className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-[#CBD2DC] rounded-md"
          />
        </div>
      </div>

      {/* Main layout: board table + live alerts sidebar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 bg-white border border-[#E2E6EC] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E6EC] bg-[#F8FAFC] text-[11px] font-semibold text-[#5A6577]">
                  <th className="py-3 px-4">Time</th>
                  <th className="py-3 px-4">Train</th>
                  <th className="py-3 px-4">Route</th>
                  <th className="py-3 px-4">Platform</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F2F5] text-sm">
                {filteredRoutes.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 px-4 text-center text-sm text-[#5A6577]">
                      No departures match the current filter.
                    </td>
                  </tr>
                ) : (
                  filteredRoutes.map((route) => {
                    const isAlert = route.status === 'delayed' || route.status === 'platform_changed';
                    return (
                      <tr key={route.id} className="hover:bg-[#F8FAFC] transition-colors">
                        <td className="py-3 px-4 font-mono font-semibold text-[#0F2942] tabular-nums whitespace-nowrap">
                          {route.departureTime}
                          <div className="text-[11px] font-normal text-[#64748B]">
                            {formatDuration(route.durationMinutes)}
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-mono text-xs font-semibold text-[#0F2942]">
                            {route.trainNumber}
                          </div>
                          <div className="text-[11px] text-[#5A6577]">{route.operator}</div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="text-xs font-semibold text-[#111827]">
                            {STATION_MAP[route.originCode]?.city ?? route.originCode} →{' '}
                            {STATION_MAP[route.destinationCode]?.city ?? route.destinationCode}
                          </div>
                          <div className="text-[11px] text-[#64748B]">
                            {route.intermediateStops.length === 0
                              ? 'Direct'
                              : `Via ${route.intermediateStops.join(', ')}`}
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap font-mono tabular-nums">
                          <span className="text-sm font-bold text-[#0F2942]">{route.platform}</span>
                          {route.previousPlatform && route.previousPlatform !== route.platform && (
                            <span className="ml-1.5 text-[11px] text-[#64748B] line-through">
                              {route.previousPlatform}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-xs font-semibold">
                          <span
                            className={
                              isAlert
                                ? 'text-[#D9381E]'
                                : route.status === 'boarding'
                                  ? 'text-[#0F2942]'
                                  : 'text-[#15803D]'
                            }
                          >
                            {statusLabel(route.status, route.delayMinutes)}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onSelectRoute(route)}
                            className="text-xs font-semibold text-[#0F2942] hover:underline cursor-pointer"
                          >
                            Book
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Live Platform Notification Feed */}
        <aside className="lg:col-span-4 bg-white border border-[#E2E6EC] rounded-lg divide-y divide-[#ECEFF3]">
          <div className="px-5 py-3.5 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#0F2942]">Recent Platform Alerts</h2>
            <span className="text-[11px] font-mono text-[#5A6577] tabular-nums">
              {alerts.length} updates
            </span>
          </div>

          <div className="px-5 py-3 flex flex-wrap gap-2 bg-[#F8FAFC]">
            <button
              type="button"
              disabled={simulating}
              onClick={() => onSimulateAlert('delay')}
              className="text-[11px] font-semibold text-[#0F2942] border border-[#CBD2DC] bg-white px-2.5 py-1.5 rounded hover:bg-[#F1F4F8] cursor-pointer"
            >
              Simulate Delay
            </button>
            <button
              type="button"
              disabled={simulating}
              onClick={() => onSimulateAlert('boarding')}
              className="text-[11px] font-semibold text-[#0F2942] border border-[#CBD2DC] bg-white px-2.5 py-1.5 rounded hover:bg-[#F1F4F8] cursor-pointer"
            >
              Simulate Boarding
            </button>
          </div>

          <ul className="divide-y divide-[#F0F2F5] max-h-[480px] overflow-y-auto">
            {alerts.map((alert) => {
              const timeStr = new Date(alert.timestampIso).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              });
              const toneClass =
                alert.type === 'platform_change' || alert.type === 'delay'
                  ? 'text-[#D9381E]'
                  : alert.type === 'resolved'
                    ? 'text-[#15803D]'
                    : 'text-[#0F2942]';
              return (
                <li key={alert.id} className="px-5 py-3.5 space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-[#5A6577]">
                    <span className={`font-mono font-semibold ${toneClass}`}>
                      {alert.trainNumber} · {alert.stationCode}
                    </span>
                    <span className="font-mono tabular-nums">{timeStr}</span>
                  </div>
                  <p className="text-xs text-[#1F2937] leading-relaxed">{alert.message}</p>
                </li>
              );
            })}
          </ul>
        </aside>
      </div>
    </div>
  );
}
