package ru.commconfig.admin;

import com.mojang.datafixers.util.Pair;
import net.minecraft.ChatFormatting;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.contents.TranslatableContents;
import net.minecraft.network.protocol.game.ClientboundAddEntityPacket;
import net.minecraft.network.protocol.game.ClientboundPlayerInfoRemovePacket;
import net.minecraft.network.protocol.game.ClientboundPlayerInfoUpdatePacket;
import net.minecraft.network.protocol.game.ClientboundRemoveEntitiesPacket;
import net.minecraft.network.protocol.game.ClientboundRotateHeadPacket;
import net.minecraft.network.protocol.game.ClientboundSetEntityDataPacket;
import net.minecraft.network.protocol.game.ClientboundSetEquipmentPacket;
import net.minecraft.network.protocol.game.ClientboundSetPassengersPacket;
import net.minecraft.network.syncher.SynchedEntityData;
import net.minecraft.resources.ResourceKey;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.util.Mth;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.EquipmentSlot;
import net.minecraft.world.entity.Mob;
import net.minecraft.world.entity.player.Abilities;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.GameType;
import net.minecraft.world.level.Level;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.ServerChatEvent;
import net.neoforged.neoforge.event.entity.living.LivingChangeTargetEvent;
import net.neoforged.neoforge.event.entity.living.LivingDamageEvent;
import net.neoforged.neoforge.event.entity.living.LivingIncomingDamageEvent;
import net.neoforged.neoforge.event.entity.living.LivingKnockBackEvent;
import net.neoforged.neoforge.event.entity.player.PlayerEvent;
import net.neoforged.neoforge.event.tick.ServerTickEvent;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * "Vanish" for owners:
 * <ul>
 *     <li>the vanished player is invisible (tab list, entity) for regular players, owners still see them;</li>
 *     <li>mobs ignore them and they take no damage or knockback;</li>
 *     <li>they can fly without switching to creative mode;</li>
 *     <li>their chat, death, advancement and real join/leave messages are delivered to owners only;</li>
 *     <li>toggling vanish announces a fake public leave/join line to all players and the console;</li>
 *     <li>the state survives a logout during the same server session.</li>
 * </ul>
 */
public final class VanishManager {
    /** How often hidden packets are re-sent to non-owner viewers (in ticks). */
    private static final int ENFORCE_INTERVAL = 5;

    /** UUID of a vanished player -> state captured when vanish was enabled. */
    private static final Map<UUID, VanishState> VANISHED = new ConcurrentHashMap<>();
    /** Target UUID -> viewer UUIDs that still have to receive the entity add packet once in range. */
    private static final Map<UUID, Set<UUID>> PENDING_SHOW = new ConcurrentHashMap<>();
    /** UUID -> original mayfly value for vanished players whose owner role was revoked while offline. */
    private static final Map<UUID, Boolean> PENDING_FLIGHT_RESTORE = new ConcurrentHashMap<>();
    /** Removed owners whose next login must be put into survival mode. */
    private static final Set<UUID> PENDING_SURVIVAL = ConcurrentHashMap.newKeySet();
    private static int tickCounter;

    private VanishManager() {
    }

    public static void register() {
        NeoForge.EVENT_BUS.addListener(VanishManager::onStartTracking);
        NeoForge.EVENT_BUS.addListener(VanishManager::onLoggedIn);
        NeoForge.EVENT_BUS.addListener(VanishManager::onRespawn);
        NeoForge.EVENT_BUS.addListener(VanishManager::onChangedDimension);
        NeoForge.EVENT_BUS.addListener(VanishManager::onChangeTarget);
        NeoForge.EVENT_BUS.addListener(VanishManager::onIncomingDamage);
        NeoForge.EVENT_BUS.addListener(VanishManager::onDamagePre);
        NeoForge.EVENT_BUS.addListener(VanishManager::onKnockBack);
        NeoForge.EVENT_BUS.addListener(VanishManager::onChat);
        NeoForge.EVENT_BUS.addListener(VanishManager::onServerTick);
    }

    public static void clear() {
        VANISHED.clear();
        PENDING_SHOW.clear();
        PENDING_FLIGHT_RESTORE.clear();
        PENDING_SURVIVAL.clear();
        tickCounter = 0;
    }

    public static boolean isVanished(Entity entity) {
        return entity instanceof Player player && VANISHED.containsKey(player.getUUID());
    }

    /**
     * @return {@code true} if the player is now hidden, {@code false} if they became visible again.
     */
    public static boolean toggle(MinecraftServer server, ServerPlayer target) {
        VanishState previous = VANISHED.remove(target.getUUID());
        if (previous != null) {
            disable(server, target, previous);
            return false;
        }
        Abilities abilities = target.getAbilities();
        VANISHED.put(target.getUUID(), new VanishState(target.getDisplayName().getString(), abilities.mayfly,
                target.serverLevel().dimension(), target.getX(), target.getY(), target.getZ(),
                target.getYRot(), target.getXRot()));
        hide(server, target);
        broadcastPresence(server, target, "multiplayer.player.left");
        return true;
    }

