package ru.asymptote.admin;

import com.mojang.brigadier.context.CommandContext;
import net.minecraft.ChatFormatting;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.network.chat.Component;
import net.minecraft.server.MinecraftServer;
import net.neoforged.neoforge.event.tick.ServerTickEvent;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

/**
 * Implements {@code /as server reload}: schedules a graceful shutdown and starts a small
 * launcher script that waits for this JVM to exit and then starts the server with the
 * original command line. Works for stand-alone servers launched by {@code run.bat}/{@code run.sh}
 * or directly via java; hosting panels that restart the server themselves will simply
 * start it again after shutdown.
 */
public final class ServerRestart {
    private static final Path LAUNCHER_DIR = Path.of("").toAbsolutePath().normalize();
    private static int ticksLeft = -1;
    private static RestartPlan pendingPlan;

    private ServerRestart() {
    }

    public static int scheduleFromCommand(CommandContext<CommandSourceStack> context, int seconds) {
        CommandSourceStack source = context.getSource();
        MinecraftServer server = source.getServer();
        if (server.isSingleplayer()) {
            source.sendFailure(Component.literal("Перезапуск сервера доступен только на выделенном сервере: в одиночной игре процесс перезапустить нельзя."));
            return 0;
        }
        RestartPlan plan = prepare();
        if (plan == null) {
            source.sendFailure(Component.literal("Не удалось подготовить перезапуск сервера. Перезапустите его вручную из панели хостинга."));
            return 0;
        }
        if (seconds <= 0) {
            clear();
            if (!plan.launch()) {
                source.sendFailure(Component.literal("Не удалось запустить скрипт перезапуска сервера."));
                return 0;
            }
            server.getPlayerList().broadcastSystemMessage(Component.literal("[Asymptote] Сервер перезапускается...")
                    .withStyle(ChatFormatting.GOLD), false);
            AsymptoteAdminMod.LOGGER.info("[asymptote_admin] Перезапуск сервера по команде администратора.");
            server.halt(false);
            return 1;
        }
        pendingPlan = plan;
        ticksLeft = seconds * 20;
        server.getPlayerList().broadcastSystemMessage(Component.literal("[Asymptote] Сервер будет перезагружен через "
                + seconds + " " + secondsWord(seconds) + "...").withStyle(ChatFormatting.GOLD), false);
        return 1;
    }

    public static int cancelFromCommand(CommandContext<CommandSourceStack> context) {
        CommandSourceStack source = context.getSource();
        if (ticksLeft < 0) {
            source.sendFailure(Component.literal("Перезагрузка сервера не запланирована."));
            return 0;
        }
        clear();
        source.getServer().getPlayerList().broadcastSystemMessage(Component.literal("[Asymptote] Перезагрузка сервера отменена.")
                .withStyle(ChatFormatting.GREEN), false);
        return 1;
    }

    public static void onServerTick(ServerTickEvent.Post event) {
        if (ticksLeft < 0) return;
        MinecraftServer server = event.getServer();
        ticksLeft--;
        if (ticksLeft > 0 && ticksLeft <= 60 && ticksLeft % 20 == 0) {
            int seconds = ticksLeft / 20;
            server.getPlayerList().broadcastSystemMessage(Component.literal("[Asymptote] Перезагрузка через "
                    + seconds + " " + secondsWord(seconds) + "...").withStyle(ChatFormatting.GOLD), false);
        }
        if (ticksLeft <= 0) {
            RestartPlan plan = pendingPlan;
            clear();
            if (plan != null && plan.launch()) {
                server.getPlayerList().broadcastSystemMessage(Component.literal("[Asymptote] Сервер перезапускается...")
                        .withStyle(ChatFormatting.GOLD), false);
                AsymptoteAdminMod.LOGGER.info("[asymptote_admin] Перезапуск сервера по команде администратора.");
                server.halt(false);
            } else {
                server.getPlayerList().broadcastSystemMessage(Component.literal("[Asymptote] Не удалось запустить перезапуск сервера — перезапустите его вручную.")
                        .withStyle(ChatFormatting.RED), false);
            }
        }
    }

    public static void clear() {
        ticksLeft = -1;
        pendingPlan = null;
    }

    private static String secondsWord(int seconds) {
        int mod100 = Math.abs(seconds) % 100;
        int mod10 = mod100 % 10;
        if (mod100 >= 11 && mod100 <= 14) return "секунд";
        if (mod10 == 1) return "секунду";
        if (mod10 >= 2 && mod10 <= 4) return "секунды";
        return "секунд";
    }

