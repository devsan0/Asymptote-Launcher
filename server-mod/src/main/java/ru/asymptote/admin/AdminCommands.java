package ru.asymptote.admin;

import com.mojang.brigadier.CommandDispatcher;
import com.mojang.brigadier.arguments.StringArgumentType;
import com.mojang.brigadier.context.CommandContext;
import com.mojang.brigadier.exceptions.CommandSyntaxException;
import com.mojang.brigadier.suggestion.SuggestionProvider;
import net.minecraft.ChatFormatting;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.commands.Commands;
import net.minecraft.commands.SharedSuggestionProvider;
import net.minecraft.commands.arguments.EntityArgument;
import net.minecraft.core.registries.Registries;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.ResourceKey;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.level.Level;
import net.neoforged.neoforge.event.RegisterCommandsEvent;

import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

public final class AdminCommands {
    private static final SuggestionProvider<CommandSourceStack> PLAYER_SUGGESTIONS = (context, builder) ->
            SharedSuggestionProvider.suggest(context.getSource().getServer().getPlayerList().getPlayerNamesArray(), builder);

    private static final SuggestionProvider<CommandSourceStack> WARP_SUGGESTIONS = (context, builder) -> {
        for (Warp warp : AdminData.warps()) builder.suggest(warp.getName());
        return builder.buildFuture();
    };

    private static final SuggestionProvider<CommandSourceStack> ROLE_SUGGESTIONS = (context, builder) -> {
        for (AdminRole role : AdminRole.values()) builder.suggest(role.id());
        return builder.buildFuture();
    };

    private AdminCommands() {
    }

