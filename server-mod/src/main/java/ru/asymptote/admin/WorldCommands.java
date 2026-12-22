package ru.asymptote.admin;

import com.mojang.brigadier.arguments.DoubleArgumentType;
import com.mojang.brigadier.arguments.IntegerArgumentType;
import com.mojang.brigadier.builder.LiteralArgumentBuilder;
import com.mojang.brigadier.context.CommandContext;
import com.mojang.brigadier.exceptions.CommandSyntaxException;
import com.mojang.brigadier.suggestion.SuggestionProvider;
import net.minecraft.ChatFormatting;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.commands.Commands;
import net.minecraft.commands.arguments.EntityArgument;
import net.minecraft.commands.arguments.TimeArgument;
import net.minecraft.network.chat.Component;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.Difficulty;
import net.minecraft.world.level.GameRules;
import net.minecraft.world.level.GameType;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Locale;

/**
 * Owner-only commands for changing world/server settings through {@code /as}.
 */
public final class WorldCommands {
    private static final String[] COMMON_RULES = {
            "doMobSpawning", "doDaylightCycle", "doWeatherCycle", "keepInventory", "mobGriefing",
            "doFireTick", "naturalRegeneration", "doImmediateRespawn", "announceAdvancements",
            "showDeathMessages", "spawnRadius", "randomTickSpeed", "playersSleepingPercentage"
    };

    private WorldCommands() {
    }

    private static boolean isOwner(CommandSourceStack source) {
        return AdminPermissions.can(source, AdminRole.OWNER);
    }

    private static String onOff(boolean value) {
        return value ? "вкл" : "выкл";
    }

    private static String difficultyLabel(Difficulty difficulty) {
        return switch (difficulty) {
            case PEACEFUL -> "мирная";
            case EASY -> "лёгкая";
            case NORMAL -> "обычная";
            case HARD -> "сложная";
        };
    }

    // ---- /as difficulty ----

    public static LiteralArgumentBuilder<CommandSourceStack> difficultyNode() {
        LiteralArgumentBuilder<CommandSourceStack> node = Commands.literal("difficulty")
                .requires(WorldCommands::isOwner)
                .executes(WorldCommands::queryDifficulty);
        for (Difficulty difficulty : Difficulty.values()) {
            node.then(Commands.literal(difficulty.getKey())
                    .executes(context -> setDifficulty(context, difficulty)));
        }
        return node;
    }

    private static int queryDifficulty(CommandContext<CommandSourceStack> context) {
        CommandSourceStack source = context.getSource();
        Difficulty difficulty = source.getServer().getWorldData().getDifficulty();
        boolean locked = source.getServer().getWorldData().isDifficultyLocked();
        source.sendSuccess(() -> Component.literal("Сложность: " + difficultyLabel(difficulty) + " (" + difficulty.getKey() + ")"
                + (locked ? " · заблокирована" : "")).withStyle(ChatFormatting.GOLD), false);
        return 1;
    }

    private static int setDifficulty(CommandContext<CommandSourceStack> context, Difficulty difficulty) {
        CommandSourceStack source = context.getSource();
        MinecraftServer server = source.getServer();
        if (server.getWorldData().isDifficultyLocked()) {
            source.sendFailure(Component.literal("Сложность мира заблокирована (hardcore)."));
            return 0;
        }
        if (server.getWorldData().getDifficulty() == difficulty) {
            source.sendFailure(Component.literal("Сложность уже " + difficultyLabel(difficulty) + "."));
            return 0;
        }
        server.setDifficulty(difficulty, true);
        boolean saved = server.isSingleplayer() || persistProperty("difficulty", difficulty.getKey());
        String suffix = saved ? "" : " Не удалось записать сложность в server.properties — после перезапуска она может сброситься.";
        source.sendSuccess(() -> Component.literal("Сложность мира: " + difficultyLabel(difficulty)
                + " (" + difficulty.getKey() + ")." + suffix).withStyle(ChatFormatting.GREEN), false);
        return 1;
    }

    // ---- /as mobs ----

    private static final SuggestionProvider<CommandSourceStack> MULTIPLIER_SUGGESTIONS = (context, builder) -> {
        for (String value : new String[]{"0", "0.5", "1", "2", "3", "5", "10"}) builder.suggest(value);
        return builder.buildFuture();
    };

