package ru.commconfig.admin.mixin;

import net.minecraft.network.chat.Component;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.players.PlayerList;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import ru.commconfig.admin.VanishManager;

import java.util.List;
import java.util.function.Function;

/**
 * Restricts join, leave, death and advancement broadcasts about vanished players to staff only.
 */
@Mixin(PlayerList.class)
public abstract class PlayerListMixin {
    @Shadow
    @Final
    private MinecraftServer server;

    @Shadow
    public abstract List<ServerPlayer> getPlayers();

    @Inject(
            method = "broadcastSystemMessage(Lnet/minecraft/network/chat/Component;Ljava/util/function/Function;Z)V",
            at = @At("HEAD"),
            cancellable = true
    )
    private void commconfig$filterVanishedMessages(
            Component message,
            Function<ServerPlayer, Component> perPlayer,
            boolean overlay,
            CallbackInfo ci
    ) {
        if (!VanishManager.shouldHideSystemMessage(message)) return;
        ci.cancel();
        this.server.sendSystemMessage(message);
        for (ServerPlayer player : this.getPlayers()) {
            if (!VanishManager.canSeeVanished(player)) continue;
            Component component = perPlayer.apply(player);
            if (component != null) {
                player.sendSystemMessage(component, overlay);
            }
        }
    }
}
