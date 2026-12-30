package app.youxu.client;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.os.Build;
import android.webkit.CookieManager;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 自动更新。开着应用时先问一声；在后台时，安卓 12 以上直接装好，更早的系统或厂商不让直接装的，发一条通知，点一下就装。
 * 安装包的签名由系统核对，和现在装的不是同一把钥匙签的装不上。
 */
public class Update extends BroadcastReceiver {
    private static final int NOTICE = 2;
    private static final long HOUR = 3600_000L;
    private static final AtomicBoolean busy = new AtomicBoolean();

    /** 打开应用时看一眼，最多半小时一次。 */
    static void ask(Activity a) {
        new Thread(() -> look(a, HOUR / 2, (v, file, size) -> a.runOnUiThread(() -> {
            SharedPreferences m = memo(a);
            // 说过“以后再说”的，同一版一天只问一次。
            if (a.isFinishing() || !Watch.front || (v.equals(m.getString("later", "")) && System.currentTimeMillis() - m.getLong("laterAt", 0) < 24 * HOUR)) return;
            new AlertDialog.Builder(a).setTitle(L.t("有序有新版 ", "New Youxu version: ") + v).setMessage(L.t("现在更新只要几秒，登录不会丢。更新时应用会关一下，好了再点开就行。\n\n手机如果问要不要允许有序安装应用，请点允许，只会问这一次。", "Updating takes a few seconds and you stay signed in. The app closes while it updates; just open it again.\n\nIf your phone asks whether Youxu may install apps, choose Allow. It only asks once."))
                .setPositiveButton(L.t("现在更新", "Update now"), (d, w) -> { say(a, L.t("正在更新", "Updating")); new Thread(() -> work(a.getApplicationContext(), v, file, size, true)).start(); })
                .setNegativeButton(L.t("以后再说", "Later"), (d, w) -> m.edit().putString("later", v).putLong("laterAt", System.currentTimeMillis()).apply()).show();
        }))).start();
    }
    /** 后台检查，在工作线程里调用，装完才返回：任务一结束系统就会冻住应用，剩下的就做不完了。 */
    static void quiet(Context c) { look(c, 3 * HOUR, (v, file, size) -> {
        // 系统要人点一下才能装的，同一版一天只提醒一次。
        boolean free = Build.VERSION.SDK_INT >= 31 && c.getPackageManager().canRequestPackageInstalls();
        if (Watch.front || (!free && v.equals(memo(c).getString("told", "")) && System.currentTimeMillis() - memo(c).getLong("toldAt", 0) < 24 * HOUR)) return;
        work(c, v, file, size, false);
    }); }

    private interface Found { void at(String version, String file, long size); }
    private static void look(Context c, long every, Found f) {
        String cookie = CookieManager.getInstance().getCookie(Main.SITE);
        SharedPreferences m = memo(c);
        long gap = System.currentTimeMillis() - m.getLong("at", 0);
        if (cookie == null || !cookie.contains("pm_sid") || (gap >= 0 && gap < every)) return;
        try {
            JSONObject o = new JSONObject(Watch.get("/api/client", cookie)).optJSONObject("android");
            m.edit().putLong("at", System.currentTimeMillis()).apply();
            if (o != null && newer(o.getString("version"), BuildConfig.VERSION_NAME)) f.at(o.getString("version"), o.getString("file"), o.getLong("size"));
        } catch (Exception e) { android.util.Log.w("youxu", "没查成新版", e); }
    }
    static boolean newer(String a, String b) {
        String[] x = a.split("\\."), y = b.split("\\.");
        for (int i = 0; i < 3; i++) { int p = i < x.length ? Integer.parseInt(x[i]) : 0, q = i < y.length ? Integer.parseInt(y[i]) : 0; if (p != q) return p > q; }
        return false;
    }

