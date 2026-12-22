package ru.asymptote.admin;

import com.mojang.brigadier.CommandDispatcher;
import com.mojang.brigadier.arguments.IntegerArgumentType;
import com.mojang.brigadier.arguments.StringArgumentType;
import com.mojang.brigadier.context.CommandContext;
import com.mojang.brigadier.exceptions.CommandSyntaxException;
import com.mojang.brigadier.suggestion.SuggestionProvider;
import net.minecraft.ChatFormatting;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.commands.Commands;
import net.minecraft.commands.SharedSuggestionProvider;
import net.minecraft.commands.arguments.EntityArgument;
import net.minecraft.network.chat.Component;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;
import net.neoforged.neoforge.event.RegisterCommandsEvent;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

public final class AdminCommands {
    private static final SuggestionProvider<CommandSourceStack> PLAYER_SUGGESTIONS = (context, builder) ->
            SharedSuggestionProvider.suggest(context.getSource().getServer().getPlayerList().getPlayerNamesArray(), builder);

    private static final SuggestionProvider<CommandSourceStack> ROLE_SUGGESTIONS = (context, builder) -> {
        for (AdminRole role : AdminRole.values()) builder.suggest(role.id());
        return builder.buildFuture();
    };

    private static final SuggestionProvider<CommandSourceStack> RESTART_SECONDS_SUGGESTIONS = (context, builder) -> {
        for (String value : new String[]{"0", "5", "10", "30", "60"}) builder.suggest(value);
        return builder.buildFuture();
    };

    private AdminCommands() {
    }

    private static boolean isModerator(CommandSourceStack source) {
        return AdminPermissions.can(source, AdminRole.MODERATOR);
    }

    private static boolean isOwner(CommandSourceStack source) {
        return AdminPermissions.can(source, AdminRole.OWNER);
    }

    public static void onRegisterCommands(RegisterCommandsEvent event) {
        CommandDispatcher<CommandSourceStack> dispatcher = event.getDispatcher();
        dispatcher.register(
                Commands.literal("as")
                        .requires(source -> isModerator(source) || canClaim(source))
                        .executes(AdminCommands::help)
                        .then(Commands.literal("help").executes(AdminCommands::help))
                        .then(Commands.literal("claim")
                                .requires(AdminCommands::canClaim)
                                .executes(AdminCommands::claim))
                        .then(Commands.literal("tps")
                                .requires(AdminCommands::isModerator)
                                .executes(AdminCommands::tps))
                        .then(Commands.literal("status")
                                .requires(AdminCommands::isModerator)
                                .executes(WorldCommands::status))
                        .then(Commands.literal("broadcast")
                                .requires(AdminCommands::isModerator)
                                .then(Commands.argument("message", StringArgumentType.greedyString())
                                        .executes(AdminCommands::broadcast)))
                        .then(Commands.literal("whois")
                                .requires(AdminCommands::isModerator)
                                .then(Commands.argument("player", EntityArgument.player())
                                        .executes(AdminCommands::whois)))
                        .then(Commands.literal("vanish")
                                .requires(AdminCommands::isModerator)
                                .executes(context -> toggleVanish(context, null))
                                .then(Commands.argument("player", EntityArgument.player())
                                        .requires(AdminCommands::isOwner)
                                        .executes(context -> toggleVanish(context, EntityArgument.getPlayer(context, "player")))))
                        .then(WorldCommands.difficultyNode())
                        .then(WorldCommands.mobsNode())
                        .then(WorldCommands.gameruleNode())
                        .then(WorldCommands.weatherNode())
                        .then(WorldCommands.timeNode())
                        .then(WorldCommands.pvpNode())
                        .then(Commands.literal("server")
                                .requires(AdminCommands::isOwner)
                                .then(Commands.literal("reload")
                                        .executes(context -> ServerRestart.scheduleFromCommand(context, 5))
                                        .then(Commands.literal("cancel").executes(ServerRestart::cancelFromCommand))
                                        .then(Commands.argument("seconds", IntegerArgumentType.integer(0, 300))
                                                .suggests(RESTART_SECONDS_SUGGESTIONS)
                                                .executes(context -> ServerRestart.scheduleFromCommand(context, IntegerArgumentType.getInteger(context, "seconds")))))
                                .then(Commands.literal("reloaddata").executes(AdminCommands::reloadData)))
                        .then(Commands.literal("admin")
                                .requires(AdminCommands::isOwner)
                                .then(Commands.literal("add")
                                        .then(Commands.argument("player", StringArgumentType.word()).suggests(PLAYER_SUGGESTIONS)
                                                .then(Commands.argument("role", StringArgumentType.word()).suggests(ROLE_SUGGESTIONS)
                                                        .executes(AdminCommands::addAdmin))))
                                .then(Commands.literal("remove")
                                        .then(Commands.argument("player", StringArgumentType.word()).suggests(PLAYER_SUGGESTIONS)
                                                .executes(AdminCommands::removeAdmin)))
                                .then(Commands.literal("list").executes(AdminCommands::listAdmins)))
        );
    }