    private static void disable(MinecraftServer server, ServerPlayer target, VanishState previous) {
        // Creative and spectator are allowed only together with vanish: leaving vanish drops back to survival.
        GameType gameType = target.gameMode.getGameModeForPlayer();
        boolean wasPrivilegedMode = gameType == GameType.CREATIVE || gameType == GameType.SPECTATOR;
        if (wasPrivilegedMode) {
            forceSurvival(target);
        }
        restoreFlight(target, wasPrivilegedMode ? false : previous.mayflyBefore);
        teleportBack(server, target, previous);
        show(server, target);
        broadcastPresence(server, target, "multiplayer.player.joined");
    }

    /**
     * Announces a fake vanilla leave/join line to every player and the console when vanish is toggled.
     * Unlike the real join/leave messages of a vanished player these are intentionally public.
     */
    private static void broadcastPresence(MinecraftServer server, ServerPlayer target, String translationKey) {
        if (server == null) return;
        Component message = Component.translatable(translationKey, target.getDisplayName()).withStyle(ChatFormatting.YELLOW);
        server.sendSystemMessage(message);
        for (ServerPlayer viewer : server.getPlayerList().getPlayers()) {
            viewer.sendSystemMessage(message, false);
        }
    }

    /**
     * Returns the player to the dimension and position where vanish was enabled.
     * {@code connection.resetPosition()} updates the server's "good" position immediately, so the client's
     * first movement packet after the teleport does not trigger a "moved too quickly!" warning in the log.
     */
    private static void teleportBack(MinecraftServer server, ServerPlayer target, VanishState previous) {
        if (server == null || previous.dimension == null) return;
        ServerLevel level = server.getLevel(previous.dimension);
        if (level == null) return;
        target.teleportTo(level, previous.x, previous.y, previous.z, Set.of(), previous.yRot, previous.xRot);
        target.connection.resetPosition();
    }

    private static void forceSurvival(ServerPlayer player) {
        if (player.gameMode.getGameModeForPlayer() != GameType.SURVIVAL) {
            player.setGameMode(GameType.SURVIVAL);
        }
        Abilities abilities = player.getAbilities();
        if (abilities.mayfly || abilities.flying) {
            abilities.mayfly = false;
            abilities.flying = false;
            player.onUpdateAbilities();
        }
    }

    /**
     * Turns vanish off for a player who just lost the owner role, restoring visibility and flight.
     */
    public static void revokeVanish(MinecraftServer server, ServerPlayer target) {
        if (server == null || target == null) return;
        VanishState previous = VANISHED.remove(target.getUUID());
        if (previous == null) return;
        PENDING_FLIGHT_RESTORE.remove(target.getUUID());
        disable(server, target, previous);
    }

    /**
     * Clears vanish for owners removed from the admin list, both online and offline.
     * Without this a demoted vanished player would stay invisible, immortal and able to fly.
     */
    public static void onOwnerRoleRevoked(MinecraftServer server, Collection<UUID> revokedIds) {
        if (server == null || revokedIds == null || revokedIds.isEmpty()) return;
        for (UUID id : revokedIds) {
            ServerPlayer online = server.getPlayerList().getPlayer(id);
            if (online != null) {
                revokeVanish(server, online);
                forceSurvival(online);
                continue;
            }
            VanishState previous = VANISHED.remove(id);
            PENDING_SHOW.remove(id);
            if (previous != null) {
                PENDING_FLIGHT_RESTORE.put(id, previous.mayflyBefore);
            }
            PENDING_SURVIVAL.add(id);
        }
    }

    /**
     * Makes the vanished player invisible to every non-owner viewer and re-applies vanish effects.
     */
    private static void hide(MinecraftServer server, ServerPlayer target) {
        PENDING_SHOW.remove(target.getUUID());
        applyFlight(target);
        for (ServerPlayer viewer : server.getPlayerList().getPlayers()) {
            if (viewer == target || canSeeVanished(viewer)) continue;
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
            if (viewer == target || canSeeVanished(viewer)) continue;
            showTo(viewer, target);
        }
    }

    private static void showTo(ServerPlayer viewer, ServerPlayer target) {
        viewer.connection.send(ClientboundPlayerInfoUpdatePacket.createPlayerInitializing(List.of(target)));
        if (viewer.level() != target.level()) return;
        if (isWithinTrackingRange(viewer, target)) {
            showEntityTo(viewer, target);
        } else {
            PENDING_SHOW.computeIfAbsent(target.getUUID(), ignored -> ConcurrentHashMap.newKeySet()).add(viewer.getUUID());
        }
    }

