package ru.commconfig.admin.mixin;

import it.unimi.dsi.fastutil.objects.Object2IntMap;
import net.minecraft.world.entity.MobCategory;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;
import ru.commconfig.admin.WorldSettings;

/**
 * Applies the {@code /as mobs <множитель>} cap multiplier to the local per-player mob cap of
 * {@link net.minecraft.world.level.LocalMobCapCalculator.MobCounts}.
 */
@Mixin(targets = "net.minecraft.world.level.LocalMobCapCalculator$MobCounts")
public abstract class MobCountsMixin {
    @Shadow
    @Final
    private Object2IntMap<MobCategory> counts;

    @Inject(method = "canSpawn", at = @At("HEAD"), cancellable = true)
    private void commconfig$scaleLocalMobCap(MobCategory category, CallbackInfoReturnable<Boolean> cir) {
        double multiplier = WorldSettings.mobSpawnMultiplier();
        if (multiplier == 1.0D) return;
        int limit = (int) Math.floor(category.getMaxInstancesPerChunk() * multiplier);
        cir.setReturnValue(this.counts.getOrDefault(category, 0) < limit);
    }
}