    /**
     * Allows the host of a singleplayer world to bootstrap admin access without opening LAN cheats,
     * but only while the admin list is still empty. Dedicated servers never match this check.
     */
    private static boolean canClaim(CommandSourceStack source) {
        if (!(source.getEntity() instanceof ServerPlayer player)) return false;
        MinecraftServer server = source.getServer();
        return server.isSingleplayerOwner(player.getGameProfile()) && AdminData.admins().isEmpty();
    }

    private static int claim(CommandContext<CommandSourceStack> context) {
        CommandSourceStack source = context.getSource();
        if (!canClaim(source) || !(source.getEntity() instanceof ServerPlayer player)) {
            source.sendFailure(Component.literal("Команда доступна только владельцу одиночного мира, пока список админов пуст."));
            return 0;
        }
        AdminData.upsertAdmin(player.getUUID(), player.getGameProfile().getName(), AdminRole.OWNER);
        source.sendSuccess(() -> Component.literal("Админка включена: вы назначены владельцем.").withStyle(ChatFormatting.GREEN), true);
        return 1;
    }

    private static int help(CommandContext<CommandSourceStack> context) {
        CommandSourceStack source = context.getSource();
        AdminRole role = AdminPermissions.roleOf(source);
        source.sendSuccess(() -> Component.literal("Asymptote Admin — команды:").withStyle(ChatFormatting.GOLD), false);
        List<String> lines = new ArrayList<>();
        if (canClaim(source)) {
            lines.add("/as claim — включить админку в своём одиночном мире (пока админов нет)");
        }
        if (role != null) {
            lines.add("/as help — этот список");
            lines.add("/as whois <ник> — информация об игроке");
            lines.add("/as tps — TPS, MSPT и память сервера");
            lines.add("/as status — сложность, мобы, погода, время и другие настройки");
            lines.add("/as broadcast <текст> — объявление всем игрокам");
            lines.add("/as vanish [ник] — скрыть себя (или игрока): невидимость для игроков, бессмертие, полёт; админы видят, чат/смерти/достижения/вход/выход — только им");
        }
        if (role != null && role.atLeast(AdminRole.OWNER)) {
            lines.add("/as difficulty [peaceful|easy|normal|hard] — сложность мира");
            lines.add("/as mobs [on|off] — включить/выключить спавн мобов");
            lines.add("/as gamerule <правило> [значение] — посмотреть/изменить правило мира");
            lines.add("/as weather <clear|rain|thunder> [время] — погода");
            lines.add("/as time <set|add|query> ... — время суток");
            lines.add("/as pvp [on|off] — включить/выключить PvP");
            lines.add("/as server reload [секунды] — перезапустить сервер (только выделенный сервер)");
            lines.add("/as server reload cancel — отменить запланированный перезапуск");
            lines.add("/as server reloaddata — перечитать данные админов с диска");
            lines.add("/as admin add <ник> <owner|moderator> — выдать роль");
            lines.add("/as admin remove <ник> — забрать роль");
            lines.add("/as admin list — список админов");
        }
        for (String line : lines) {
            source.sendSuccess(() -> Component.literal(line).withStyle(ChatFormatting.GRAY), false);
        }
        return 1;
    }

