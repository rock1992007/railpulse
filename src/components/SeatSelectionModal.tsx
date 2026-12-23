import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Banknote, Check, CreditCard, Loader2, Lock, Wallet, X } from 'lucide-react';
import type {
  AuthUser,
  Booking,
  CoachLayout,
  SelectedSeat,
  TrainRoute,
  TravelClass,
} from '../types/rail';
import { STATION_MAP } from '../data/networkData';
import {
  calculateFare,
  detectCardBrand,
  formatCardInput,
  formatCurrency,
  formatDuration,
  generatePnr,
  toggleSeatSelection,
  validateCheckoutForm,
} from '../utils/railLogic';
import { QrTicket } from './QrTicket';

interface SeatSelectionModalProps {
  route: TrainRoute | null;
  travelDate: string;
  passengers: number;
  user: AuthUser | null;
  authToken: string | null;
  onClose: () => void;
  onBookingConfirmed: (booking: Booking, savedToAccount: boolean) => void;
  onRequireAuth?: () => void;
}

type BookingStep = 'seats' | 'payment' | 'confirmed';

const CLASS_LABEL: Record<TravelClass, string> = {
  standard: 'Standard',
  quiet: 'Quiet Car',
  first: 'First Class',
};

const SHORT_CLASS_LABEL: Record<TravelClass, string> = {
  standard: 'Standard',
  quiet: 'Quiet',
  first: 'First',
};

const FIELD_META: Record<string, { id: string; label: string }> = {
  fullName: { id: 'bk-name', label: 'Full Name' },
  email: { id: 'bk-email', label: 'Email' },
  phone: { id: 'bk-phone', label: 'Mobile' },
  cardNumber: { id: 'bk-card', label: 'Card Number' },
  expiry: { id: 'bk-expiry', label: 'Expiry' },
  cvv: { id: 'bk-cvv', label: 'Security Code' },
};

