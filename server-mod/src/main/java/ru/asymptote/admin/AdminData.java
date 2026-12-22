package ru.asymptote.admin;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.mojang.logging.LogUtils;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.level.storage.LevelResource;
import org.slf4j.Logger;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * Persistent admin list stored in {@code world/serverconfig/asymptote-admin.json}.
 */
public final class AdminData {
    private static final Logger LOGGER = LogUtils.getLogger();
    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().disableHtmlEscaping().create();
    private static final String FILE_NAME = "asymptote-admin.json";

    private List<AdminEntry> admins = new ArrayList<>();

    private static AdminData instance;
    private static Path filePath;

    private AdminData() {
    }

    public static synchronized void load(MinecraftServer server) {
        filePath = server.getWorldPath(LevelResource.ROOT).resolve("serverconfig").resolve(FILE_NAME);
        AdminData data = new AdminData();
        if (Files.exists(filePath)) {
            try {
                String json = Files.readString(filePath, StandardCharsets.UTF_8);
                AdminData parsed = GSON.fromJson(json, AdminData.class);
                if (parsed != null) data = parsed;
            } catch (Exception exception) {
                LOGGER.error("[asymptote_admin] Не удалось прочитать {}: {}", filePath, exception.getMessage());
            }
        }
        if (data.admins == null) data.admins = new ArrayList<>();
        data.admins.removeIf(entry -> entry == null || entry.getUuid() == null || entry.getRole() == null);
        boolean migrated = false;
        for (AdminEntry entry : data.admins) {
            // The moderator role was removed in 0.1.6: existing moderators become owners.
            if (entry.getRole() == AdminRole.MODERATOR) {
                entry.setRole(AdminRole.OWNER);
                migrated = true;
            }
        }
        instance = data;
        if (migrated) save();
    }

    public static synchronized void unload() {
        instance = null;
        filePath = null;
    }

    public static synchronized void reload(MinecraftServer server) {
        load(server);
    }

    private static void save() {
        AdminData data = instance;
        if (data == null || filePath == null) return;
        try {
            Files.createDirectories(filePath.getParent());
            Files.writeString(filePath, GSON.toJson(data), StandardCharsets.UTF_8);
        } catch (IOException exception) {
            LOGGER.error("[asymptote_admin] Не удалось сохранить {}: {}", filePath, exception.getMessage());
        }
    }

    public static UUID offlineUuid(String name) {
        return UUID.nameUUIDFromBytes(("OfflinePlayer:" + name).getBytes(StandardCharsets.UTF_8));
    }

    public static AdminRole roleOf(ServerPlayer player) {
        AdminData data = instance;
        if (data == null) return null;
        for (AdminEntry entry : data.admins) {
            if (entry.getUuid().equals(player.getUUID())) return entry.getRole();
        }
        return null;
    }

    public static List<AdminEntry> admins() {
        AdminData data = instance;
        if (data == null) return List.of();
        return List.copyOf(data.admins);
    }

    public static void upsertAdmin(UUID uuid, String name, AdminRole role) {
        AdminData data = instance;
        if (data == null) return;
        for (AdminEntry entry : data.admins) {
            if (entry.getUuid().equals(uuid)) {
                entry.setName(name);
                entry.setRole(role);
                save();
                return;
            }
        }
        data.admins.add(new AdminEntry(uuid, name, role));
        save();
    }

    public static boolean removeAdmin(MinecraftServer server, String rawName) {
        AdminData data = instance;
        if (data == null) return false;
        ServerPlayer online = server.getPlayerList().getPlayerByName(rawName);
        UUID uuid = online != null ? online.getUUID() : offlineUuid(rawName);
        boolean removed = data.admins.removeIf(entry ->
                entry.getUuid().equals(uuid) || entry.getName().equalsIgnoreCase(rawName));
        if (removed) save();
        return removed;
    }
}
