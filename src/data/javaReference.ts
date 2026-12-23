export interface JavaFileSnippet {
  id: string;
  filename: string;
  title: string;
  description: string;
  code: string;
}

export const JAVA_REFERENCE_FILES: JavaFileSnippet[] = [
  {
    id: 'main',
    filename: 'TrainBookingSystem.java',
    title: 'Core Java 21 Booking & Platform Alert Engine',
    description: 'Standalone runnable Java class covering route search, delay checking, seat reservation, fare calculation with promo codes, and observer-based platform change notifications.',
    code: `import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

public class TrainBookingSystem {

    public enum TravelClass {
        STANDARD(new BigDecimal("1.00")),
        QUIET(new BigDecimal("1.15")),
        FIRST(new BigDecimal("1.65"));

        public final BigDecimal multiplier;
        TravelClass(BigDecimal multiplier) { this.multiplier = multiplier; }
    }

    public record TrainRoute(
        String id,
        String trainNumber,
        String origin,
        String destination,
        String departureTime,
        int durationMinutes,
        BigDecimal baseFare,
        String platform,
        int delayMinutes,
        Set<String> occupiedSeats
    ) {}

    public record PlatformAlert(
        String trainNumber,
        String previousPlatform,
        String newPlatform,
        String message,
        Instant timestamp
    ) {}

    public record Booking(
        String pnr,
        String passengerName,
        String routeId,
        TravelClass travelClass,
        List<String> seats,
        BigDecimal totalFare
    ) {}

    public interface AlertListener {
        void onPlatformAlert(PlatformAlert alert);
    }

    private final Map<String, TrainRoute> routes = new ConcurrentHashMap<>();
    private final List<Booking> bookingHistory = new CopyOnWriteArrayList<>();
    private final List<AlertListener> listeners = new CopyOnWriteArrayList<>();

    public void addRoute(TrainRoute route) {
        routes.put(route.id(), route);
    }

    public void subscribeAlerts(AlertListener listener) {
        listeners.add(listener);
    }

    public List<TrainRoute> findRoutes(String origin, String destination, boolean onTimeOnly) {
        return routes.values().stream()
            .filter(r -> r.origin().equalsIgnoreCase(origin))
            .filter(r -> r.destination().equalsIgnoreCase(destination))
            .filter(r -> !onTimeOnly || r.delayMinutes() == 0)
            .sorted(Comparator.comparing(TrainRoute::departureTime))
            .toList();
    }

    public BigDecimal calculateFare(BigDecimal baseFare, TravelClass travelClass, int seats, String promo) {
        BigDecimal base = baseFare.multiply(BigDecimal.valueOf(seats));
        BigDecimal subtotal = base.multiply(travelClass.multiplier);
        BigDecimal serviceFee = new BigDecimal("2.50").multiply(BigDecimal.valueOf(seats));
        BigDecimal discount = "RAIL15".equalsIgnoreCase(promo)
            ? subtotal.multiply(new BigDecimal("0.15"))
            : BigDecimal.ZERO;
        return subtotal.subtract(discount).add(serviceFee).setScale(2, RoundingMode.HALF_UP);
    }

    public synchronized Booking bookTicket(
        String routeId,
        String passengerName,
        TravelClass travelClass,
        List<String> requestedSeats,
        String promoCode
    ) {
        TrainRoute route = routes.get(routeId);
        if (route == null) throw new IllegalArgumentException("Route not found: " + routeId);

        for (String seat : requestedSeats) {
            if (route.occupiedSeats().contains(seat)) {
                throw new IllegalStateException("Seat already occupied: " + seat);
            }
        }
        route.occupiedSeats().addAll(requestedSeats);

        BigDecimal total = calculateFare(route.baseFare(), travelClass, requestedSeats.size(), promoCode);
        String pnr = "RP" + UUID.randomUUID().toString().substring(0, 6).toUpperCase();
        Booking booking = new Booking(pnr, passengerName, routeId, travelClass, List.copyOf(requestedSeats), total);
        bookingHistory.add(booking);
        return booking;
    }

    public void updatePlatform(String routeId, String newPlatform) {
        TrainRoute current = routes.get(routeId);
        if (current == null) return;

        TrainRoute updated = new TrainRoute(
            current.id(), current.trainNumber(), current.origin(), current.destination(),
            current.departureTime(), current.durationMinutes(), current.baseFare(),
            newPlatform, current.delayMinutes(), current.occupiedSeats()
        );
        routes.put(routeId, updated);

        PlatformAlert alert = new PlatformAlert(
            current.trainNumber(),
            current.platform(),
            newPlatform,
            current.trainNumber() + " moved from Platform " + current.platform() + " to Platform " + newPlatform,
            Instant.now()
        );
        listeners.forEach(l -> l.onPlatformAlert(alert));
    }

    public static void main(String[] args) {
        TrainBookingSystem system = new TrainBookingSystem();
        system.subscribeAlerts(alert -> System.out.println("[LIVE ALERT] " + alert.message()));

        system.addRoute(new TrainRoute(
            "rt-101", "RP 9012", "LON", "PAR", "08:31", 136,
            new BigDecimal("89.00"), "9", 0, ConcurrentHashMap.newKeySet()
        ));

        var matches = system.findRoutes("LON", "PAR", true);
        System.out.println("On-time routes found: " + matches.size());

        Booking booking = system.bookTicket(
            "rt-101", "Claire Moreau", TravelClass.FIRST, List.of("2A", "2B"), "RAIL15"
        );
        System.out.println("Confirmed PNR: " + booking.pnr() + " | Total: EUR " + booking.totalFare());

        system.updatePlatform("rt-101", "14");
    }
}`,
  },
  {
    id: 'controller',
    filename: 'BookingController.java',
    title: 'Spring Boot REST & SSE Alert Controller',
    description: 'Spring Boot 3 controller exposing route search, authenticated ticket purchase, booking history, and Server-Sent Events (SSE) for real-time platform updates.',
    code: `import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.security.Principal;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

@RestController
@RequestMapping("/api")
public class BookingController {

    private final TrainBookingService bookingService;
    private final List<SseEmitter> emitters = new CopyOnWriteArrayList<>();

    public BookingController(TrainBookingService bookingService) {
        this.bookingService = bookingService;
    }

    @GetMapping("/routes")
    public List<RouteDto> searchRoutes(
        @RequestParam(required = false) String origin,
        @RequestParam(required = false) String destination,
        @RequestParam(defaultValue = "false") boolean onTimeOnly
    ) {
        return bookingService.search(origin, destination, onTimeOnly);
    }

    @PostMapping("/bookings")
    public ResponseEntity<BookingDto> purchaseTicket(
        @RequestBody CreateBookingRequest request,
        Principal principal
    ) {
        BookingDto created = bookingService.purchase(principal.getName(), request);
        return ResponseEntity.status(201).body(created);
    }

    @GetMapping("/bookings")
    public List<BookingDto> myBookings(Principal principal) {
        return bookingService.findByUserEmail(principal.getName());
    }

    @GetMapping(value = "/alerts/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter streamPlatformAlerts() {
        SseEmitter emitter = new SseEmitter(0L);
        emitters.add(emitter);
        emitter.onCompletion(() -> emitters.remove(emitter));
        emitter.onTimeout(() -> emitters.remove(emitter));
        return emitter;
    }

    public void broadcastPlatformChange(PlatformAlertDto alert) {
        for (SseEmitter emitter : emitters) {
            try {
                emitter.send(SseEmitter.event().name("platform-alert").data(alert));
            } catch (IOException ex) {
                emitters.remove(emitter);
            }
        }
    }
}`,
  },
  {
    id: 'seat',
    filename: 'SeatLockManager.java',
    title: 'Thread-Safe Seat Selection & Locking',
    description: 'Concurrency-safe seat hold manager using ReentrantLock per route to prevent double-booking during simultaneous checkouts.',
    code: `import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.locks.ReentrantLock;

public class SeatLockManager {

    private record SeatHold(String userId, Instant expiresAt) {}

    private final Map<String, ReentrantLock> routeLocks = new ConcurrentHashMap<>();
    private final Map<String, Map<String, SeatHold>> activeHolds = new ConcurrentHashMap<>();
    private final Duration holdDuration = Duration.ofMinutes(10);

    public boolean holdSeats(String routeId, String userId, List<String> seatCodes) {
        ReentrantLock lock = routeLocks.computeIfAbsent(routeId, id -> new ReentrantLock());
        lock.lock();
        try {
            Map<String, SeatHold> routeHolds = activeHolds.computeIfAbsent(routeId, id -> new HashMap<>());
            Instant now = Instant.now();

            // Clear expired holds before checking availability
            routeHolds.entrySet().removeIf(entry -> entry.getValue().expiresAt().isBefore(now));

            for (String seat : seatCodes) {
                SeatHold existing = routeHolds.get(seat);
                if (existing != null && !existing.userId().equals(userId)) {
                    return false;
                }
            }

            Instant expires = now.plus(holdDuration);
            for (String seat : seatCodes) {
                routeHolds.put(seat, new SeatHold(userId, expires));
            }
            return true;
        } finally {
            lock.unlock();
        }
    }

    public void releaseSeats(String routeId, String userId, List<String> seatCodes) {
        ReentrantLock lock = routeLocks.get(routeId);
        if (lock == null) return;
        lock.lock();
        try {
            Map<String, SeatHold> routeHolds = activeHolds.get(routeId);
            if (routeHolds == null) return;
            for (String seat : seatCodes) {
                SeatHold hold = routeHolds.get(seat);
                if (hold != null && hold.userId().equals(userId)) {
                    routeHolds.remove(seat);
                }
            }
        } finally {
            lock.unlock();
        }
    }
}`,
  },
];