    private static int toggleVanish(CommandContext<CommandSourceStack> context, ServerPlayer explicitTarget) {
        CommandSourceStack source = context.getSource();
        ServerPlayer target = explicitTarget != null ? explicitTarget : source.getPlayer();
        if (target == null) {
            source.sendFailure(Component.literal("Укажите игрока: /as vanish <ник>"));
            return 0;
        }
        boolean nowHidden = VanishManager.toggle(source.getServer(), target);
        if (explicitTarget == null || target == source.getPlayer()) {
            target.sendSystemMessage(Component.literal(nowHidden
                            ? "Вы скрыты с сервера (vanish включён)."
                            : "Вы снова видны игрокам (vanish выключен).")
                    .withStyle(nowHidden ? ChatFormatting.GREEN : ChatFormatting.YELLOW));
            if (source.getEntity() == null) {
                source.sendSuccess(() -> Component.literal("Игрок " + target.getGameProfile().getName()
                        + (nowHidden ? " скрыт (vanish включён)." : " снова виден (vanish выключен).")).withStyle(ChatFormatting.GREEN), false);
            }
        } else {
            target.sendSystemMessage(Component.literal(nowHidden
                            ? "Администратор скрыл вас с сервера (vanish включён)."
                            : "Администратор снова показал вас игрокам (vanish выключен).")
                    .withStyle(ChatFormatting.YELLOW));
            source.sendSuccess(() -> Component.literal("Игрок " + target.getGameProfile().getName()
                    + (nowHidden ? " скрыт (vanish включён)." : " снова виден (vanish выключен).")).withStyle(ChatFormatting.GREEN), false);
        }
        return 1;
    }

    private static int whois(CommandContext<CommandSourceStack> context) throws CommandSyntaxException {
        CommandSourceStack source = context.getSource();
        ServerPlayer target = EntityArgument.getPlayer(context, "player");
        int ping = target.connection.latency();
        String ip = target.getIpAddress();
        String dimension = target.level().dimension().location().toString();
        String gameMode = target.gameMode.getGameModeForPlayer().getName();

        source.sendSuccess(() -> Component.literal("Игрок: " + target.getGameProfile().getName()).withStyle(ChatFormatting.GOLD), false);
        source.sendSuccess(() -> Component.literal("UUID: " + target.getUUID()), false);
        source.sendSuccess(() -> Component.literal(String.format(Locale.ROOT, "IP: %s | Пинг: %d мс", ip, ping)), false);
        source.sendSuccess(() -> Component.literal(String.format(Locale.ROOT, "Режим: %s | Измерение: %s", gameMode, dimension)), false);
        source.sendSuccess(() -> Component.literal(String.format(Locale.ROOT, "Координаты: %.1f, %.1f, %.1f", target.getX(), target.getY(), target.getZ())), false);
        source.sendSuccess(() -> Component.literal(String.format(Locale.ROOT, "Здоровье: %.1f/%.1f | Еда: %d/20",
                target.getHealth(), target.getMaxHealth(), target.getFoodData().getFoodLevel())), false);
        return 1;
    }

    private static int tps(CommandContext<CommandSourceStack> context) {
        CommandSourceStack source = context.getSource();
        MinecraftServer server = source.getServer();
        double averageMs = TpsTracker.averageMs();
        double tps = TpsTracker.tps();
        Runtime runtime = Runtime.getRuntime();
        long usedMb = (runtime.totalMemory() - runtime.freeMemory()) / 1024L / 1024L;
        long maxMb = runtime.maxMemory() / 1024L / 1024L;
        int online = server.getPlayerList().getPlayerCount();
        int maxPlayers = server.getPlayerList().getMaxPlayers();
        source.sendSuccess(() -> Component.literal(String.format(Locale.ROOT,
                "TPS: %.2f | MSPT: %.1f мс | Онлайн: %d/%d | Память: %d/%d МБ",
                tps, averageMs, online, maxPlayers, usedMb, maxMb)).withStyle(ChatFormatting.GOLD), false);
        return 1;
    }