    public static LiteralArgumentBuilder<CommandSourceStack> mobsNode() {
        return Commands.literal("mobs")
                .requires(WorldCommands::isOwner)
                .executes(WorldCommands::queryMobSpawning)
                .then(Commands.literal("on").executes(context -> setMobSpawning(context, true)))
                .then(Commands.literal("off").executes(context -> setMobSpawning(context, false)))
                .then(Commands.argument("множитель", DoubleArgumentType.doubleArg(0.0D, 10.0D))
                        .suggests(MULTIPLIER_SUGGESTIONS)
                        .executes(WorldCommands::setMobMultiplier));
    }

    private static int queryMobSpawning(CommandContext<CommandSourceStack> context) {
        boolean enabled = context.getSource().getServer().getGameRules().getBoolean(GameRules.RULE_DOMOBSPAWNING);
        double multiplier = WorldSettings.mobSpawnMultiplier();
        context.getSource().sendSuccess(() -> Component.literal("Спавн мобов: " + (enabled ? "включён" : "выключен")
                + " · множитель лимита мобов: ×" + WorldSettings.formatMobMultiplier(multiplier)
                + (multiplier == 0.0D ? " (естественный спавн отключён)" : "")).withStyle(ChatFormatting.GOLD), false);
        return 1;
    }

    private static int setMobSpawning(CommandContext<CommandSourceStack> context, boolean enabled) {
        CommandSourceStack source = context.getSource();
        MinecraftServer server = source.getServer();
        server.getGameRules().getRule(GameRules.RULE_DOMOBSPAWNING).set(enabled, server);
        source.sendSuccess(() -> Component.literal("Спавн мобов " + (enabled ? "включён" : "выключен") + ".")
                .withStyle(ChatFormatting.GREEN), false);
        return 1;
    }

    private static int setMobMultiplier(CommandContext<CommandSourceStack> context) {
        double multiplier = DoubleArgumentType.getDouble(context, "множитель");
        WorldSettings.setMobSpawnMultiplier(multiplier);
        String pretty = WorldSettings.formatMobMultiplier(WorldSettings.mobSpawnMultiplier());
        String suffix = WorldSettings.mobSpawnMultiplier() > 0.0D
                ? " (1 = как в ваниле, 2 = вдвое больше мобов, 0.5 = вдвое меньше)."
                : " — естественный спавн мобов отключён.";
        context.getSource().sendSuccess(() -> Component.literal("Множитель лимита мобов: ×" + pretty + suffix)
                .withStyle(ChatFormatting.GREEN), false);
        return 1;
    }

    // ---- /as gamemode ----

    private static String gameModeLabel(GameType type) {
        return switch (type) {
            case SURVIVAL -> "выживание";
            case CREATIVE -> "креатив";
            case ADVENTURE -> "приключение";
            case SPECTATOR -> "наблюдатель";
        };
    }

    public static LiteralArgumentBuilder<CommandSourceStack> gamemodeNode() {
        LiteralArgumentBuilder<CommandSourceStack> node = Commands.literal("gamemode")
                .requires(WorldCommands::isOwner);
        for (GameType type : new GameType[]{GameType.SURVIVAL, GameType.CREATIVE, GameType.ADVENTURE, GameType.SPECTATOR}) {
            node.then(Commands.literal(type.getName())
                    .executes(context -> {
                        ServerPlayer self = context.getSource().getPlayer();
                        if (self == null) {
                            context.getSource().sendFailure(Component.literal("Укажите игрока: /as gamemode " + type.getName() + " <ник>"));
                            return 0;
                        }
                        return applyGameMode(context.getSource(), self, type);
                    })
                    .then(Commands.argument("player", EntityArgument.player())
                            .executes(context -> applyGameMode(context.getSource(), EntityArgument.getPlayer(context, "player"), type))));
        }
        return node;
    }

