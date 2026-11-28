package kz.kaznu.oildirt;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.widget.TextView;

/** Запускает локальный сервер и открывает лабораторию в Quest Browser. */
public class MainActivity extends Activity {
    static final String BROWSER = "com.oculus.browser";

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        TextView tv = new TextView(this);
        tv.setText("VR-лаборатория: запуск…");
        tv.setTextSize(28);
        tv.setGravity(Gravity.CENTER);
        setContentView(tv);

        startForegroundService(new Intent(this, LabServerService.class));
        waitAndOpen(tv, 0);
    }

    private void waitAndOpen(TextView tv, int attempt) {
        Handler h = new Handler(Looper.getMainLooper());
        if (LabServerService.ready) {
            open(tv);
        } else if (attempt < 50) {
            h.postDelayed(() -> waitAndOpen(tv, attempt + 1), 100);
        } else {
            tv.setText("Не удалось запустить локальный сервер.\n" + LabServerService.error);
        }
    }

    private void open(TextView tv) {
        Uri uri = Uri.parse("http://127.0.0.1:" + LabServerService.PORT + "/index.html?quest=1");
        Intent i = new Intent(Intent.ACTION_VIEW, uri);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            i.setPackage(BROWSER);
            startActivity(i);
        } catch (ActivityNotFoundException e) {
            try {
                i.setPackage(null);
                startActivity(i);
            } catch (ActivityNotFoundException e2) {
                tv.setText("Не найден браузер. Установите Meta Quest Browser.");
                return;
            }
        }
        finish();
    }
}