    private static void work(Context c, String version, String file, long size, boolean asked) {
        if (!busy.compareAndSet(false, true)) return;
        try { install(c, version, file, size, asked); }
        catch (Exception e) { android.util.Log.w("youxu", "没更新成", e); if (asked) new android.os.Handler(c.getMainLooper()).post(() -> say(c, L.t("没更新成，检查一下网络再试", "The update failed. Check your network and try again"))); }
        finally { busy.set(false); }
    }
    private static void install(Context c, String version, String file, long size, boolean asked) throws Exception {
        PackageInstaller pi = c.getPackageManager().getPackageInstaller();
        for (PackageInstaller.SessionInfo s : pi.getMySessions()) try { pi.abandonSession(s.getSessionId()); } catch (RuntimeException e) { /* 上次没装完的，清不掉也不要紧 */ }
        PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        p.setAppPackageName(c.getPackageName());
        p.setSize(size);
        if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id = pi.createSession(p);
        try (PackageInstaller.Session s = pi.openSession(id)) {
            HttpURLConnection h = (HttpURLConnection) new URL(Main.SITE + "/download/" + file).openConnection();
            h.setConnectTimeout(15_000);
            h.setReadTimeout(30_000);
            h.setRequestProperty("Cookie", CookieManager.getInstance().getCookie(Main.SITE));
            long got = 0;
            try (InputStream in = h.getInputStream(); OutputStream out = s.openWrite("base.apk", 0, size)) {
                byte[] b = new byte[65536];
                for (int n; (n = in.read(b)) > 0; got += n) out.write(b, 0, n);
                s.fsync(out);
            } finally { h.disconnect(); }
            if (got != size) throw new IOException(L.t("安装包没下全", "The download is incomplete"));
            // 等下载时用户又打开了应用，就不在他眼前把应用关掉，下次再说。
            if (!asked && Watch.front) { s.abandon(); return; }
            memo(c).edit().putBoolean("asked", asked).apply();
            Intent back = new Intent(c, Update.class).putExtra("version", version).putExtra("asked", asked);
            s.commit(PendingIntent.getBroadcast(c, id, back, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0)).getIntentSender());
        } catch (Exception e) { try { pi.abandonSession(id); } catch (RuntimeException x) { /* 已经没了 */ } throw e; }
    }

    /** 系统告诉我们装得怎么样；装好以后，新版自己也会收到一次通知。 */
    @Override public void onReceive(Context c, Intent i) {
        if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(i.getAction())) {
            Watch.plan(c);
            boolean asked = memo(c).getBoolean("asked", false);
            memo(c).edit().clear().apply();
            // 系统不许装完自己打开，留一条通知让他点回来。后台装的不打扰。
            if (asked) notice(c, L.t("更新好了", "Updated"), L.t("现在是 ", "This is now version ") + BuildConfig.VERSION_NAME + L.t("，点这里接着用。", ". Tap to continue."), PendingIntent.getActivity(c, NOTICE, new Intent(c, Main.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
            return;
        }
        int status = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        String version = i.getStringExtra("version");
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent ok = i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (ok == null) return;
            ok.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (Watch.front) try { c.startActivity(ok); return; } catch (ActivityNotFoundException e) { /* 打不开就发通知 */ }
            memo(c).edit().putString("told", version).putLong("toldAt", System.currentTimeMillis()).apply();
            notice(c, L.t("有序有新版 ", "New Youxu version: ") + version, L.t("点这里更新，几秒就好。", "Tap to update. It takes a few seconds."), PendingIntent.getActivity(c, NOTICE, ok, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        } else if (status != PackageInstaller.STATUS_SUCCESS && status != PackageInstaller.STATUS_FAILURE_ABORTED) {
            android.util.Log.w("youxu", "没装上：" + i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
            if (i.getBooleanExtra("asked", false)) say(c, L.t("没装上，可以到“客户端”页下载安装包", "It was not installed. You can download it from the “Get the apps” page"));
        }
    }
    private static void notice(Context c, String title, String text, PendingIntent p) {
        c.getSystemService(NotificationManager.class).notify(NOTICE, new Notification.Builder(c, Watch.CHANNEL).setSmallIcon(R.drawable.bell).setColor(0xFF2B59FF).setContentTitle(title).setContentText(text).setContentIntent(p).setAutoCancel(true).build());
    }
    private static SharedPreferences memo(Context c) { return c.getSharedPreferences("update", Context.MODE_PRIVATE); }
    private static void say(Context c, String t) { Toast.makeText(c, t, Toast.LENGTH_LONG).show(); }
}