export function SeatSelectionModal({
  route,
  travelDate,
  passengers,
  user,
  authToken,
  onClose,
  onBookingConfirmed,
}: SeatSelectionModalProps) {
  const [step, setStep] = useState<BookingStep>('seats');
  const [passengerCount, setPassengerCount] = useState<number>(Math.max(1, Math.min(6, passengers)));
  const [activeCoachId, setActiveCoachId] = useState<string>('');
  const [selectedSeats, setSelectedSeats] = useState<SelectedSeat[]>([]);
  const [seatError, setSeatError] = useState<string | null>(null);
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState('');

  // Checkout fields
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [phone, setPhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'card' | 'wallet' | 'cash'>('card');
  const [cardNumber, setCardNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvv, setCvv] = useState('');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmedBooking, setConfirmedBooking] = useState<Booking | null>(null);

  useEffect(() => {
    if (!route) return;
    const defaultStandard =
      route.coaches.find((c) => c.travelClass === 'standard') ?? route.coaches[0];
    setStep('seats');
    setPassengerCount(Math.max(1, Math.min(6, passengers)));
    setActiveCoachId(defaultStandard?.id ?? '');
    setSelectedSeats([]);
    setSeatError(null);
    setPromoInput('');
    setAppliedPromo('');
    setFormErrors({});
    setSubmitError(null);
    setConfirmedBooking(null);
    if (user) {
      setFullName(user.fullName);
      setEmail(user.email);
    }
  }, [route?.id, passengers, user?.id]);

  const activeCoach: CoachLayout | undefined = useMemo(() => {
    if (!route) return undefined;
    return (
      route.coaches.find((c) => c.id === activeCoachId) ??
      route.coaches.find((c) => c.travelClass === 'standard') ??
      route.coaches[0]
    );
  }, [route, activeCoachId]);

  const effectiveClass: TravelClass = useMemo(() => {
    if (selectedSeats.some((s) => s.travelClass === 'first')) return 'first';
    if (selectedSeats.some((s) => s.travelClass === 'quiet')) return 'quiet';
    return activeCoach?.travelClass ?? 'standard';
  }, [selectedSeats, activeCoach]);

  const fare = useMemo(() => {
    if (!route) return null;
    return calculateFare({
      baseFare: route.baseFare,
      travelClass: effectiveClass,
      passengers: passengerCount,
      selectedSeats,
      promoCode: appliedPromo,
    });
  }, [route, effectiveClass, passengerCount, selectedSeats, appliedPromo]);

  if (!route || !activeCoach || !fare) return null;

  const origin = STATION_MAP[route.originCode];
  const destination = STATION_MAP[route.destinationCode];

  function handleSeatClick(seatCode: string) {
    if (!activeCoach) return;
    const { next, error } = toggleSeatSelection({
      current: selectedSeats,
      candidate: {
        coachNumber: activeCoach.number,
        coachLabel: activeCoach.label,
        seatCode,
        travelClass: activeCoach.travelClass,
        fee: activeCoach.seatFee,
      },
      maxPassengers: passengerCount,
      occupiedSeats: activeCoach.occupiedSeats,
    });
    setSelectedSeats(next);
    setSeatError(error);
  }

  function handlePassengerCountChange(nextCount: number) {
    const clamped = Math.max(1, Math.min(6, nextCount));
    setPassengerCount(clamped);
    setSeatError(null);
    if (selectedSeats.length > clamped) {
      setSelectedSeats((prev) => prev.slice(0, clamped));
    }
  }

  function handleContinueToPayment() {
    if (selectedSeats.length < passengerCount) {
      setSeatError(
        `Select ${passengerCount - selectedSeats.length} more seat${
          passengerCount - selectedSeats.length === 1 ? '' : 's'
        } to continue.`
      );
      return;
    }
    setSeatError(null);
    setStep('payment');
  }

  function handleApplyPromo() {
    setAppliedPromo(promoInput.trim().toUpperCase());
  }

  async function handleConfirmPayment(e: FormEvent) {
    e.preventDefault();
    if (!route || !fare) return;
    setSubmitError(null);

    const validation = validateCheckoutForm({
      fullName,
      email,
      phone,
      method: paymentMethod,
      cardNumber,
      expiry,
      cvv,
    });
    setFormErrors(validation.errors);
    if (!validation.valid) {
      const firstKey = Object.keys(FIELD_META).find((k) => validation.errors[k]);
      const firstId = firstKey ? FIELD_META[firstKey].id : undefined;
      if (firstId) {
        requestAnimationFrame(() => {
          const el = document.getElementById(firstId);
          el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          el?.focus();
        });
      }
      return;
    }

    setSubmitting(true);
    try {
      // Save to authenticated account on server when signed in
      if (authToken && user) {
        const res = await fetch('/api/bookings', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            routeId: route.id,
            travelDate,
            travelClass: effectiveClass,
            passengers: passengerCount,
            promoCode: appliedPromo || undefined,
            seats: selectedSeats,
            passengerDetails: {
              fullName: fullName.trim(),
              email: email.trim(),
              phone: phone.trim(),
            },
            payment: {
              method: paymentMethod,
              cardNumber: paymentMethod === 'card' ? cardNumber : undefined,
            },
          }),
        });
        const data = (await res.json()) as { booking?: Booking; error?: string };
        if (!res.ok || !data.booking) {
          setSubmitError(data.error || 'Could not complete booking. Please try again.');
          return;
        }
        setConfirmedBooking(data.booking);
        onBookingConfirmed(data.booking, true);
        setStep('confirmed');
        return;
      }

      // Guest checkout saved locally so travelers can book seamlessly without creating an account
      const cardDigits = cardNumber.replace(/\D/g, '');
      const localBooking: Booking = {
        id: `bk_local_${Date.now()}`,
        pnr: generatePnr(),
        userId: null,
        routeId: route.id,
        trainNumber: route.trainNumber,
        operator: route.operator,
        originCode: route.originCode,
        originCity: origin?.city ?? route.originCode,
        destinationCode: route.destinationCode,
        destinationCity: destination?.city ?? route.destinationCode,
        travelDate,
        departureTime: route.departureTime,
        arrivalTime: route.arrivalTime,
        durationMinutes: route.durationMinutes,
        platform: route.platform,
        travelClass: effectiveClass,
        passengers: passengerCount,
        passengerDetails: {
          fullName: fullName.trim(),
          email: email.trim(),
          phone: phone.trim(),
        },
        seats: selectedSeats,
        fare,
        payment:
          paymentMethod === 'card'
            ? {
                method: 'card',
                cardBrand: detectCardBrand(cardDigits),
                last4: cardDigits.slice(-4) || '0000',
              }
            : paymentMethod === 'cash'
              ? {
                  method: 'cash',
                  cashStatus: 'due_at_counter',
                  cashCounter: `${origin?.city ?? route.originCode} Ticket Counter`,
                }
              : { method: 'wallet' },
        status: 'confirmed',
        createdAtIso: new Date().toISOString(),
      };
      setConfirmedBooking(localBooking);
      onBookingConfirmed(localBooking, false);
      setStep('confirmed');
    } catch {
      setSubmitError('Network error while completing checkout. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-modal-title"
    >
      <div className="w-full max-w-4xl bg-white border border-[#E2E6EC] rounded-lg shadow-2xl overflow-hidden my-auto max-h-[94vh] flex flex-col">
        {/* Modal Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-[#E2E6EC] flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 id="booking-modal-title" className="text-base sm:text-lg font-semibold text-[#0F2942] truncate">
              {route.originCode} to {route.destinationCode} · {route.trainNumber}
            </h2>
            <p className="text-xs text-[#5A6577] tabular-nums">
              {travelDate} · {route.departureTime}–{route.arrivalTime} ({formatDuration(route.durationMinutes)}) · Platform {route.platform}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close booking dialog"
            className="p-2 text-[#5A6577] hover:text-[#0F2942] rounded-md hover:bg-[#F1F4F8] shrink-0 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Step Indicator */}
        <div className="px-5 sm:px-6 py-2.5 bg-[#F8FAFC] border-b border-[#ECEFF3] flex items-center gap-6 text-xs font-medium shrink-0">
          {[
            { id: 'seats', label: '1. Select Seats' },
            { id: 'payment', label: '2. Passenger & Payment' },
            { id: 'confirmed', label: '3. Boarding Pass' },
          ].map((item) => {
            const active = step === item.id;
            const done =
              (item.id === 'seats' && (step === 'payment' || step === 'confirmed')) ||
              (item.id === 'payment' && step === 'confirmed');
            return (
              <span
                key={item.id}
                className={
                  active
                    ? 'text-[#0F2942] font-semibold'
                    : done
                      ? 'text-[#15803D]'
                      : 'text-[#6B7280]'
                }
              >
                {done ? '✓ ' : ''}
                {item.label}
              </span>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1">
          {step === 'seats' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left: Coach selector & seat grid */}
              <div className="lg:col-span-7 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <label htmlFor="seat-passengers" className="text-xs font-medium text-[#374151]">
                      Passengers
                    </label>
                    <select
                      id="seat-passengers"
                      value={passengerCount}
                      onChange={(e) => handlePassengerCountChange(Number(e.target.value))}
                      className="px-2.5 py-1.5 text-xs font-medium bg-white border border-[#CBD2DC] rounded-md"
                    >
                      {[1, 2, 3, 4, 5, 6].map((n) => (
                        <option key={n} value={n}>
                          {n} {n === 1 ? 'Adult' : 'Adults'}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center gap-4 text-[11px] text-[#5A6577]">
                    <span className="flex items-center gap-1.5">
                      <span className="w-3.5 h-3.5 rounded-sm border border-[#CBD2DC] bg-white inline-block" />
                      Available
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-3.5 h-3.5 rounded-sm bg-[#0F2942] inline-block" />
                      Selected
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-3.5 h-3.5 rounded-sm bg-[#E5E7EB] inline-block" />
                      Occupied
                    </span>
                  </div>
                </div>

                {/* Coach switcher */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {route.coaches.map((coach) => {
                    const isSelectedCoach = coach.id === activeCoach.id;
                    return (
                      <button
                        key={coach.id}
                        type="button"
                        onClick={() => setActiveCoachId(coach.id)}
                        className={`px-2 py-2 text-xs font-medium rounded-md border whitespace-nowrap transition-colors cursor-pointer ${
                          isSelectedCoach
                            ? 'bg-[#0F2942] text-white border-[#0F2942]'
                            : 'bg-white text-[#374151] border-[#E2E6EC] hover:border-[#0F2942]'
                        }`}
                      >
                        Car {coach.number} · {SHORT_CLASS_LABEL[coach.travelClass]}
                        {coach.seatFee > 0 ? ` +₹${coach.seatFee}` : ''}
                      </button>
                    );
                  })}
                </div>

                {/* Train cabin diagram */}
                <div className="bg-[#F8FAFC] border border-[#E2E6EC] rounded-lg p-4 sm:p-5">
                  <div className="flex items-center justify-between text-xs text-[#5A6577] mb-4 pb-2 border-b border-[#E2E6EC]">
                    <span className="font-semibold text-[#0F2942]">
                      Car {activeCoach.number} — {activeCoach.label}
                    </span>
                    <span>Direction of travel →</span>
                  </div>

                  <div className="space-y-2.5 max-w-sm mx-auto" data-testid="seat-grid">
                    {Array.from({ length: activeCoach.rows }, (_, rIdx) => {
                      const rowNum = rIdx + 1;
                      return (
                        <div key={rowNum} className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] text-[#64748B] w-5 text-right tabular-nums">
                            {rowNum}
                          </span>
                          <div className="flex items-center gap-2 flex-1 justify-center">
                            {activeCoach.columns.map((col, cIdx) => {
                              const seatCode = `${rowNum}${col}`;
                              const isOccupied = activeCoach.occupiedSeats.includes(seatCode);
                              const isSelected = selectedSeats.some(
                                (s) => s.coachNumber === activeCoach.number && s.seatCode === seatCode
                              );

                              return (
                                <div key={seatCode} className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={isOccupied}
                                    onClick={() => handleSeatClick(seatCode)}
                                    aria-label={`Car ${activeCoach.number} seat ${seatCode}${
                                      isOccupied
                                        ? ', occupied'
                                        : isSelected
                                          ? ', selected'
                                          : ', available'
                                    }`}
                                    aria-pressed={isSelected}
                                    className={`w-11 h-10 sm:w-12 sm:h-10 rounded-md font-mono text-xs font-semibold transition-colors ${
                                      isOccupied
                                        ? 'bg-[#E5E7EB] text-[#9CA3AF] cursor-not-allowed'
                                        : isSelected
                                          ? 'bg-[#0F2942] text-white cursor-pointer'
                                          : 'bg-white border border-[#CBD2DC] text-[#0F2942] hover:border-[#0F2942] hover:bg-[#F0F6FC] cursor-pointer'
                                    }`}
                                  >
                                    {seatCode}
                                  </button>
                                  {cIdx === activeCoach.aisleAfterIndex && (
                                    <span className="w-5 sm:w-8 shrink-0" aria-hidden="true" />
                                  )}
                                </div>
                              );
                            })}
                          </div>
                          <span className="w-5" aria-hidden="true" />
                        </div>
                      );
                    })}
                  </div>
                </div>

                {seatError && (
                  <p className="text-xs font-medium text-[#D9381E]" role="alert">
                    {seatError}
                  </p>
                )}
              </div>

              {/* Right: Summary */}
              <div className="lg:col-span-5 flex flex-col justify-between space-y-5">
                <div className="border border-[#E2E6EC] rounded-lg divide-y divide-[#ECEFF3]">
                  <div className="p-4">
                    <h3 className="text-sm font-semibold text-[#0F2942]">Fare Summary</h3>
                    <p className="text-xs text-[#5A6577] mt-1">
                      {CLASS_LABEL[effectiveClass]} · {passengerCount}{' '}
                      {passengerCount === 1 ? 'passenger' : 'passengers'}
                    </p>
                  </div>

                  <div className="p-4 space-y-2.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-[#5A6577]">Selected seats ({selectedSeats.length}/{passengerCount})</span>
                      <span className="font-mono font-medium text-[#0F2942]">
                        {selectedSeats.length > 0
                          ? selectedSeats.map((s) => `C${s.coachNumber}-${s.seatCode}`).join(', ')
                          : 'None selected'}
                      </span>
                    </div>
                    <div className="flex justify-between tabular-nums">
                      <span className="text-[#5A6577]">Base rail fare</span>
                      <span className="text-[#111827]">{formatCurrency(fare.baseTotal)}</span>
                    </div>
                    {fare.classSurcharge > 0 && (
                      <div className="flex justify-between tabular-nums">
                        <span className="text-[#5A6577]">{CLASS_LABEL[effectiveClass]} upgrade</span>
                        <span className="text-[#111827]">{formatCurrency(fare.classSurcharge)}</span>
                      </div>
                    )}
                    {fare.seatFees > 0 && (
                      <div className="flex justify-between tabular-nums">
                        <span className="text-[#5A6577]">Quiet car reservation fee</span>
                        <span className="text-[#111827]">{formatCurrency(fare.seatFees)}</span>
                      </div>
                    )}
                    <div className="flex justify-between tabular-nums">
                      <span className="text-[#5A6577]">Booking fee</span>
                      <span className="text-[#111827]">{formatCurrency(fare.serviceFee)}</span>
                    </div>
                    {fare.discount > 0 && (
                      <div className="flex justify-between tabular-nums text-[#15803D] font-medium">
                        <span>Promo ({fare.promoApplied})</span>
                        <span>−{formatCurrency(fare.discount)}</span>
                      </div>
                    )}
                  </div>

                  <div className="p-4 flex justify-between items-baseline tabular-nums">
                    <span className="text-sm font-semibold text-[#0F2942]">Total</span>
                    <span className="text-xl font-bold font-mono text-[#0F2942]">
                      {formatCurrency(fare.total)}
                    </span>
                  </div>
                </div>

                {/* Promo code */}
                <div className="space-y-1.5">
                  <label htmlFor="promo-code" className="block text-xs font-medium text-[#374151]">
                    Promo code (try RAIL15 or EXPRESS10)
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="promo-code"
                      type="text"
                      value={promoInput}
                      onChange={(e) => setPromoInput(e.target.value)}
                      placeholder="RAIL15"
                      className="flex-1 px-3 py-2 text-xs font-mono uppercase bg-white border border-[#CBD2DC] rounded-md"
                    />
                    <button
                      type="button"
                      onClick={handleApplyPromo}
                      className="px-3.5 py-2 text-xs font-semibold text-[#0F2942] border border-[#CBD2DC] rounded-md hover:bg-[#F1F4F8] cursor-pointer"
                    >
                      Apply
                    </button>
                  </div>
                  {appliedPromo && !fare.promoApplied && (
                    <p className="text-[11px] text-[#D9381E]">
                      Code "{appliedPromo}" is not valid.
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleContinueToPayment}
                  className="w-full py-3 px-4 text-sm font-semibold text-white bg-[#0F2942] rounded-md hover:bg-[#173B5E] transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  Continue to Payment
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {step === 'payment' && (
            <form onSubmit={handleConfirmPayment} className="grid grid-cols-1 lg:grid-cols-12 gap-6" noValidate>
              <div className="lg:col-span-7 space-y-5">
                <button
                  type="button"
                  onClick={() => setStep('seats')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5A6577] hover:text-[#0F2942] cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back to Seat Selection
                </button>

                <div className="space-y-4">
                  <h3 className="text-sm font-semibold text-[#0F2942]">Primary Passenger</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="sm:col-span-2">
                      <label htmlFor="bk-name" className="block text-xs font-medium text-[#374151] mb-1">
                        Full Name
                      </label>
                      <input
                        id="bk-name"
                        type="text"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Claire Moreau"
                        className="w-full px-3 py-2.5 text-sm bg-white border border-[#CBD2DC] rounded-md"
                      />
                      {formErrors.fullName && (
                        <p className="mt-1 text-xs text-[#D9381E]">{formErrors.fullName}</p>
                      )}
                    </div>
                    <div>
                      <label htmlFor="bk-email" className="block text-xs font-medium text-[#374151] mb-1">
                        Email for E-Ticket
                      </label>
                      <input
                        id="bk-email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="claire@example.com"
                        className="w-full px-3 py-2.5 text-sm bg-white border border-[#CBD2DC] rounded-md"
                      />
                      {formErrors.email && (
                        <p className="mt-1 text-xs text-[#D9381E]">{formErrors.email}</p>
                      )}
                    </div>
                    <div>
                      <label htmlFor="bk-phone" className="block text-xs font-medium text-[#374151] mb-1">
                        Mobile (for platform alerts, optional)
                      </label>
                      <input
                        id="bk-phone"
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+44 20 7946 0921"
                        className="w-full px-3 py-2.5 text-sm bg-white border border-[#CBD2DC] rounded-md"
                      />
                      {formErrors.phone && (
                        <p className="mt-1 text-xs text-[#D9381E]">{formErrors.phone}</p>
                      )}
                    </div>
                  </div>
                </div>

                <div className="space-y-4 pt-2 border-t border-[#ECEFF3]">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#0F2942]">Payment Method</h3>
                    <span className="inline-flex items-center gap-1 text-[11px] text-[#5A6577]">
                      <Lock className="h-3 w-3" />
                      {paymentMethod === 'cash'
                        ? 'Pay in cash at station counter'
                        : 'Sandbox checkout (no real charge)'}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentMethod('card');
                        setSubmitError(null);
                      }}
                      className={`py-2.5 px-2 rounded-md border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                        paymentMethod === 'card'
                          ? 'border-[#0F2942] bg-[#F0F6FC] text-[#0F2942]'
                          : 'border-[#E2E6EC] text-[#5A6577]'
                      }`}
                    >
                      <CreditCard className="h-4 w-4 shrink-0" />
                      Card
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentMethod('wallet');
                        setSubmitError(null);
                        setFormErrors((prev) => {
                          const { cardNumber: _c, expiry: _e, cvv: _v, ...rest } = prev;
                          return rest;
                        });
                      }}
                      className={`py-2.5 px-2 rounded-md border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                        paymentMethod === 'wallet'
                          ? 'border-[#0F2942] bg-[#F0F6FC] text-[#0F2942]'
                          : 'border-[#E2E6EC] text-[#5A6577]'
                      }`}
                    >
                      <Wallet className="h-4 w-4 shrink-0" />
                      Wallet
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentMethod('cash');
                        setSubmitError(null);
                        setFormErrors((prev) => {
                          const { cardNumber: _c, expiry: _e, cvv: _v, ...rest } = prev;
                          return rest;
                        });
                      }}
                      className={`py-2.5 px-2 rounded-md border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                        paymentMethod === 'cash'
                          ? 'border-[#0F2942] bg-[#F0F6FC] text-[#0F2942]'
                          : 'border-[#E2E6EC] text-[#5A6577]'
                      }`}
                    >
                      <Banknote className="h-4 w-4 shrink-0" />
                      Cash
                    </button>
                  </div>

                  {paymentMethod === 'card' ? (
                    <div className="grid grid-cols-2 gap-4">
                      <div className="col-span-2">
                        <label htmlFor="bk-card" className="block text-xs font-medium text-[#374151] mb-1">
                          Card Number
                        </label>
                        <input
                          id="bk-card"
                          type="text"
                          inputMode="numeric"
                          value={cardNumber}
                          onChange={(e) => setCardNumber(formatCardInput(e.target.value))}
                          placeholder="4242 4242 4242 4242"
                          className="w-full px-3 py-2.5 text-sm font-mono bg-white border border-[#CBD2DC] rounded-md"
                        />
                        {formErrors.cardNumber && (
                          <p className="mt-1 text-xs text-[#D9381E]">{formErrors.cardNumber}</p>
                        )}
                      </div>
                      <div>
                        <label htmlFor="bk-expiry" className="block text-xs font-medium text-[#374151] mb-1">
                          Expiry (MM/YY)
                        </label>
                        <input
                          id="bk-expiry"
                          type="text"
                          maxLength={5}
                          value={expiry}
                          onChange={(e) => {
                            let v = e.target.value.replace(/[^\d/]/g, '');
                            if (v.length === 2 && !v.includes('/')) v += '/';
                            setExpiry(v);
                          }}
                          placeholder="09/28"
                          className="w-full px-3 py-2.5 text-sm font-mono bg-white border border-[#CBD2DC] rounded-md"
                        />
                        {formErrors.expiry && (
                          <p className="mt-1 text-xs text-[#D9381E]">{formErrors.expiry}</p>
                        )}
                      </div>
                      <div>
                        <label htmlFor="bk-cvv" className="block text-xs font-medium text-[#374151] mb-1">
                          Security Code
                        </label>
                        <input
                          id="bk-cvv"
                          type="text"
                          inputMode="numeric"
                          maxLength={4}
                          value={cvv}
                          onChange={(e) => setCvv(e.target.value.replace(/\D/g, '').slice(0, 4))}
                          placeholder="424"
                          className="w-full px-3 py-2.5 text-sm font-mono bg-white border border-[#CBD2DC] rounded-md"
                        />
                        {formErrors.cvv && (
                          <p className="mt-1 text-xs text-[#D9381E]">{formErrors.cvv}</p>
                        )}
                      </div>
                    </div>
                  ) : paymentMethod === 'cash' ? (
                    <div className="p-4 bg-[#FFFBEB] border border-[#FDE68A] rounded-md text-xs text-[#78350F] space-y-1.5">
                      <p className="font-semibold text-[#92400E]">Pay Cash at Station Counter</p>
                      <p className="leading-relaxed">
                        Your seats will be reserved immediately with a booking reference (PNR). Pay{' '}
                        <span className="font-mono font-semibold">{formatCurrency(fare.total)}</span>{' '}
                        in cash at the <strong>{origin?.city ?? route.originCode} Ticket Counter</strong> at
                        least 15 minutes before departure ({route.departureTime}) to collect your stamped ticket.
                      </p>
                    </div>
                  ) : (
                    <div className="p-4 bg-[#F8FAFC] border border-[#E2E6EC] rounded-md text-xs text-[#374151]">
                      Express Wallet is ready for instant ticket confirmation. No card digits are stored.
                    </div>
                  )}
                </div>

                {submitError && (
                  <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-md text-xs text-[#991B1B]">
                    {submitError}
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 space-y-4">
                <div className="border border-[#E2E6EC] rounded-lg p-4 space-y-3">
                  <h3 className="text-sm font-semibold text-[#0F2942]">Journey Recap</h3>
                  <p className="text-xs text-[#374151]">
                    {origin?.city} ({route.originCode}) → {destination?.city} ({route.destinationCode})
                  </p>
                  <p className="text-xs text-[#5A6577] tabular-nums">
                    {travelDate} · {route.departureTime}–{route.arrivalTime} · Platform {route.platform}
                  </p>
                  <p className="text-xs text-[#5A6577] font-mono">
                    Seats: {selectedSeats.map((s) => `Car ${s.coachNumber} ${s.seatCode}`).join(', ')}
                  </p>
                  <div className="pt-3 border-t border-[#ECEFF3] flex justify-between items-baseline">
                    <span className="text-sm font-semibold text-[#0F2942]">Amount Due</span>
                    <span className="text-xl font-mono font-bold text-[#0F2942] tabular-nums">
                      {formatCurrency(fare.total)}
                    </span>
                  </div>
                </div>

                {(Object.keys(formErrors).length > 0 || submitError) && (
                  <div
                    role="alert"
                    className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-md text-xs text-[#991B1B] leading-relaxed"
                  >
                    {submitError ? (
                      submitError
                    ) : (
                      <>
                        Please complete required fields:{' '}
                        <strong>
                          {Object.keys(FIELD_META)
                            .filter((k) => formErrors[k])
                            .map((k) => FIELD_META[k].label)
                            .join(', ')}
                        </strong>
                        .
                      </>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[46px] py-3 px-4 text-sm font-semibold text-white bg-[#0F2942] rounded-md hover:bg-[#173B5E] active:bg-[#0A1E32] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F2942] focus-visible:ring-offset-2 disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer flex items-center justify-center gap-2 text-center leading-snug tabular-nums"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                      <span>
                        {paymentMethod === 'cash' ? 'Confirming Reservation…' : 'Processing Payment…'}
                      </span>
                    </>
                  ) : paymentMethod === 'cash' ? (
                    <>
                      <Banknote className="h-4 w-4 shrink-0" />
                      <span>Reserve Seats &amp; Pay Cash ({formatCurrency(fare.total)})</span>
                    </>
                  ) : (
                    <>
                      <Lock className="h-3.5 w-3.5 shrink-0" />
                      <span>Pay {formatCurrency(fare.total)} &amp; Issue Ticket</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {step === 'confirmed' && confirmedBooking && (
            <div className="max-w-xl mx-auto space-y-5">
              <div className="flex items-center gap-3 text-[#15803D]">
                <div className="w-8 h-8 rounded-full bg-[#DCFCE7] flex items-center justify-center shrink-0">
                  <Check className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-[#0F2942]">Ticket confirmed</h3>
                  <p className="text-xs text-[#5A6577]">
                    {user
                      ? 'Saved to your account booking history.'
                      : 'Saved in this browser. Sign in to sync future bookings to your account.'}
                  </p>
                </div>
              </div>

              <div className="border border-[#CBD2DC] rounded-lg overflow-hidden bg-white">
                <div className="bg-[#0F2942] text-white px-5 py-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs text-white/75">{confirmedBooking.operator}</p>
                    <p className="font-mono text-lg font-semibold">{confirmedBooking.trainNumber}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-white/75">Booking Ref (PNR)</p>
                    <p className="font-mono text-lg font-semibold tracking-wider">
                      {confirmedBooking.pnr}
                    </p>
                  </div>
                </div>

                <div className="p-5 flex flex-col sm:flex-row gap-5 items-start sm:items-center justify-between">
                  <div className="space-y-3 flex-1">
                    <div className="flex items-center gap-4">
                      <div>
                        <p className="font-mono text-2xl font-bold text-[#0F2942] tabular-nums">
                          {confirmedBooking.departureTime}
                        </p>
                        <p className="text-xs text-[#5A6577]">
                          {confirmedBooking.originCity} ({confirmedBooking.originCode})
                        </p>
                      </div>
                      <ArrowRight className="h-4 w-4 text-[#94A3B8] shrink-0" />
                      <div>
                        <p className="font-mono text-2xl font-bold text-[#0F2942] tabular-nums">
                          {confirmedBooking.arrivalTime}
                        </p>
                        <p className="text-xs text-[#5A6577]">
                          {confirmedBooking.destinationCity} ({confirmedBooking.destinationCode})
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs pt-2 border-t border-[#ECEFF3]">
                      <div>
                        <p className="text-[#64748B]">Date</p>
                        <p className="font-mono font-medium text-[#0F2942]">{confirmedBooking.travelDate}</p>
                      </div>
                      <div>
                        <p className="text-[#64748B]">Platform</p>
                        <p className="font-mono font-semibold text-[#0F2942]">
                          {confirmedBooking.platform}
                        </p>
                      </div>
                      <div>
                        <p className="text-[#64748B]">Seats</p>
                        <p className="font-mono font-medium text-[#0F2942]">
                          {confirmedBooking.seats.map((s) => `C${s.coachNumber}-${s.seatCode}`).join(', ')}
                        </p>
                      </div>
                    </div>

                    <p className="text-xs text-[#5A6577]">
                      Passenger: <strong className="text-[#111827]">{confirmedBooking.passengerDetails.fullName}</strong> ·{' '}
                      {confirmedBooking.payment.method === 'cash' ? (
                        <>
                          Cash due at{' '}
                          <strong className="text-[#92400E]">
                            {confirmedBooking.payment.cashCounter ?? `${confirmedBooking.originCity} Ticket Counter`}
                          </strong>
                          :{' '}
                        </>
                      ) : (
                        'Paid '
                      )}
                      <span className="font-mono tabular-nums font-semibold text-[#0F2942]">
                        {formatCurrency(confirmedBooking.fare.total)}
                      </span>
                    </p>
                  </div>

                  <QrTicket code={confirmedBooking.pnr} size={116} />
                </div>
              </div>

              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2942] rounded-md hover:bg-[#173B5E] cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
