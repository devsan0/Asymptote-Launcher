package ru.asymptote.admin;

import net.minecraft.commands.CommandSourceStack;
import net.minecraft.server.level.ServerPlayer;

public final class AdminPermissions {
    private AdminPermissions() {
    }

    /**
     * Console/command blocks have no entity and are always treated as the owner.
     * Players get their role from the mod's own admin list; vanilla op level 4
     * is also accepted as the owner so the server operator cannot lock themselves out.
     */
    public static AdminRole roleOf(CommandSourceStack source) {
        if (source.getEntity() == null) return AdminRole.OWNER;

        if (source.getEntity() instanceof ServerPlayer player) {
            AdminRole custom = AdminData.roleOf(player);
            if (custom != null) return custom;
        }

        if (source.hasPermission(4)) return AdminRole.OWNER;
        return null;
    }

    public static boolean can(CommandSourceStack source, AdminRole required) {
        AdminRole role = roleOf(source);
        return role != null && role.atLeast(required);
    }
}