    private static int applyGameMode(CommandSourceStack source, ServerPlayer target, GameType type) {
        if ((type == GameType.CREATIVE || type == GameType.SPECTATOR) && !VanishManager.isVanished(target)) {
            String how = target == source.getEntity()
                    ? "Сначала включите vanish: /as vanish."
                    : "Сначала включите vanish для игрока " + target.getGameProfile().getName() + ".";
            source.sendFailure(Component.literal("Режим «" + gameModeLabel(type) + "» доступен только в vanish. " + how));
            return 0;
        }
        if (target.gameMode.getGameModeForPlayer() == type) {
            source.sendFailure(Component.literal("У игрока " + target.getGameProfile().getName()
                    + " уже режим «" + gameModeLabel(type) + "»."));
            return 0;
        }
        target.setGameMode(type);
        Component message = Component.literal("Режим игры " + target.getGameProfile().getName() + ": "
                + gameModeLabel(type) + " (" + type.getName() + ").");
        source.sendSuccess(() -> message.copy().withStyle(ChatFormatting.GREEN), false);
        if (source.getEntity() != target) {
            target.sendSystemMessage(message.copy().withStyle(ChatFormatting.YELLOW));
        }
        return 1;
    }

    // ---- /as gamerule ----

    public static LiteralArgumentBuilder<CommandSourceStack> gameruleNode() {
        LiteralArgumentBuilder<CommandSourceStack> node = Commands.literal("gamerule")
                .requires(WorldCommands::isOwner)
                .executes(WorldCommands::listGameRules);
        GameRules.visitGameRuleTypes(new GameRules.GameRuleTypeVisitor() {
            @Override
            public <T extends GameRules.Value<T>> void visit(GameRules.Key<T> key, GameRules.Type<T> type) {
                node.then(Commands.literal(key.getId())
                        .executes(context -> queryRule(context, key))
                        .then(type.createArgument("value").executes(context -> setRule(context, key))));
            }
        });
        return node;
    }

    private static int listGameRules(CommandContext<CommandSourceStack> context) {
        CommandSourceStack source = context.getSource();
        GameRules rules = source.getServer().getGameRules();
        source.sendSuccess(() -> Component.literal("Правила мира (часто используемые):").withStyle(ChatFormatting.GOLD), false);
        for (String name : COMMON_RULES) {
            GameRules.Key<?> key = findRule(name);
            if (key == null) continue;
            String value = String.valueOf(rules.getRule(key));
            source.sendSuccess(() -> Component.literal(" - " + name + " = " + value).withStyle(ChatFormatting.GRAY), false);
        }
        source.sendSuccess(() -> Component.literal("Все правила: /as gamerule <правило> [значение] (Tab подсказывает названия)."), false);
        return 1;
    }

    private static GameRules.Key<?> findRule(String name) {
        GameRules.Key<?>[] found = new GameRules.Key<?>[1];
        GameRules.visitGameRuleTypes(new GameRules.GameRuleTypeVisitor() {
            @Override
            public <T extends GameRules.Value<T>> void visit(GameRules.Key<T> key, GameRules.Type<T> type) {
                if (key.getId().equals(name)) found[0] = key;
            }
        });
        return found[0];
    }

    private static <T extends GameRules.Value<T>> int queryRule(CommandContext<CommandSourceStack> context, GameRules.Key<T> key) {
        T value = context.getSource().getServer().getGameRules().getRule(key);
        context.getSource().sendSuccess(() -> Component.literal(key.getId() + " = " + value).withStyle(ChatFormatting.GOLD), false);
        return 1;
    }

    private static <T extends GameRules.Value<T>> int setRule(CommandContext<CommandSourceStack> context, GameRules.Key<T> key) throws CommandSyntaxException {
        CommandSourceStack source = context.getSource();
        T value = source.getServer().getGameRules().getRule(key);
        value.setFromArgument(context, "value");
        source.sendSuccess(() -> Component.literal("Правило " + key.getId() + " = " + value).withStyle(ChatFormatting.GREEN), false);
        return value.getCommandResult();
    }

    // ---- /as weather ----

