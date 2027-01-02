package io.github.bearbabybaby_ai.surge;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

/** 私密語音通話（試用）：通話中維持麥克風、切換聽筒／擴音、靠近耳朵關螢幕。不錄音、不存檔。 */
public class CallService extends Service {
    static volatile boolean on, spk;
    static PowerManager.WakeLock near;
    static final Handler H = new Handler(Looper.getMainLooper());

    static void set(Activity act, boolean want, boolean speaker, String name) {
        Context c = act.getApplicationContext();
        H.post(() -> {
            if (!want && !on) return;
            boolean first = want && !on;
            on = want;
            spk = speaker;
            H.removeCallbacksAndMessages(null);
            if (first) try {
                c.startForegroundService(new Intent(c, CallService.class).putExtra("name", name));
            } catch (Exception ignored) { } // 開不了通知也能講，只是切到背景時可能沒聲音
            route(c);
            // WebView 開始播聲音時會自己改一次出聲的地方，稍後再設定一次
            if (want) { H.postDelayed(() -> route(c), 700); H.postDelayed(() -> route(c), 2500); }
            else c.stopService(new Intent(c, CallService.class));
        });
    }

    static void route(Context c) {
        AudioManager am = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
        try {
            if (!on) {
                if (Build.VERSION.SDK_INT >= 31) am.clearCommunicationDevice(); else am.setSpeakerphoneOn(false);
                am.setMode(AudioManager.MODE_NORMAL);
                near(c, false);
                return;
            }
            am.setMode(AudioManager.MODE_IN_COMMUNICATION);
            boolean ear = !spk;
            if (Build.VERSION.SDK_INT >= 31) {
                AudioDeviceInfo best = null;
                int rank = 9;
                for (AudioDeviceInfo d : am.getAvailableCommunicationDevices()) {
                    int r = rank(d.getType());
                    if (spk ? d.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER : r < rank) { best = d; rank = r; }
                }
                if (best != null) { am.setCommunicationDevice(best); ear = best.getType() == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE; }
            } else am.setSpeakerphoneOn(spk);
            near(c, ear);
        } catch (Exception ignored) { }
    }

    /** 沒開擴音時：耳機優先，其次聽筒，都沒有才用喇叭 */
    static int rank(int t) {
        switch (t) {
            case AudioDeviceInfo.TYPE_WIRED_HEADSET: case AudioDeviceInfo.TYPE_WIRED_HEADPHONES: case AudioDeviceInfo.TYPE_USB_HEADSET: return 0;
            case AudioDeviceInfo.TYPE_BLUETOOTH_SCO: case 26 /* BLE_HEADSET */: return 1;
            case AudioDeviceInfo.TYPE_BUILTIN_EARPIECE: return 2;
            default: return 5;
        }
    }

    static void near(Context c, boolean want) {
        PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
        if (near == null && want && pm.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK))
            near = pm.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "surge:call");
        if (near == null) return;
        if (want && !near.isHeld()) near.acquire(4 * 60 * 60 * 1000L);
        if (!want && near.isHeld()) near.release();
    }

    @Override
    public int onStartCommand(Intent i, int flags, int startId) {
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel("surge_call", "語音通話", NotificationManager.IMPORTANCE_LOW));
        PendingIntent pi = PendingIntent.getActivity(this, 1, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        String name = i == null ? "" : String.valueOf(i.getStringExtra("name"));
        Notification n = new Notification.Builder(this, "surge_call").setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("Surge 語音通話中").setContentText(name).setContentIntent(pi).setOngoing(true).build();
        try {
            if (Build.VERSION.SDK_INT >= 30) startForeground(8690, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            else startForeground(8690, n);
        } catch (Exception e) { stopSelf(); }
        if (!on) stopSelf();
        return START_NOT_STICKY;
    }

    @Override
    public IBinder onBind(Intent i) { return null; }
}
