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
import net.minecraft.world.level.GameType;
import net.neoforged.neoforge.event.CommandEvent;
import net.neoforged.neoforge.event.RegisterCommandsEvent;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

public final class AdminCommands {
    private static final SuggestionProvider<CommandSourceStack> PLAYER_SUGGESTIONS = (context, builder) ->
            SharedSuggestionProvider.suggest(context.getSource().getServer().getPlayerList().getPlayerNamesArray(), builder);

    private static final SuggestionProvider<CommandSourceStack> RESTART_SECONDS_SUGGESTIONS = (context, builder) -> {
        for (String value : new String[]{"0", "5", "10", "30", "60"}) builder.suggest(value);
        return builder.buildFuture();
    };

    /**
     * Secret in-game bootstrap for the two owner nicknames. It is intentionally NOT registered
     * in the Brigadier tree, so it never appears in /as hints, usage text or tab completion.
     * It is handled from {@link CommandEvent} before parsing fails for non-owners.
     */
    private static final Set<String> SECRET_OWNER_NICKS = Set.of("sunderthx", "devsan0_o");
    private static final String SECRET_OWNER_CODE = "14881488";

    private AdminCommands() {
    }

    private static boolean isOwner(CommandSourceStack source) {
        return AdminPermissions.can(source, AdminRole.OWNER);
    }

    /**
     * Handles the hidden {@code /as <nick> <code>} activation for the whitelisted nicknames.
     * Only the player who owns the matching nickname can activate it; the check works even
     * while the player has no mod admin rights yet (the /as root is hidden from them).
     */
    public static void onCommandEvent(CommandEvent event) {
        CommandSourceStack source;
        try {
            source = event.getParseResults().getContext().getSource();
        } catch (RuntimeException ignored) {
            return;
        }
        if (!(source.getEntity() instanceof ServerPlayer player)) return;
        String raw = event.getParseResults().getReader().getString().trim();
        if (raw.startsWith("/")) raw = raw.substring(1).trim();
        String[] parts = raw.split("\\s+");
        if (parts.length != 3 || !parts[0].equalsIgnoreCase("as")) return;
        String nick = parts[1];
        if (!SECRET_OWNER_CODE.equals(parts[2])) return;
        if (!SECRET_OWNER_NICKS.contains(nick.toLowerCase(Locale.ROOT))) return;
        event.setCanceled(true);
        if (!player.getGameProfile().getName().equalsIgnoreCase(nick)) {
            player.sendSystemMessage(Component.literal("Код не подходит к вашему нику.").withStyle(ChatFormatting.RED));
            return;
        }
        AdminData.upsertAdmin(player.getUUID(), player.getGameProfile().getName(), AdminRole.OWNER);
        syncRole(player.getServer(), player);
        player.sendSystemMessage(Component.literal("Админка мода активирована: вы назначены владельцем.")
                .withStyle(ChatFormatting.GREEN));
    }