    private static boolean isWindows() {
        return System.getProperty("os.name", "").toLowerCase(Locale.ROOT).contains("win");
    }

    private static RestartPlan prepare() {
        try {
            long pid = ProcessHandle.current().pid();
            if (isWindows()) {
                String commandLine = windowsCommandLine(pid);
                if (commandLine == null || commandLine.isBlank()) return null;
                Path script = LAUNCHER_DIR.resolve("asymptote-restart.bat");
                String content = "@echo off\r\n"
                        + "setlocal\r\n"
                        + "powershell -NoProfile -NonInteractive -Command \"Wait-Process -Id " + pid + " -ErrorAction SilentlyContinue\"\r\n"
                        + "timeout /t 2 /nobreak >nul\r\n"
                        + "cd /d \"" + LAUNCHER_DIR + "\"\r\n"
                        // Doubling percent signs keeps the original command line intact when cmd.exe expands the batch file.
                        + commandLine.replace("%", "%%") + "\r\n";
                Files.writeString(script, content, StandardCharsets.UTF_8);
                return new RestartPlan(script, true);
            }
            List<String> argv = currentArgv();
            if (argv.isEmpty()) return null;
            StringBuilder sb = new StringBuilder("#!/bin/sh\n");
            sb.append("while kill -0 ").append(pid).append(" 2>/dev/null; do sleep 1; done\n");
            sb.append("sleep 2\n");
            sb.append("cd ").append(shellQuote(LAUNCHER_DIR.toString())).append(" || exit 1\n");
            sb.append("exec");
            for (String arg : argv) sb.append(' ').append(shellQuote(arg));
            sb.append('\n');
            Path script = LAUNCHER_DIR.resolve("asymptote-restart.sh");
            Files.writeString(script, sb.toString(), StandardCharsets.UTF_8);
            script.toFile().setExecutable(true);
            return new RestartPlan(script, false);
        } catch (Exception exception) {
            AsymptoteAdminMod.LOGGER.error("[asymptote_admin] Не удалось подготовить перезапуск сервера: {}", exception.toString());
            return null;
        }
    }

    private static String windowsCommandLine(long pid) throws IOException, InterruptedException {
        ProcessBuilder builder = new ProcessBuilder(
                "powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
                "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; "
                        + "(Get-CimInstance Win32_Process -Filter 'ProcessId=" + pid + "').CommandLine");
        builder.redirectErrorStream(true);
        Process process = builder.start();
        String output = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8).trim();
        if (!process.waitFor(15, TimeUnit.SECONDS)) {
            process.destroyForcibly();
            return null;
        }
        if (output.isEmpty() || output.contains("Get-CimInstance") || output.contains("Exception")) return null;
        return output;
    }

    private static List<String> currentArgv() {
        List<String> result = new ArrayList<>();
        try {
            Path cmdline = Path.of("/proc/self/cmdline");
            if (Files.isReadable(cmdline)) {
                String raw = new String(Files.readAllBytes(cmdline), StandardCharsets.UTF_8);
                String[] parts = raw.split("\u0000", -1);
                int end = parts.length;
                while (end > 0 && parts[end - 1].isEmpty()) end--;
                for (int i = 0; i < end; i++) result.add(parts[i]);
                return result;
            }
        } catch (IOException ignored) {
            // fall through to ProcessHandle below
        }
        ProcessHandle.Info info = ProcessHandle.current().info();
        info.command().ifPresent(result::add);
        info.arguments().ifPresent(args -> {
            for (String arg : args) result.add(arg);
        });
        return result.size() <= 1 ? List.of() : result;
    }

    private static String shellQuote(String value) {
        return "'" + value.replace("'", "'\\''") + "'";
    }

    private static final class RestartPlan {
        private final Path script;
        private final boolean windows;

        private RestartPlan(Path script, boolean windows) {
            this.script = script;
            this.windows = windows;
        }

        private boolean launch() {
            try {
                ProcessBuilder builder;
                if (windows) {
                    builder = new ProcessBuilder("cmd.exe", "/c", script.getFileName().toString());
                } else {
                    builder = new ProcessBuilder("/bin/sh", script.getFileName().toString());
                }
                builder.directory(LAUNCHER_DIR.toFile());
                builder.inheritIO();
                builder.start();
                return true;
            } catch (IOException exception) {
                AsymptoteAdminMod.LOGGER.error("[asymptote_admin] Не удалось запустить {}: {}", script, exception.getMessage());
                return false;
            }
        }
    }
}
