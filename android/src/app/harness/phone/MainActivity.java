package app.harness.phone;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.app.KeyguardManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Intent;
import android.Manifest;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.InsetDrawable;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.text.InputType;
import android.util.DisplayMetrics;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.UnsupportedEncodingException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public class MainActivity extends Activity {
    private static final int BG = 0xFF0F0F0F;
    private static final int GLASS = 0xFF151515;
    private static final int RAISED = 0xFF1B1B1B;
    private static final int LINE = 0xFF2C2C2C;
    private static final int TEXT = 0xFFEBEBE8;
    private static final int MUTED = 0xFFA3A39E;
    private static final int ACC = 0xFFF5733B;
    private static final int RED = 0xFFE6554F;
    private static final int HEAT = 0xFFE3343C;
    private static final int ON_GRAD = 0xFF1D130C;
    private static final long LOCK_AFTER = 5 * 60 * 1000;
    private static final long REENTER_GAP = 30 * 1000;
    private static final long BRIDGE_GAP = 10 * 1000;
    private static final String WINDOW_NAME = "main";
    private static final int FILE_REQUEST = 1;
    private static final int NOTIFY_REQUEST = 2;
    private static final int FILES_NOTIFY_REQUEST = 3;
    private static final String TAILSCALE = "com.tailscale.ipn";
    private static final String DEBUG_OPEN = "app.harness.phone.DEBUG_OPEN";
    private static final String DEBUG_PAIR = "app.harness.phone.DEBUG_PAIR";
    private static final String BLOCKED = "Android blocks the notifications of this app, so you see no Alerts.";

    private Store store;
    private Link link;
    private FrameLayout root;
    private WebView web;
    private FrameLayout screen;
    private View tab;
    private TextView diagnostics;
    private boolean locked;
    private boolean prompting;
    private boolean resumed;
    private boolean autoPrompt;
    private TextView lockStatus;
    private boolean webShown;
    private boolean clearHistory;
    private boolean mainFailed;
    private boolean alertOpen;
    private boolean debugSkipConfirm;
    private boolean updateChecked;
    private boolean notifySettingsOpen;
    private boolean filesSettingsOpen;
    private boolean askingFiles;
    private long lastReenter;
    private long skippedVersion;
    private Store.Pc debugPc;
    private String debugUrl;
    private String lastLogged = "";
    private Bundle pendingRestore;
    private Uri pendingPair;
    private File pendingInstall;
    private Uri cameraUri;
    private ValueCallback<Uri[]> fileCallback;
    private String lastError = "none";
    private String pcVersion = "unknown";
    private String pageSizes = "not read yet";
    private final ArrayDeque<String> consoleErrors = new ArrayDeque<>();
    private final Set<String> askedPcs = new HashSet<>();
    private final ArrayDeque<Store.Pc[]> foundPcs = new ArrayDeque<>();
    private boolean askingPc;
    private volatile Set<String> origins = Collections.emptySet();

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        store = new Store(this, !debug());
        link = new Link(store, phoneName());
        getWindow().setStatusBarColor(BG);
        getWindow().setNavigationBarColor(BG);
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false);
        if (debug()) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
        root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        web = makeWebView();
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        screen = new FrameLayout(this);
        screen.setBackgroundColor(BG);
        root.addView(screen, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        tab = makeTab();
        root.addView(tab, new FrameLayout.LayoutParams(dp(24), dp(64), Gravity.END | Gravity.TOP));
        diagnostics = new TextView(this);
        diagnostics.setTypeface(Typeface.MONOSPACE);
        diagnostics.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        diagnostics.setTextColor(TEXT);
        diagnostics.setBackgroundColor(0xD8000000);
        diagnostics.setPadding(dp(8), dp(6), dp(8), dp(6));
        diagnostics.setVisibility(View.GONE);
        root.addView(diagnostics, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.START));
        root.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
            placeTab();
            if (r - l != or - ol || b - t != ob - ot) readPage();
        });
        setContentView(root);
        refreshOrigins();
        log("create " + (saved == null ? "new" : "again from saved state") + " · " + configText(getResources().getConfiguration()));
        if (openDebug(getIntent()) || openDebugPair(getIntent())) return;
        Uri data = getIntent().getData();
        if (saved == null && isPairLink(data)) pendingPair = data;
        if (saved == null) alertOpen = openAlert(getIntent());
        if (saved != null) pendingRestore = saved.getBundle("web");
        locked = store.lock() && (saved == null || saved.getBoolean("locked") || awayTooLong());
        store.setStoppedAt(0);
        if (locked) showLock();
        else begin();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (openDebug(intent) || openDebugPair(intent)) return;
        if (openAlert(intent)) {
            alertOpen = true;
            if (!locked) begin();
            return;
        }
        Uri data = intent.getData();
        if (!isPairLink(data)) return;
        if (locked) pendingPair = data;
        else startPair(data);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        Bundle w = new Bundle();
        Store.Pc pc = active();
        if (webShown && pc != null) {
            Bundle state = new Bundle();
            web.saveState(state);
            w.putBundle("state", state);
            w.putString("pc", pc.deviceId);
        }
        out.putBundle("web", w);
        out.putBoolean("locked", locked);
    }

    @Override
    protected void onStop() {
        super.onStop();
        if (!isChangingConfigurations()) store.setStoppedAt(System.currentTimeMillis());
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (!locked && store.lock() && awayTooLong()) showLock();
        store.setStoppedAt(0);
        if (debugPc == null) AlertService.sync(this);
        askedPcs.clear();
        if (webShown && !locked) findOtherPcs();
    }

    @Override
    protected void onPause() {
        super.onPause();
        resumed = false;
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onResume() {
        super.onResume();
        resumed = true;
        promptOnce();
        if (notifySettingsOpen) {
            notifySettingsOpen = false;
            toast(alertsBlocked() ? BLOCKED : store.alerts() ? "Android shows the Alerts of your PCs now." : "Alerts are off on this phone.");
        }
        if (filesSettingsOpen) {
            filesSettingsOpen = false;
            toast(Environment.isExternalStorageManager() ? "Your PCs can open the files of this phone now." : "Android does not allow it yet, so your PCs cannot open the files. Menu > Files for my PCs opens the setting again.");
            if (Environment.isExternalStorageManager() && !notifyPermission()) requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, FILES_NOTIFY_REQUEST);
        }
        if (pendingInstall != null && getPackageManager().canRequestPackageInstalls()) {
            File apk = pendingInstall;
            pendingInstall = null;
            install(apk);
        }
    }

    @Override
    public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        log("configuration " + configText(config));
        readPage();
    }

    private String configText(Configuration c) {
        return "screen " + c.screenWidthDp + "x" + c.screenHeightDp + " dp · sw " + c.smallestScreenWidthDp + " · densityDpi " + c.densityDpi
                + " · " + (c.orientation == Configuration.ORIENTATION_LANDSCAPE ? "landscape" : "portrait");
    }

    private Store.Pc active() {
        return debugPc != null ? debugPc : store.active();
    }

    private static boolean debug() {
        return BuildFlags.DEBUG;
    }

    private void log(String text) {
        if (debug()) Log.i("HarnessPhone", text.replace('\n', ' '));
    }

    private boolean openDebug(Intent intent) {
        if (!debug() || intent == null || !DEBUG_OPEN.equals(intent.getAction())) return false;
        String url = intent.getStringExtra("url");
        String origin = Wire.debugOrigin(url);
        if (origin == null) {
            showSetup("The debug start needs a url of the form http://127.0.0.1:<port>/<path>. It got: " + url);
            return true;
        }
        String cookie = intent.getStringExtra("cookie");
        if (cookie != null && !cookie.isEmpty()) {
            CookieManager.getInstance().setCookie(origin, cookie + "; Path=/");
            CookieManager.getInstance().flush();
        }
        diagnostics.setVisibility(intent.getBooleanExtra("diagnostics", false) ? View.VISIBLE : View.GONE);
        if (intent.hasExtra("alerts")) {
            store.setAlerts(intent.getBooleanExtra("alerts", false));
            AlertService.sync(this);
            log("alerts " + store.alerts());
        }
        debugPc = new Store.Pc("debug", "test instance", origin, "");
        debugUrl = url;
        lastLogged = "";
        locked = false;
        refreshOrigins();
        log("debug open " + url);
        connect(debugPc, null);
        return true;
    }

    private boolean openDebugPair(Intent intent) {
        if (!debug() || intent == null || !DEBUG_PAIR.equals(intent.getAction())) return false;
        diagnostics.setVisibility(intent.getBooleanExtra("diagnostics", false) ? View.VISIBLE : View.GONE);
        if (intent.hasExtra("alerts")) store.setAlerts(intent.getBooleanExtra("alerts", false));
        String origin = intent.getStringExtra("origin");
        String code = intent.getStringExtra("code");
        debugPc = null;
        debugUrl = null;
        lastLogged = "";
        locked = false;
        refreshOrigins();
        debugSkipConfirm = true;
        log("debug pair " + origin + " · alerts " + store.alerts());
        startPair(new Uri.Builder().scheme("harness").authority("pair").appendQueryParameter("origin", origin == null ? "" : origin).appendQueryParameter("code", code == null ? "" : code).build());
        return true;
    }

    private boolean awayTooLong() {
        long at = store.stoppedAt();
        return at > 0 && System.currentTimeMillis() - at > LOCK_AFTER;
    }

    private void begin() {
        if (debugPc != null) {
            connect(debugPc, null);
            return;
        }
        if (pendingPair != null) {
            Uri pair = pendingPair;
            pendingPair = null;
            startPair(pair);
            return;
        }
        Store.Pc pc = active();
        if (pc == null) {
            pendingRestore = null;
            showSetup(store.problem);
            return;
        }
        Bundle restore = alertOpen ? null : pendingRestore;
        pendingRestore = null;
        alertOpen = false;
        if (restore != null && pc.deviceId.equals(restore.getString("pc")) && restore.getBundle("state") != null && web.restoreState(restore.getBundle("state")) != null) {
            showConnecting(pc);
            return;
        }
        connect(pc, store.path(pc.deviceId));
    }

    private String windowId() {
        return "remote:" + store.deviceId() + ":" + WINDOW_NAME;
    }

    private final class Bridge {
        @JavascriptInterface
        public void reenter() {
            runOnUiThread(MainActivity.this::reenterFromPage);
        }

        @JavascriptInterface
        public boolean knows(String origin) {
            return origin != null && origins.contains(origin);
        }
    }

    private void reenterFromPage() {
        Store.Pc pc = active();
        String url = web.getUrl();
        if (pc == null || locked || !onActive(url)) return;
        long now = System.currentTimeMillis();
        if (now - lastReenter < BRIDGE_GAP) {
            showError(pc, new Link.Failure(url, 0, "The remote session of this phone ended again right after a new entry.", null));
            return;
        }
        lastReenter = now;
        log("reenter from the page");
        connect(pc, pathOf(Uri.parse(url)));
    }

    private String defaultPath() {
        return "/?remote=1&window=" + enc(windowId()) + "&view=window";
    }

    private String safePath(String path) {
        if (path == null || !path.startsWith("/") || path.startsWith("//") || path.contains("\\")) return defaultPath();
        if (path.startsWith("/device/") || path.startsWith("/phone") || !path.contains("remote=1")) return defaultPath();
        return path;
    }

    private static String enc(String value) {
        try {
            return URLEncoder.encode(value, "UTF-8");
        } catch (UnsupportedEncodingException e) {
            throw new IllegalStateException(e);
        }
    }

    private void connect(Store.Pc pc, String path) {
        if (pc == debugPc) {
            showConnecting(pc);
            clearHistory = true;
            mainFailed = false;
            web.loadUrl(debugUrl);
            return;
        }
        store.setActive(pc.deviceId);
        refreshOrigins();
        showConnecting(pc);
        String next = safePath(path);
        new Thread(() -> {
            try {
                JSONObject hello = Link.hello(pc.origin);
                if (!pc.deviceId.equals(hello.optString("deviceId"))) {
                    throw new Link.Failure(pc.origin + "/device/hello", 200, "The Harness at this address has another Device ID than the PC that this phone paired with. Pair the phone again.", null);
                }
                String version = hello.optString("version", "");
                String build = hello.has("build") ? " build " + hello.opt("build") : "";
                String ticket = link.ticket(pc, WINDOW_NAME);
                runOnUiThread(() -> {
                    pcVersion = version.isEmpty() && build.isEmpty() ? "unknown (the PC does not say)" : version + build;
                    enter(pc, ticket, next);
                });
            } catch (Link.Failure failure) {
                runOnUiThread(() -> showError(pc, failure));
            }
        }).start();
    }

    private void enter(Store.Pc pc, String ticket, String next) {
        clearHistory = true;
        mainFailed = false;
        log("enter " + pc.origin + " next " + next);
        web.loadUrl(pc.origin + "/device/enter?ticket=" + enc(ticket) + "&next=" + enc(next));
    }

    private void refreshOrigins() {
        Set<String> all = new HashSet<>();
        for (Store.Pc pc : store.pcs()) all.add(pc.origin);
        if (debugPc != null) all.add(debugPc.origin);
        origins = Collections.unmodifiableSet(all);
    }

    static String originOf(Uri uri) {
        String scheme = uri.getScheme();
        String host = uri.getHost();
        if (scheme == null || host == null) return "";
        int port = uri.getPort();
        boolean plain = port == -1 || ("https".equals(scheme) && port == 443) || ("http".equals(scheme) && port == 80);
        return scheme.toLowerCase(Locale.ROOT) + "://" + host.toLowerCase(Locale.ROOT) + (plain ? "" : ":" + port);
    }

    private static String pathOf(Uri uri) {
        String path = uri.getEncodedPath() == null ? "/" : uri.getEncodedPath();
        return uri.getEncodedQuery() == null ? path : path + "?" + uri.getEncodedQuery();
    }

    private boolean onActive(String url) {
        Store.Pc pc = active();
        return pc != null && url != null && originOf(Uri.parse(url)).equals(pc.origin);
    }

    private WebView makeWebView() {
        WebView w = new WebView(this);
        w.setBackgroundColor(BG);
        w.setVisibility(View.INVISIBLE);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setUseWideViewPort(false);
        s.setLoadWithOverviewMode(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setTextZoom(100);
        s.setAllowFileAccess(false);
        s.setSupportMultipleWindows(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setUserAgentString(s.getUserAgentString() + " HarnessPhone/" + versionCode());
        w.addJavascriptInterface(new Bridge(), "HarnessPhone");
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(w, true);
        w.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if ("harness".equals(uri.getScheme())) {
                    if ("menu".equals(uri.getHost())) showMenu();
                    else if (isPairLink(uri)) startPair(uri);
                    return true;
                }
                String origin = originOf(uri);
                Store.Pc active = active();
                if (active != null && active.origin.equals(origin)) return false;
                if (origins.contains(origin)) {
                    if (!request.isForMainFrame()) return false;
                    connect(store.pcAt(origin), pathOf(uri));
                    return true;
                }
                openOutside(uri);
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                String scheme = request.getUrl().getScheme();
                if (!"http".equals(scheme) && !"https".equals(scheme)) return null;
                if (origins.contains(originOf(request.getUrl()))) return null;
                return new WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", new HashMap<String, String>(), new ByteArrayInputStream("The Harness app loads only from paired PCs.".getBytes(StandardCharsets.UTF_8)));
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                if (onActive(url)) mainFailed = false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                log("page " + (url == null ? "none" : url.replaceAll("\\?.*", "")) + (mainFailed ? " (failed)" : ""));
                if (!onActive(url) || mainFailed) return;
                if (clearHistory) {
                    view.clearHistory();
                    clearHistory = false;
                }
                showWeb();
                if (!updateChecked) {
                    updateChecked = true;
                    checkUpdate(false);
                }
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean reload) {
                Store.Pc pc = active();
                if (pc == null || !onActive(url)) return;
                String path = pathOf(Uri.parse(url));
                if (safePath(path).equals(path)) store.setPath(pc.deviceId, path);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (!request.isForMainFrame()) return;
                mainFailed = true;
                showError(active(), new Link.Failure(request.getUrl().toString(), 0, error.getDescription() + " (WebView error " + error.getErrorCode() + ")", null));
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (!request.isForMainFrame()) return;
                mainFailed = true;
                Store.Pc pc = active();
                int status = response.getStatusCode();
                long now = System.currentTimeMillis();
                if (pc != null && (status == 401 || status == 403) && now - lastReenter > REENTER_GAP) {
                    lastReenter = now;
                    connect(pc, pathOf(request.getUrl()));
                    return;
                }
                showError(pc, new Link.Failure(request.getUrl().toString(), status, "The PC answered " + status + " " + response.getReasonPhrase() + ".", null));
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
                mainFailed = true;
                showError(active(), new Link.Failure(error.getUrl(), 0, "The HTTPS certificate of the PC is not valid (SSL error " + error.getPrimaryError() + "). The app does not load the page. Check that HTTPS certificates are on in the Tailscale admin console.", null));
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                replaceWebView();
                toast("The page stopped (" + (detail.didCrash() ? "a crash" : "low memory") + "). The app loaded it again.");
                return true;
            }
        });
        w.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                return chooseFile(callback, params);
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                request.deny();
                runOnUiThread(() -> toast("The Harness app gives no camera or microphone to the page."));
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                callback.invoke(origin, false, false);
            }

            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                if (message.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                    consoleErrors.addLast(message.message() + " (" + message.sourceId() + ":" + message.lineNumber() + ")");
                    while (consoleErrors.size() > 4) consoleErrors.removeFirst();
                }
                return false;
            }
        });
        w.setDownloadListener((url, agent, disposition, mime, length) -> download(url, disposition, mime));
        return w;
    }

    private void replaceWebView() {
        int at = root.indexOfChild(web);
        root.removeView(web);
        web.destroy();
        web = makeWebView();
        root.addView(web, at, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        webShown = false;
        Store.Pc pc = active();
        if (pc != null) connect(pc, store.path(pc.deviceId));
        else showSetup(null);
    }

    private void download(String url, String disposition, String mime) {
        Uri uri = Uri.parse(url);
        if (!origins.contains(originOf(uri))) {
            toast("The app saves files only from paired PCs. This file is not saved: " + url);
            return;
        }
        DownloadManager.Request request = new DownloadManager.Request(uri);
        String cookie = CookieManager.getInstance().getCookie(url);
        if (cookie != null) request.addRequestHeader("Cookie", cookie);
        String name = URLUtil.guessFileName(url, disposition, mime);
        request.setMimeType(mime);
        request.setTitle(name);
        request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
        ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(request);
        toast("Saving to Downloads: " + name);
    }

    private boolean chooseFile(ValueCallback<Uri[]> callback, WebChromeClient.FileChooserParams params) {
        if (fileCallback != null) fileCallback.onReceiveValue(null);
        fileCallback = callback;
        Intent pick = params.createIntent();
        if (params.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        Intent chooser = Intent.createChooser(pick, "Choose a file");
        if (wantsPictures(params)) {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Images.Media.DISPLAY_NAME, "harness-" + System.currentTimeMillis() + ".jpg");
            values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
            values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Harness");
            cameraUri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
            if (cameraUri != null) {
                Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, cameraUri).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[] {camera});
            }
        }
        try {
            startActivityForResult(chooser, FILE_REQUEST);
            return true;
        } catch (ActivityNotFoundException e) {
            fileCallback = null;
            dropCamera();
            toast("No app on this phone can pick a file: " + e.getMessage());
            return false;
        }
    }

    private static boolean wantsPictures(WebChromeClient.FileChooserParams params) {
        if (params.isCaptureEnabled()) return true;
        String[] types = params.getAcceptTypes();
        if (types == null || types.length == 0) return true;
        for (String type : types) if (type.isEmpty() || type.startsWith("image/") || type.equals("*/*")) return true;
        return false;
    }

    private void dropCamera() {
        if (cameraUri != null) getContentResolver().delete(cameraUri, null, null);
        cameraUri = null;
    }

    private boolean hasBytes(Uri uri) {
        try (InputStream in = getContentResolver().openInputStream(uri)) {
            return in != null && in.read() != -1;
        } catch (IOException e) {
            lastError = "The photo of the camera cannot be read: " + e.getMessage();
            return false;
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request != FILE_REQUEST || fileCallback == null) {
            super.onActivityResult(request, result, data);
            return;
        }
        List<Uri> picked = new ArrayList<>();
        if (result == RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null) for (int i = 0; i < clip.getItemCount(); i++) picked.add(clip.getItemAt(i).getUri());
            else if (data.getData() != null) picked.add(data.getData());
        }
        if (result == RESULT_OK && picked.isEmpty() && cameraUri != null && hasBytes(cameraUri)) {
            picked.add(cameraUri);
            cameraUri = null;
        }
        dropCamera();
        fileCallback.onReceiveValue(picked.isEmpty() ? null : picked.toArray(new Uri[0]));
        fileCallback = null;
    }

    private void openOutside(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException e) {
            toast("No app on this phone opens " + uri);
        }
    }

    private void openTailscale() {
        Intent open = getPackageManager().getLaunchIntentForPackage(TAILSCALE);
        if (open != null) {
            startActivity(open);
            return;
        }
        toast("The Tailscale app is not on this phone. Install it, then sign in with the account of your PC.");
        openOutside(Uri.parse("https://play.google.com/store/apps/details?id=" + TAILSCALE));
    }

    private boolean isPairLink(Uri uri) {
        return uri != null && "harness".equals(uri.getScheme()) && "pair".equals(uri.getHost());
    }

    private void startPair(Uri link) {
        String origin = Link.checkOrigin(link.getQueryParameter("origin"));
        String code = link.getQueryParameter("code") == null ? null : Wire.pairCodeOk(link.getQueryParameter("code"));
        if (origin == null) {
            showSetup("The pairing link has no valid PC address. The address must be https:// and end with .ts.net (the name of the PC in your tailnet). The link gave: " + link.getQueryParameter("origin"));
            return;
        }
        if (code == null) {
            showSetup("The pairing link has no valid code. A code has 12 letters and digits, in the form XXXX-XXXX-XXXX.");
            return;
        }
        showWorking("Checking the PC", origin);
        new Thread(() -> {
            try {
                JSONObject hello = Link.hello(origin);
                runOnUiThread(() -> confirmPair(origin, code, hello));
            } catch (Link.Failure failure) {
                runOnUiThread(() -> showPairError(link, failure));
            }
        }).start();
    }

    private void confirmPair(String origin, String code, JSONObject hello) {
        String name = hello.optString("name", "PC");
        if (!hello.optBoolean("pairing")) {
            showPairError(null, new Link.Failure(origin + "/device/hello", 200, name + " has no open pairing offer. On the PC, open the Devices page and show a new code for a phone.", null));
            return;
        }
        if (debug() && debugSkipConfirm) {
            debugSkipConfirm = false;
            log("debug pair: no confirm dialog, pairing with " + name);
            pair(origin, code, hello);
            return;
        }
        new AlertDialog.Builder(this)
                .setTitle("Pair with " + name + "?")
                .setMessage(origin + "\n\nThis phone will see and control the Sessions of " + name + ". Pair only with your own PC.")
                .setPositiveButton("Pair", (d, w) -> pair(origin, code, hello))
                .setNegativeButton("Cancel", (d, w) -> begin())
                .setCancelable(false)
                .show();
    }

    private void pair(String origin, String code, JSONObject hello) {
        showWorking("Pairing with " + hello.optString("name", "the PC"), origin);
        new Thread(() -> {
            try {
                Store.Pc pc = link.pair(origin, code, hello);
                runOnUiThread(() -> {
                    refreshOrigins();
                    AlertService.sync(this);
                    toast("Paired with " + pc.name + ".");
                    log("paired " + pc.name + " " + pc.deviceId + " " + pc.origin);
                    connect(pc, null);
                });
            } catch (Link.Failure failure) {
                runOnUiThread(() -> showPairError(null, failure));
            }
        }).start();
    }

    private void showWeb() {
        if (locked) return;
        screen.removeAllViews();
        screen.setVisibility(View.GONE);
        web.setVisibility(View.VISIBLE);
        tab.setVisibility(View.VISIBLE);
        web.requestFocus();
        webShown = true;
        readPage();
        askFiles();
        findOtherPcs();
        askOtherPc();
    }

    private void showScreen(View content) {
        screen.removeAllViews();
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.addView(content, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER_HORIZONTAL));
        screen.addView(scroll, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        screen.setVisibility(View.VISIBLE);
        web.setVisibility(View.INVISIBLE);
        tab.setVisibility(View.GONE);
    }

    private LinearLayout column() {
        LinearLayout col = new LinearLayout(this) {
            @Override
            protected void onMeasure(int width, int height) {
                int max = dp(520);
                if (MeasureSpec.getSize(width) > max) width = MeasureSpec.makeMeasureSpec(max, MeasureSpec.EXACTLY);
                super.onMeasure(width, height);
            }
        };
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(24), dp(40), dp(24), dp(32));
        TextView logo = text("H", 26, ACC, true);
        logo.setGravity(Gravity.CENTER);
        GradientDrawable box = new GradientDrawable();
        box.setColor(GLASS);
        box.setStroke(dp(2), HEAT);
        box.setCornerRadius(dp(12));
        logo.setBackground(box);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(56), dp(56));
        lp.bottomMargin = dp(16);
        col.addView(logo, lp);
        return col;
    }

    private TextView text(String value, int sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(value);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        t.setLineSpacing(0, 1.15f);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setPadding(0, dp(4), 0, dp(4));
        t.setTextIsSelectable(!bold);
        return t;
    }

    private Button button(String label, boolean primary, Runnable action) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        b.setTextColor(primary ? ON_GRAD : TEXT);
        if (primary) b.setTypeface(Typeface.DEFAULT_BOLD);
        GradientDrawable d = primary ? new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, new int[] {RED, ACC}) : new GradientDrawable();
        if (!primary) {
            d.setColor(RAISED);
            d.setStroke(dp(1), LINE);
        }
        d.setCornerRadius(dp(8));
        b.setBackground(d);
        b.setMinHeight(dp(52));
        b.setOnClickListener(v -> action.run());
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(10);
        b.setLayoutParams(lp);
        return b;
    }

    private void showSetup(String problem) {
        LinearLayout col = column();
        col.addView(text("Harness", 24, TEXT, true));
        col.addView(text("Connect this phone to the Harness on your PC.", 16, MUTED, false));
        col.addView(text("1. On the PC, open the Harness and go to the Devices page.", 16, TEXT, false));
        col.addView(text("2. Click \"Code for a phone\". The PC shows a QR code.", 16, TEXT, false));
        col.addView(text("3. Scan the QR code with the camera of this phone. On the page that opens, tap \"Open the app\".", 16, TEXT, false));
        col.addView(text("The phone and the PC must both be in your tailnet: turn on the Tailscale app on this phone.", 14, MUTED, false));
        col.addView(text("On some fold phones, the display settings of the phone must let Harness continue on the cover screen. Else the phone locks when you fold it.", 14, MUTED, false));
        if (problem != null) {
            TextView p = text(problem, 15, RED, false);
            col.addView(p);
            lastError = problem;
            store.problem = null;
        }
        col.addView(text("Or paste the pairing link:", 14, MUTED, false));
        EditText field = new EditText(this);
        field.setHint("https://<PC name>.<tailnet>.ts.net:<port>/phone#XXXX-XXXX-XXXX");
        field.setHintTextColor(0xFF6D6D68);
        field.setTextColor(TEXT);
        field.setSingleLine(true);
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        GradientDrawable box = new GradientDrawable();
        box.setColor(0xFF0C0C0C);
        box.setStroke(dp(1), LINE);
        box.setCornerRadius(dp(8));
        field.setBackground(box);
        field.setPadding(dp(12), dp(12), dp(12), dp(12));
        col.addView(field, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        col.addView(button("Connect", true, () -> pasted(field.getText().toString())));
        col.addView(button("Open Tailscale", false, this::openTailscale));
        Store.Pc pc = active();
        if (pc != null) col.addView(button("Back to " + pc.name, false, () -> connect(pc, store.path(pc.deviceId))));
        showScreen(col);
    }

    private void pasted(String text) {
        String value = text.trim();
        Uri uri = Uri.parse(value);
        if (isPairLink(uri)) {
            startPair(uri);
            return;
        }
        String origin = Link.checkOrigin(originOf(uri));
        String code = uri.getFragment() == null ? null : Wire.pairCodeOk(uri.getFragment());
        if (origin == null || !"/phone".equals(uri.getPath()) || code == null) {
            showSetup("This is not a pairing link. It looks like https://<PC name>.<tailnet>.ts.net:<port>/phone#XXXX-XXXX-XXXX. Copy it from the Devices page of the PC.");
            return;
        }
        startPair(new Uri.Builder().scheme("harness").authority("pair").appendQueryParameter("origin", origin).appendQueryParameter("code", code).build());
    }

    private void showWorking(String title, String address) {
        LinearLayout col = column();
        col.addView(text(title, 20, TEXT, true));
        col.addView(text(address, 14, MUTED, false));
        ProgressBar bar = new ProgressBar(this);
        bar.setIndeterminate(true);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(40), dp(40));
        lp.topMargin = dp(16);
        lp.bottomMargin = dp(8);
        col.addView(bar, lp);
        col.addView(button("Other device", false, this::showMenu));
        showScreen(col);
    }

    private void showConnecting(Store.Pc pc) {
        showWorking("Connecting to " + pc.name, pc.origin);
    }

    private void addFailure(LinearLayout col, Link.Failure failure) {
        col.addView(text("The app tried: " + failure.address, 14, MUTED, false));
        col.addView(text(failure.getMessage(), 16, RED, false));
        Throwable cause = failure.getCause();
        if (cause != null) col.addView(text(cause.getClass().getSimpleName() + ": " + cause.getMessage(), 13, MUTED, false));
        lastError = failure.address + ": " + failure.getMessage();
    }

    private void addChecks(LinearLayout col) {
        col.addView(text("Check:", 15, TEXT, true));
        col.addView(text("1. The Tailscale app on this phone is on.", 15, TEXT, false));
        col.addView(text("2. The PC is on, and the Harness runs on it.", 15, TEXT, false));
        col.addView(text("3. The device link is on: Devices page of the PC.", 15, TEXT, false));
        col.addView(text("4. A VPN program on the PC can block Tailscale. Allow remote access in it, or pause it.", 15, TEXT, false));
    }

    private void showError(Store.Pc pc, Link.Failure failure) {
        log("error " + failure.status + " " + failure.address + " · " + failure.getMessage());
        if (pc == null) {
            showSetup(failure.getMessage());
            return;
        }
        boolean refused = failure.status == 401 || failure.status == 403;
        LinearLayout col = column();
        col.addView(text(refused ? pc.name + " refused this phone" : "Cannot reach " + pc.name, 22, TEXT, true));
        addFailure(col, failure);
        if (!refused) addChecks(col);
        col.addView(button("Retry", true, () -> connect(pc, store.path(pc.deviceId))));
        if (refused) col.addView(button("Pair again", false, () -> showSetup(null)));
        col.addView(button("Open Tailscale", false, this::openTailscale));
        col.addView(button("Other device", false, this::showMenu));
        showScreen(col);
    }

    private void showPairError(Uri retry, Link.Failure failure) {
        log("pair error " + failure.status + " " + failure.address + " · " + failure.getMessage());
        LinearLayout col = column();
        col.addView(text("Pairing did not work", 22, TEXT, true));
        addFailure(col, failure);
        if (failure.status == 0) addChecks(col);
        if (retry != null) col.addView(button("Try again", true, () -> startPair(retry)));
        col.addView(button("Open Tailscale", false, this::openTailscale));
        col.addView(button("Back", false, () -> {
            Store.Pc pc = active();
            if (pc == null) showSetup(null);
            else connect(pc, store.path(pc.deviceId));
        }));
        showScreen(col);
    }

    private void showLock() {
        locked = true;
        LinearLayout col = column();
        col.addView(text("Harness is locked", 22, TEXT, true));
        KeyguardManager keyguard = getSystemService(KeyguardManager.class);
        if (keyguard == null || !keyguard.isDeviceSecure()) {
            col.addView(text("This phone has no screen lock, so the app cannot ask for your fingerprint or PIN. Set a screen lock in the phone settings, or turn off \"Lock the app\".", 16, RED, false));
            col.addView(button("Open the security settings", true, () -> startActivity(new Intent(Settings.ACTION_SECURITY_SETTINGS))));
            col.addView(button("Turn off the lock", false, () -> {
                store.setLock(false);
                unlock();
            }));
            showScreen(col);
            return;
        }
        lockStatus = text("Unlock with your fingerprint, face, or screen lock.", 16, MUTED, false);
        col.addView(lockStatus);
        col.addView(button("Unlock", true, () -> prompt("Unlock Harness", this::unlock, lockStatus)));
        showScreen(col);
        autoPrompt = true;
        if (resumed) promptOnce();
    }

    private void promptOnce() {
        if (!autoPrompt || !locked || lockStatus == null) return;
        autoPrompt = false;
        prompt("Unlock Harness", this::unlock, lockStatus);
    }

    private void prompt(String title, Runnable done, TextView status) {
        if (prompting) return;
        prompting = true;
        BiometricPrompt prompt = new BiometricPrompt.Builder(this)
                .setTitle(title)
                .setSubtitle("This app controls your PCs.")
                .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.DEVICE_CREDENTIAL)
                .build();
        prompt.authenticate(new CancellationSignal(), getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
            @Override
            public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                prompting = false;
                done.run();
            }

            @Override
            public void onAuthenticationError(int code, CharSequence message) {
                prompting = false;
                String text = message + " (" + code + ")";
                if (status != null) status.setText(text);
                else toast(text);
            }
        });
    }

    private void unlock() {
        locked = false;
        if (webShown && !alertOpen) showWeb();
        else begin();
    }

    private boolean openAlert(Intent intent) {
        String id = intent == null ? null : intent.getStringExtra(AlertService.EXTRA_PC);
        Store.Pc pc = id == null ? null : store.pc(id);
        if (pc == null) return false;
        String session = intent.getStringExtra(AlertService.EXTRA_SESSION);
        boolean known = session != null && session.matches("[0-9a-f-]{36}");
        store.setActive(pc.deviceId);
        store.setPath(pc.deviceId, defaultPath() + (known ? "&session=" + session : ""));
        return true;
    }

    private void toggleAlerts() {
        boolean on = !store.alerts();
        store.setAlerts(on);
        AlertService.sync(this);
        if (!on) {
            toast("Alerts are off on this phone.");
        } else if (!notifyPermission()) {
            requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, NOTIFY_REQUEST);
        } else {
            toast(alertsBlocked() ? BLOCKED + " The menu opens the notification settings." : "The app shows the Alerts of your PCs, also when it is closed.");
        }
    }

    private boolean notifyPermission() {
        return Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean alertsBlocked() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        NotificationChannel channel = manager == null ? null : manager.getNotificationChannel(AlertService.ALERTS);
        boolean channelOn = channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
        return Wire.alertsBlocked(store.alerts(), notifyPermission(), manager != null && manager.areNotificationsEnabled(), channelOn);
    }

    private void openNotifySettings() {
        try {
            startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
            notifySettingsOpen = true;
        } catch (ActivityNotFoundException e) {
            toast("This phone has no notification settings page for apps.");
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code != NOTIFY_REQUEST) return;
        toast(alertsBlocked() ? BLOCKED + " The menu opens the notification settings." : "The app shows the Alerts of your PCs, also when it is closed.");
    }

    private String filesPcNames() {
        List<String> names = new ArrayList<>();
        for (Store.Pc pc : store.pcs()) names.add(pc.name);
        String last = names.remove(names.size() - 1);
        return names.isEmpty() ? last : String.join(", ", names) + " and " + last;
    }

    private void askFiles() {
        if (store.filesAsked() || askingFiles || locked || debugPc != null || store.pcs().isEmpty() || isDestroyed()) return;
        askingFiles = true;
        new AlertDialog.Builder(this)
                .setTitle("Let your PCs open the files of this phone?")
                .setMessage(filesPcNames() + " can then see, copy, change, and delete the files in the storage of this phone, also while this app is in the background. Only your paired PCs can do it.\n\nAfter Allow, Android opens its page \"All files access\": turn on the switch there, and come back.\n\nYou can turn it off for each PC at any time: menu > Files for my PCs.")
                .setPositiveButton("Allow", (d, w) -> {
                    store.setFilesAsked();
                    for (Store.Pc pc : store.pcs()) store.setFiles(pc.deviceId, true);
                    AlertService.sync(this);
                    if (!Environment.isExternalStorageManager()) openFilesSettings();
                })
                .setNegativeButton("Not now", (d, w) -> {
                    store.setFilesAsked();
                    toast("Files stay off. Menu > Files for my PCs turns them on.");
                })
                .setOnDismissListener(d -> {
                    askingFiles = false;
                    askOtherPc();
                })
                .setCancelable(false)
                .show();
    }

    private void findOtherPcs() {
        Store.Pc teller = active();
        if (teller == null || teller == debugPc || !askedPcs.add(teller.deviceId)) return;
        new Thread(() -> {
            try {
                JSONArray cards = link.otherPcs(teller);
                List<Store.Pc> found = new ArrayList<>();
                for (int i = 0; i < cards.length() && i < 50; i++) {
                    JSONObject card = cards.getJSONObject(i);
                    String id = card.optString("deviceId");
                    String key = card.optString("publicKey");
                    String origin = Wire.otherPc(teller.origin, id, card.optString("kind"), key, card.optString("origin"), debug());
                    Store.Pc known = store.pc(id);
                    if (known != null) {
                        if (!known.publicKey.equals(key) || !known.origin.equals(origin)) noteCard(teller.name + " gave another card for " + known.name + ". The app keeps the card that it has.");
                    } else if (origin == null || store.pcAt(origin) != null) {
                        noteCard(teller.name + " gave the card of a PC that the app does not take: " + card.optString("origin"));
                    } else {
                        Store.Pc other = new Store.Pc(id, Wire.deviceName(card.optString("name")), origin, key);
                        if (!cardText(other).equals(store.refusedCard(id))) found.add(other);
                    }
                }
                runOnUiThread(() -> {
                    if (askingPc) return;
                    foundPcs.clear();
                    for (Store.Pc other : found) foundPcs.add(new Store.Pc[] {teller, other});
                    askOtherPc();
                });
            } catch (Link.Failure | JSONException e) {
                boolean oldPc = e instanceof Link.Failure && (((Link.Failure) e).status == 401 || ((Link.Failure) e).status == 404);
                if (!oldPc) noteCard("Other PCs: " + e.getMessage());
            }
        }, "other PCs of " + teller.name).start();
    }

    private void noteCard(String text) {
        log(text);
        runOnUiThread(() -> lastError = text);
    }

    private static String cardText(Store.Pc pc) {
        return pc.name + "\n" + pc.origin + "\n" + pc.publicKey;
    }

    private void askOtherPc() {
        if (askingPc || askingFiles || locked || isDestroyed() || foundPcs.isEmpty()) return;
        Store.Pc[] found = foundPcs.poll();
        Store.Pc teller = found[0];
        Store.Pc other = found[1];
        if (store.pc(other.deviceId) != null) {
            askOtherPc();
            return;
        }
        boolean shares = store.files(teller.deviceId);
        askingPc = true;
        new AlertDialog.Builder(this)
                .setTitle(teller.name + " knows your other PC " + other.name + ". Add it to this phone?")
                .setMessage("Then the menu can switch to " + other.name + (shares ? ", and " + other.name + " can open the files of this phone, as " + teller.name + " can" : "") + ".\n\n" + other.origin)
                .setPositiveButton("Add", (d, w) -> addOtherPc(other, shares))
                .setNegativeButton("Not now", (d, w) -> store.setRefusedCard(other.deviceId, cardText(other)))
                .setOnDismissListener(d -> {
                    askingPc = false;
                    askOtherPc();
                })
                .setCancelable(false)
                .show();
    }

    private void addOtherPc(Store.Pc other, boolean shares) {
        new Thread(() -> {
            try {
                JSONObject hello = Link.hello(other.origin);
                if (!other.deviceId.equals(hello.optString("deviceId"))) {
                    throw new Link.Failure(other.origin + "/device/hello", 200, "The Harness at the address of " + other.name + " has another Device ID, so the app did not add it.", null);
                }
                link.ticket(other, WINDOW_NAME);
                runOnUiThread(() -> {
                    if (store.pc(other.deviceId) != null || store.pcAt(other.origin) != null) return;
                    store.addPc(other);
                    store.setFiles(other.deviceId, shares);
                    refreshOrigins();
                    AlertService.sync(this);
                    log("added " + other.name + " " + other.origin);
                    toast(other.name + " is on this phone now. Menu > Switch to " + other.name + " opens it.");
                });
            } catch (Link.Failure failure) {
                runOnUiThread(() -> {
                    boolean refused = failure.status == 401 || failure.status == 403;
                    lastError = "Add " + other.name + ": " + failure.getMessage();
                    alert(other.name + " is not added yet", refused
                            ? other.name + " does not trust this phone yet. Approve this phone on " + other.name + ": Devices page, card of this phone, Approve. Then open this app again."
                            : failure.getMessage() + "\n\nThe app asks again when you open it the next time.");
                });
            }
        }, "add " + other.name).start();
    }

    private String filesState() {
        return store.filesPcs().isEmpty() ? "off" : Environment.isExternalStorageManager() ? "on" : "not allowed by Android";
    }

    private void showFiles() {
        List<Store.Pc> pcs = store.pcs();
        if (pcs.isEmpty()) {
            toast("No PC is paired with this phone.");
            return;
        }
        String[] names = new String[pcs.size()];
        boolean[] on = new boolean[pcs.size()];
        for (int i = 0; i < names.length; i++) {
            names[i] = pcs.get(i).name;
            on[i] = store.files(pcs.get(i).deviceId);
        }
        LinearLayout head = new LinearLayout(this);
        head.setOrientation(LinearLayout.VERTICAL);
        head.setPadding(dp(24), dp(18), dp(24), dp(8));
        head.addView(text("Files for my PCs", 18, TEXT, true));
        head.addView(text("A PC with its switch on can see, copy, change, and delete the files in the storage of this phone.", 14, MUTED, false));
        boolean blocked = !Environment.isExternalStorageManager();
        if (blocked && !store.filesPcs().isEmpty()) head.addView(text("Android does not let this app open the files yet.", 14, RED, false));
        AlertDialog.Builder menu = new AlertDialog.Builder(this)
                .setCustomTitle(head)
                .setMultiChoiceItems(names, on, (d, which, checked) -> {
                    store.setFiles(pcs.get(which).deviceId, checked);
                    store.setFilesAsked();
                    AlertService.sync(this);
                    if (!checked || Environment.isExternalStorageManager()) return;
                    d.dismiss();
                    openFilesSettings();
                })
                .setPositiveButton("Close", null);
        if (blocked) menu.setNeutralButton("Open the Android setting", (d, w) -> openFilesSettings());
        menu.show();
    }

    private void openFilesSettings() {
        filesSettingsOpen = true;
        try {
            startActivity(new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:" + getPackageName())));
        } catch (ActivityNotFoundException e) {
            log("no all files page for one app: " + e.getMessage());
            openAllFilesSettings();
        }
    }

    private void openAllFilesSettings() {
        try {
            startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION));
        } catch (ActivityNotFoundException e) {
            filesSettingsOpen = false;
            toast("This phone has no settings page for All files access.");
        }
    }

    private void showMenu() {
        Store.Pc active = active();
        List<String> labels = new ArrayList<>();
        List<Runnable> actions = new ArrayList<>();
        if (active != null) {
            labels.add("Reload");
            actions.add(() -> {
                if (webShown && !mainFailed) web.reload();
                else connect(active, store.path(active.deviceId));
            });
        }
        for (Store.Pc pc : store.pcs()) {
            if (active != null && pc.deviceId.equals(active.deviceId)) continue;
            labels.add("Switch to " + pc.name);
            actions.add(() -> connect(pc, store.path(pc.deviceId)));
        }
        labels.add("Add a PC");
        actions.add(() -> showSetup(null));
        if (active != null) {
            labels.add("Forget " + active.name + " on this phone");
            actions.add(() -> forget(active));
        }
        labels.add("Check for an update");
        actions.add(() -> checkUpdate(true));
        labels.add("Lock the app: " + (store.lock() ? "on" : "off"));
        actions.add(this::toggleLock);
        labels.add("Alerts on this phone: " + (store.alerts() ? "on" : "off"));
        actions.add(this::toggleAlerts);
        if (!locked && !store.pcs().isEmpty()) {
            labels.add("Files for my PCs: " + filesState());
            actions.add(this::showFiles);
        }
        labels.add("Diagnostics: " + (diagnostics.getVisibility() == View.VISIBLE ? "shown" : "hidden"));
        actions.add(() -> {
            diagnostics.setVisibility(diagnostics.getVisibility() == View.VISIBLE ? View.GONE : View.VISIBLE);
            readPage();
        });
        labels.add("Copy diagnostics");
        actions.add(() -> {
            ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("Harness diagnostics", diagnosticsText()));
            toast("The diagnostics are on the clipboard.");
        });
        labels.add("Open Tailscale");
        actions.add(this::openTailscale);
        TextView title = text("Harness app " + versionName() + " (build " + versionCode() + ")\n"
                + (active == null ? "No PC paired" : active.name + ": " + pcVersion), 15, TEXT, false);
        title.setPadding(dp(24), dp(18), dp(24), dp(8));
        boolean blocked = alertsBlocked();
        LinearLayout head = new LinearLayout(this);
        head.setOrientation(LinearLayout.VERTICAL);
        head.addView(title);
        if (blocked) {
            TextView line = text(BLOCKED, 14, RED, false);
            line.setPadding(dp(24), 0, dp(24), dp(8));
            head.addView(line);
        }
        AlertDialog.Builder menu = new AlertDialog.Builder(this)
                .setCustomTitle(head)
                .setItems(labels.toArray(new String[0]), (d, which) -> actions.get(which).run())
                .setNegativeButton("Close", null);
        if (blocked) menu.setNeutralButton("Notification settings", (d, w) -> openNotifySettings());
        menu.show();
    }

    private void forget(Store.Pc pc) {
        new AlertDialog.Builder(this)
                .setTitle("Forget " + pc.name + "?")
                .setMessage("This phone forgets " + pc.name + ". The PC still lists this phone: remove it on the Devices page of the PC too.")
                .setPositiveButton("Forget", (d, w) -> {
                    store.forget(pc.deviceId);
                    AlertService.sync(this);
                    refreshOrigins();
                    webShown = false;
                    web.loadUrl("about:blank");
                    begin();
                })
                .setNegativeButton("Cancel", null)
                .show();
    }

    private void toggleLock() {
        if (!store.lock()) {
            store.setLock(true);
            toast("The app asks for your fingerprint or screen lock at each start and after 5 minutes away.");
            return;
        }
        KeyguardManager keyguard = getSystemService(KeyguardManager.class);
        if (keyguard == null || !keyguard.isDeviceSecure()) {
            store.setLock(false);
            toast("The lock is off.");
            return;
        }
        prompt("Turn off the lock", () -> {
            store.setLock(false);
            toast("The lock is off. Anyone with this phone can control your PCs.");
        }, null);
    }

    private void checkUpdate(boolean asked) {
        Store.Pc pc = active();
        if (pc == null || pc == debugPc) return;
        List<Store.Pc> pcs = new ArrayList<>();
        pcs.add(pc);
        for (Store.Pc other : store.pcs()) if (!other.deviceId.equals(pc.deviceId)) pcs.add(other);
        new Thread(() -> {
            try {
                long own = versionCode();
                String signer = Updater.ownSigner(this);
                Link.Failure failed = null;
                Store.Pc from = null;
                Updater.Latest found = null;
                for (Store.Pc one : pcs) {
                    try {
                        Updater.Latest latest = Updater.latest(one.origin);
                        boolean fits = latest.versionCode > own && (latest.signer == null || latest.signer.equalsIgnoreCase(signer));
                        if (found == null || fits) {
                            from = one;
                            found = latest;
                        }
                        if (fits) break;
                    } catch (Link.Failure failure) {
                        if (failed == null) failed = failure;
                    }
                }
                Store.Pc giver = from;
                Updater.Latest latest = found;
                Link.Failure failure = failed;
                runOnUiThread(() -> {
                    if (latest != null) {
                        offerUpdate(giver, latest, own, signer, asked);
                        return;
                    }
                    lastError = "Update check: " + failure.getMessage();
                    if (asked) alert("The update check failed", failure.address + "\n\n" + failure.getMessage());
                    else if (failure.status != 404) toast("The update check failed: " + failure.getMessage());
                });
            } catch (PackageManager.NameNotFoundException | java.security.GeneralSecurityException e) {
                runOnUiThread(() -> alert("The update check failed", "The app cannot read its own signature: " + e.getMessage()));
            }
        }).start();
    }

    private void offerUpdate(Store.Pc pc, Updater.Latest latest, long own, String signer, boolean asked) {
        if (latest.versionCode <= own) {
            if (asked) alert("The app is up to date", "This app: " + versionName() + " (build " + own + ").\n" + pc.name + " has build " + latest.versionCode + ".");
            return;
        }
        if (latest.signer != null && !latest.signer.equalsIgnoreCase(signer)) {
            lastError = pc.name + " has app build " + latest.versionCode + " with another signing key.";
            if (asked) alert("Another signing key", pc.name + " has app build " + latest.versionCode + ", but it signs the app with another key than this app. Android installs an update only with the same key. Get updates from the PC that built this app.");
            return;
        }
        if (!asked && latest.versionCode == skippedVersion) return;
        new AlertDialog.Builder(this)
                .setTitle("Update the app?")
                .setMessage(pc.name + " has the app " + latest.versionName + " (build " + latest.versionCode + "), " + Math.max(1, latest.size / 1024) + " KB.\nThis app: " + versionName() + " (build " + own + ").\n\nThe update keeps your pairing.")
                .setPositiveButton("Update", (d, w) -> downloadUpdate(pc, latest))
                .setNegativeButton("Later", (d, w) -> skippedVersion = latest.versionCode)
                .show();
    }

    private void downloadUpdate(Store.Pc pc, Updater.Latest latest) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(24), dp(8), dp(24), dp(8));
        ProgressBar bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(1000);
        TextView label = text("0 KB of " + latest.size / 1024 + " KB", 14, MUTED, false);
        box.addView(bar);
        box.addView(label);
        AlertDialog dialog = new AlertDialog.Builder(this).setTitle("Downloading the update").setView(box).setCancelable(false).show();
        File into = new File(getCacheDir(), "update.apk");
        new Thread(() -> {
            try {
                File apk = Updater.download(pc.origin, latest, into, (done, total) -> runOnUiThread(() -> {
                    bar.setProgress((int) (done * 1000 / total));
                    label.setText(done / 1024 + " KB of " + total / 1024 + " KB");
                }));
                runOnUiThread(() -> {
                    dialog.dismiss();
                    install(apk);
                });
            } catch (Link.Failure failure) {
                runOnUiThread(() -> {
                    dialog.dismiss();
                    lastError = "Update: " + failure.getMessage();
                    alert("The update failed", failure.address + "\n\n" + failure.getMessage());
                });
            }
        }).start();
    }

    private void install(File apk) {
        if (!getPackageManager().canRequestPackageInstalls()) {
            pendingInstall = apk;
            new AlertDialog.Builder(this)
                    .setTitle("Allow updates")
                    .setMessage("Android asks once if this app may install its updates. Turn on \"Allow from this source\", then come back to the app.")
                    .setPositiveButton("Open the setting", (d, w) -> startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()))))
                    .setNegativeButton("Cancel", (d, w) -> pendingInstall = null)
                    .show();
            return;
        }
        try {
            Updater.install(this, apk);
        } catch (IOException | RuntimeException e) {
            lastError = "Install: " + e.getMessage();
            alert("The update was not installed", e.getClass().getSimpleName() + ": " + e.getMessage());
        }
    }

    private void alert(String title, String message) {
        if (isDestroyed()) return;
        new AlertDialog.Builder(this).setTitle(title).setMessage(message).setPositiveButton("OK", null).show();
    }

    private void toast(String message) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show();
    }

    private PackageInfo ownInfo() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0);
        } catch (PackageManager.NameNotFoundException e) {
            throw new IllegalStateException(e);
        }
    }

    private long versionCode() {
        return ownInfo().getLongVersionCode();
    }

    private String versionName() {
        return ownInfo().versionName;
    }

    private String phoneName() {
        String name = Settings.Global.getString(getContentResolver(), Settings.Global.DEVICE_NAME);
        if (name == null || name.trim().isEmpty()) name = Build.MODEL;
        return Wire.deviceName(name);
    }

    private View makeTab() {
        View v = new View(this);
        GradientDrawable pill = new GradientDrawable();
        pill.setColor(0x80A3A39E);
        pill.setCornerRadii(new float[] {dp(4), dp(4), 0, 0, 0, 0, dp(4), dp(4)});
        v.setBackground(new InsetDrawable(pill, dp(18), dp(8), 0, dp(8)));
        v.setContentDescription("Harness app menu");
        v.setVisibility(View.GONE);
        int slop = ViewConfiguration.get(this).getScaledTouchSlop();
        float[] start = new float[2];
        boolean[] dragging = new boolean[1];
        v.setOnTouchListener((view, e) -> {
            FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) view.getLayoutParams();
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    start[0] = e.getRawY();
                    start[1] = lp.topMargin;
                    dragging[0] = false;
                    return true;
                case MotionEvent.ACTION_MOVE:
                    float dy = e.getRawY() - start[0];
                    if (!dragging[0] && Math.abs(dy) > slop) dragging[0] = true;
                    if (dragging[0]) {
                        lp.topMargin = clampTab((int) (start[1] + dy));
                        view.setLayoutParams(lp);
                    }
                    return true;
                case MotionEvent.ACTION_UP:
                    if (dragging[0]) {
                        int room = root.getHeight() - view.getHeight();
                        if (room > 0) store.setTabPlace(lp.topMargin / (float) room);
                    } else {
                        view.performClick();
                        showMenu();
                    }
                    return true;
                default:
                    return true;
            }
        });
        return v;
    }

    private int clampTab(int top) {
        return Math.max(0, Math.min(top, root.getHeight() - tab.getHeight()));
    }

    private void placeTab() {
        if (root.getHeight() == 0) return;
        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) tab.getLayoutParams();
        int top = clampTab(Math.round(store.tabPlace() * (root.getHeight() - dp(64))));
        if (lp.topMargin != top) {
            lp.topMargin = top;
            tab.setLayoutParams(lp);
        }
        tab.setSystemGestureExclusionRects(Collections.singletonList(new Rect(0, 0, dp(24), dp(64))));
    }

    private void readPage() {
        boolean shown = diagnostics.getVisibility() == View.VISIBLE;
        if (!webShown || (!shown && !debug())) {
            diagnostics.setText(diagnosticsText());
            return;
        }
        web.evaluateJavascript("JSON.stringify([innerWidth, innerHeight, devicePixelRatio, document.documentElement.scrollWidth])", value -> {
            try {
                JSONArray a = new JSONArray(new JSONArray("[" + value + "]").getString(0));
                float density = getResources().getDisplayMetrics().density;
                int expected = Math.round(web.getWidth() / density);
                int inner = a.getInt(0);
                int scroll = a.getInt(3);
                pageSizes = "innerWidth " + inner + " · innerHeight " + a.getInt(1) + " · dpr " + a.getDouble(2) + " · scrollWidth " + scroll
                        + "\nfit: " + (Math.abs(inner - expected) <= 1 ? "OK" : "WRONG (webview is " + expected + " dp wide)")
                        + " · page width: " + (scroll <= inner + 1 ? "OK" : "WIDER than the window");
            } catch (JSONException e) {
                pageSizes = "cannot read the page sizes: " + e.getMessage() + " (" + value + ")";
            }
            String text = diagnosticsText();
            diagnostics.setText(text);
            if (!text.equals(lastLogged)) {
                lastLogged = text;
                log("sizes " + text);
            }
        });
        diagnostics.removeCallbacks(refresh);
        if (resumed) diagnostics.postDelayed(refresh, debug() ? 1000 : 2000);
    }

    private final Runnable refresh = this::readPage;

    private String diagnosticsText() {
        Configuration c = getResources().getConfiguration();
        DisplayMetrics m = getResources().getDisplayMetrics();
        Store.Pc pc = active();
        StringBuilder out = new StringBuilder();
        out.append("app ").append(versionName()).append(" (build ").append(versionCode()).append(") · Android ").append(Build.VERSION.RELEASE).append(" · ").append(Build.MODEL);
        out.append("\nPC ").append(pc == null ? "none" : pc.name + " · " + pcVersion);
        out.append("\nscreen ").append(c.screenWidthDp).append("x").append(c.screenHeightDp).append(" dp · sw ").append(c.smallestScreenWidthDp)
                .append(" · ").append(c.orientation == Configuration.ORIENTATION_LANDSCAPE ? "landscape" : "portrait")
                .append(" · density ").append(m.density).append(" (").append(m.densityDpi).append(" dpi)");
        out.append("\nwindow ").append(root.getWidth()).append("x").append(root.getHeight()).append(" px");
        out.append("\nwebview ").append(web.getWidth()).append("x").append(web.getHeight()).append(" px = ")
                .append(Math.round(web.getWidth() / m.density)).append("x").append(Math.round(web.getHeight() / m.density)).append(" dp");
        out.append("\npage ").append(pageSizes);
        out.append("\nlast error: ").append(lastError);
        for (String e : consoleErrors) out.append("\nconsole: ").append(e);
        return out.toString();
    }

    @Override
    public boolean onKeyDown(int code, KeyEvent event) {
        if (code == KeyEvent.KEYCODE_BACK) {
            event.startTracking();
            return true;
        }
        return super.onKeyDown(code, event);
    }

    @Override
    public boolean onKeyLongPress(int code, KeyEvent event) {
        if (code == KeyEvent.KEYCODE_BACK) {
            showMenu();
            return true;
        }
        return super.onKeyLongPress(code, event);
    }

    @Override
    public boolean onKeyUp(int code, KeyEvent event) {
        if (code == KeyEvent.KEYCODE_BACK && event.isTracking() && !event.isCanceled()) {
            onBackPressed();
            return true;
        }
        return super.onKeyUp(code, event);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (!locked && webShown && screen.getVisibility() == View.VISIBLE && !mainFailed) {
            showWeb();
            return;
        }
        if (!locked && webShown && web.getVisibility() == View.VISIBLE && web.canGoBack()) {
            web.goBack();
            return;
        }
        moveTaskToBack(true);
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }
}
