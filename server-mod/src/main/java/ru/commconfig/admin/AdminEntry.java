package ru.commconfig.admin;

import java.util.UUID;

public final class AdminEntry {
    private UUID uuid;
    private String name;
    private AdminRole role;

    public AdminEntry() {
    }

    public AdminEntry(UUID uuid, String name, AdminRole role) {
        this.uuid = uuid;
        this.name = name;
        this.role = role;
    }

    public UUID getUuid() {
        return uuid;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public AdminRole getRole() {
        return role;
    }

    public void setRole(AdminRole role) {
        this.role = role;
    }
}
