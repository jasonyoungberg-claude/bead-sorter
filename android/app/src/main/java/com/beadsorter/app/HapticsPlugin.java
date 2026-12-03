// Generic native haptics bridge: the web layer describes effects as data and this plays them with Android's vibration
// APIs, so effects can be added or retuned in a web update without a new APK. The effects themselves live in
// src/platform/haptics.js. Never uses the web Vibration API.
//
// BeadHaptics.info() -> what the device supports (SDK level, primitives and their durations, predefined effects,
//   envelope limits, frequency range, amplitude control, vibrator ids). BRIDGE_VERSION goes up when features are added.
// BeadHaptics.play({ effects: [effect, ...], usage?, vibrator? }) -> { played: index } plays the FIRST effect the
//   device supports (-1 when none), so the JS can list a rich effect followed by simpler fallbacks. Effects:
//   { type: 'primitives', steps: [{ p: 'click', scale: 0.5, delay: 0, delayType: 'pause'|'offset' }] }   Android 11+
//   { type: 'envelope', sharpness?: 0.2, points: [[intensity, sharpness, ms], ...] }  (ends at intensity 0) Android 16+
//   { type: 'waveformEnvelope', hz?: 120, points: [[amplitude, hz, ms], ...] }                              Android 16+
//   { type: 'repeat', effect: {...}, preamble?: {...} }   (loops until cancel)                              Android 16+
//   { type: 'predefined', id: 'click'|'tick'|'heavyClick'|'doubleClick', strict?: true }                   Android 10+
//   { type: 'waveform', timings: [ms, ...], amplitudes?: [0-255, ...], repeat?: -1 }
//   { type: 'oneShot', ms: 20, amplitude?: 0-255 }
//   { type: 'feedback', constant: <HapticFeedbackConstants int>, flags?: 0 }   (View.performHapticFeedback)
//   Any effect may also carry minSdk. usage: 'touch', 'media', 'alarm', 'notification', 'ringtone', 'communication',
//   'hardware', 'physical', 'accessibility' or a VibrationAttributes int (applied on Android 13+).
// BeadHaptics.cancel() stops any vibration. BeadHaptics.viewHaptics({ enabled }) switches the WebView's own haptics.
package com.beadsorter.app;

import android.content.Context;
import android.os.Build;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.VibrationEffect.Composition;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.os.vibrator.VibratorEnvelopeEffectInfo;
import android.os.vibrator.VibratorFrequencyProfile;
import android.view.HapticFeedbackConstants;
import android.view.View;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

@CapacitorPlugin(name = "BeadHaptics")
public class HapticsPlugin extends Plugin {

    private static final int BRIDGE_VERSION = 1;
    private static final String[] PRIMITIVES = { "click", "tick", "lowTick", "thud", "spin", "quickRise", "slowRise", "quickFall" };
    private static final int[] PRIMITIVE_IDS = {
        Composition.PRIMITIVE_CLICK, Composition.PRIMITIVE_TICK, Composition.PRIMITIVE_LOW_TICK, Composition.PRIMITIVE_THUD,
        Composition.PRIMITIVE_SPIN, Composition.PRIMITIVE_QUICK_RISE, Composition.PRIMITIVE_SLOW_RISE, Composition.PRIMITIVE_QUICK_FALL
    };
    private static final String[] EFFECTS = { "click", "tick", "heavyClick", "doubleClick" };
    private static final int[] EFFECT_IDS = {
        VibrationEffect.EFFECT_CLICK, VibrationEffect.EFFECT_TICK, VibrationEffect.EFFECT_HEAVY_CLICK, VibrationEffect.EFFECT_DOUBLE_CLICK
    };

    private VibratorManager manager;
    private Vibrator vibrator;