    /**
     * Re-applies vanish visibility after a player's owner role changed (granted, removed or reloaded).
     * Owners start seeing vanished players immediately and demoted players stop seeing them,
     * without waiting for a re-login.
     */
    public static void refreshVisibility(MinecraftServer server, ServerPlayer viewer) {
        if (viewer == null || server == null) return;
        boolean seesVanished = canSeeVanished(viewer);
        for (ServerPlayer target : server.getPlayerList().getPlayers()) {
            if (target == viewer || !isVanished(target)) continue;
            if (seesVanished) {
                showTo(viewer, target);
            } else {
                hideFrom(viewer, target);
            }
        }
    }

    public static void refreshAll(MinecraftServer server) {
        if (server == null) return;
        for (ServerPlayer viewer : server.getPlayerList().getPlayers()) {
            refreshVisibility(server, viewer);
        }
    }

    private static void hideFrom(ServerPlayer viewer, ServerPlayer target) {
        viewer.connection.send(new ClientboundPlayerInfoRemovePacket(List.of(target.getUUID())));
        viewer.connection.send(new ClientboundRemoveEntitiesPacket(target.getId()));
    }

    private static void showEntityTo(ServerPlayer viewer, ServerPlayer target) {
        viewer.connection.send(new ClientboundRemoveEntitiesPacket(target.getId()));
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

    /**
     * Some vanilla packets (server info updates, chunk tracking, re-login) can re-add a player to
     * the client. Re-sending the removal packets a few times per second keeps vanished players
     * hidden from non-owners regardless of what re-added them.
     */
    private static void onServerTick(ServerTickEvent.Post event) {
        MinecraftServer server = event.getServer();
        if (VANISHED.isEmpty() && PENDING_SHOW.isEmpty()) return;

        // Flight can be dropped by a game mode change, so keep it applied while vanished.
        if (!VANISHED.isEmpty()) {
            for (ServerPlayer player : server.getPlayerList().getPlayers()) {
                if (isVanished(player)) applyFlight(player);
            }
        }

        if (++tickCounter % ENFORCE_INTERVAL != 0) return;
        List<ServerPlayer> players = server.getPlayerList().getPlayers();

        if (!VANISHED.isEmpty()) {
            for (ServerPlayer target : players) {
                if (!isVanished(target)) continue;
                for (ServerPlayer viewer : players) {
                    if (viewer == target || canSeeVanished(viewer)) continue;
                    viewer.connection.send(new ClientboundPlayerInfoRemovePacket(List.of(target.getUUID())));
                    if (viewer.level() == target.level()) {
                        viewer.connection.send(new ClientboundRemoveEntitiesPacket(target.getId()));
                    }
                }
            }
        }

        if (!PENDING_SHOW.isEmpty()) {
            Iterator<Map.Entry<UUID, Set<UUID>>> iterator = PENDING_SHOW.entrySet().iterator();
            while (iterator.hasNext()) {
                Map.Entry<UUID, Set<UUID>> entry = iterator.next();
                ServerPlayer target = server.getPlayerList().getPlayer(entry.getKey());
                if (target == null || isVanished(target)) {
                    iterator.remove();
                    continue;
                }
                entry.getValue().removeIf(viewerId -> {
                    ServerPlayer viewer = server.getPlayerList().getPlayer(viewerId);
                    if (viewer == null || viewer == target || canSeeVanished(viewer)) return true;
                    if (viewer.level() == target.level() && isWithinTrackingRange(viewer, target)) {
                        showEntityTo(viewer, target);
                        return true;
                    }
                    return false;
                });
                if (entry.getValue().isEmpty()) iterator.remove();
            }
        }
    }

    private static void onStartTracking(PlayerEvent.StartTracking event) {
        if (!(event.getEntity() instanceof ServerPlayer viewer)) return;
        if (canSeeVanished(viewer)) return;
        if (event.getTarget() instanceof ServerPlayer target && target != viewer && isVanished(target)) {
            hideFrom(viewer, target);
        }
    }

    private static void onLoggedIn(PlayerEvent.PlayerLoggedInEvent event) {
        if (!(event.getEntity() instanceof ServerPlayer joined)) return;
        MinecraftServer server = joined.getServer();
        if (server == null) return;
        Boolean restoreMayfly = PENDING_FLIGHT_RESTORE.remove(joined.getUUID());
        if (restoreMayfly != null) {
            restoreFlight(joined, restoreMayfly);
        }
        if (PENDING_SURVIVAL.remove(joined.getUUID())) {
            forceSurvival(joined);
        }
        boolean joinedSeesVanished = canSeeVanished(joined);
        for (ServerPlayer other : server.getPlayerList().getPlayers()) {
            if (other == joined) continue;
            if (isVanished(other) && !joinedSeesVanished) {
                hideFrom(joined, other);
            }
            if (isVanished(joined) && !canSeeVanished(other)) {
                hideFrom(other, joined);
            }
        }
        if (isVanished(joined)) {
            // Re-apply vanish effects after re-login (the state survives logout within one server session).
            hide(server, joined);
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

    private static void onIncomingDamage(LivingIncomingDamageEvent event) {
        if (isVanished(event.getEntity())) {
            event.setCanceled(true);
        }
    }

    /** Backup for damage that reaches the health-application stage without the incoming event. */
    private static void onDamagePre(LivingDamageEvent.Pre event) {
        if (isVanished(event.getEntity())) {
            event.setNewDamage(0.0F);
        }
    }

    private static void onKnockBack(LivingKnockBackEvent event) {
        if (isVanished(event.getEntity())) {
            event.setCanceled(true);
        }
    }

    // ---- Flight without creative mode ----

    private static void applyFlight(ServerPlayer player) {
        Abilities abilities = player.getAbilities();
        if (!abilities.mayfly) {
            abilities.mayfly = true;
            player.onUpdateAbilities();
        }
    }

    private static void restoreFlight(ServerPlayer player, boolean mayflyBefore) {
        Abilities abilities = player.getAbilities();
        boolean mayfly = mayflyBefore || player.isCreative() || player.isSpectator();
        boolean changed = false;
        if (abilities.mayfly != mayfly) {
            abilities.mayfly = mayfly;
            changed = true;
        }
        if (!mayfly && abilities.flying) {
            abilities.flying = false;
            changed = true;
        }
        if (changed) player.onUpdateAbilities();
    }

    // ---- Hidden chat and system messages ----

    private static void onChat(ServerChatEvent event) {
        ServerPlayer sender = event.getPlayer();
        if (!isVanished(sender)) return;
        event.setCanceled(true);
        MinecraftServer server = sender.getServer();
        if (server == null) return;
        Component line = Component.translatable("chat.type.text", sender.getDisplayName(), event.getMessage());
        sendToStaff(server, sender, line);
    }

    /**
     * Delivers a chat line to the console and only to owners (and the sender themselves).
     */
    private static void sendToStaff(MinecraftServer server, ServerPlayer sender, Component line) {
        server.sendSystemMessage(line);
        for (ServerPlayer viewer : server.getPlayerList().getPlayers()) {
            if (viewer == sender || canSeeVanished(viewer)) {
                viewer.sendSystemMessage(line, false);
            }
        }
    }

    /**
     * @return {@code true} for owners: only they see a vanished player and vanish-related messages.
     */
    public static boolean canSeeVanished(ServerPlayer player) {
        return AdminPermissions.can(player.createCommandSourceStack(), AdminRole.OWNER);
    }

    /**
     * Called by the {@code PlayerList} mixin before a system message is broadcast to everyone.
     * Returns {@code true} when the message is about a vanished player (join, leave, death or
     * advancement) and therefore must be delivered to owners only.
     */
    public static boolean shouldHideSystemMessage(Component message) {
        if (VANISHED.isEmpty() || message == null) return false;
        if (!(message.getContents() instanceof TranslatableContents translatable)) return false;
        String key = translatable.getKey();
        boolean relevant = key.startsWith("death.")
                || key.equals("multiplayer.player.joined")
                || key.equals("multiplayer.player.joined.renamed")
                || key.equals("multiplayer.player.left")
                || key.startsWith("chat.type.advancement.");
        if (!relevant) return false;
        return referencesVanished(translatable.getArgs());
    }

    private static boolean referencesVanished(Object[] args) {
        if (args == null) return false;
        for (Object arg : args) {
            if (arg instanceof Component component && referencesVanished(component)) {
                return true;
            }
        }
        return false;
    }

    private static boolean referencesVanished(Component component) {
        String text = component.getString();
        for (VanishState state : VANISHED.values()) {
            if (state.displayName.equals(text)) return true;
        }
        for (Component sibling : component.getSiblings()) {
            if (referencesVanished(sibling)) return true;
        }
        if (component.getContents() instanceof TranslatableContents nested) {
            return referencesVanished(nested.getArgs());
        }
        return false;
    }

    private static final class VanishState {
        private final String displayName;
        private final boolean mayflyBefore;
        private final ResourceKey<Level> dimension;
        private final double x;
        private final double y;
        private final double z;
        private final float yRot;
        private final float xRot;

        private VanishState(String displayName, boolean mayflyBefore, ResourceKey<Level> dimension,
                            double x, double y, double z, float yRot, float xRot) {
            this.displayName = displayName;
            this.mayflyBefore = mayflyBefore;
            this.dimension = dimension;
            this.x = x;
            this.y = y;
            this.z = z;
            this.yRot = yRot;
            this.xRot = xRot;
        }
    }
}
