// Native haptics for the game: named effects built from the richest vibration API the device supports.
// Tiers, best first: Android 16 envelope effects (win swell), VibrationEffect.Composition primitives (Android 11+),
// predefined effects (Android 10), and short amplitude-controlled waveforms (Android 8-9). The web Vibration API is
// never used; the JS side is src/platform/haptics.js.
package com.beadsorter.app;

import android.content.Context;
import android.os.Build;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.VibrationEffect.Composition;
import android.os.Vibrator;
import android.os.VibratorManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "BeadHaptics")
public class HapticsPlugin extends Plugin {

    private Vibrator vibrator;

    @Override
    public void load() {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            VibratorManager vm = (VibratorManager) ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
            vibrator = vm != null ? vm.getDefaultVibrator() : null;
        } else {
            vibrator = ctx.getSystemService(Vibrator.class);
        }
    }

    /** play({ effect, times? }): effect is tap, long, land, complete, unlock, error or win. Never rejects. */
    @PluginMethod
    public void play(PluginCall call) {
        try {
            if (vibrator != null && vibrator.hasVibrator()) {
                String name = call.getString("effect", "");
                VibrationEffect effect = build(name, call.getArray("times"));
                // Direct responses to a touch follow the system "touch feedback" setting; game events are media.
                boolean touch = name.equals("tap") || name.equals("long") || name.equals("error");
                if (effect != null) vibrate(effect, touch);
            }
        } catch (RuntimeException ignored) {
            // A device that rejects an effect simply stays still.
        }
        call.resolve();
    }

    private VibrationEffect build(String name, JSArray times) {
        switch (name) {
            case "tap":
                if (prims(Composition.PRIMITIVE_CLICK)) return compose().addPrimitive(Composition.PRIMITIVE_CLICK, 0.45f).compose();
                return predefinedOr(VibrationEffect.EFFECT_TICK, 12, 70);
            case "long":
                if (prims(Composition.PRIMITIVE_CLICK)) return compose().addPrimitive(Composition.PRIMITIVE_CLICK, 0.8f).compose();
                return predefinedOr(VibrationEffect.EFFECT_CLICK, 18, 130);
            case "land":
                return land(times);
            case "complete":
                if (prims(Composition.PRIMITIVE_QUICK_RISE, Composition.PRIMITIVE_CLICK)) {
                    return compose().addPrimitive(Composition.PRIMITIVE_QUICK_RISE, 0.3f)
                        .addPrimitive(Composition.PRIMITIVE_CLICK, 0.6f).compose();
                }
                return predefinedOr(VibrationEffect.EFFECT_CLICK, 20, 140);
            case "unlock":
                if (prims(Composition.PRIMITIVE_QUICK_RISE, Composition.PRIMITIVE_CLICK, Composition.PRIMITIVE_TICK)) {
                    return compose().addPrimitive(Composition.PRIMITIVE_QUICK_RISE, 0.3f)
                        .addPrimitive(Composition.PRIMITIVE_CLICK, 0.6f)
                        .addPrimitive(Composition.PRIMITIVE_TICK, 0.5f, 90)
                        .addPrimitive(Composition.PRIMITIVE_TICK, 0.7f, 70).compose();
                }
                return predefinedOr(VibrationEffect.EFFECT_DOUBLE_CLICK, 20, 140);
            case "error":
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && prims(Composition.PRIMITIVE_THUD)) {
                    return compose().addPrimitive(Composition.PRIMITIVE_THUD, 0.5f).compose();
                }
                if (prims(Composition.PRIMITIVE_CLICK)) {
                    return compose().addPrimitive(Composition.PRIMITIVE_CLICK, 0.5f)
                        .addPrimitive(Composition.PRIMITIVE_CLICK, 0.4f, 60).compose();
                }
                return predefinedOr(VibrationEffect.EFFECT_DOUBLE_CLICK, 25, 110);
            case "win":
                return win();
            default:
                return null;
        }
    }

    /** A soft tick as each bead lands; times are milliseconds from now. */
    private VibrationEffect land(JSArray times) {
        int n = times == null ? 0 : Math.min(times.length(), 8);
        if (n == 0) return null;
        if (prims(Composition.PRIMITIVE_TICK)) {
            int tick = 10;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                tick = Math.max(1, vibrator.getPrimitiveDurations(Composition.PRIMITIVE_TICK)[0]);
            }
            Composition c = compose();
            long end = 0;
            for (int i = 0; i < n; i++) {
                long at = Math.max(end, times.optLong(i));
                // Delays count from the end of the previous primitive.
                c.addPrimitive(Composition.PRIMITIVE_TICK, i == n - 1 ? 0.5f : 0.3f, (int) (at - end));
                end = at + tick;
            }
            return c.compose();
        }
        // Older devices: a waveform of short pulses at the same times.
        long[] timing = new long[n * 2];
        int[] amp = new int[n * 2];
        long end = 0;
        for (int i = 0; i < n; i++) {
            long at = Math.max(end, times.optLong(i));
            timing[i * 2] = at - end;
            timing[i * 2 + 1] = 8;
            amp[i * 2 + 1] = amplitude(60);
            end = at + 8;
        }
        return VibrationEffect.createWaveform(timing, amp, -1);
    }

    /** A gentle swell and settle for finishing a picture. */
    private VibrationEffect win() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.BAKLAVA && vibrator.areEnvelopeEffectsSupported()) {
            try {
                return new VibrationEffect.BasicEnvelopeBuilder()
                    .setInitialSharpness(0.2f)
                    .addControlPoint(0.5f, 0.3f, 280)
                    .addControlPoint(0.8f, 0.7f, 120)
                    .addControlPoint(0.3f, 0.5f, 120)
                    .addControlPoint(0.0f, 0.4f, 260)
                    .build();
            } catch (RuntimeException ignored) {
                // Fall through to primitives.
            }
        }
        if (prims(Composition.PRIMITIVE_SLOW_RISE, Composition.PRIMITIVE_CLICK, Composition.PRIMITIVE_TICK)) {
            return compose().addPrimitive(Composition.PRIMITIVE_SLOW_RISE, 0.4f)
                .addPrimitive(Composition.PRIMITIVE_CLICK, 0.8f)
                .addPrimitive(Composition.PRIMITIVE_TICK, 0.5f, 110)
                .addPrimitive(Composition.PRIMITIVE_TICK, 0.3f, 110).compose();
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) return VibrationEffect.createPredefined(VibrationEffect.EFFECT_HEAVY_CLICK);
        return VibrationEffect.createWaveform(new long[] { 0, 30, 90, 15 }, new int[] { 0, amplitude(160), 0, amplitude(80) }, -1);
    }

    private Composition compose() {
        return VibrationEffect.startComposition();
    }

    private boolean prims(int... ids) {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && vibrator.areAllPrimitivesSupported(ids);
    }

    private VibrationEffect predefinedOr(int effectId, long ms, int amp) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) return VibrationEffect.createPredefined(effectId);
        return VibrationEffect.createOneShot(ms, amplitude(amp));
    }

    private int amplitude(int amp) {
        return vibrator.hasAmplitudeControl() ? amp : VibrationEffect.DEFAULT_AMPLITUDE;
    }

    private void vibrate(VibrationEffect effect, boolean touch) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            int usage = touch ? VibrationAttributes.USAGE_TOUCH : VibrationAttributes.USAGE_MEDIA;
            vibrator.vibrate(effect, VibrationAttributes.createForUsage(usage));
        } else {
            vibrator.vibrate(effect);
        }
    }
}
