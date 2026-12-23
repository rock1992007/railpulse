import { useMemo, useState } from 'react';
import { ArrowRight, MapPin } from 'lucide-react';
import { CORRIDOR_EDGES, STATION_MAP, STATIONS } from '../data/networkData';
import type { Station, TrainRoute } from '../types/rail';
import { formatCurrency, formatDuration, statusLabel } from '../utils/railLogic';

interface NetworkMapProps {
  routes: TrainRoute[];
  selectedOrigin?: string;
  selectedDestination?: string;
  compact?: boolean;
  onSelectStationPair?: (originCode: string, destinationCode: string) => void;
  onBookRoute?: (route: TrainRoute) => void;
}

const TOP_LABEL_CODES = new Set(['YPR', 'YNK', 'KIAD', 'HEB', 'SMVB']);

export function NetworkMap({
  routes,
  selectedOrigin,
  selectedDestination,
  compact = false,
  onSelectStationPair,
  onBookRoute,
}: NetworkMapProps) {
  const [focusedStation, setFocusedStation] = useState<string>(
    selectedOrigin && selectedOrigin !== 'ALL' && STATION_MAP[selectedOrigin]
      ? selectedOrigin
      : 'SBC'
  );
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);

  const activeStation: Station = STATION_MAP[focusedStation] ?? STATIONS[0];

  const departingRoutes = useMemo(
    () =>
      routes.filter(
        (r) => r.originCode === activeStation.code || r.destinationCode === activeStation.code
      ),
    [routes, activeStation.code]
  );

  const delayedEdges = useMemo(() => {
    const set = new Set<string>();
    for (const r of routes) {
      if (r.status === 'delayed' || r.status === 'platform_changed') {
        set.add(`${r.originCode}-${r.destinationCode}`);
        set.add(`${r.destinationCode}-${r.originCode}`);
      }
    }
    return set;
  }, [routes]);

  const highlightedEdge = (from: string, to: string) => {
    if (
      selectedOrigin &&
      selectedDestination &&
      selectedOrigin !== 'ALL' &&
      selectedDestination !== 'ALL'
    ) {
      return (
        (from === selectedOrigin && to === selectedDestination) ||
        (from === selectedDestination && to === selectedOrigin)
      );
    }
    return from === activeStation.code || to === activeStation.code;
  };

  return (
    <div className={compact ? 'space-y-4' : 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-start'}>
      <div
        className={`${
          compact ? '' : 'lg:col-span-8'
        } bg-white border border-[#E2E6EC] rounded-lg overflow-hidden`}
      >
        <div className="px-5 py-3.5 border-b border-[#ECEFF3] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#0F2942]">Bengaluru Rail Corridor Map</h3>
            <p className="text-xs text-[#5A6577]">
              Select any station to inspect departures, platform changes, and active lines.
            </p>
          </div>
          <div className="flex items-center gap-4 text-[11px] text-[#5A6577]">
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-4 h-0.5 bg-[#0F2942]" aria-hidden="true" />
              Active line
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-4 h-0.5 bg-[#D9381E]" aria-hidden="true" />
              Delay / Platform change
            </span>
          </div>
        </div>

        <div className="bg-[#F8FAFC] relative">
          <svg
            viewBox="0 0 1000 560"
            className="w-full h-auto block select-none"
            role="img"
            aria-label="Interactive Bengaluru rail network map"
          >
            {/* Subtle city grid */}
            <defs>
              <pattern id="rail-grid" width="80" height="80" patternUnits="userSpaceOnUse">
                <path
                  d="M 80 0 L 0 0 0 80"
                  fill="none"
                  stroke="#E6EBF1"
                  strokeWidth="1"
                />
              </pattern>
            </defs>
            <rect width="1000" height="560" fill="url(#rail-grid)" />

            {/* Stylized Greater Bengaluru urban boundary */}
            <path
              d="M 275 88 Q 375 34 520 42 Q 675 38 755 112 Q 860 170 925 256 Q 890 365 785 456 Q 635 524 445 508 Q 275 496 142 460 Q 108 380 165 288 Q 210 190 275 88 Z"
              fill="#EEF2F6"
              stroke="#DCE3EC"
              strokeWidth="1.2"
            />

            {/* Subtle Outer Ring Road loop reference */}
            <path
              d="M 335 190 Q 450 132 592 178 Q 705 228 708 345 Q 645 436 470 434 Q 290 422 260 318 Q 252 245 335 190 Z"
              fill="none"
              stroke="#D5DEE8"
              strokeWidth="1.2"
              strokeDasharray="4 6"
            />

            {/* Iconic Bengaluru lakes (Hebbal, Ulsoor, Bellandur) */}
            <ellipse cx="486" cy="142" rx="18" ry="9" fill="#DCE8F2" />
            <ellipse cx="536" cy="298" rx="16" ry="8" fill="#DCE8F2" />
            <ellipse cx="662" cy="360" rx="28" ry="12" fill="#DCE8F2" />

            {/* Corridor rail lines */}
            {CORRIDOR_EDGES.map((edge) => {
              const from = STATION_MAP[edge.from];
              const to = STATION_MAP[edge.to];
              if (!from || !to) return null;
              const isHighlighted = highlightedEdge(edge.from, edge.to);
              const isDisrupted = delayedEdges.has(`${edge.from}-${edge.to}`);
              const strokeColor = isDisrupted
                ? '#D9381E'
                : isHighlighted
                  ? '#0F2942'
                  : '#B5C0CE';

              return (
                <g key={`${edge.from}-${edge.to}`}>
                  <line
                    x1={from.mapX}
                    y1={from.mapY}
                    x2={to.mapX}
                    y2={to.mapY}
                    stroke={strokeColor}
                    strokeWidth={isHighlighted ? 3.2 : 1.8}
                    strokeDasharray={isDisrupted ? '6 4' : undefined}
                    strokeLinecap="round"
                    opacity={isHighlighted || isDisrupted ? 0.95 : 0.65}
                  />
                </g>
              );
            })}

            {/* Direction hints at outer terminals */}
            <text
              x="128"
              y="482"
              textAnchor="middle"
              className="fill-[#64748B]"
              style={{ fontSize: '9.5px', fontFamily: 'DM Sans, sans-serif' }}
            >
              ↙ Towards Mysuru
            </text>
            <text
              x="888"
              y="314"
              textAnchor="middle"
              className="fill-[#64748B]"
              style={{ fontSize: '9.5px', fontFamily: 'DM Sans, sans-serif' }}
            >
              Chennai / Bangarapet →
            </text>
            <text
              x="764"
              y="456"
              textAnchor="middle"
              className="fill-[#64748B]"
              style={{ fontSize: '9.5px', fontFamily: 'DM Sans, sans-serif' }}
            >
              ↘ Towards Hosur
            </text>

            {/* Station nodes */}
            {STATIONS.map((station) => {
              const isSelected = station.code === activeStation.code;
              const isEndpoint =
                station.code === selectedOrigin || station.code === selectedDestination;
              const isHovered = hoveredCode === station.code;
              const hasAlert = routes.some(
                (r) =>
                  (r.originCode === station.code || r.destinationCode === station.code) &&
                  (r.status === 'delayed' || r.status === 'platform_changed')
              );

              const labelOffsetY = TOP_LABEL_CODES.has(station.code) ? -27 : 23;

              return (
                <g
                  key={station.code}
                  transform={`translate(${station.mapX}, ${station.mapY})`}
                  className="cursor-pointer"
                  onClick={() => setFocusedStation(station.code)}
                  onMouseEnter={() => setHoveredCode(station.code)}
                  onMouseLeave={() => setHoveredCode(null)}
                  role="button"
                  tabIndex={0}
                  aria-label={`${station.city} station (${station.code})`}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setFocusedStation(station.code);
                    }
                  }}
                >
                  {(isSelected || isEndpoint || isHovered) && (
                    <circle
                      r={14}
                      fill={hasAlert && !isSelected ? '#D9381E' : '#0F2942'}
                      opacity={0.12}
                    />
                  )}
                  <circle
                    r={isSelected || isEndpoint ? 7.5 : 5.5}
                    fill={isSelected ? '#0F2942' : hasAlert ? '#D9381E' : '#FFFFFF'}
                    stroke={isSelected ? '#FFFFFF' : hasAlert ? '#D9381E' : '#0F2942'}
                    strokeWidth={2.2}
                  />
                  <text
                    y={labelOffsetY}
                    textAnchor="middle"
                    className="fill-[#0F2942] font-semibold"
                    style={{
                      fontSize: isSelected ? '13px' : '11.5px',
                      fontFamily: 'Plus Jakarta Sans, sans-serif',
                      paintOrder: 'stroke',
                      stroke: '#EEF2F6',
                      strokeWidth: 4,
                      strokeLinejoin: 'round',
                    }}
                  >
                    {station.city}
                  </text>
                  <text
                    y={labelOffsetY + 12}
                    textAnchor="middle"
                    className="fill-[#64748B]"
                    style={{
                      fontSize: '9.5px',
                      fontFamily: 'IBM Plex Mono, monospace',
                      paintOrder: 'stroke',
                      stroke: '#EEF2F6',
                      strokeWidth: 3.5,
                      strokeLinejoin: 'round',
                    }}
                  >
                    {station.code}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* Selected station panel */}
      {!compact && (
        <aside className="lg:col-span-4 bg-white border border-[#E2E6EC] rounded-lg divide-y divide-[#ECEFF3]">
          <div className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono text-xs text-[#5A6577]">
                  {activeStation.code} · {activeStation.country}
                </p>
                <h3 className="text-lg font-semibold text-[#0F2942] mt-0.5">
                  {activeStation.name}
                </h3>
              </div>
              <MapPin className="h-4 w-4 text-[#0F2942] mt-1 shrink-0" />
            </div>
            <p className="text-xs text-[#5A6577] mt-2">
              {activeStation.platforms} platforms · {activeStation.facilities.join(' · ')}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {onSelectStationPair && (
                <button
                  type="button"
                  onClick={() => onSelectStationPair(activeStation.code, 'ALL')}
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-md hover:bg-[#173B5E] transition-colors cursor-pointer"
                >
                  Filter Departures
                </button>
              )}
            </div>
          </div>

          <div className="p-5 space-y-3">
            <h4 className="text-xs font-semibold text-[#374151]">
              Connected Services ({departingRoutes.length})
            </h4>
            {departingRoutes.length === 0 ? (
              <p className="text-xs text-[#5A6577]">
                No scheduled services listed for this station right now.
              </p>
            ) : (
              <ul className="divide-y divide-[#F0F2F5]">
                {departingRoutes.slice(0, 6).map((route) => {
                  const statusColor =
                    route.status === 'delayed' || route.status === 'platform_changed'
                      ? 'text-[#D9381E]'
                      : route.status === 'boarding'
                        ? 'text-[#0F2942]'
                        : 'text-[#15803D]';
                  return (
                    <li
                      key={route.id}
                      className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-sm font-semibold text-[#0F2942]">
                          <span>{route.originCode}</span>
                          <ArrowRight className="h-3 w-3 text-[#64748B]" />
                          <span>{route.destinationCode}</span>
                          <span className="font-mono text-xs font-normal text-[#5A6577] ml-1">
                            {route.trainNumber}
                          </span>
                        </div>
                        <p className="text-xs text-[#5A6577] tabular-nums mt-0.5">
                          {route.departureTime} · {formatDuration(route.durationMinutes)} · Plat.{' '}
                          {route.platform} ·{' '}
                          <span className={`font-medium ${statusColor}`}>
                            {statusLabel(route.status, route.delayMinutes)}
                          </span>
                        </p>
                      </div>
                      {onBookRoute && (
                        <button
                          type="button"
                          onClick={() => onBookRoute(route)}
                          className="text-xs font-semibold text-[#0F2942] hover:underline whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
                        >
                          {formatCurrency(route.baseFare)}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