    public static void onRegisterCommands(RegisterCommandsEvent event) {
        CommandDispatcher<CommandSourceStack> dispatcher = event.getDispatcher();
        dispatcher.register(
                Commands.literal("as")
                        .requires(source -> AdminPermissions.can(source, AdminRole.MODERATOR))
                        .executes(AdminCommands::help)
                        .then(Commands.literal("help").executes(AdminCommands::help))
                        .then(Commands.literal("tps").executes(AdminCommands::tps))
                        .then(Commands.literal("broadcast")
                                .then(Commands.argument("message", StringArgumentType.greedyString())
                                        .executes(AdminCommands::broadcast)))
                        .then(Commands.literal("whois")
                                .then(Commands.argument("player", EntityArgument.player())
                                        .executes(AdminCommands::whois)))
                        .then(Commands.literal("heal")
                                .executes(context -> heal(context, null))
                                .then(Commands.argument("player", EntityArgument.player())
                                        .executes(context -> heal(context, EntityArgument.getPlayer(context, "player")))))
                        .then(Commands.literal("feed")
                                .executes(context -> feed(context, null))
                                .then(Commands.argument("player", EntityArgument.player())
                                        .executes(context -> feed(context, EntityArgument.getPlayer(context, "player")))))
                        .then(Commands.literal("warp")
                                .then(Commands.argument("name", StringArgumentType.word()).suggests(WARP_SUGGESTIONS)
                                        .executes(context -> warp(context, null))
                                        .then(Commands.argument("player", EntityArgument.player())
                                                .executes(context -> warp(context, EntityArgument.getPlayer(context, "player"))))))
                        .then(Commands.literal("setwarp")
                                .then(Commands.argument("name", StringArgumentType.word())
                                        .executes(AdminCommands::setWarp)))
                        .then(Commands.literal("delwarp")
                                .then(Commands.argument("name", StringArgumentType.word()).suggests(WARP_SUGGESTIONS)
                                        .executes(AdminCommands::delWarp)))
                        .then(Commands.literal("warps").executes(AdminCommands::listWarps))
                        .then(Commands.literal("reload")
                                .requires(source -> AdminPermissions.can(source, AdminRole.OWNER))
                                .executes(AdminCommands::reload))
                        .then(Commands.literal("admin")
                                .requires(source -> AdminPermissions.can(source, AdminRole.OWNER))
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

    private static int help(CommandContext<CommandSourceStack> context) {
        CommandSourceStack source = context.getSource();
        source.sendSuccess(() -> Component.literal("Asymptote Admin — команды:").withStyle(ChatFormatting.GOLD), false);
        String[] lines = {
                "/as whois <ник> — информация об игроке",
                "/as heal [ник] — вылечить игрока",
                "/as feed [ник] — накормить игрока",
                "/as tps — TPS, MSPT и память сервера",
                "/as broadcast <текст> — объявление всем игрокам",
                "/as warp <имя> [ник] — телепорт к варпу",
                "/as setwarp <имя> — создать варп в текущей точке",
                "/as delwarp <имя> — удалить варп",
                "/as warps — список варпов",
                "/as reload — перечитать данные с диска (владелец)",
                "/as admin add <ник> <owner|moderator> — выдать роль (владелец)",
                "/as admin remove <ник> — забрать роль (владелец)",
                "/as admin list — список админов (владелец)"
        };
        for (String line : lines) {
            source.sendSuccess(() -> Component.literal(line).withStyle(ChatFormatting.GRAY), false);
        }
        return 1;
    }

    private static int whois(CommandContext<CommandSourceStack> context) throws CommandSyntaxException {
        CommandSourceStack source = context.getSource();
        ServerPlayer target = EntityArgument.getPlayer(context, "player");
        MinecraftServer server = source.getServer();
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

    private static int heal(CommandContext<CommandSourceStack> context, ServerPlayer explicitTarget) {
        CommandSourceStack source = context.getSource();
        ServerPlayer target = explicitTarget != null ? explicitTarget : source.getPlayer();
        if (target == null) {
            source.sendFailure(Component.literal("Укажите игрока: /as heal <ник>"));
            return 0;
        }
        target.setHealth(target.getMaxHealth());
        target.clearFire();
        target.setAirSupply(target.getMaxAirSupply());
        target.fallDistance = 0.0F;
        if (target != source.getPlayer()) {
            target.sendSystemMessage(Component.literal("Администратор вылечил вас.").withStyle(ChatFormatting.GREEN));
        }
        source.sendSuccess(() -> Component.literal("Игрок " + target.getGameProfile().getName() + " вылечен.").withStyle(ChatFormatting.GREEN), true);
        return 1;
    }

    private static int feed(CommandContext<CommandSourceStack> context, ServerPlayer explicitTarget) {
        CommandSourceStack source = context.getSource();
        ServerPlayer target = explicitTarget != null ? explicitTarget : source.getPlayer();
        if (target == null) {
            source.sendFailure(Component.literal("Укажите игрока: /as feed <ник>"));
            return 0;
        }
        target.getFoodData().setFoodLevel(20);
        target.getFoodData().setSaturation(20.0F);
        if (target != source.getPlayer()) {
            target.sendSystemMessage(Component.literal("Администратор накормил вас.").withStyle(ChatFormatting.GREEN));
        }
        source.sendSuccess(() -> Component.literal("Игрок " + target.getGameProfile().getName() + " накормлен.").withStyle(ChatFormatting.GREEN), true);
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

    private static int warp(CommandContext<CommandSourceStack> context, ServerPlayer explicitTarget) {
        CommandSourceStack source = context.getSource();
        String name = StringArgumentType.getString(context, "name").toLowerCase(Locale.ROOT);
        Warp warp = AdminData.warp(name);
        if (warp == null) {
            source.sendFailure(Component.literal("Варп «" + name + "» не найден. Список: /as warps"));
            return 0;
        }
        ServerPlayer target = explicitTarget != null ? explicitTarget : source.getPlayer();
        if (target == null) {
            source.sendFailure(Component.literal("Из консоли укажите игрока: /as warp <имя> <ник>"));
            return 0;
        }
        ResourceLocation dimensionId = ResourceLocation.tryParse(warp.getDimension());
        ResourceKey<Level> dimensionKey = dimensionId == null ? null : ResourceKey.create(Registries.DIMENSION, dimensionId);
        ServerLevel level = dimensionKey == null ? null : source.getServer().getLevel(dimensionKey);
        if (level == null) {
            source.sendFailure(Component.literal("Измерение варпа «" + name + "» недоступно: " + warp.getDimension()));
            return 0;
        }
        target.stopRiding();
        target.teleportTo(level, warp.getX(), warp.getY(), warp.getZ(), warp.getYaw(), warp.getPitch());
        target.sendSystemMessage(Component.literal("Телепорт к варпу «" + name + "».").withStyle(ChatFormatting.GREEN));
        source.sendSuccess(() -> Component.literal("Игрок " + target.getGameProfile().getName() + " телепортирован к варпу «" + name + "».").withStyle(ChatFormatting.GREEN), true);
        return 1;
    }

    private static int setWarp(CommandContext<CommandSourceStack> context) {
        CommandSourceStack source = context.getSource();
        ServerPlayer player = source.getPlayer();
        if (player == null) {
            source.sendFailure(Component.literal("Эту команду можно выполнить только от лица игрока."));
            return 0;
        }
        String rawName = StringArgumentType.getString(context, "name");
        if (!AdminData.isWarpNameValid(rawName)) {
            source.sendFailure(Component.literal("Недопустимое имя варпа. Разрешены латинские буквы, цифры, _ и -, до 24 символов."));
            return 0;
        }
        String name = rawName.toLowerCase(Locale.ROOT);
        String dimension = player.level().dimension().location().toString();
        AdminData.putWarp(new Warp(name, dimension, player.getX(), player.getY(), player.getZ(), player.getYRot(), player.getXRot()));
        source.sendSuccess(() -> Component.literal("Варп «" + name + "» создан.").withStyle(ChatFormatting.GREEN), true);
        return 1;
    }

    private static int delWarp(CommandContext<CommandSourceStack> context) {
        CommandSourceStack source = context.getSource();
        String name = StringArgumentType.getString(context, "name").toLowerCase(Locale.ROOT);
        if (!AdminData.removeWarp(name)) {
            source.sendFailure(Component.literal("Варп «" + name + "» не найден."));
            return 0;
        }
        source.sendSuccess(() -> Component.literal("Варп «" + name + "» удалён.").withStyle(ChatFormatting.GREEN), true);
        return 1;
    }

    private static int listWarps(CommandContext<CommandSourceStack> context) {
        CommandSourceStack source = context.getSource();
        List<Warp> warps = AdminData.warps().stream()
                .sorted(Comparator.comparing(Warp::getName))
                .toList();
        if (warps.isEmpty()) {
            source.sendSuccess(() -> Component.literal("Варпов пока нет."), false);
            return 1;
        }
        source.sendSuccess(() -> Component.literal("Варпы (" + warps.size() + "):").withStyle(ChatFormatting.GOLD), false);
        for (Warp warp : warps) {
            source.sendSuccess(() -> Component.literal(String.format(Locale.ROOT, " - %s · %s (%.0f, %.0f, %.0f)",
                    warp.getName(), warp.getDimension(), warp.getX(), warp.getY(), warp.getZ())).withStyle(ChatFormatting.GRAY), false);
        }
        return 1;
    }

    private static int reload(CommandContext<CommandSourceStack> context) {
        CommandSourceStack source = context.getSource();
        AdminData.reload(source.getServer());
        source.sendSuccess(() -> Component.literal("Данные перечитаны с диска. Админов: " + AdminData.admins().size()
                + ", варпов: " + AdminData.warps().size() + ".").withStyle(ChatFormatting.GREEN), true);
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
