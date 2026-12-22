package ru.asymptote.admin;

import com.mojang.datafixers.util.Pair;
import net.minecraft.network.protocol.game.ClientboundAddEntityPacket;
import net.minecraft.network.protocol.game.ClientboundPlayerInfoRemovePacket;
import net.minecraft.network.protocol.game.ClientboundPlayerInfoUpdatePacket;
import net.minecraft.network.protocol.game.ClientboundRemoveEntitiesPacket;
import net.minecraft.network.protocol.game.ClientboundRotateHeadPacket;
import net.minecraft.network.protocol.game.ClientboundSetEntityDataPacket;
import net.minecraft.network.protocol.game.ClientboundSetEquipmentPacket;
import net.minecraft.network.protocol.game.ClientboundSetPassengersPacket;
import net.minecraft.network.syncher.SynchedEntityData;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.util.Mth;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.EquipmentSlot;
import net.minecraft.world.entity.Mob;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.item.ItemStack;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.entity.living.LivingChangeTargetEvent;
import net.neoforged.neoforge.event.entity.player.PlayerEvent;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * "Vanish" for staff: a vanished player disappears from the tab list and from the world
 * for every other player, and mobs stop targeting them. The vanished player keeps playing normally.
 */
public final class VanishManager {
    private static final Set<UUID> VANISHED = ConcurrentHashMap.newKeySet();

    private VanishManager() {
    }

    public static void register() {
        NeoForge.EVENT_BUS.addListener(VanishManager::onStartTracking);
        NeoForge.EVENT_BUS.addListener(VanishManager::onLoggedIn);
        NeoForge.EVENT_BUS.addListener(VanishManager::onLoggedOut);
        NeoForge.EVENT_BUS.addListener(VanishManager::onRespawn);
        NeoForge.EVENT_BUS.addListener(VanishManager::onChangedDimension);
        NeoForge.EVENT_BUS.addListener(VanishManager::onChangeTarget);
    }

    public static void clear() {
        VANISHED.clear();
    }

    public static boolean isVanished(Entity entity) {
        return entity instanceof Player player && VANISHED.contains(player.getUUID());
    }

    /**
     * @return {@code true} if the player is now hidden, {@code false} if they became visible again.
     */
    public static boolean toggle(MinecraftServer server, ServerPlayer target) {
        if (VANISHED.remove(target.getUUID())) {
            show(server, target);
            return false;
        }
        VANISHED.add(target.getUUID());
        hide(server, target);
        return true;
    }

    private static void hide(MinecraftServer server, ServerPlayer target) {
        for (ServerPlayer viewer : server.getPlayerList().getPlayers()) {
            if (viewer == target) continue;
            hideFrom(viewer, target);
        }
        for (ServerLevel level : server.getAllLevels()) {
            for (Entity entity : level.getAllEntities()) {
                if (entity instanceof Mob mob && mob.getTarget() == target) {
                    mob.setTarget(null);
                }
            }
        }
    }

    private static void show(MinecraftServer server, ServerPlayer target) {
        for (ServerPlayer viewer : server.getPlayerList().getPlayers()) {
            if (viewer == target) continue;
            showTo(viewer, target);
        }
    }

    private static void hideFrom(ServerPlayer viewer, ServerPlayer target) {
        viewer.connection.send(new ClientboundPlayerInfoRemovePacket(List.of(target.getUUID())));
        viewer.connection.send(new ClientboundRemoveEntitiesPacket(target.getId()));
    }

    private static void showTo(ServerPlayer viewer, ServerPlayer target) {
        viewer.connection.send(ClientboundPlayerInfoUpdatePacket.createPlayerInitializing(List.of(target)));
        if (!isWithinTrackingRange(viewer, target)) return;

        viewer.connection.send(new ClientboundAddEntityPacket(target, 0, target.blockPosition()));
        List<SynchedEntityData.DataValue<?>> data = target.getEntityData().getNonDefaultValues();
        if (data != null && !data.isEmpty()) {
            viewer.connection.send(new ClientboundSetEntityDataPacket(target.getId(), data));
        }
        List<Pair<EquipmentSlot, ItemStack>> equipment = new ArrayList<>();
        for (EquipmentSlot slot : EquipmentSlot.values()) {
            ItemStack stack = target.getItemBySlot(slot);
            if (!stack.isEmpty()) {
                equipment.add(Pair.of(slot, stack.copy()));
            }
        }
        if (!equipment.isEmpty()) {
            viewer.connection.send(new ClientboundSetEquipmentPacket(target.getId(), equipment));
        }
        if (!target.getPassengers().isEmpty()) {
            viewer.connection.send(new ClientboundSetPassengersPacket(target));
        }
        viewer.connection.send(new ClientboundRotateHeadPacket(target, (byte) Mth.floor(target.getYHeadRot() * 256.0F / 360.0F)));
    }

    private static boolean isWithinTrackingRange(ServerPlayer viewer, ServerPlayer target) {
        if (viewer.level() != target.level()) return false;
        double range = Math.min(512.0, viewer.getServer().getPlayerList().getViewDistance() * 16.0);
        return viewer.distanceToSqr(target) <= range * range;
    }

    private static void onStartTracking(PlayerEvent.StartTracking event) {
        if (!(event.getEntity() instanceof ServerPlayer viewer)) return;
        if (event.getTarget() instanceof ServerPlayer target && target != viewer && isVanished(target)) {
            viewer.connection.send(new ClientboundRemoveEntitiesPacket(target.getId()));
        }
    }

    private static void onLoggedIn(PlayerEvent.PlayerLoggedInEvent event) {
        if (!(event.getEntity() instanceof ServerPlayer joined)) return;
        MinecraftServer server = joined.getServer();
        if (server == null) return;
        for (ServerPlayer other : server.getPlayerList().getPlayers()) {
            if (other != joined && isVanished(other)) {
                hideFrom(joined, other);
            }
        }
    }

    private static void onLoggedOut(PlayerEvent.PlayerLoggedOutEvent event) {
        if (event.getEntity() instanceof ServerPlayer player) {
            VANISHED.remove(player.getUUID());
        }
    }

    private static void onRespawn(PlayerEvent.PlayerRespawnEvent event) {
        if (!(event.getEntity() instanceof ServerPlayer player)) return;
        if (!isVanished(player)) return;
        MinecraftServer server = player.getServer();
        if (server != null) hide(server, player);
    }

    private static void onChangedDimension(PlayerEvent.PlayerChangedDimensionEvent event) {
        if (!(event.getEntity() instanceof ServerPlayer player)) return;
        if (!isVanished(player)) return;
        MinecraftServer server = player.getServer();
        if (server != null) hide(server, player);
    }

    private static void onChangeTarget(LivingChangeTargetEvent event) {
        if (isVanished(event.getNewAboutToBeSetTarget())) {
            event.setCanceled(true);
        }
    }
}