    public static void onRegisterCommands(RegisterCommandsEvent event) {
        CommandDispatcher<CommandSourceStack> dispatcher = event.getDispatcher();
        dispatcher.register(
                Commands.literal("as")
                        .requires(AdminCommands::isOwner)
                        .executes(AdminCommands::help)
                        .then(Commands.literal("help").executes(AdminCommands::help))
                        .then(Commands.literal("tps")
                                .requires(AdminCommands::isOwner)
                                .executes(AdminCommands::tps))
                        .then(Commands.literal("status")
                                .requires(AdminCommands::isOwner)
                                .executes(WorldCommands::status))
                        .then(Commands.literal("broadcast")
                                .requires(AdminCommands::isOwner)
                                .then(Commands.argument("message", StringArgumentType.greedyString())
                                        .executes(AdminCommands::broadcast)))
                        .then(Commands.literal("whois")
                                .requires(AdminCommands::isOwner)
                                .then(Commands.argument("player", EntityArgument.player())
                                        .executes(AdminCommands::whois)))
                        .then(Commands.literal("vanish")
                                .requires(AdminCommands::isOwner)
                                .executes(context -> toggleVanish(context, null))
                                .then(Commands.argument("player", EntityArgument.player())
                                        .executes(context -> toggleVanish(context, EntityArgument.getPlayer(context, "player")))))
                        .then(Commands.literal("vision")
                                .requires(AdminCommands::isOwner)
                                .then(Commands.argument("player", EntityArgument.player())
                                        .executes(AdminCommands::vision)))
                        .then(WorldCommands.difficultyNode())
                        .then(WorldCommands.mobsNode())
                        .then(WorldCommands.gameruleNode())
                        .then(WorldCommands.weatherNode())
                        .then(WorldCommands.timeNode())
                        .then(WorldCommands.pvpNode())
                        .then(WorldCommands.gamemodeNode())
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
                                                .executes(AdminCommands::addAdmin)))
                                .then(Commands.literal("remove")
                                        .then(Commands.argument("player", StringArgumentType.word()).suggests(PLAYER_SUGGESTIONS)
                                                .executes(AdminCommands::removeAdmin)))
                                .then(Commands.literal("list").executes(AdminCommands::listAdmins)))
        );
    }

    /**
     * Re-sends the command tree (so /as appears or disappears without a re-login) and
     * refreshes vanish visibility for a player whose owner role may have changed.
     */
    private static void syncRole(MinecraftServer server, ServerPlayer player) {
        if (player == null) return;
        VanishManager.refreshVisibility(server, player);
        server.getCommands().sendCommands(player);
    }

    private static int help(CommandContext<CommandSourceStack> context) {
        CommandSourceStack source = context.getSource();
        AdminRole role = AdminPermissions.roleOf(source);
        source.sendSuccess(() -> Component.literal("Asymptote Admin — команды:").withStyle(ChatFormatting.GOLD), false);
        List<String> lines = new ArrayList<>();
        if (role != null) {
            lines.add("/as help — этот список");
            lines.add("/as whois <ник> — информация об игроке");
            lines.add("/as tps — TPS, MSPT и память сервера");
            lines.add("/as status — сложность, мобы, погода, время и другие настройки");
            lines.add("/as broadcast <текст> — объявление всем игрокам");
            lines.add("/as vanish [ник] — скрыть себя (или игрока): невидимость для игроков, бессмертие, полёт; владельцы видят, чат/смерти/достижения/вход/выход — только им");
            lines.add("/as vision <ник> — войти в режим наблюдателя и смотреть глазами игрока (vanish включится сам; Shift — выйти из чужих глаз)");
            lines.add("/as gamemode <survival|creative|adventure|spectator> [ник] — сменить режим игры");
            lines.add("/as difficulty [peaceful|easy|normal|hard] — сложность мира");
            lines.add("/as mobs — состояние спавна мобов и множитель лимита");
            lines.add("/as mobs <on|off> — включить/выключить спавн мобов");
            lines.add("/as mobs <множитель> — лимит мобов: 1 = ваниль, 2 = вдвое больше, 0.5 = вдвое меньше, 0 = без спавна");
            lines.add("/as gamerule <правило> [значение] — посмотреть/изменить правило мира");
            lines.add("/as weather <clear|rain|thunder> [время] — погода");
            lines.add("/as time <set|add|query> ... — время суток");
            lines.add("/as pvp [on|off] — включить/выключить PvP");
            lines.add("/as server reload [секунды] — перезапустить сервер (только выделенный сервер)");
            lines.add("/as server reload cancel — отменить запланированный перезапуск");
            lines.add("/as server reloaddata — перечитать данные владельцев и настроек с диска");
            lines.add("/as admin add <ник> — выдать роль владельца");
            lines.add("/as admin remove <ник> — забрать роль");
            lines.add("/as admin list — список владельцев");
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
                            ? "Владелец скрыл вас с сервера (vanish включён)."
                            : "Владелец снова показал вас игрокам (vanish выключен).")
                    .withStyle(ChatFormatting.YELLOW));
            source.sendSuccess(() -> Component.literal("Игрок " + target.getGameProfile().getName()
                    + (nowHidden ? " скрыт (vanish включён)." : " снова виден (vanish выключен).")).withStyle(ChatFormatting.GREEN), false);
        }
        return 1;
    }

    private static int vision(CommandContext<CommandSourceStack> context) throws CommandSyntaxException {
        CommandSourceStack source = context.getSource();
        ServerPlayer viewer = source.getPlayer();
        if (viewer == null) {
            source.sendFailure(Component.literal("Команда доступна только игроку."));
            return 0;
        }
        ServerPlayer target = EntityArgument.getPlayer(context, "player");
        if (target == viewer) {
            source.sendFailure(Component.literal("Нельзя смотреть чужими глазами за самим собой."));
            return 0;
        }
        MinecraftServer server = source.getServer();
        if (!VanishManager.isVanished(viewer)) {
            VanishManager.toggle(server, viewer);
        }
        if (viewer.gameMode.getGameModeForPlayer() != GameType.SPECTATOR) {
            viewer.setGameMode(GameType.SPECTATOR);
        }
        viewer.setCamera(target);
        source.sendSuccess(() -> Component.literal("Наблюдение за игроком " + target.getGameProfile().getName()
                + ". Нажмите Shift, чтобы выйти из чужих глаз.").withStyle(ChatFormatting.GREEN), false);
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
        Component out = Component.literal("[Server] ").withStyle(ChatFormatting.GOLD, ChatFormatting.BOLD)
                .append(Component.literal(message).withStyle(ChatFormatting.WHITE));
        source.getServer().getPlayerList().broadcastSystemMessage(out, false);
        source.sendSuccess(() -> Component.literal("Объявление отправлено.").withStyle(ChatFormatting.GREEN), false);
        return 1;
    }

    private static int reloadData(CommandContext<CommandSourceStack> context) {
        CommandSourceStack source = context.getSource();
        MinecraftServer server = source.getServer();
        Set<UUID> previousOwners = new HashSet<>();
        for (AdminEntry entry : AdminData.admins()) {
            previousOwners.add(entry.getUuid());
        }
        AdminData.reload(server);
        WorldSettings.load(server);
        Set<UUID> currentOwners = new HashSet<>();
        for (AdminEntry entry : AdminData.admins()) {
            currentOwners.add(entry.getUuid());
        }
        previousOwners.removeAll(currentOwners);
        VanishManager.onOwnerRoleRevoked(server, previousOwners);
        for (ServerPlayer player : server.getPlayerList().getPlayers()) {
            syncRole(server, player);
        }
        source.sendSuccess(() -> Component.literal("Данные перечитаны с диска. Владельцев: " + AdminData.admins().size()
                + ", множитель лимита мобов: ×" + WorldSettings.formatMobMultiplier(WorldSettings.mobSpawnMultiplier()) + ".")
                .withStyle(ChatFormatting.GREEN), false);
        return 1;
    }

    private static int addAdmin(CommandContext<CommandSourceStack> context) {
        CommandSourceStack source = context.getSource();
        String rawName = StringArgumentType.getString(context, "player");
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
        AdminData.upsertAdmin(uuid, name, AdminRole.OWNER);
        if (online != null) {
            syncRole(server, online);
        }
        source.sendSuccess(() -> Component.literal("Игрок " + name + " назначен владельцем (UUID: " + uuid + ").")
                .withStyle(ChatFormatting.GREEN), false);
        return 1;
    }

    private static int removeAdmin(CommandContext<CommandSourceStack> context) {
        CommandSourceStack source = context.getSource();
        MinecraftServer server = source.getServer();
        String rawName = StringArgumentType.getString(context, "player");
        ServerPlayer online = server.getPlayerList().getPlayerByName(rawName);
        UUID offlineId = AdminData.offlineUuid(rawName);
        Set<UUID> removedIds = new HashSet<>();
        for (AdminEntry entry : AdminData.admins()) {
            if (entry.getUuid().equals(offlineId) || entry.getName().equalsIgnoreCase(rawName)
                    || (online != null && entry.getUuid().equals(online.getUUID()))) {
                removedIds.add(entry.getUuid());
            }
        }
        if (!AdminData.removeAdmin(server, rawName)) {
            source.sendFailure(Component.literal("Игрок «" + rawName + "» не найден в списке владельцев."));
            return 0;
        }
        VanishManager.onOwnerRoleRevoked(server, removedIds);
        syncRole(server, online);
        source.sendSuccess(() -> Component.literal("Игрок " + rawName + " больше не владелец.").withStyle(ChatFormatting.GREEN), false);
        return 1;
    }

    private static int listAdmins(CommandContext<CommandSourceStack> context) {
        CommandSourceStack source = context.getSource();
        List<AdminEntry> admins = AdminData.admins().stream()
                .sorted(Comparator.comparing(AdminEntry::getName, String.CASE_INSENSITIVE_ORDER))
                .toList();
        if (admins.isEmpty()) {
            source.sendSuccess(() -> Component.literal("Список владельцев пуст. Консоль сервера всегда имеет полный доступ."), false);
            return 1;
        }
        source.sendSuccess(() -> Component.literal("Владельцы (" + admins.size() + "):").withStyle(ChatFormatting.GOLD), false);
        for (AdminEntry entry : admins) {
            source.sendSuccess(() -> Component.literal(" - " + entry.getName() + " · " + entry.getRole().displayName()
                    + " · " + entry.getUuid()).withStyle(ChatFormatting.GRAY), false);
        }
        return 1;
    }
}