    public static LiteralArgumentBuilder<CommandSourceStack> weatherNode() {
        return Commands.literal("weather")
                .requires(WorldCommands::isOwner)
                .then(Commands.literal("clear")
                        .executes(context -> setWeather(context, 0, -1))
                        .then(Commands.argument("duration", TimeArgument.time(1))
                                .executes(context -> setWeather(context, 0, IntegerArgumentType.getInteger(context, "duration")))))
                .then(Commands.literal("rain")
                        .executes(context -> setWeather(context, 1, -1))
                        .then(Commands.argument("duration", TimeArgument.time(1))
                                .executes(context -> setWeather(context, 1, IntegerArgumentType.getInteger(context, "duration")))))
                .then(Commands.literal("thunder")
                        .executes(context -> setWeather(context, 2, -1))
                        .then(Commands.argument("duration", TimeArgument.time(1))
                                .executes(context -> setWeather(context, 2, IntegerArgumentType.getInteger(context, "duration")))));
    }

    private static int setWeather(CommandContext<CommandSourceStack> context, int mode, int duration) {
        CommandSourceStack source = context.getSource();
        ServerLevel level = source.getServer().overworld();
        int ticks = duration == -1
                ? switch (mode) {
                    case 0 -> ServerLevel.RAIN_DELAY.sample(level.getRandom());
                    case 1 -> ServerLevel.RAIN_DURATION.sample(level.getRandom());
                    default -> ServerLevel.THUNDER_DURATION.sample(level.getRandom());
                }
                : duration;
        switch (mode) {
            case 0 -> level.setWeatherParameters(ticks, 0, false, false);
            case 1 -> level.setWeatherParameters(0, ticks, true, false);
            default -> level.setWeatherParameters(0, ticks, true, true);
        }
        String label = switch (mode) {
            case 0 -> "ясно";
            case 1 -> "дождь";
            default -> "гроза";
        };
        source.sendSuccess(() -> Component.literal("Погода изменена: " + label + " (на " + ticks + " тиков).")
                .withStyle(ChatFormatting.GREEN), false);
        return ticks;
    }

    // ---- /as time ----

    public static LiteralArgumentBuilder<CommandSourceStack> timeNode() {
        return Commands.literal("time")
                .requires(WorldCommands::isOwner)
                .then(Commands.literal("query").executes(WorldCommands::queryTime))
                .then(Commands.literal("set")
                        .then(Commands.literal("day").executes(context -> setTime(context, 1000)))
                        .then(Commands.literal("noon").executes(context -> setTime(context, 6000)))
                        .then(Commands.literal("night").executes(context -> setTime(context, 13000)))
                        .then(Commands.literal("midnight").executes(context -> setTime(context, 18000)))
                        .then(Commands.argument("time", TimeArgument.time())
                                .executes(context -> setTime(context, IntegerArgumentType.getInteger(context, "time")))))
                .then(Commands.literal("add")
                        .then(Commands.argument("time", TimeArgument.time())
                                .executes(context -> addTime(context, IntegerArgumentType.getInteger(context, "time")))));
    }

    private static int queryTime(CommandContext<CommandSourceStack> context) {
        CommandSourceStack source = context.getSource();
        ServerLevel level = source.getServer().overworld();
        long dayTime = level.getDayTime();
        source.sendSuccess(() -> Component.literal(String.format(Locale.ROOT, "Время: %d тиков (день %d, %d тиков внутри дня).",
                dayTime, dayTime / 24000L, dayTime % 24000L)).withStyle(ChatFormatting.GOLD), false);
        return 1;
    }

    private static int setTime(CommandContext<CommandSourceStack> context, int time) {
        CommandSourceStack source = context.getSource();
        for (ServerLevel level : source.getServer().getAllLevels()) {
            level.setDayTime(time);
        }
        source.sendSuccess(() -> Component.literal("Время установлено: " + time + " тиков.").withStyle(ChatFormatting.GREEN), false);
        return 1;
    }

    private static int addTime(CommandContext<CommandSourceStack> context, int delta) {
        CommandSourceStack source = context.getSource();
        for (ServerLevel level : source.getServer().getAllLevels()) {
            level.setDayTime(level.getDayTime() + delta);
        }
        long now = source.getServer().overworld().getDayTime();
        source.sendSuccess(() -> Component.literal("Время изменено на " + delta + " тиков (сейчас " + now + ").")
                .withStyle(ChatFormatting.GREEN), false);
        return 1;
    }

    // ---- /as pvp ----

