package io.github.bearbabybaby_ai.surge;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

import java.security.SecureRandom;

/** 「讓電腦連線」：開著時手機提供檔案給電腦讀取，關掉就停止。配對碼每次開啟重新產生，只放在記憶體。 */
public class ServerService extends Service {
    static volatile String code;
    PhoneServer server;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (server == null) {
            code = String.format("%06d", new SecureRandom().nextInt(1000000));
            NotificationManager nm = getSystemService(NotificationManager.class);
            nm.createNotificationChannel(new NotificationChannel("surge_link", "電腦連線", NotificationManager.IMPORTANCE_LOW));
            PendingIntent pi = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
            Notification n = new Notification.Builder(this, "surge_link")
                    .setSmallIcon(R.mipmap.ic_launcher)
                    .setContentTitle("Surge 電腦連線中")
                    .setContentText("配對碼 " + code)
                    .setContentIntent(pi)
                    .setOngoing(true)
                    .build();
            if (Build.VERSION.SDK_INT >= 29) startForeground(8686, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            else startForeground(8686, n);
            server = new PhoneServer(getApplicationContext());
            server.start();
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        if (server != null) server.stop();
        server = null;
        code = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
