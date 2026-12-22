package ru.asymptote.admin;

import com.mojang.logging.LogUtils;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.fml.ModContainer;
import net.neoforged.fml.common.Mod;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.server.ServerStartedEvent;
import net.neoforged.neoforge.event.server.ServerStoppingEvent;
import org.slf4j.Logger;

@Mod(AsymptoteAdminMod.MOD_ID)
public final class AsymptoteAdminMod {
    public static final String MOD_ID = "asymptote_admin";
    public static final Logger LOGGER = LogUtils.getLogger();

    public AsymptoteAdminMod(IEventBus modEventBus, ModContainer modContainer) {
        NeoForge.EVENT_BUS.addListener(AdminCommands::onRegisterCommands);
        NeoForge.EVENT_BUS.addListener(AdminCommands::onCommandEvent);
        NeoForge.EVENT_BUS.addListener(AsymptoteAdminMod::onServerStarted);
        NeoForge.EVENT_BUS.addListener(AsymptoteAdminMod::onServerStopping);
        NeoForge.EVENT_BUS.addListener(TpsTracker::onServerTick);
        NeoForge.EVENT_BUS.addListener(ServerRestart::onServerTick);
        VanishManager.register();
    }

    private static void onServerStarted(ServerStartedEvent event) {
        AdminData.load(event.getServer());
        WorldSettings.load(event.getServer());
        TpsTracker.reset();
        ServerRestart.clear();
        LOGGER.info("[asymptote_admin] Загружено владельцев: {}, множитель лимита мобов: x{}",
                AdminData.admins().size(), WorldSettings.formatMobMultiplier(WorldSettings.mobSpawnMultiplier()));
    }

    private static void onServerStopping(ServerStoppingEvent event) {
        AdminData.unload();
        WorldSettings.unload();
        TpsTracker.reset();
        ServerRestart.clear();
        VanishManager.clear();
    }
}
