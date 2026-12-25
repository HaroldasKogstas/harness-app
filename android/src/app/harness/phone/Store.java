package app.harness.phone;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public final class Store {
    public static final class Pc {
        public final String deviceId;
        public final String name;
        public final String origin;
        public final String publicKey;

        public Pc(String deviceId, String name, String origin, String publicKey) {
            this.deviceId = deviceId;
            this.name = name;
            this.origin = origin;
            this.publicKey = publicKey;
        }
    }

    private final SharedPreferences prefs;
    private final boolean lockDefault;

    public Store(Context context, boolean lockDefault) {
        prefs = context.getSharedPreferences("harness", Context.MODE_PRIVATE);
        this.lockDefault = lockDefault;
    }

    public String deviceId() {
        String id = prefs.getString("deviceId", null);
        if (id == null) {
            id = UUID.randomUUID().toString();
            prefs.edit().putString("deviceId", id).apply();
        }
        return id;
    }

    public String problem;

    public List<Pc> pcs() {
        List<Pc> out = new ArrayList<>();
        try {
            JSONArray list = new JSONArray(prefs.getString("pcs", "[]"));
            for (int i = 0; i < list.length(); i++) {
                JSONObject o = list.getJSONObject(i);
                out.add(new Pc(o.getString("deviceId"), o.getString("name"), o.getString("origin"), o.getString("publicKey")));
            }
        } catch (JSONException e) {
            prefs.edit().remove("pcs").remove("active").apply();
            problem = "The list of paired PCs on this phone was damaged, so the app cleared it. Pair the phone again. (" + e.getMessage() + ")";
            out.clear();
        }
        return out;
    }

    public Pc pc(String deviceId) {
        for (Pc pc : pcs()) if (pc.deviceId.equals(deviceId)) return pc;
        return null;
    }

    public Pc pcAt(String origin) {
        for (Pc pc : pcs()) if (pc.origin.equals(origin)) return pc;
        return null;
    }

    public void savePc(Pc pc) {
        addPc(pc);
        setActive(pc.deviceId);
    }

    public void addPc(Pc pc) {
        List<Pc> list = pcs();
        JSONArray out = new JSONArray();
        Pc known = pc(pc.deviceId);
        if (known != null && !known.publicKey.equals(pc.publicKey)) setFiles(pc.deviceId, false);
        try {
            for (Pc other : list) {
                if (other.deviceId.equals(pc.deviceId) || other.origin.equals(pc.origin)) continue;
                out.put(json(other));
            }
            out.put(json(pc));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        prefs.edit().putString("pcs", out.toString()).apply();
    }

    public void forget(String deviceId) {
        JSONArray out = new JSONArray();
        try {
            for (Pc other : pcs()) if (!other.deviceId.equals(deviceId)) out.put(json(other));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        SharedPreferences.Editor edit = prefs.edit().putString("pcs", out.toString()).remove("path:" + deviceId).remove("alertCursor:" + deviceId).remove("files:" + deviceId).remove("entered:" + deviceId);
        if (deviceId.equals(prefs.getString("active", null))) edit.remove("active");
        edit.apply();
    }

    public void forgetAll() {
        prefs.edit().remove("pcs").remove("active").apply();
    }

    static JSONObject json(Pc pc) throws JSONException {
        return new JSONObject().put("deviceId", pc.deviceId).put("name", pc.name).put("origin", pc.origin).put("publicKey", pc.publicKey);
    }

    public Pc active() {
        List<Pc> list = pcs();
        if (list.isEmpty()) return null;
        String id = prefs.getString("active", null);
        for (Pc pc : list) if (pc.deviceId.equals(id)) return pc;
        return list.get(0);
    }

    public void setActive(String deviceId) {
        prefs.edit().putString("active", deviceId).apply();
    }

    public boolean closed() {
        return prefs.getBoolean("closed", false);
    }

    public void setClosed(boolean on) {
        if (closed() != on) prefs.edit().putBoolean("closed", on).commit();
    }

    public boolean entered(String deviceId) {
        return prefs.getBoolean("entered:" + deviceId, false);
    }

    public void setEntered(String deviceId, boolean on) {
        prefs.edit().putBoolean("entered:" + deviceId, on).apply();
    }

    public String path(String deviceId) {
        return prefs.getString("path:" + deviceId, null);
    }

    public void setPath(String deviceId, String path) {
        prefs.edit().putString("path:" + deviceId, path).apply();
    }

    public boolean lock() {
        return prefs.getBoolean("lock", lockDefault);
    }

    public void setLock(boolean on) {
        prefs.edit().putBoolean("lock", on).apply();
    }

    public long stoppedAt() {
        return prefs.getLong("stoppedAt", 0);
    }

    public void setStoppedAt(long at) {
        prefs.edit().putLong("stoppedAt", at).apply();
    }

    public boolean alerts() {
        return prefs.getBoolean("alerts", false);
    }

    public void setAlerts(boolean on) {
        prefs.edit().putBoolean("alerts", on).apply();
    }

    public long alertCursor(String deviceId) {
        return prefs.getLong("alertCursor:" + deviceId, -1);
    }

    public void setAlertCursor(String deviceId, long cursor) {
        prefs.edit().putLong("alertCursor:" + deviceId, cursor).apply();
    }

    public boolean files(String deviceId) {
        return prefs.getBoolean("files:" + deviceId, false);
    }

    public void setFiles(String deviceId, boolean on) {
        prefs.edit().putBoolean("files:" + deviceId, on).apply();
    }

    public List<Pc> filesPcs() {
        List<Pc> out = new ArrayList<>();
        for (Pc pc : pcs()) if (files(pc.deviceId)) out.add(pc);
        return out;
    }

    public boolean filesAsked() {
        return prefs.getBoolean("filesAsked", false);
    }

    public void setFilesAsked() {
        prefs.edit().putBoolean("filesAsked", true).apply();
    }

    public String refusedCard(String deviceId) {
        return prefs.getString("refusedCard:" + deviceId, null);
    }

    public void setRefusedCard(String deviceId, String card) {
        prefs.edit().putString("refusedCard:" + deviceId, card).apply();
    }

    public Set<String> partFolders() {
        return new HashSet<>(prefs.getStringSet("partFolders", new HashSet<>()));
    }

    public void addPartFolder(String folder) {
        synchronized (Store.class) {
            Set<String> folders = partFolders();
            if (folders.add(folder)) prefs.edit().putStringSet("partFolders", folders).commit();
        }
    }

    public void clearPartFolders() {
        synchronized (Store.class) {
            prefs.edit().remove("partFolders").apply();
        }
    }

    public float tabPlace() {
        return prefs.getFloat("tabPlace", 0.42f);
    }

    public void setTabPlace(float place) {
        prefs.edit().putFloat("tabPlace", place).apply();
    }
}
