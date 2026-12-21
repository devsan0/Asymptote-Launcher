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
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Persistent admin list and warps stored in {@code world/serverconfig/asymptote-admin.json}.
 */
public final class AdminData {
    private static final Logger LOGGER = LogUtils.getLogger();
    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().disableHtmlEscaping().create();
    private static final String FILE_NAME = "asymptote-admin.json";
    private static final Pattern WARP_NAME = Pattern.compile("[A-Za-z0-9_-]{1,24}");

    private List<AdminEntry> admins = new ArrayList<>();
    private Map<String, Warp> warps = new LinkedHashMap<>();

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
        if (data.warps == null) data.warps = new LinkedHashMap<>();
        data.admins.removeIf(entry -> entry == null || entry.getUuid() == null || entry.getRole() == null);
        data.warps.entrySet().removeIf(entry -> entry.getKey() == null || entry.getValue() == null);
        instance = data;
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

    public static Collection<Warp> warps() {
        AdminData data = instance;
        if (data == null) return List.of();
        return List.copyOf(data.warps.values());
    }

    public static Warp warp(String name) {
        AdminData data = instance;
        if (data == null) return null;
        return data.warps.get(name.toLowerCase(Locale.ROOT));
    }

    public static boolean isWarpNameValid(String name) {
        return name != null && WARP_NAME.matcher(name).matches();
    }

    public static void putWarp(Warp warp) {
        AdminData data = instance;
        if (data == null) return;
        data.warps.put(warp.getName().toLowerCase(Locale.ROOT), warp);
        save();
    }

    public static boolean removeWarp(String name) {
        AdminData data = instance;
        if (data == null) return false;
        boolean removed = data.warps.remove(name.toLowerCase(Locale.ROOT)) != null;
        if (removed) save();
        return removed;
    }
}