    @Override
    public void load() {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            manager = ctx.getSystemService(VibratorManager.class);
            vibrator = manager != null ? manager.getDefaultVibrator() : null;
        } else {
            vibrator = ctx.getSystemService(Vibrator.class);
        }
    }

    /** viewHaptics({ enabled }): the WebView's own automatic haptics, such as its long-press buzz. The game turns
     * them off while it plays its own (they would double up) and back on when its haptics are off. 'feedback'
     * effects pass FLAG_IGNORE_VIEW_SETTING, so they play either way. */
    @PluginMethod
    public void viewHaptics(PluginCall call) {
        final boolean on = Boolean.TRUE.equals(call.getBoolean("enabled", true));
        final View view = getBridge() != null ? getBridge().getWebView() : null;
        if (view != null) view.post(() -> view.setHapticFeedbackEnabled(on));
        call.resolve();
    }

    @PluginMethod
    public void info(PluginCall call) {
        JSObject r = new JSObject();
        r.put("version", BRIDGE_VERSION);
        r.put("sdk", Build.VERSION.SDK_INT);
        boolean has = vibrator != null && vibrator.hasVibrator();
        r.put("hasVibrator", has);
        if (!has) { call.resolve(r); return; }
        try {
            r.put("amplitudeControl", vibrator.hasAmplitudeControl());
            if (manager != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) r.put("vibratorIds", JSArray.from(manager.getVibratorIds()));
            JSObject prims = new JSObject();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                // Duration in ms per supported primitive (-1 when the duration is unknown, before Android 12).
                boolean[] ok = vibrator.arePrimitivesSupported(PRIMITIVE_IDS);
                int[] ms = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? vibrator.getPrimitiveDurations(PRIMITIVE_IDS) : null;
                for (int i = 0; i < PRIMITIVES.length; i++) if (ok[i]) prims.put(PRIMITIVES[i], ms != null ? ms[i] : -1);
            }
            r.put("primitives", prims);
            JSObject effects = new JSObject();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                int[] s = vibrator.areEffectsSupported(EFFECT_IDS);
                for (int i = 0; i < EFFECTS.length; i++) {
                    effects.put(EFFECTS[i], s[i] == Vibrator.VIBRATION_EFFECT_SUPPORT_YES ? "yes" : s[i] == Vibrator.VIBRATION_EFFECT_SUPPORT_NO ? "no" : "unknown");
                }
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                for (String e : EFFECTS) effects.put(e, "unknown");
            }
            r.put("effects", effects);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                float f = vibrator.getResonantFrequency(), q = vibrator.getQFactor();
                if (!Float.isNaN(f)) r.put("resonantHz", f);
                if (!Float.isNaN(q)) r.put("qFactor", q);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.BAKLAVA) {
                boolean env = vibrator.areEnvelopeEffectsSupported();
                r.put("envelope", env);
                if (env) {
                    VibratorEnvelopeEffectInfo ei = vibrator.getEnvelopeEffectInfo();
                    JSObject e = new JSObject();
                    e.put("maxSize", ei.getMaxSize());
                    e.put("minControlPointMs", ei.getMinControlPointDurationMillis());
                    e.put("maxControlPointMs", ei.getMaxControlPointDurationMillis());
                    e.put("maxDurationMs", ei.getMaxDurationMillis());
                    r.put("envelopeInfo", e);
                }
                VibratorFrequencyProfile fp = vibrator.getFrequencyProfile();
                if (fp != null) {
                    JSObject p = new JSObject();
                    p.put("minHz", fp.getMinFrequencyHz());
                    p.put("maxHz", fp.getMaxFrequencyHz());
                    p.put("maxAccelerationGs", fp.getMaxOutputAccelerationGs());
                    r.put("frequency", p);
                }
            }
        } catch (RuntimeException ignored) {
            // Report what was gathered.
        }
        call.resolve(r);
    }

    @PluginMethod
    public void play(PluginCall call) {
        int played = -1;
        try {
            JSArray list = call.getArray("effects");
            Vibrator v = pickVibrator(call.getInt("vibrator"));
            if (list != null && v != null && v.hasVibrator()) {
                for (int i = 0; i < list.length() && played < 0; i++) {
                    JSONObject e = list.optJSONObject(i);
                    if (e == null) continue;
                    try {
                        if ("feedback".equals(e.optString("type"))) {
                            if (feedback(e)) played = i;
                            continue;
                        }
                        VibrationEffect effect = build(v, e);
                        if (effect != null) {
                            vibrate(v, effect, call.getData().opt("usage"));
                            played = i;
                        }
                    } catch (JSONException | RuntimeException bad) {
                        // Not playable here (bad data or rejected by the device): try the next one.
                    }
                }
            }
        } catch (RuntimeException ignored) {
            // A device that rejects everything simply stays still.
        }
        JSObject r = new JSObject();
        r.put("played", played);
        call.resolve(r);
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        try {
            if (manager != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) manager.cancel();
            else if (vibrator != null) vibrator.cancel();
        } catch (RuntimeException ignored) {
            // Nothing to stop.
        }
        call.resolve();
    }

    private Vibrator pickVibrator(Integer id) {
        if (id != null && manager != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) return manager.getVibrator(id);
        return vibrator;
    }

    /** The effect described by e, or null when this device can't play it. */
    private VibrationEffect build(Vibrator v, JSONObject e) throws JSONException {
        if (Build.VERSION.SDK_INT < e.optInt("minSdk", 0)) return null;
        switch (e.optString("type")) {
            case "primitives": {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return null;
                JSONArray steps = e.getJSONArray("steps");
                if (steps.length() == 0) return null;
                Composition c = VibrationEffect.startComposition();
                for (int i = 0; i < steps.length(); i++) {
                    JSONObject s = steps.getJSONObject(i);
                    int id = primitiveId(s.opt("p"));
                    if (id < 0 || !v.areAllPrimitivesSupported(id)) return null;
                    float scale = (float) s.optDouble("scale", 1.0);
                    int delay = Math.max(0, s.optInt("delay", 0));
                    if ("offset".equals(s.optString("delayType"))) {
                        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.BAKLAVA) return null;
                        c.addPrimitive(id, scale, delay, Composition.DELAY_TYPE_RELATIVE_START_OFFSET);
                    } else {
                        c.addPrimitive(id, scale, delay);
                    }
                }
                return c.compose();
            }
            case "envelope": {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.BAKLAVA || !v.areEnvelopeEffectsSupported()) return null;
                VibrationEffect.BasicEnvelopeBuilder b = new VibrationEffect.BasicEnvelopeBuilder();
                if (e.has("sharpness")) b.setInitialSharpness((float) e.getDouble("sharpness"));
                JSONArray pts = e.getJSONArray("points");
                for (int i = 0; i < pts.length(); i++) {
                    JSONArray p = pts.getJSONArray(i);
                    b.addControlPoint((float) p.getDouble(0), (float) p.getDouble(1), p.getLong(2));
                }
                return b.build();
            }
            case "waveformEnvelope": {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.BAKLAVA || !v.areEnvelopeEffectsSupported()) return null;
                VibrationEffect.WaveformEnvelopeBuilder b = new VibrationEffect.WaveformEnvelopeBuilder();
                if (e.has("hz")) b.setInitialFrequencyHz((float) e.getDouble("hz"));
                JSONArray pts = e.getJSONArray("points");
                for (int i = 0; i < pts.length(); i++) {
                    JSONArray p = pts.getJSONArray(i);
                    b.addControlPoint((float) p.getDouble(0), (float) p.getDouble(1), p.getLong(2));
                }
                return b.build();
            }
            case "repeat": {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.BAKLAVA) return null;
                VibrationEffect loop = build(v, e.getJSONObject("effect"));
                if (loop == null) return null;
                if (!e.has("preamble")) return VibrationEffect.createRepeatingEffect(loop);
                VibrationEffect pre = build(v, e.getJSONObject("preamble"));
                return pre == null ? null : VibrationEffect.createRepeatingEffect(pre, loop);
            }
            case "predefined": {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return null;
                int id = indexOf(EFFECTS, e.optString("id"));
                if (id < 0) return null;
                if (e.optBoolean("strict") && (Build.VERSION.SDK_INT < Build.VERSION_CODES.R
                    || v.areAllEffectsSupported(EFFECT_IDS[id]) != Vibrator.VIBRATION_EFFECT_SUPPORT_YES)) return null;
                return VibrationEffect.createPredefined(EFFECT_IDS[id]);
            }
            case "waveform": {
                JSONArray t = e.getJSONArray("timings");
                JSONArray a = e.optJSONArray("amplitudes");
                long[] timings = new long[t.length()];
                for (int i = 0; i < timings.length; i++) timings[i] = Math.max(0, t.getLong(i));
                int repeat = e.optInt("repeat", -1);
                if (a == null) return VibrationEffect.createWaveform(timings, repeat);
                int[] amps = new int[timings.length];
                for (int i = 0; i < amps.length; i++) amps[i] = amplitude(v, a.optInt(i, 0));
                return VibrationEffect.createWaveform(timings, amps, repeat);
            }
            case "oneShot":
                return VibrationEffect.createOneShot(Math.max(1, e.getLong("ms")), e.has("amplitude") ? amplitude(v, e.getInt("amplitude")) : VibrationEffect.DEFAULT_AMPLITUDE);
            default:
                return null;
        }
    }

    /** View.performHapticFeedback on the WebView: no permission needed and it follows the system touch setting. */
    private boolean feedback(JSONObject e) throws JSONException {
        if (Build.VERSION.SDK_INT < e.optInt("minSdk", 0)) return false;
        final int constant = e.getInt("constant"), flags = e.optInt("flags", 0) | HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING;
        final View view = getBridge() != null ? getBridge().getWebView() : null;
        if (view == null) return false;
        view.post(() -> view.performHapticFeedback(constant, flags));
        return true;
    }

    private void vibrate(Vibrator v, VibrationEffect effect, Object usage) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && usage != null) {
            v.vibrate(effect, VibrationAttributes.createForUsage(usageId(usage)));
        } else {
            v.vibrate(effect);
        }
    }

    private static int usageId(Object usage) {
        if (usage instanceof Number) return ((Number) usage).intValue();
        switch (String.valueOf(usage)) {
            case "touch": return VibrationAttributes.USAGE_TOUCH;
            case "media": return VibrationAttributes.USAGE_MEDIA;
            case "alarm": return VibrationAttributes.USAGE_ALARM;
            case "notification": return VibrationAttributes.USAGE_NOTIFICATION;
            case "ringtone": return VibrationAttributes.USAGE_RINGTONE;
            case "communication": return VibrationAttributes.USAGE_COMMUNICATION_REQUEST;
            case "hardware": return VibrationAttributes.USAGE_HARDWARE_FEEDBACK;
            case "physical": return VibrationAttributes.USAGE_PHYSICAL_EMULATION;
            case "accessibility": return VibrationAttributes.USAGE_ACCESSIBILITY;
            default: return VibrationAttributes.USAGE_UNKNOWN;
        }
    }

    private static int primitiveId(Object p) {
        if (p instanceof Number) return ((Number) p).intValue();
        int i = indexOf(PRIMITIVES, String.valueOf(p));
        return i < 0 ? -1 : PRIMITIVE_IDS[i];
    }

    private static int indexOf(String[] names, String name) {
        for (int i = 0; i < names.length; i++) if (names[i].equals(name)) return i;
        return -1;
    }

    private static int amplitude(Vibrator v, int amp) {
        if (amp <= 0) return 0;
        return v.hasAmplitudeControl() ? Math.min(255, amp) : VibrationEffect.DEFAULT_AMPLITUDE;
    }
}
