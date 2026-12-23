package ru.commconfig.admin;

import net.neoforged.neoforge.event.tick.ServerTickEvent;

/**
 * Rolling window of server tick durations used by {@code /as tps}.
 */
public final class TpsTracker {
    private static final int WINDOW = 100;
    private static final double[] SAMPLES = new double[WINDOW];
    private static int count = 0;
    private static int next = 0;
    private static long lastTickNanos = 0L;

    private TpsTracker() {
    }

    public static void reset() {
        count = 0;
        next = 0;
        lastTickNanos = 0L;
    }

    public static void onServerTick(ServerTickEvent.Post event) {
        long now = System.nanoTime();
        if (lastTickNanos != 0L) {
            double ms = (now - lastTickNanos) / 1_000_000.0;
            if (ms >= 0.0 && ms < 10_000.0) {
                SAMPLES[next] = ms;
                next = (next + 1) % WINDOW;
                if (count < WINDOW) count++;
            }
        }
        lastTickNanos = now;
    }

    public static double averageMs() {
        if (count == 0) return 0.0;
        double sum = 0.0;
        for (int i = 0; i < count; i++) sum += SAMPLES[i];
        return sum / count;
    }

    public static double tps() {
        double avg = averageMs();
        if (avg <= 0.0) return 20.0;
        return Math.min(20.0, 1000.0 / avg);
    }
}
