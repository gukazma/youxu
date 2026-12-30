package app.youxu.client;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.webkit.CookieManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * 应用在后台时，隔一阵看一眼有没有新消息和新通知。系统最短只许 15 分钟一次，省电模式下更久；
 * 要做到马上提醒得接各家手机厂商的推送，这里没接。
 */
public class Watch extends JobService {
    static volatile boolean front = false;
    static final String CHANNEL = "news";

    static void plan(Context c) {
        c.getSystemService(NotificationManager.class).createNotificationChannel(new NotificationChannel(CHANNEL, L.t("消息和通知", "Messages and notifications"), NotificationManager.IMPORTANCE_HIGH));
        JobScheduler s = c.getSystemService(JobScheduler.class);
        if (s.getPendingJob(1) == null) s.schedule(new JobInfo.Builder(1, new ComponentName(c, Watch.class)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(15 * 60_000).setPersisted(true).build());
    }
    /** 打开应用就算看过了，清掉提醒。 */
    static void seen(Context c) { c.getSystemService(NotificationManager.class).cancelAll(); }

    @Override public boolean onStartJob(JobParameters p) {
        if (front) return false;
        String cookie = CookieManager.getInstance().getCookie(Main.SITE);
        if (cookie == null || !cookie.contains("pm_sid")) return false;
        new Thread(() -> { try { look(cookie); } catch (Exception e) { android.util.Log.w("youxu", "没看成新消息", e); } Update.quiet(this); jobFinished(p, false); }).start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters p) { return true; }

    private void look(String cookie) throws Exception {
        SharedPreferences m = getSharedPreferences("watch", MODE_PRIVATE);
        SharedPreferences.Editor e = m.edit();
        JSONArray chats = new JSONArray(get("/api/chats", cookie));
        for (int i = 0; i < chats.length(); i++) {
            JSONObject c = chats.getJSONObject(i), last = c.optJSONObject("last");
            if (last == null || c.getInt("unread") == 0 || c.getBoolean("muted")) continue;
            String key = "chat" + c.getInt("id"), at = last.getString("at");
            if (at.equals(m.getString(key, ""))) continue;
            e.putString(key, at);
            boolean group = "group".equals(c.getString("kind"));
            tell(c.getInt("id"), c.getString("name"), (group && !last.isNull("who") ? last.getString("who") + L.t("：", ": ") : "") + last.getString("text") + (c.getInt("unread") > 1 ? L.t("（", " (") + c.getInt("unread") + L.t(" 条未读）", " unread)") : ""), "/chat/" + c.getInt("id"));
        }
        JSONArray items = new JSONObject(get("/api/notices", cookie)).getJSONArray("items");
        int top = m.getInt("notice", -1), max = top;
        for (int i = items.length() - 1; i >= 0; i--) {
            JSONObject n = items.getJSONObject(i);
            int id = n.getInt("id");
            max = Math.max(max, id);
            // 第一次只记下看到哪里，不把旧通知全弹一遍。
            if (top >= 0 && id > top && n.isNull("read_at")) tell(1_000_000 + id, L.t("有序", "Youxu"), n.getString("title"), n.optString("link", "/"));
        }
        e.putInt("notice", Math.max(max, 0)).apply();
    }
    private void tell(int id, String title, String text, String link) {
        Intent open = new Intent(this, Main.class).putExtra("link", link).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent p = PendingIntent.getActivity(this, id, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        getSystemService(NotificationManager.class).notify(id, new Notification.Builder(this, CHANNEL).setSmallIcon(R.drawable.bell).setColor(0xFF2B59FF).setContentTitle(title).setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text)).setContentIntent(p).setAutoCancel(true).build());
    }
    static String get(String path, String cookie) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(Main.SITE + path).openConnection();
        c.setConnectTimeout(15_000);
        c.setReadTimeout(20_000);
        c.setRequestProperty("Cookie", cookie);
        try (InputStream in = c.getInputStream()) {
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            byte[] b = new byte[8192];
            for (int n; (n = in.read(b)) > 0; ) o.write(b, 0, n);
            return o.toString("UTF-8");
        } finally { c.disconnect(); }
    }
}
