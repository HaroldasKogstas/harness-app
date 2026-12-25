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
import android.graphics.Bitmap;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.InsetDrawable;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.provider.Settings;
import android.text.InputType;
import android.util.DisplayMetrics;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.PixelCopy;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.webkit.ConsoleMessage;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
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
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import android.window.SplashScreenView;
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
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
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
    private static final long SAME_SCREEN = 12 * 60 * 60 * 1000;
    private static final int QUIET = 2000;
    private static final int QUICK = 4000;
    private static final int PICTURE_WAIT = 1500;
    private static final int COMMIT_WAIT = 5000;
    private static final int FAILED_WAIT = 1000;
    private static final int DRAWN_WAIT = 12000;
    private static final int STILL_READY = 700;
    private static final int STILL_LONGEST = 6000;
    private static final int AGAIN = 1500;
    private static final int REFUSED_AGAIN = 10000;
    private static final int BACK_WAIT = 1500;
    private static final int KEYBOARD_GOES = 600;
    private static final int WIDE = 600;
    private static final int FOLD_WAIT = 800;
    private static final float SMALLEST_TEXT = 0.85f;
    private static final float LARGEST_TEXT = 1.3f;
    private static final int DEATHS = 3;
    private static final long DEATHS_IN = 60 * 1000;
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
    private ImageView still;
    private FrameLayout screen;
    private View tab;
    private TextView diagnostics;
    private final Handler main = new Handler(Looper.getMainLooper());
    private FrameLayout cover;
    private ImageView coverMark;
    private LinearLayout coverWords;
    private TextView coverText;
    private FrameLayout lockBox;
    private int attempt;
    private int loading;
    private Store.Pc shownPc;
    private boolean drawn;
    private boolean committed;
    private int answered;
    private boolean started;
    private boolean pageDead;
    private volatile boolean again;
    private Runnable afterFailed;
    private final ArrayDeque<Long> deaths = new ArrayDeque<>();
    private Off off;
    private Transports transports;
    private boolean locked;
    private boolean prompting;
    private boolean resumed;
    private boolean autoPrompt;
    private TextView lockStatus;
    private boolean webShown;
    private boolean mainFailed;
    private boolean alertOpen;
    private boolean debugSkipConfirm;
    private boolean updateChecked;
    private boolean notifySettingsOpen;
    private boolean filesSettingsOpen;
    private boolean askingFiles;
    private long enteredAt = -REENTER_GAP;
    private int doors;
    private boolean wide;
    private int blank;
    private long skippedVersion;
    private Store.Pc debugPc;
    private String debugUrl;
    private String lastLogged = "";
    private Uri pendingPair;
    private File pendingInstall;
    private Uri cameraUri;
    private ValueCallback<Uri[]> fileCallback;
    private String lastError = "none";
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
        getWindow().setBackgroundDrawable(new ColorDrawable(RAISED));
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false);
        if (debug()) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
        wide = getResources().getConfiguration().screenWidthDp >= WIDE;
        root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        web = makeWebView();
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        still = new ImageView(this);
        still.setClickable(true);
        still.setScaleType(ImageView.ScaleType.MATRIX);
        still.setBackgroundColor(BG);
        still.setVisibility(View.GONE);
        root.addView(still, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        screen = new FrameLayout(this);
        screen.setBackgroundColor(BG);
        root.addView(screen, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        cover = makeCover();
        root.addView(cover, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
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
        lockBox = new FrameLayout(this);
        lockBox.setBackgroundColor(BG);
        lockBox.setClickable(true);
        lockBox.setVisibility(View.GONE);
        root.addView(lockBox, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
            placeTab();
            placeCover();
            if (r - l != or - ol || b - t != ob - ot) readPage();
        });
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 31) getSplashScreen().setOnExitAnimationListener(SplashScreenView::remove);
        refreshOrigins();
        log("create " + (saved == null ? "new" : "again from saved state") + " · " + configText(getResources().getConfiguration()));
        if (openDebug(getIntent()) || openDebugPair(getIntent())) return;
        Uri data = getIntent().getData();
        if (saved == null && isPairLink(data)) pendingPair = data;
        long away = store.stoppedAt() == 0 ? 0 : System.currentTimeMillis() - store.stoppedAt();
        again = saved != null || (!store.closed() && away < SAME_SCREEN);
        store.setClosed(false);
        if (saved == null && (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0) alertOpen = openAlert(getIntent());
        if (store.lock() && (saved == null || saved.getBoolean("locked") || awayTooLong())) showLock();
        store.setStoppedAt(0);
        begin();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (openDebug(intent) || openDebugPair(intent)) return;
        if (alertPc(intent) != null) {
            openInPage(intent);
            return;
        }
        Uri data = intent.getData();
        if (!isPairLink(data)) return;
        if (locked) pendingPair = data;
        else startPair(data);
    }

    private void openInPage(Intent intent) {
        int mine = attempt;
        String session = intent.getStringExtra(AlertService.EXTRA_SESSION);
        if (!drawn || off != null || pageDead || !onActive(web.getUrl())) {
            openAlert(intent);
            begin();
            return;
        }
        alertOpen = true;
        Runnable late = () -> {
            if (mine != attempt || !alertOpen) return;
            openAlert(intent);
            begin();
        };
        main.postDelayed(late, QUICK);
        String call = session == null ? "inbox && window.harnessPage.inbox()" : "open(" + Wire.json(session) + "," + Wire.json(intent.getStringExtra(AlertService.EXTRA_PC)) + ")";
        web.evaluateJavascript("Boolean(window.harnessPage && window.harnessPage." + call + ")", value -> {
            main.removeCallbacks(late);
            if ("true".equals(value)) alertOpen = false;
            else late.run();
        });
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        out.putBoolean("locked", locked);
    }

    @Override
    protected void onStop() {
        super.onStop();
        started = false;
        main.removeCallbacks(tryAgain);
        if (transports != null) getSystemService(ConnectivityManager.class).unregisterNetworkCallback(transports);
        transports = null;
        if (!isChangingConfigurations()) store.setStoppedAt(System.currentTimeMillis());
    }

    @Override
    protected void onStart() {
        super.onStart();
        started = true;
        if (!locked && store.lock() && awayTooLong()) showLock();
        store.setStoppedAt(0);
        if (debugPc == null) AlertService.sync(this);
        transports = new Transports();
        getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(transports, main);
        if (pageDead) replaceWebView();
        else if (off != null) tryAgain();
        askedPcs.clear();
        if (webShown && !locked) findOtherPcs();
    }

    private final class Transports extends ConnectivityManager.NetworkCallback {
        private Network last;
        private int kinds = -1;

        @Override
        public void onCapabilitiesChanged(Network network, NetworkCapabilities now) {
            int next = 0;
            for (int kind : new int[] {NetworkCapabilities.TRANSPORT_CELLULAR, NetworkCapabilities.TRANSPORT_WIFI, NetworkCapabilities.TRANSPORT_ETHERNET, NetworkCapabilities.TRANSPORT_VPN}) if (now.hasTransport(kind)) next |= 1 << kind;
            boolean changed = kinds != -1 && (next != kinds || !network.equals(last));
            last = network;
            kinds = next;
            if (changed) networkIs(reaches(now));
        }

        @Override
        public void onLost(Network network) {
            kinds = 0;
            networkIs(false);
        }
    }

    private void networkIs(boolean there) {
        if (off == null && drawn) web.evaluateJavascript("window.harnessPage && window.harnessPage.network(" + there + ")", null);
        else if (off != null && there) tryAgain();
    }

    private static boolean reaches(NetworkCapabilities now) {
        for (int kind : new int[] {NetworkCapabilities.TRANSPORT_CELLULAR, NetworkCapabilities.TRANSPORT_WIFI, NetworkCapabilities.TRANSPORT_ETHERNET, NetworkCapabilities.TRANSPORT_BLUETOOTH, NetworkCapabilities.TRANSPORT_USB}) if (now.hasTransport(kind)) return true;
        return false;
    }

    private boolean offline() {
        ConnectivityManager manager = getSystemService(ConnectivityManager.class);
        Network network = manager.getActiveNetwork();
        NetworkCapabilities now = network == null ? null : manager.getNetworkCapabilities(network);
        return now == null || !reaches(now);
    }

    @Override
    protected void onDestroy() {
        if (isFinishing()) store.setClosed(true);
        super.onDestroy();
        main.removeCallbacksAndMessages(null);
        root.removeView(web);
        web.destroy();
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
        web.getSettings().setTextZoom(textZoom(config));
        dropStill();
        boolean before = wide;
        wide = config.screenWidthDp >= WIDE;
        if (wide != before && drawn && cover.getVisibility() != View.VISIBLE && screen.getVisibility() != View.VISIBLE) showBlank();
        readPage();
    }

    private static int textZoom(Configuration config) {
        return Math.round(100 * Math.max(SMALLEST_TEXT, Math.min(LARGEST_TEXT, config.fontScale)));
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
        hideLock();
        if (intent.hasExtra("alerts")) {
            store.setAlerts(intent.getBooleanExtra("alerts", false));
            AlertService.sync(this);
            log("alerts " + store.alerts());
        }
        debugPc = new Store.Pc("debug", "test instance", origin, "");
        debugUrl = url;
        lastLogged = "";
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
        hideLock();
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
        if (pendingPair != null && !locked) {
            Uri pair = pendingPair;
            pendingPair = null;
            startPair(pair);
            return;
        }
        alertOpen = false;
        Store.Pc pc = active();
        if (pc == null) showSetup(store.problem);
        else connect(pc, store.path(pc.deviceId));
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
        public boolean still() {
            CountDownLatch ready = new CountDownLatch(1);
            runOnUiThread(() -> holdStill(ready::countDown));
            try {
                return ready.await(STILL_READY, TimeUnit.MILLISECONDS);
            } catch (InterruptedException e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean knows(String origin) {
            return origin != null && origins.contains(origin);
        }

        @JavascriptInterface
        public boolean again() {
            return again;
        }

        @JavascriptInterface
        public void resized() {
            runOnUiThread(() -> {
                if (blank != 0) hideCover();
            });
        }

        @JavascriptInterface
        public void drawn(String origin) {
            runOnUiThread(() -> {
                Store.Pc pc = active();
                log("the page of " + origin + " is drawn");
                if (pc == null || !pc.origin.equals(origin) || (!drawn && loading != attempt)) return;
                web.clearHistory();
                web.evaluateJavascript("window.harnessPage && window.harnessPage.shown()", null);
                int mine = attempt;
                withPicture(() -> {
                    if (mine != attempt) return;
                    dropStill();
                    if (!drawn) showWeb();
                });
            });
        }
    }

    private void withPicture(Runnable show) {
        Runnable once = new Runnable() {
            private boolean done;

            @Override
            public void run() {
                if (done) return;
                done = true;
                show.run();
            }
        };
        main.postDelayed(once, PICTURE_WAIT);
        web.postVisualStateCallback(0, new WebView.VisualStateCallback() {
            @Override
            public void onComplete(long id) {
                once.run();
            }
        });
    }

    private void reenterFromPage() {
        Store.Pc pc = active();
        String url = web.getUrl();
        if (pc == null || !onActive(url)) return;
        log("reenter from the page");
        int mine = attempt;
        holdStill(() -> {
            if (mine == attempt) enterAgain(pc, Uri.parse(url), 0);
        });
    }

    private void holdStill(Runnable ready) {
        if (!started || locked || !drawn || web.getWidth() == 0 || cover.getVisibility() == View.VISIBLE || screen.getVisibility() == View.VISIBLE) {
            ready.run();
            return;
        }
        int[] at = new int[2];
        web.getLocationInWindow(at);
        Bitmap picture = Bitmap.createBitmap(web.getWidth(), web.getHeight(), Bitmap.Config.ARGB_8888);
        try {
            PixelCopy.request(getWindow(), new Rect(at[0], at[1], at[0] + web.getWidth(), at[1] + web.getHeight()), picture, result -> {
                if (result == PixelCopy.SUCCESS) {
                    still.animate().cancel();
                    still.setImageBitmap(picture);
                    still.setAlpha(1f);
                    still.setVisibility(View.VISIBLE);
                    main.removeCallbacks(dropStill);
                    main.postDelayed(dropStill, STILL_LONGEST);
                }
                ready.run();
            }, main);
        } catch (IllegalArgumentException e) {
            log("no still picture: " + e.getMessage());
            ready.run();
        }
    }

    private final Runnable dropStill = this::dropStill;

    private void dropStill() {
        main.removeCallbacks(dropStill);
        if (still.getVisibility() != View.VISIBLE) return;
        still.animate().alpha(0).setDuration(120).withEndAction(() -> {
            still.setVisibility(View.GONE);
            still.setImageDrawable(null);
        });
    }

    private void enterAgain(Store.Pc pc, Uri page, int status) {
        long now = SystemClock.elapsedRealtime();
        doors = now - enteredAt < REENTER_GAP ? doors + 1 : 0;
        store.setEntered(pc.deviceId, false);
        if (doors < 2) connect(pc, pathOf(page), !drawn || doors == 1);
        else showOff(pc, new Link.Failure(Link.Kind.DOOR, page.toString(), status, pc.name + " lets this phone in and then ends the connection.", null));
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
        connect(pc, path, true);
    }

    private void connect(Store.Pc pc, String path, boolean covered) {
        int mine = ++attempt;
        boolean direct = pc != debugPc && store.entered(pc.deviceId);
        String next = safePath(path);
        drawn = !covered;
        if (covered) showCover("Connecting to " + pc.name);
        if (pc == debugPc) {
            load(debugUrl);
            return;
        }
        store.setActive(pc.deviceId);
        refreshOrigins();
        if (direct) {
            enteredAt = -REENTER_GAP;
            load(pc.origin + next);
        }
        new Thread(() -> {
            try {
                Link.hello(pc, QUICK);
                String ticket = direct ? null : link.ticket(pc, WINDOW_NAME);
                runOnUiThread(() -> {
                    if (mine != attempt) return;
                    answered = mine;
                    if (ticket != null) enter(pc, ticket, next);
                });
            } catch (Link.Failure failure) {
                runOnUiThread(() -> {
                    if (mine == attempt && !(direct && committed)) showOff(pc, failure);
                });
            }
        }, "connect " + pc.name).start();
    }

    private void leaveFailed() {
        Runnable next = afterFailed;
        afterFailed = null;
        if (next != null) next.run();
    }

    private void load(String url) {
        int mine = attempt;
        Store.Pc pc = active();
        loading = mine;
        log("load " + url.replaceAll("\\?.*", ""));
        mainFailed = false;
        committed = false;
        web.loadUrl(url);
        main.postDelayed(() -> checkCommitted(pc, mine, true), COMMIT_WAIT);
        main.postDelayed(() -> {
            if (mine == attempt && !drawn && committed) coverWords.getChildAt(1).setVisibility(View.VISIBLE);
        }, DRAWN_WAIT);
    }

    private void checkCommitted(Store.Pc pc, int mine, boolean wait) {
        if (mine != attempt || mainFailed || drawn) return;
        if (!committed && wait && answered == mine) main.postDelayed(() -> checkCommitted(pc, mine, false), COMMIT_WAIT);
        else if (!committed) showOff(pc, Link.silent(pc.origin, null));
        else web.evaluateJavascript("document.getElementById('root') === null", empty -> {
            if (mine == attempt && !drawn && "true".equals(empty)) showOff(pc, Link.silent(pc.origin, null));
        });
    }

    private void enter(Store.Pc pc, String ticket, String next) {
        log("enter " + pc.origin + " next " + next);
        store.setEntered(pc.deviceId, true);
        enteredAt = SystemClock.elapsedRealtime();
        load(pc.origin + "/device/enter?ticket=" + enc(ticket) + "&next=" + enc(next));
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
        s.setTextZoom(textZoom(getResources().getConfiguration()));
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
                    again = true;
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
            public void onPageCommitVisible(WebView view, String url) {
                if (!onActive(url) || mainFailed) return;
                committed = true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                log("page " + (url == null ? "none" : url.replaceAll("\\?.*", "")) + (mainFailed ? " (failed)" : ""));
                if (mainFailed) main.post(MainActivity.this::leaveFailed);
                if (!onActive(url) || mainFailed) return;
                committed = true;
                int mine = attempt;
                view.evaluateJavascript("document.getElementById('root') !== null && window.harnessPage === undefined", oldPage -> {
                    if (mine != attempt || loading != mine || drawn || !"true".equals(oldPage)) return;
                    web.clearHistory();
                    showWeb();
                });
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
                if (!request.isForMainFrame() || !onActive(request.getUrl().toString())) return;
                mainFailed = true;
                lastError = error.getDescription() + " (WebView error " + error.getErrorCode() + ")";
                String address = request.getUrl().toString();
                int code = error.getErrorCode();
                showOff(active(), code == ERROR_HOST_LOOKUP ? Link.noName(address, null) : code == ERROR_CONNECT ? Link.absent(address, 0, null) : Link.silent(address, null));
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (!request.isForMainFrame() || !onActive(request.getUrl().toString())) return;
                mainFailed = true;
                Store.Pc pc = active();
                int status = response.getStatusCode();
                log("the page answered " + status);
                if (pc != null && (status == 401 || status == 403)) {
                    int mine = attempt;
                    afterFailed = () -> {
                        if (mine == attempt) enterAgain(pc, request.getUrl(), status);
                    };
                    main.postDelayed(MainActivity.this::leaveFailed, FAILED_WAIT);
                } else showOff(pc, Link.answered(request.getUrl().toString(), status));
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
                mainFailed = true;
                showOff(active(), new Link.Failure(error.getUrl(), 0, "The HTTPS certificate of the PC is not valid (SSL error " + error.getPrimaryError() + "). Check that HTTPS certificates are on in the Tailscale admin console.", null));
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                log("the page process ended: " + (detail.didCrash() ? "crash" : "low memory"));
                pageDead = true;
                if (started) pageDied();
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

    private void pageDied() {
        long now = SystemClock.elapsedRealtime();
        deaths.addLast(now);
        while (now - deaths.getFirst() > DEATHS_IN) deaths.removeFirst();
        Store.Pc pc = active();
        if (pc == null || deaths.size() < DEATHS) {
            replaceWebView();
            return;
        }
        LinearLayout col = column();
        col.addView(text("The page stops again and again", 22, TEXT, true));
        col.addView(text("Android ended the page of " + pc.name + " " + DEATHS + " times in one minute. The phone has too little memory now: close some other apps. Your text is safe.", 16, TEXT, false));
        col.addView(button("Open it again", true, () -> {
            deaths.clear();
            replaceWebView();
        }));
        col.addView(button("Menu", false, this::showMenu));
        showScreen(col);
    }

    private void replaceWebView() {
        int at = root.indexOfChild(web);
        root.removeView(web);
        web.destroy();
        web = makeWebView();
        root.addView(web, at, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        pageDead = false;
        webShown = false;
        again = true;
        begin();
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
        String given = Paths.given(disposition);
        String name = given == null ? URLUtil.guessFileName(url, disposition, mime) : given;
        String type = "application/octet-stream".equals(mime) ? MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT)) : null;
        request.setMimeType(type == null ? mime : type);
        request.setTitle(name);
        request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
        ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(request);
        toast("Saving to Downloads: " + name);
    }

    private boolean chooseFile(ValueCallback<Uri[]> callback, WebChromeClient.FileChooserParams params) {
        if (fileCallback != null) fileCallback.onReceiveValue(null);
        fileCallback = callback;
        try {
            startActivityForResult(params.isCaptureEnabled() ? cameraIntent() : pickIntent(params), FILE_REQUEST);
            return true;
        } catch (ActivityNotFoundException e) {
            fileCallback = null;
            dropCamera();
            toast("No app on this phone can pick a file: " + e.getMessage());
            return false;
        }
    }

    private Intent cameraIntent() {
        ContentValues values = new ContentValues();
        values.put(MediaStore.Images.Media.DISPLAY_NAME, "harness-" + System.currentTimeMillis() + ".jpg");
        values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
        values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Harness");
        cameraUri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
        return new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, cameraUri).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
    }

    private static Intent pickIntent(WebChromeClient.FileChooserParams params) {
        boolean many = params.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE;
        List<String> types = new ArrayList<>();
        for (String type : String.join(",", params.getAcceptTypes()).split(",")) if (type.contains("/")) types.add(type.trim());
        boolean pictures = types.contains("image/*");
        if (pictures && Build.VERSION.SDK_INT >= 33) {
            Intent photos = new Intent(MediaStore.ACTION_PICK_IMAGES);
            if (many) photos.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, MediaStore.getPickImagesMaxLimit());
            return types.contains("video/*") ? photos : photos.setType("image/*");
        }
        Intent files = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, many);
        return types.isEmpty() ? files : files.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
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
        int mine = attempt;
        new Thread(() -> {
            try {
                JSONObject hello = Link.hello(origin);
                runOnUiThread(() -> {
                    if (mine == attempt) confirmPair(origin, code, hello);
                });
            } catch (Link.Failure failure) {
                runOnUiThread(() -> {
                    if (mine == attempt) showPairError(link, failure);
                });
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
        drawn = true;
        again = true;
        webShown = true;
        shownPc = active();
        off = null;
        screen.removeAllViews();
        screen.setVisibility(View.GONE);
        hideCover();
        placeWeb();
        if (!locked) webInFront();
    }

    private void webInFront() {
        web.requestFocus();
        readPage();
        if (!updateChecked) {
            updateChecked = true;
            checkUpdate(false);
        }
        askFiles();
        findOtherPcs();
        askOtherPc();
    }

    private void placeWeb() {
        boolean open = screen.getVisibility() != View.VISIBLE;
        web.setVisibility((open || (off != null && off.opening)) && !locked ? View.VISIBLE : View.INVISIBLE);
        tab.setVisibility(open && !locked && cover.getVisibility() != View.VISIBLE ? View.VISIBLE : View.GONE);
    }

    private void showScreen(View content) {
        attempt++;
        off = null;
        cover.setVisibility(View.GONE);
        fill(screen, content);
        placeWeb();
    }

    private void fill(FrameLayout box, View content) {
        box.removeAllViews();
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.addView(content, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER_HORIZONTAL));
        box.addView(scroll, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        box.setVisibility(View.VISIBLE);
    }

    private FrameLayout makeCover() {
        FrameLayout box = new FrameLayout(this);
        box.setBackgroundColor(BG);
        box.setClickable(true);
        coverMark = new ImageView(this);
        coverMark.setImageResource(getResources().getIdentifier("ic_launcher_mark", "drawable", "app.harness.phone"));
        box.addView(coverMark, new FrameLayout.LayoutParams(dp(288), dp(288), Gravity.CENTER));
        coverWords = new LinearLayout(this);
        coverWords.setOrientation(LinearLayout.VERTICAL);
        coverWords.setGravity(Gravity.CENTER_HORIZONTAL);
        coverText = text("", 15, MUTED, false);
        coverWords.addView(coverText, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        Button more = button("Menu", false, this::showMenu);
        more.setVisibility(View.INVISIBLE);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(160), ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(20);
        coverWords.addView(more, lp);
        FrameLayout.LayoutParams at = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP);
        box.addView(coverWords, at);
        return box;
    }

    private void placeCover() {
        int[] at = new int[2];
        root.getLocationInWindow(at);
        int middle = getWindow().getDecorView().getHeight() / 2 - at[1];
        coverMark.setTranslationY(middle - root.getHeight() / 2f);
        coverWords.setTranslationY(middle + dp(64));
    }

    private void showBlank() {
        int mine = ++blank;
        cover.animate().cancel();
        coverMark.setVisibility(View.INVISIBLE);
        coverWords.setVisibility(View.INVISIBLE);
        cover.setAlpha(1);
        cover.setVisibility(View.VISIBLE);
        main.postDelayed(() -> {
            if (mine == blank) hideCover();
        }, FOLD_WAIT);
    }

    private void showCover(String words) {
        off = null;
        blank = 0;
        coverMark.setVisibility(View.VISIBLE);
        coverWords.setVisibility(View.VISIBLE);
        screen.removeAllViews();
        screen.setVisibility(View.GONE);
        boolean stands = cover.getVisibility() == View.VISIBLE && words.contentEquals(coverText.getText());
        cover.animate().cancel();
        cover.setAlpha(1);
        cover.setVisibility(View.VISIBLE);
        placeWeb();
        if (stands) return;
        coverText.setText(words);
        coverWords.getChildAt(1).setVisibility(View.INVISIBLE);
        coverWords.animate().cancel();
        coverWords.setAlpha(0);
        coverWords.animate().alpha(1).setStartDelay(QUIET).setDuration(200);
    }

    private void hideCover() {
        blank = 0;
        if (cover.getVisibility() != View.VISIBLE) return;
        cover.animate().alpha(0).setDuration(120).withEndAction(() -> {
            cover.setVisibility(View.GONE);
            coverText.setText("");
            placeWeb();
        });
    }

    private final class Off {
        final Store.Pc pc;
        final TextView title = text("", 22, TEXT, true);
        final TextView words = text("", 16, TEXT, false);
        final TextView state = text("", 14, MUTED, false);
        final Button pair = button("Pair again", true, () -> showSetup(null));
        final List<Button> others = new ArrayList<>();
        final List<Store.Pc> otherPcs = new ArrayList<>();
        boolean asks;
        boolean opening;

        Off(Store.Pc pc) {
            this.pc = pc;
        }
    }

    private void showOff(Store.Pc pc, Link.Failure failure) {
        log("off " + failure.kind + " " + failure.status + " " + failure.address + " · " + failure.getMessage());
        lastError = failure.address + ": " + failure.getMessage() + (failure.getCause() == null ? "" : " (" + failure.getCause() + ")");
        if (pc == null) {
            showSetup(failure.getMessage());
            return;
        }
        if (off == null || off.pc != pc && !off.pc.deviceId.equals(pc.deviceId)) {
            Off next = new Off(pc);
            LinearLayout col = column();
            col.addView(next.title);
            col.addView(next.words);
            LinearLayout row = new LinearLayout(this);
            row.setGravity(Gravity.CENTER_VERTICAL);
            ProgressBar bar = new ProgressBar(this, null, android.R.attr.progressBarStyleSmall);
            LinearLayout.LayoutParams small = new LinearLayout.LayoutParams(dp(18), dp(18));
            small.rightMargin = dp(10);
            row.addView(bar, small);
            row.addView(next.state);
            row.setPadding(0, dp(10), 0, dp(6));
            col.addView(row);
            col.addView(next.pair);
            for (Store.Pc other : store.pcs()) {
                if (other.deviceId.equals(pc.deviceId)) continue;
                Button open = button("Open " + other.name, false, () -> connect(other, store.path(other.deviceId)));
                next.others.add(open);
                next.otherPcs.add(other);
                col.addView(open);
            }
            col.addView(button("Open Tailscale", false, this::openTailscale));
            col.addView(button("Menu", false, this::showMenu));
            showScreen(col);
            off = next;
        }
        boolean noNetwork = offline();
        boolean unknown = failure.kind == Link.Kind.UNKNOWN_PHONE;
        boolean refused = unknown || failure.kind == Link.Kind.DOOR;
        off.title.setText(noNetwork ? "This phone is offline"
                : failure.kind == Link.Kind.NAME ? "This phone does not find " + pc.name
                : failure.kind == Link.Kind.SILENT ? pc.name + " does not answer"
                : failure.kind == Link.Kind.ABSENT ? "The Harness on " + pc.name + " does not run"
                : refused ? pc.name + " does not let this phone in"
                : "Cannot open " + pc.name);
        off.words.setText(noNetwork ? "There is no Wi-Fi and no mobile data." : failure.getMessage());
        off.state.setText(noNetwork ? "The app opens " + pc.name + " when the network is back." : "The app tries again and opens " + pc.name + " when it answers.");
        off.pair.setVisibility(unknown ? View.VISIBLE : View.GONE);
        off.opening = false;
        placeWeb();
        askOthers(off);
        main.removeCallbacks(tryAgain);
        if (started) main.postDelayed(tryAgain, refused ? REFUSED_AGAIN : AGAIN);
    }

    private void askOthers(Off shown) {
        for (int i = 0; i < shown.others.size(); i++) {
            Button open = shown.others.get(i);
            Store.Pc other = shown.otherPcs.get(i);
            new Thread(() -> {
                boolean answers;
                try {
                    Link.hello(other, QUICK);
                    answers = true;
                } catch (Link.Failure failure) {
                    answers = false;
                }
                boolean up = answers;
                runOnUiThread(() -> {
                    if (off != shown) return;
                    open.setText("Open " + other.name + (up ? "" : " (does not answer)"));
                    paint(open, up);
                });
            }, "ask " + other.name).start();
        }
    }

    private final Runnable tryAgain = this::tryAgain;

    private void tryAgain() {
        main.removeCallbacks(tryAgain);
        Off shown = off;
        if (shown == null || shown.asks || !started) return;
        if (shown.opening && committed && SystemClock.elapsedRealtime() - enteredAt < DRAWN_WAIT) return;
        shown.asks = true;
        Store.Pc pc = shown.pc;
        String next = safePath(store.path(pc.deviceId));
        new Thread(() -> {
            String ticket = null;
            Link.Failure failed = null;
            try {
                Link.hello(pc, QUICK);
                ticket = link.ticket(pc, WINDOW_NAME);
            } catch (Link.Failure failure) {
                failed = failure;
            }
            String given = ticket;
            Link.Failure failure = failed;
            runOnUiThread(() -> {
                shown.asks = false;
                if (off != shown) return;
                if (failure != null) {
                    showOff(pc, failure);
                    return;
                }
                answered = ++attempt;
                drawn = false;
                shown.title.setText(pc.name + " is back");
                shown.words.setText("");
                shown.state.setText("Opening…");
                shown.opening = true;
                placeWeb();
                enter(pc, given, next);
            });
        }, "again " + pc.name).start();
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

    private void paint(Button b, boolean primary) {
        b.setTextColor(primary ? ON_GRAD : TEXT);
        b.setTypeface(primary ? Typeface.DEFAULT_BOLD : Typeface.create("sans-serif-medium", Typeface.NORMAL));
        GradientDrawable d = primary ? new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, new int[] {RED, ACC}) : new GradientDrawable();
        if (!primary) {
            d.setColor(RAISED);
            d.setStroke(dp(1), LINE);
        }
        d.setCornerRadius(dp(8));
        b.setBackground(d);
    }

    private Button button(String label, boolean primary, Runnable action) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        paint(b, primary);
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
        if (pc != null) col.addView(button("Back to " + pc.name, false, this::leaveScreen));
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
        col.addView(button("Cancel", false, this::begin));
        showScreen(col);
    }

    private void addFailure(LinearLayout col, Link.Failure failure) {
        col.addView(text(failure.getMessage(), 16, TEXT, false));
        lastError = failure.address + ": " + failure.getMessage() + (failure.getCause() == null ? "" : " (" + failure.getCause() + ")");
    }

    private void showPairError(Uri retry, Link.Failure failure) {
        log("pair error " + failure.status + " " + failure.address + " · " + failure.getMessage());
        LinearLayout col = column();
        col.addView(text("Pairing did not work", 22, TEXT, true));
        addFailure(col, failure);
        if (retry != null) col.addView(button("Try again", true, () -> startPair(retry)));
        col.addView(button("Open Tailscale", false, this::openTailscale));
        col.addView(button("Back", false, this::leaveScreen));
        showScreen(col);
    }

    private void showLock() {
        locked = true;
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_UNCHANGED | WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING);
        getSystemService(InputMethodManager.class).hideSoftInputFromWindow(root.getWindowToken(), 0);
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
        } else {
            lockStatus = text("Unlock with your fingerprint, face, or screen lock.", 16, MUTED, false);
            col.addView(lockStatus);
            col.addView(button("Unlock", true, () -> prompt("Unlock Harness", this::unlock, lockStatus)));
            autoPrompt = true;
        }
        fill(lockBox, col);
        placeWeb();
        if (resumed) promptOnce();
    }

    private void hideLock() {
        locked = false;
        lockBox.removeAllViews();
        lockBox.setVisibility(View.GONE);
        placeWeb();
        main.postDelayed(() -> {
            if (!locked) getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_UNCHANGED | WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        }, KEYBOARD_GOES);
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
        hideLock();
        if (pendingPair != null) begin();
        else if (drawn && screen.getVisibility() != View.VISIBLE) webInFront();
    }

    private Store.Pc alertPc(Intent intent) {
        if (intent == null) return null;
        String id = intent.getStringExtra(AlertService.EXTRA_PC);
        return id != null ? store.pc(id) : intent.getBooleanExtra(AlertService.EXTRA_ALL, false) ? store.active() : null;
    }

    private boolean openAlert(Intent intent) {
        Store.Pc pc = alertPc(intent);
        if (pc == null) return false;
        String session = intent.getStringExtra(AlertService.EXTRA_SESSION);
        boolean known = session != null && session.matches("[0-9a-f-]{36}");
        store.setActive(pc.deviceId);
        store.setPath(pc.deviceId, defaultPath() + (known ? "&session=" + session : "&page=inbox"));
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
                .setTitle("Add " + other.name + "?")
                .setMessage(teller.name + " knows your other PC " + other.name + ". When you add it, the menu can switch to " + other.name + (shares ? ", and " + other.name + " can open the files of this phone, as " + teller.name + " can" : "") + ".\n\n" + other.origin)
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
        TextView title = text((active == null ? "No PC paired" : active.name) + "\nHarness app " + versionName() + " (build " + versionCode() + ")", 15, TEXT, false);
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
        out.append("\nPC ").append(pc == null ? "none" : pc.name);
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
        boolean covered = off != null || (cover.getVisibility() == View.VISIBLE && blank == 0);
        if (!locked && !covered && screen.getVisibility() == View.VISIBLE && active() != null) {
            leaveScreen();
            return;
        }
        if (!locked && covered && webAlive() && !shownPc.deviceId.equals(active().deviceId)) {
            attempt++;
            web.stopLoading();
            store.setActive(shownPc.deviceId);
            showWeb();
            return;
        }
        if (!locked && !covered && webShown && !pageDead) {
            pageBack();
            return;
        }
        moveTaskToBack(true);
    }

    private void pageBack() {
        Runnable leave = () -> moveTaskToBack(true);
        main.postDelayed(leave, BACK_WAIT);
        web.evaluateJavascript("Boolean(history.state && history.state.harnessBack) && (history.back(), true)", value -> {
            main.removeCallbacks(leave);
            if ("true".equals(value)) return;
            if (web.canGoBack()) web.goBack();
            else leave.run();
        });
    }

    private boolean webAlive() {
        return webShown && !pageDead && !mainFailed && shownPc != null && web.getUrl() != null && originOf(Uri.parse(web.getUrl())).equals(shownPc.origin);
    }

    private void leaveScreen() {
        if (webAlive() && shownPc.deviceId.equals(active().deviceId)) showWeb();
        else begin();
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }
}