    public static LiteralArgumentBuilder<CommandSourceStack> pvpNode() {
        return Commands.literal("pvp")
                .requires(WorldCommands::isOwner)
                .executes(context -> {
                    boolean enabled = context.getSource().getServer().isPvpAllowed();
                    context.getSource().sendSuccess(() -> Component.literal("PvP: " + (enabled ? "включён" : "выключен"))
                            .withStyle(ChatFormatting.GOLD), false);
                    return 1;
                })
                .then(Commands.literal("on").executes(context -> setPvp(context, true)))
                .then(Commands.literal("off").executes(context -> setPvp(context, false)));
    }

    private static int setPvp(CommandContext<CommandSourceStack> context, boolean enabled) {
        CommandSourceStack source = context.getSource();
        MinecraftServer server = source.getServer();
        server.setPvpAllowed(enabled);
        boolean saved = server.isSingleplayer() || persistProperty("pvp", Boolean.toString(enabled));
        String suffix = server.isSingleplayer() ? "" : (saved ? " Записано в server.properties." : " Не удалось записать в server.properties — после перезапуска значение может сброситься.");
        source.sendSuccess(() -> Component.literal("PvP " + (enabled ? "включён" : "выключен") + "." + suffix)
                .withStyle(ChatFormatting.GREEN), false);
        return 1;
    }

    /**
     * Updates a single key in {@code server.properties} while keeping all comments and other lines intact.
     */
    private static boolean persistProperty(String key, String value) {
        Path file = Path.of("server.properties").toAbsolutePath().normalize();
        try {
            List<String> lines = Files.exists(file) ? Files.readAllLines(file, StandardCharsets.UTF_8) : List.of();
            boolean replaced = false;
            for (int i = 0; i < lines.size(); i++) {
                String line = lines.get(i);
                if (line.startsWith(key + "=")) {
                    lines.set(i, key + "=" + value);
                    replaced = true;
                    break;
                }
            }
            if (!replaced) lines.add(key + "=" + value);
            Files.write(file, lines, StandardCharsets.UTF_8);
            return true;
        } catch (IOException exception) {
            AsymptoteAdminMod.LOGGER.error("[asymptote_admin] Не удалось сохранить {} в {}: {}", key, file, exception.getMessage());
            return false;
        }
    }

    // ---- /as status ----

    public static int status(CommandContext<CommandSourceStack> context) {
        CommandSourceStack source = context.getSource();
        MinecraftServer server = source.getServer();
        ServerLevel level = server.overworld();
        Difficulty difficulty = server.getWorldData().getDifficulty();
        GameRules rules = server.getGameRules();
        long dayTime = level.getDayTime();
        String weather = level.isThundering() ? "гроза" : level.isRaining() ? "дождь" : "ясно";
        int online = server.getPlayerList().getPlayerCount();
        int max = server.getPlayerList().getMaxPlayers();

        source.sendSuccess(() -> Component.literal("Сложность: " + difficultyLabel(difficulty)
                + " | Мобы: " + onOff(rules.getBoolean(GameRules.RULE_DOMOBSPAWNING))
                + " (×" + WorldSettings.formatMobMultiplier(WorldSettings.mobSpawnMultiplier()) + ")"
                + " | PvP: " + onOff(server.isPvpAllowed())
                + " | KeepInventory: " + onOff(rules.getBoolean(GameRules.RULE_KEEPINVENTORY))).withStyle(ChatFormatting.GOLD), false);
        source.sendSuccess(() -> Component.literal(String.format(Locale.ROOT,
                "Время: %d тиков (день %d) | Погода: %s | Цикл дня: %s | Цикл погоды: %s",
                dayTime % 24000L, dayTime / 24000L, weather,
                onOff(rules.getBoolean(GameRules.RULE_DAYLIGHT)), onOff(rules.getBoolean(GameRules.RULE_WEATHER_CYCLE)))), false);
        source.sendSuccess(() -> Component.literal(String.format(Locale.ROOT,
                "Онлайн: %d/%d | Видимость: %d | Симуляция: %d | Белый список: %s | Online-mode: %s",
                online, max, server.getPlayerList().getViewDistance(), server.getPlayerList().getSimulationDistance(),
                onOff(server.getPlayerList().isUsingWhitelist()), onOff(server.usesAuthentication()))), false);
        return 1;
    }
}
