package ru.commconfig.admin.mixin;

import it.unimi.dsi.fastutil.objects.Object2IntOpenHashMap;
import net.minecraft.world.entity.MobCategory;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.LocalMobCapCalculator;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;
import ru.commconfig.admin.WorldSettings;

/**
 * Applies the {@code /as mobs <множитель>} cap multiplier to the global per-category mob cap
 * of {@link net.minecraft.world.level.NaturalSpawner.SpawnState}.
 */
@Mixin(targets = "net.minecraft.world.level.NaturalSpawner$SpawnState")
public abstract class SpawnStateMixin {
    @Shadow
    private int spawnableChunkCount;

    @Shadow
    @Final
    private Object2IntOpenHashMap<MobCategory> mobCategoryCounts;

    @Shadow
    @Final
    private LocalMobCapCalculator localMobCapCalculator;

    @Inject(method = "canSpawnForCategory", at = @At("HEAD"), cancellable = true)
    private void commconfig$scaleMobCap(MobCategory category, ChunkPos chunkPos, CallbackInfoReturnable<Boolean> cir) {
        double multiplier = WorldSettings.mobSpawnMultiplier();
        if (multiplier == 1.0D) return;
        int vanillaCap = category.getMaxInstancesPerChunk() * this.spawnableChunkCount / (17 * 17);
        int scaledCap = (int) Math.floor(vanillaCap * multiplier);
        if (this.mobCategoryCounts.getInt(category) >= scaledCap) {
            cir.setReturnValue(false);
            return;
        }
        cir.setReturnValue(this.localMobCapCalculator.canSpawn(category, chunkPos));
    }
}
