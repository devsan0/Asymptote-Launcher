package ru.commconfig.admin;

import net.minecraft.commands.CommandSourceStack;
import net.minecraft.server.level.ServerPlayer;

public final class AdminPermissions {
    private AdminPermissions() {
    }

    /**
     * Console and command blocks have no entity and are always treated as the owner.
     * Players get owner rights ONLY from the mod's own admin list: being the singleplayer
     * host or a vanilla operator (level 4) does not grant access to the mod's commands,
     * vanish visibility or chat.
     */
    public static AdminRole roleOf(CommandSourceStack source) {
        if (source.getEntity() == null) return AdminRole.OWNER;
        if (source.getEntity() instanceof ServerPlayer player) {
            return AdminData.roleOf(player);
        }
        return null;
    }

    public static boolean can(CommandSourceStack source, AdminRole required) {
        AdminRole role = roleOf(source);
        return role != null && role.atLeast(required);
    }
}
