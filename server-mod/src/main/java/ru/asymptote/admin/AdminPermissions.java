package ru.asymptote.admin;

import net.minecraft.commands.CommandSourceStack;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.players.ServerOpListEntry;

public final class AdminPermissions {
    private AdminPermissions() {
    }

    /**
     * Console/command blocks have no entity and are always treated as the owner.
     * Players get the owner role from the mod's own admin list; the host of a singleplayer
     * world and real vanilla operators of level 4 are also accepted as owners.
     * Level-4 permission granted only by "Open to LAN -> Allow Cheats" does NOT count:
     * otherwise every guest of a LAN world would become an owner.
     */
    public static AdminRole roleOf(CommandSourceStack source) {
        if (source.getEntity() == null) return AdminRole.OWNER;

        if (source.getEntity() instanceof ServerPlayer player) {
            AdminRole custom = AdminData.roleOf(player);
            if (custom != null) return custom;

            MinecraftServer server = player.getServer();
            if (server != null) {
                if (server.isSingleplayerOwner(player.getGameProfile())) return AdminRole.OWNER;
                ServerOpListEntry entry = server.getPlayerList().getOps().get(player.getGameProfile());
                if (entry != null && entry.getLevel() >= 4) return AdminRole.OWNER;
            }
        }
        return null;
    }

    public static boolean can(CommandSourceStack source, AdminRole required) {
        AdminRole role = roleOf(source);
        return role != null && role.atLeast(required);
    }
}
