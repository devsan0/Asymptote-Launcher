package ru.commconfig.admin;

import java.util.Locale;

public enum AdminRole {
    OWNER("owner", "владелец", 2),
    /** Legacy role from 0.1.5 and earlier; migrated to {@link #OWNER} when the admin list is loaded. */
    @Deprecated
    MODERATOR("moderator", "модератор", 1);

    private final String id;
    private final String displayName;
    private final int weight;

    AdminRole(String id, String displayName, int weight) {
        this.id = id;
        this.displayName = displayName;
        this.weight = weight;
    }

    public String id() {
        return id;
    }

    public String displayName() {
        return displayName;
    }

    public boolean atLeast(AdminRole required) {
        return this.weight >= required.weight;
    }

    public static AdminRole byId(String value) {
        if (value == null) return null;
        String normalized = value.trim().toLowerCase(Locale.ROOT);
        for (AdminRole role : values()) {
            if (role == MODERATOR) continue;
            if (role.id.equals(normalized)) return role;
        }
        return null;
    }
}
