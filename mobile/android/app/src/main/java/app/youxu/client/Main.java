package app.youxu.client;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.util.ArrayList;

/** 外壳：里面就是线上的手机网页，另外接上选文件、下载、分享和通知。 */
public class Main extends Activity {
    static final String SITE = BuildConfig.SITE;
    private static final int PICK = 1;
    private WebView web;
    private View full;
    private WebChromeClient.CustomViewCallback fullDone;
    private ValueCallback<Uri[]> picking;
    /** 从别的应用分享过来、等网页来取的文件。 */
    private Uri[] shared;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        web = new WebView(this);
        root.addView(web);
        setContentView(root);
        root.setOnApplyWindowInsetsListener((v, i) -> { if (Build.VERSION.SDK_INT >= 30) { android.graphics.Insets x = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime()); v.setPadding(x.left, x.top, x.right, x.bottom); return WindowInsets.CONSUMED; } return v.onApplyWindowInsets(i); });
        colors();

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setUserAgentString(s.getUserAgentString() + " YouxuAndroid/" + BuildConfig.VERSION_NAME);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);

        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (inside(u)) return false;
                // 别的网站交给浏览器，不在这里打开。
                if ("https".equals(u.getScheme()) || "http".equals(u.getScheme()) || "tel".equals(u.getScheme()) || "mailto".equals(u.getScheme())) try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException e) { say(L.t("没有能打开它的应用", "No app can open this")); }
                return true;
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) v.loadDataWithBaseURL(SITE, "<meta name=viewport content='width=device-width'><body style='font:16px/1.8 sans-serif;text-align:center;padding:38vh 24px 0;background:#f5f5f6;color:#14161b'><b style='font-size:21px'>" + L.t("连不上有序", "Cannot reach Youxu") + "</b><p>" + L.t("检查一下网络，再试一次。", "Check your network and try again.") + "</p><a href='" + SITE + "' style='display:inline-block;padding:9px 24px;border-radius:10px;background:#16181e;color:#fff;text-decoration:none'>" + L.t("重新连接", "Reconnect") + "</a>", "text/html", "utf-8", null);
            }
            @Override public void onPageFinished(WebView v, String url) { CookieManager.getInstance().flush(); if (shared != null) hint(); }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> done, FileChooserParams p) {
                if (picking != null) picking.onReceiveValue(null);
                if (shared != null) { done.onReceiveValue(shared); shared = null; picking = null; return true; }
                picking = done;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try { startActivityForResult(Intent.createChooser(i, L.t("选文件", "Choose files")), PICK); } catch (ActivityNotFoundException e) { picking = null; say(L.t("没有能选文件的应用", "No app can choose files")); return false; }
                return true;
            }
            @Override public void onShowCustomView(View v, CustomViewCallback c) { full = v; fullDone = c; web.setVisibility(View.GONE); root.addView(v); }
            @Override public void onHideCustomView() { if (full != null) { root.removeView(full); full = null; web.setVisibility(View.VISIBLE); fullDone.onCustomViewHidden(); } }
        });
        web.setDownloadListener((url, agent, disposition, mime, size) -> {
            Uri u = Uri.parse(url);
            if (!inside(u)) return;
            String name = nameOf(url, disposition, mime);
            DownloadManager.Request r = new DownloadManager.Request(u).setTitle(name).setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED).setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            // 附件要登录才能下，把登录状态带给系统的下载程序。
            String c = CookieManager.getInstance().getCookie(url);
            if (c != null) r.addRequestHeader("Cookie", c);
            try { getSystemService(DownloadManager.class).enqueue(r); say(L.t("开始下载，存到“下载”文件夹", "Downloading to the Downloads folder")); } catch (RuntimeException e) { say(L.t("下载不了：", "Cannot download: ") + e.getMessage()); }
        });

        if (state != null) web.restoreState(state); else if (!take(getIntent())) web.loadUrl(SITE + link(getIntent()));
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 2);
        Watch.plan(this);
    }

    static boolean inside(Uri u) { Uri s = Uri.parse(SITE); return s.getScheme().equals(u.getScheme()) && s.getAuthority().equals(u.getAuthority()); }
    /** 只认自己网站里的路径，别的应用塞不进外面的网址。 */
    private static String link(Intent i) { String l = i == null ? null : i.getStringExtra("link"); return l != null && l.matches("/[\\w/?=&.-]*") && !l.startsWith("//") ? l : "/"; }
    private static String nameOf(String url, String disposition, String mime) {
        String n = null;
        if (disposition != null) { int i = disposition.toLowerCase().indexOf("filename*=utf-8''"); if (i >= 0) n = Uri.decode(disposition.substring(i + 17).split(";")[0].trim()); }
        if (n == null || n.isEmpty()) n = URLUtil.guessFileName(url, disposition, mime);
        n = n.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", "_");
        return n.length() > 120 ? n.substring(n.length() - 120) : n;
    }
    private void say(String t) { Toast.makeText(this, t, Toast.LENGTH_LONG).show(); }
    private void hint() { say(L.t("点“选择文件”，刚才分享的 ", "Tap “Choose files”: the ") + shared.length + L.t(" 个文件会自动放进来", " shared files are added automatically")); }

    /** 别的应用分享来的文件：打开存档页，点“选择文件”时直接给它。 */
    private boolean take(Intent i) {
        String a = i == null ? null : i.getAction();
        if (!Intent.ACTION_SEND.equals(a) && !Intent.ACTION_SEND_MULTIPLE.equals(a)) return false;
        ArrayList<Uri> l = new ArrayList<>();
        ClipData c = i.getClipData();
        if (c != null) for (int k = 0; k < c.getItemCount(); k++) { Uri u = c.getItemAt(k).getUri(); if (u != null && "content".equals(u.getScheme())) l.add(u); }
        if (l.isEmpty()) { Uri u = i.getParcelableExtra(Intent.EXTRA_STREAM); if (u != null && "content".equals(u.getScheme())) l.add(u); }
        if (l.isEmpty()) return false;
        shared = l.toArray(new Uri[0]);
        web.loadUrl(SITE + "/archive/new");
        return true;
    }
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); if (!take(i) && i.hasExtra("link")) web.loadUrl(SITE + link(i)); }
    @Override protected void onActivityResult(int code, int result, Intent data) {
        if (code != PICK || picking == null) return;
        Uri[] got = null;
        if (result == RESULT_OK && data != null) { ClipData c = data.getClipData(); if (c != null) { got = new Uri[c.getItemCount()]; for (int k = 0; k < got.length; k++) got[k] = c.getItemAt(k).getUri(); } else if (data.getData() != null) got = new Uri[]{data.getData()}; }
        picking.onReceiveValue(got);
        picking = null;
    }
    private void colors() {
        boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        int plane = dark ? 0xFF0C0D10 : 0xFFF5F5F6, bar = dark ? 0xFF15171C : 0xFFFFFFFF;
        getWindow().getDecorView().setBackgroundColor(plane);
        getWindow().setStatusBarColor(plane);
        getWindow().setNavigationBarColor(bar);
        getWindow().getDecorView().setSystemUiVisibility(dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        web.setBackgroundColor(plane);
    }
    @Override public void onConfigurationChanged(Configuration c) { super.onConfigurationChanged(c); colors(); }
    @Override public void onBackPressed() { if (full != null) web.getWebChromeClient().onHideCustomView(); else if (web.canGoBack()) web.goBack(); else moveTaskToBack(true); }
    @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); web.saveState(b); }
    @Override protected void onResume() { super.onResume(); Watch.front = true; web.onResume(); Watch.seen(this); Update.ask(this); }
    @Override protected void onPause() { Watch.front = false; CookieManager.getInstance().flush(); super.onPause(); }
}
