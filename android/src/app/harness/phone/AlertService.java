package app.harness.phone;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Bundle;
import android.os.Environment;
import android.os.IBinder;
import android.os.SystemClock;
import android.service.notification.StatusBarNotification;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public final class AlertService extends Service {
    static final String EXTRA_PC = "app.harness.phone.PC";
    static final String EXTRA_SESSION = "app.harness.phone.SESSION";
    static final String EXTRA_ALL = "app.harness.phone.ALL";
    private static final String EXTRA_ALERT = "app.harness.phone.ALERT";
    static final String ALERTS = "alerts";
    private static final String RUNNING = "running";
    private static final int ONGOING = 1;
    private static final int TOGETHER = 2;
    private static final int POLL_READ = 65000;
    private static final long WAIT_MAX = 5 * 60 * 1000;
    private static final long WAIT_FIRST = 5000;
    private static final long QUICK = 2000;
    private static final int SHOWN_MOST = 50;
    private static final long POSTING = 3000;

    private final Map<String, Thread> polls = new HashMap<>();
    private final Map<Integer, Posted> posted = new HashMap<>();
    private int together;
    private final Map<String, String> problems = new LinkedHashMap<>();
    private final Object pause = new Object();
    private volatile boolean stopped;
    private Store store;
    private Link link;
    private FileJobs files;
    private final ConnectivityManager.NetworkCallback network = new ConnectivityManager.NetworkCallback() {
        @Override
        public void onAvailable(Network now) {
            askNow();
        }
    };

    public static void sync(Context context) {
        Store store = new Store(context, true);
        Intent intent = new Intent(context, AlertService.class);
        try {
            if (needed(store)) context.startForegroundService(intent);
            else context.stopService(intent);
        } catch (IllegalStateException e) {
            FileJobs.note("Android does not start the service now: " + e.getMessage());
        }
        FileJobs.tell(store);
    }

    private static boolean needed(Store store) {
        return (store.alerts() && !store.pcs().isEmpty()) || (!store.filesPcs().isEmpty() && Environment.isExternalStorageManager());
    }

    @Override
    public void onCreate() {
        super.onCreate();
        store = new Store(this, true);
        link = new Link(store, "");
        files = new FileJobs(this, store, link);
        files.clean();
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(ALERTS, "Alerts of your PCs", NotificationManager.IMPORTANCE_HIGH));
        NotificationChannel running = new NotificationChannel(RUNNING, "Alerts and files are on", NotificationManager.IMPORTANCE_MIN);
        running.setShowBadge(false);
        manager.createNotificationChannel(running);
        getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(network);
    }

    private boolean inFront() {
        try {
            startForeground(ONGOING, ongoing(), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            return true;
        } catch (IllegalStateException e) {
            FileJobs.note("Android does not let the service run in the background now: " + e.getMessage());
            return false;
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (!inFront() || !needed(store)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        askNow();
        synchronized (polls) {
            for (Store.Pc pc : store.pcs()) {
                Thread running = polls.get(pc.deviceId);
                if ((running != null && running.isAlive()) || !Wire.pollNeeded(store.alerts(), FileJobs.state(store, pc.deviceId))) continue;
                Thread poll = new Thread(() -> poll(pc.deviceId), "alerts of " + pc.name);
                polls.put(pc.deviceId, poll);
                poll.start();
            }
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        stopped = true;
        askNow();
        getSystemService(ConnectivityManager.class).unregisterNetworkCallback(network);
        files.close();
        super.onDestroy();
    }

    @Override
    public void onTaskRemoved(Intent root) {
        store.setClosed(true);
    }

    private void askNow() {
        synchronized (pause) {
            pause.notifyAll();
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void poll(String deviceId) {
        long wait = 0;
        int quick = 0;
        while (!stopped) {
            Store.Pc pc = store.pc(deviceId);
            boolean alertsOn = store.alerts();
            int filesState = FileJobs.state(store, deviceId);
            synchronized (polls) {
                if (pc == null || !Wire.pollNeeded(alertsOn, filesState)) {
                    polls.remove(deviceId);
                    break;
                }
            }
            files.stopStalled();
            long cursor = alertsOn ? store.alertCursor(deviceId) : 0;
            Map<Long, Integer> shown = alertsOn ? shown(deviceId) : Collections.emptyMap();
            long asked = SystemClock.elapsedRealtime();
            try {
                Link.Reply reply = link.signed(pc, "GET", Wire.pollPath(alertsOn, cursor, shown.keySet(), filesState), null, POLL_READ);
                if (reply.status == 200) {
                    JSONObject answer = new JSONObject(reply.body);
                    JSONArray alerts = answer.optJSONArray("alerts");
                    boolean refused = alertsOn && answer.optBoolean("refused");
                    int gone = end(shown, answer.optJSONArray("read"));
                    if (alertsOn && !refused) {
                        for (int i = 0; alerts != null && i < alerts.length() && !stopped; i++) show(pc, alerts.getJSONObject(i));
                        store.setAlertCursor(deviceId, answer.getLong("cursor"));
                    }
                    boolean job = filesState == Wire.FILES_ON && answer.optBoolean("files");
                    if (job) files.fetch(pc);
                    boolean oldPc = filesState == Wire.FILES_ON && !answer.has("files");
                    problem(deviceId, refused ? noAlerts(pc, 403) : oldPc ? pc.name + " has an older Harness, which cannot open the files of this phone." : null);
                    boolean nothing = !job && gone == 0 && cursor >= 0 && (alerts == null || alerts.length() == 0) && SystemClock.elapsedRealtime() - asked < QUICK;
                    quick = nothing ? quick + 1 : 0;
                    wait = (oldPc && !alertsOn) || (refused && filesState != Wire.FILES_ON) ? WAIT_MAX : quick > 3 ? WAIT_FIRST : 0;
                } else if (reply.status == 401 || reply.status == 403) {
                    problem(deviceId, alertsOn ? noAlerts(pc, reply.status) : pc.name + " does not accept this phone (" + reply.status + "). Check the phone on the Devices page of the PC.");
                    wait = WAIT_MAX;
                } else {
                    problem(deviceId, pc.name + " answered " + reply.status + ".");
                    wait = next(wait);
                }
            } catch (Link.Failure | JSONException e) {
                problem(deviceId, pc.name + ": " + e.getMessage());
                wait = next(wait);
            }
            if (wait > 0) {
                synchronized (pause) {
                    try {
                        if (!stopped) pause.wait(wait);
                    } catch (InterruptedException e) {
                        return;
                    }
                }
            }
        }
        problem(deviceId, null);
    }

    private static final class Posted {
        final String pc;
        final long alert;
        final long at = SystemClock.elapsedRealtime();
        boolean ended;

        Posted(String pc, long alert) {
            this.pc = pc;
            this.alert = alert;
        }
    }

    private Map<Long, Integer> shown(String deviceId) {
        Map<Long, Integer> found = new LinkedHashMap<>();
        NotificationManager manager = getSystemService(NotificationManager.class);
        StatusBarNotification[] active = manager.getActiveNotifications();
        synchronized (posted) {
            Set<Integer> there = new HashSet<>();
            for (StatusBarNotification one : active) {
                Bundle extras = one.getNotification().extras;
                there.add(one.getId());
                if (extras.containsKey(EXTRA_ALERT)) posted.putIfAbsent(one.getId(), new Posted(extras.getString(EXTRA_PC), extras.getLong(EXTRA_ALERT)));
            }
            posted.entrySet().removeIf(one -> !there.contains(one.getKey()) && SystemClock.elapsedRealtime() - one.getValue().at > POSTING);
            int count = 0;
            for (Map.Entry<Integer, Posted> one : posted.entrySet()) {
                if (one.getValue().ended) continue;
                count++;
                if (deviceId.equals(one.getValue().pc) && one.getValue().alert >= 0 && found.size() < SHOWN_MOST) found.put(one.getValue().alert, one.getKey());
            }
            boolean grouped = there.contains(TOGETHER);
            if (count == 0 && grouped) manager.cancel(TOGETHER);
            else if (count > 0 && (!grouped || count != together)) manager.notify(TOGETHER, group(count));
            together = count;
        }
        return found;
    }

    private Notification group(int count) {
        String text = count == 1 ? "1 Alert" : count + " Alerts";
        return new Notification.Builder(this, ALERTS)
                .setSmallIcon(icon())
                .setContentTitle(text)
                .setGroup(ALERTS)
                .setGroupSummary(true)
                .setGroupAlertBehavior(Notification.GROUP_ALERT_CHILDREN)
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setContentIntent(open(new Intent().putExtra(EXTRA_ALL, true), TOGETHER))
                .build();
    }

    private int end(Map<Long, Integer> shown, JSONArray read) {
        int gone = 0;
        synchronized (posted) {
            for (int i = 0; read != null && i < read.length(); i++) {
                Integer id = shown.get(read.optLong(i, -1));
                Posted one = id == null ? null : posted.get(id);
                if (one == null || one.ended) continue;
                one.ended = true;
                getSystemService(NotificationManager.class).cancel(id);
                gone++;
            }
        }
        return gone;
    }

    private static String noAlerts(Store.Pc pc, int status) {
        return pc.name + " does not give alerts to this phone (" + status + "). Check the phone on the Devices page of the PC.";
    }

    private static long next(long wait) {
        return wait == 0 ? WAIT_FIRST : Math.min(wait * 2, WAIT_MAX);
    }

    private void problem(String deviceId, String text) {
        synchronized (problems) {
            boolean same = text == null ? !problems.containsKey(deviceId) : text.equals(problems.get(deviceId));
            if (same) return;
            if (text == null) problems.remove(deviceId);
            else problems.put(deviceId, text);
        }
        if (!stopped) getSystemService(NotificationManager.class).notify(ONGOING, ongoing());
    }

    private Notification ongoing() {
        List<String> lines = new ArrayList<>();
        List<String> names = new ArrayList<>();
        for (Store.Pc pc : store.filesPcs()) names.add(pc.name);
        boolean shares = !names.isEmpty() && Environment.isExternalStorageManager();
        if (shares) lines.add("These PCs may open the files of this phone: " + String.join(", ", names) + ".");
        synchronized (problems) {
            if (problems.isEmpty() && store.alerts()) lines.add("The app asks your PCs for new Alerts.");
            lines.addAll(problems.values());
        }
        String text = String.join("\n", lines);
        return new Notification.Builder(this, RUNNING)
                .setSmallIcon(icon())
                .setContentTitle(shares ? store.alerts() ? "Harness alerts are on, and your files are shared" : "Harness shares the files of this phone" : "Harness alerts are on")
                .setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text))
                .setContentIntent(open(new Intent(), ONGOING))
                .setOngoing(true)
                .build();
    }

    private void show(Store.Pc pc, JSONObject alert) {
        String kind = alert.optString("kind");
        String session = alert.isNull("sessionId") ? null : alert.optString("sessionId", null);
        String name = alert.optString("name", "A Session");
        int id = (pc.deviceId + "|" + (session == null ? kind : session)).hashCode();
        if (id == ONGOING || id == TOGETHER) id += TOGETHER;
        Bundle extras = new Bundle();
        extras.putString(EXTRA_PC, pc.deviceId);
        extras.putLong(EXTRA_ALERT, alert.optLong("id", -1));
        Notification hidden = new Notification.Builder(this, ALERTS)
                .setSmallIcon(icon())
                .setContentTitle("A Session needs you")
                .setContentText("Harness")
                .build();
        Notification shown = new Notification.Builder(this, ALERTS)
                .setSmallIcon(icon())
                .setContentTitle("limit".equals(kind) ? "A usage limit was reached" : name)
                .setContentText("limit".equals(kind) ? pc.name : needs(kind) + " · " + pc.name)
                .setWhen(alert.has("at") ? alert.optLong("at") - Link.ahead(pc.deviceId) : System.currentTimeMillis())
                .setShowWhen(true)
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_MESSAGE)
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setPublicVersion(hidden)
                .setGroup(ALERTS)
                .setContentIntent(open(new Intent().putExtra(EXTRA_PC, pc.deviceId).putExtra(EXTRA_SESSION, session), id))
                .addExtras(extras)
                .build();
        synchronized (posted) {
            posted.put(id, new Posted(pc.deviceId, alert.optLong("id", -1)));
        }
        getSystemService(NotificationManager.class).notify(id, shown);
    }

    private static String needs(String kind) {
        switch (kind) {
            case "permission": return "Needs your permission";
            case "question": return "Asks you a question";
            case "plan": return "Has a plan for you";
            case "finished": return "Finished";
            case "error": return "Stopped with an error";
            default: return kind;
        }
    }

    private PendingIntent open(Intent intent, int code) {
        intent.setClass(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(this, code, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private int icon() {
        int id = getResources().getIdentifier("ic_launcher_mark", "drawable", "app.harness.phone");
        return id != 0 ? id : getApplicationInfo().icon;
    }
}