    private static int broadcast(CommandContext<CommandSourceStack> context) {
        CommandSourceStack source = context.getSource();
        String message = StringArgumentType.getString(context, "message").trim();
        if (message.isEmpty()) {
            source.sendFailure(Component.literal("Текст объявления не может быть пустым."));
            return 0;
        }
        Component out = Component.literal("[Asymptote] ").withStyle(ChatFormatting.GOLD, ChatFormatting.BOLD)
                .append(Component.literal(message).withStyle(ChatFormatting.WHITE));
        source.getServer().getPlayerList().broadcastSystemMessage(out, false);
        source.sendSuccess(() -> Component.literal("Объявление отправлено.").withStyle(ChatFormatting.GREEN), false);
        return 1;
    }

    private static int reloadData(CommandContext<CommandSourceStack> context) {
        CommandSourceStack source = context.getSource();
        AdminData.reload(source.getServer());
        source.sendSuccess(() -> Component.literal("Данные перечитаны с диска. Админов: " + AdminData.admins().size() + ".")
                .withStyle(ChatFormatting.GREEN), true);
        return 1;
    }

    private static int addAdmin(CommandContext<CommandSourceStack> context) {
        CommandSourceStack source = context.getSource();
        String rawName = StringArgumentType.getString(context, "player");
        String rawRole = StringArgumentType.getString(context, "role");
        AdminRole role = AdminRole.byId(rawRole);
        if (role == null) {
            source.sendFailure(Component.literal("Неизвестная роль «" + rawRole + "». Доступны: owner, moderator."));
            return 0;
        }
        MinecraftServer server = source.getServer();
        ServerPlayer online = server.getPlayerList().getPlayerByName(rawName);
        UUID uuid;
        String name;
        if (online != null) {
            uuid = online.getUUID();
            name = online.getGameProfile().getName();
        } else if (!server.usesAuthentication()) {
            name = rawName;
            uuid = AdminData.offlineUuid(rawName);
        } else {
            source.sendFailure(Component.literal("Игрок не в сети. На сервере с online-mode=true добавляйте только онлайн-игроков."));
            return 0;
        }
        AdminData.upsertAdmin(uuid, name, role);
        source.sendSuccess(() -> Component.literal("Игрок " + name + " назначен: " + role.displayName()
                + " (UUID: " + uuid + ").").withStyle(ChatFormatting.GREEN), true);
        return 1;
    }

    private static int removeAdmin(CommandContext<CommandSourceStack> context) {
        CommandSourceStack source = context.getSource();
        String rawName = StringArgumentType.getString(context, "player");
        if (!AdminData.removeAdmin(source.getServer(), rawName)) {
            source.sendFailure(Component.literal("Игрок «" + rawName + "» не найден в списке админов."));
            return 0;
        }
        source.sendSuccess(() -> Component.literal("Игрок " + rawName + " больше не администратор.").withStyle(ChatFormatting.GREEN), true);
        return 1;
    }

    private static int listAdmins(CommandContext<CommandSourceStack> context) {
        CommandSourceStack source = context.getSource();
        List<AdminEntry> admins = AdminData.admins().stream()
                .sorted(Comparator.comparing(AdminEntry::getName, String.CASE_INSENSITIVE_ORDER))
                .toList();
        if (admins.isEmpty()) {
            source.sendSuccess(() -> Component.literal("Список админов пуст. Консоль сервера всегда имеет полный доступ."), false);
            return 1;
        }
        source.sendSuccess(() -> Component.literal("Админы (" + admins.size() + "):").withStyle(ChatFormatting.GOLD), false);
        for (AdminEntry entry : admins) {
            source.sendSuccess(() -> Component.literal(" - " + entry.getName() + " · " + entry.getRole().displayName()
                    + " · " + entry.getUuid()).withStyle(ChatFormatting.GRAY), false);
        }
        return 1;
    }
}
