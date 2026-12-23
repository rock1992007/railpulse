import { useState } from 'react';
import { ArrowRight, Ticket } from 'lucide-react';
import type { AuthUser, Booking } from '../types/rail';
import { formatCurrency, formatDuration } from '../utils/railLogic';
import { QrTicket } from './QrTicket';

interface TripsViewProps {
  user: AuthUser | null;
  bookings: Booking[];
  onOpenAuth: () => void;
  onCancelBooking: (bookingId: string) => Promise<void>;
  onFindRoutes: () => void;
}

export function TripsView({
  user,
  bookings,
  onOpenAuth,
  onCancelBooking,
  onFindRoutes,
}: TripsViewProps) {
  const [expandedId, setExpandedId] = useState<string | null>(bookings[0]?.id ?? null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  async function handleCancel(bookingId: string) {
    setCancellingId(bookingId);
    try {
      await onCancelBooking(bookingId);
    } finally {
      setCancellingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F2942]">
            My Trips & Tickets
          </h1>
          <p className="text-sm text-[#5A6577] mt-1">
            {user
              ? `Signed in as ${user.fullName} (${user.email}) · ${user.memberTier} member`
              : 'Guest tickets saved in this browser. Sign in to keep booking history across visits.'}
          </p>
        </div>

        {!user && (
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-4 py-2.5 text-xs font-semibold text-white bg-[#0F2942] rounded-md hover:bg-[#173B5E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Sign In to Sync Trips
          </button>
        )}
      </div>

      {bookings.length === 0 ? (
        <div className="bg-white border border-[#E2E6EC] rounded-lg p-12 text-center space-y-3">
          <Ticket className="h-8 w-8 text-[#94A3B8] mx-auto" strokeWidth={1.5} />
          <h2 className="text-base font-semibold text-[#0F2942]">No bookings yet</h2>
          <p className="text-sm text-[#5A6577] max-w-md mx-auto">
            Search live routes, choose your seat on the interactive coach map, and your digital QR boarding passes will appear here.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={onFindRoutes}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2942] rounded-md hover:bg-[#173B5E] transition-colors cursor-pointer"
            >
              Find Train Routes
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {bookings.map((booking) => {
            const isExpanded = expandedId === booking.id;
            const isCancelled = booking.status === 'cancelled';

            return (
              <article
                key={booking.id}
                className={`bg-white border rounded-lg overflow-hidden ${
                  isCancelled ? 'border-[#E2E6EC] opacity-75' : 'border-[#CBD2DC]'
                }`}
              >
                <div className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#5A6577]">
                      <span className="font-mono font-semibold text-[#0F2942]">{booking.pnr}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{booking.trainNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span>{booking.operator}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-semibold ${
                          isCancelled ? 'text-[#6B7280]' : 'text-[#15803D]'
                        }`}
                      >
                        {isCancelled ? 'Cancelled' : 'Confirmed'}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 text-lg font-bold text-[#0F2942]">
                      <span>{booking.originCity}</span>
                      <ArrowRight className="h-4 w-4 text-[#94A3B8] shrink-0" />
                      <span>{booking.destinationCity}</span>
                    </div>

                    <p className="text-xs text-[#5A6577] tabular-nums">
                      {booking.travelDate} · {booking.departureTime}–{booking.arrivalTime} ({formatDuration(booking.durationMinutes)}) · Platform {booking.platform} · Seats{' '}
                      <span className="font-mono text-[#0F2942]">
                        {booking.seats.map((s) => `C${s.coachNumber}-${s.seatCode}`).join(', ')}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-4 shrink-0">
                    <div className="text-right">
                      <p className="font-mono text-lg font-bold text-[#0F2942] tabular-nums">
                        {formatCurrency(booking.fare.total)}
                      </p>
                      <p className="text-[11px] text-[#5A6577]">
                        {booking.payment.method === 'card'
                          ? `${booking.payment.cardBrand ?? 'Card'} ···· ${booking.payment.last4 ?? '0000'}`
                          : booking.payment.method === 'cash'
                            ? 'Cash due at counter'
                            : 'Express Wallet'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : booking.id)}
                      className="px-3.5 py-2 text-xs font-semibold text-[#0F2942] border border-[#CBD2DC] rounded-md hover:bg-[#F1F4F8] whitespace-nowrap cursor-pointer"
                    >
                      {isExpanded ? 'Hide Pass' : 'View Pass'}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="px-5 py-4 bg-[#F8FAFC] border-t border-[#ECEFF3] flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                    <div className="space-y-2 text-xs text-[#374151]">
                      <p>
                        Passenger: <strong className="text-[#0F2942]">{booking.passengerDetails.fullName}</strong> ({booking.passengerDetails.email})
                      </p>
                      <p>
                        Class: <strong className="capitalize">{booking.travelClass}</strong> · {booking.passengers} passenger{booking.passengers === 1 ? '' : 's'}
                      </p>
                      {booking.payment.method === 'cash' && !isCancelled ? (
                        <p className="text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded px-3 py-2">
                          Pay <strong className="font-mono">{formatCurrency(booking.fare.total)}</strong> in cash at the{' '}
                          <strong>{booking.payment.cashCounter ?? `${booking.originCity} Ticket Counter`}</strong> at least 15 minutes before departure, and show this QR code.
                        </p>
                      ) : (
                        <p className="text-[#5A6577]">
                          Show this QR boarding pass at the platform gate and during ticket inspection.
                        </p>
                      )}
                      {!isCancelled && (
                        <button
                          type="button"
                          disabled={cancellingId === booking.id}
                          onClick={() => handleCancel(booking.id)}
                          className="mt-2 inline-block text-xs font-semibold text-[#D9381E] hover:underline disabled:opacity-50 cursor-pointer"
                        >
                          {cancellingId === booking.id ? 'Cancelling…' : 'Cancel Ticket'}
                        </button>
                      )}
                    </div>
                    <QrTicket code={booking.pnr} size={108} />
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
