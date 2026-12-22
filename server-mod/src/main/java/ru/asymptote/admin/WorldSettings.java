package ru.asymptote.admin;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import net.minecraft.server.MinecraftServer;
import net.minecraft.world.level.storage.LevelResource;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * World-level settings of the mod, stored in {@code world/serverconfig/asymptote-settings.json}.
 */
public final class WorldSettings {
    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().disableHtmlEscaping().create();
    private static final String FILE_NAME = "asymptote-settings.json";
    private static final double MIN_MOB_MULTIPLIER = 0.0D;
    private static final double MAX_MOB_MULTIPLIER = 10.0D;

    private static Path filePath;
    private static double mobSpawnMultiplier = 1.0D;

    private WorldSettings() {
    }

    public static synchronized void load(MinecraftServer server) {
        filePath = server.getWorldPath(LevelResource.ROOT).resolve("serverconfig").resolve(FILE_NAME);
        mobSpawnMultiplier = 1.0D;
        if (Files.exists(filePath)) {
            try {
                Data data = GSON.fromJson(Files.readString(filePath, StandardCharsets.UTF_8), Data.class);
                if (data != null && data.mobSpawnMultiplier != null) {
                    mobSpawnMultiplier = clampMobMultiplier(data.mobSpawnMultiplier);
                }
            } catch (Exception exception) {
                AsymptoteAdminMod.LOGGER.error("[asymptote_admin] Не удалось прочитать {}: {}", filePath, exception.getMessage());
            }
        }
    }

    public static synchronized void unload() {
        filePath = null;
        mobSpawnMultiplier = 1.0D;
    }

    /**
     * @return multiplier of the vanilla natural mob cap: {@code 1.0} = vanilla, {@code 2.0} = twice as many mobs,
     * {@code 0.5} = half as many, {@code 0.0} = natural spawning is disabled by the cap.
     */
    public static double mobSpawnMultiplier() {
        return mobSpawnMultiplier;
    }

    public static synchronized void setMobSpawnMultiplier(double value) {
        mobSpawnMultiplier = clampMobMultiplier(value);
        save();
    }

    public static String formatMobMultiplier(double value) {
        if (value == Math.rint(value)) {
            return Long.toString((long) value);
        }
        String text = String.format(java.util.Locale.ROOT, "%.2f", value);
        while (text.endsWith("0")) text = text.substring(0, text.length() - 1);
        if (text.endsWith(".")) text = text.substring(0, text.length() - 1);
        return text;
    }

    private static double clampMobMultiplier(double value) {
        if (Double.isNaN(value)) return 1.0D;
        return Math.max(MIN_MOB_MULTIPLIER, Math.min(MAX_MOB_MULTIPLIER, value));
    }

    private static void save() {
        Path path = filePath;
        if (path == null) return;
        try {
            Files.createDirectories(path.getParent());
            Data data = new Data();
            data.mobSpawnMultiplier = mobSpawnMultiplier;
            Files.writeString(path, GSON.toJson(data), StandardCharsets.UTF_8);
        } catch (IOException exception) {
            AsymptoteAdminMod.LOGGER.error("[asymptote_admin] Не удалось сохранить {}: {}", path, exception.getMessage());
        }
    }

    private static final class Data {
        private Double mobSpawnMultiplier = 1.0D;
    }
}
