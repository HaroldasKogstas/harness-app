package app.harness.phone;

import android.content.Context;
import android.media.MediaScannerConnection;
import android.os.Environment;
import android.os.PowerManager;
import android.os.SystemClock;
import android.os.storage.StorageManager;
import android.os.storage.StorageVolume;
import android.system.ErrnoException;
import android.system.OsConstants;
import android.util.Log;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.nio.file.AccessDeniedException;
import java.nio.file.DirectoryStream;
import java.nio.file.FileAlreadyExistsException;
import java.nio.file.Files;
import java.nio.file.InvalidPathException;
import java.nio.file.LinkOption;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class FileJobs {
    private static final String NEXT = "/device/files/next";
    private static final String RESULT = "/device/files/result/";
    private static final String UPLOAD = "/device/files/upload/";
    private static final String DOWNLOAD = "/device/files/download/";
    private static final int MAX_JOBS = 8;
    private static final int MAX_ACTIVE = 16;
    private static final int MAX_LIST = 20000;
    private static final int MAX_FAILED = 100;
    private static final int MAX_TRIES = 10000;
    private static final int BUFFER = 256 * 1024;
    private static final long STALL = 60 * 1000;
    private static final long AWAKE = 2 * 60 * 1000;
    private static final long SPARE = 16L * 1024 * 1024;
    private static final String PART = ".harness-";
    private static final String PART_END = ".part";

    private static final class Fault extends Exception {
        final String code;

        Fault(String code, String message) {
            super(message);
            this.code = code;
        }
    }

    private static final class DiskFault extends IOException {
        final IOException disk;

        DiskFault(IOException disk) {
            super(disk);
            this.disk = disk;
        }
    }

    private final Context context;
    private final Store store;
    private final Link link;
    private final ExecutorService pool = Executors.newCachedThreadPool();
    private final PowerManager.WakeLock wake;
    private final AtomicInteger active = new AtomicInteger();
    private final Map<HttpURLConnection, Long> streams = new ConcurrentHashMap<>();

    FileJobs(Context context, Store store, Link link) {
        this.context = context;
        this.store = store;
        this.link = link;
        wake = context.getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "harness:files");
        wake.setReferenceCounted(false);
    }

    static int state(Store store, String pc) {
        if (!store.files(pc)) return Wire.FILES_OFF;
        return Environment.isExternalStorageManager() ? Wire.FILES_ON : Wire.FILES_NOT_ALLOWED;
    }

    static void tell(Store store) {
        for (Store.Pc pc : store.pcs()) {
            new Thread(() -> {
                try {
                    new Link(store, "").signed(pc, "GET", Wire.tellPath(state(store, pc.deviceId)), null);
                } catch (Link.Failure e) {
                    note("cannot tell " + pc.name + " the state of the files: " + e.getMessage());
                }
            }, "state of the files for " + pc.name).start();
        }
    }

    static void note(String text) {
        if (BuildFlags.DEBUG) Log.i("HarnessPhone", text);
    }

    void fetch(Store.Pc pc) throws Link.Failure {
        start(pc, link.jobs(pc, NEXT, "{}"), 0);
    }

    void stopStalled() {
        long now = SystemClock.elapsedRealtime();
        for (Map.Entry<HttpURLConnection, Long> stream : streams.entrySet()) if (now - stream.getValue() > STALL) stream.getKey().disconnect();
    }

    void clean() {
        pool.execute(() -> {
            for (String folder : store.partFolders()) {
                File[] found = new File(folder).listFiles((in, name) -> isPart(name));
                for (File part : found == null ? new File[0] : found) if (!part.delete()) note("cannot delete " + part);
            }
            store.clearPartFolders();
        });
    }

    void close() {
        pool.shutdown();
        for (HttpURLConnection stream : streams.keySet()) stream.disconnect();
    }

    private static boolean isPart(String name) {
        return name.startsWith(PART) && name.endsWith(PART_END);
    }

    private void start(Store.Pc pc, JSONArray jobs, int from) {
        for (int i = from; i < jobs.length() && i < MAX_JOBS; i++) {
            JSONObject job = jobs.optJSONObject(i);
            if (job == null || active.get() >= MAX_ACTIVE) continue;
            try {
                pool.execute(() -> work(pc, job));
            } catch (RejectedExecutionException e) {
                note("the service stopped before the job " + job.optString("op"));
            }
        }
    }

    private void work(Store.Pc pc, JSONObject first) {
        active.incrementAndGet();
        try {
            JSONObject job = first;
            while (job != null) {
                wake.acquire(AWAKE);
                JSONArray next;
                try {
                    next = perform(pc, job);
                } catch (Link.Failure e) {
                    note("file job " + job.optString("op") + " ended: " + e.getMessage());
                    next = link.jobs(pc, NEXT, "{}");
                }
                start(pc, next, 1);
                job = next.optJSONObject(0);
            }
        } catch (Link.Failure e) {
            note("no more file jobs of " + pc.name + ": " + e.getMessage());
        } finally {
            if (active.decrementAndGet() == 0 && wake.isHeld()) wake.release();
        }
    }

    private JSONArray perform(Store.Pc pc, JSONObject job) throws Link.Failure {
        String id = job.optString("id");
        if (!id.matches("[0-9a-f]{32}")) throw new Link.Failure(pc.origin + NEXT, 0, "The PC gave a job with no valid ID.", null);
        JSONObject result;
        try {
            int state = state(store, pc.deviceId);
            if (state == Wire.FILES_OFF) throw new Fault("off", "Files are off for this PC.");
            if (state == Wire.FILES_NOT_ALLOWED) throw new Fault("permission", "Android does not allow it.");
            Paths paths = paths();
            switch (job.getString("op")) {
                case "roots": result = roots(); break;
                case "list": result = list(paths, job); break;
                case "mkdir": result = mkdir(paths, job); break;
                case "rename": result = rename(paths, job); break;
                case "delete": result = delete(paths, job); break;
                case "read": return read(pc, id, paths, job);
                case "write": result = write(pc, id, paths, job); break;
                default: throw new Fault("refused", "This app does not know the job. Update the Harness app on the phone.");
            }
        } catch (Fault e) {
            result = fault(e.code, e.getMessage());
        } catch (Paths.Refused e) {
            result = fault("refused", e.getMessage());
        } catch (JSONException e) {
            result = fault("refused", "The job of the PC has a wrong form.");
        } catch (IOException | RuntimeException e) {
            result = fault(noSpace(e) ? "space" : "failed", plain(e));
        }
        try {
            return link.jobs(pc, RESULT + id, result.toString());
        } catch (Link.Failure e) {
            if (e.status != 0) throw e;
            note("the answer to " + job.optString("op") + " goes again: " + e.getMessage());
            return link.jobs(pc, RESULT + id, result.toString());
        }
    }

    private static JSONObject fault(String code, String error) {
        try {
            return new JSONObject().put("ok", false).put("code", code).put("error", error.length() > 300 ? error.substring(0, 300) : error);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    private static boolean noSpace(Throwable error) {
        for (Throwable e = error; e != null; e = e.getCause()) if (e instanceof ErrnoException && ((ErrnoException) e).errno == OsConstants.ENOSPC) return true;
        return false;
    }

    private static String plain(Exception e) {
        if (noSpace(e)) return "The phone has not enough free space.";
        if (e instanceof AccessDeniedException) return "Android does not allow this.";
        if (e instanceof NoSuchFileException) return "It is not on the phone now.";
        String text = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
        return text.contains("EACCES") || text.contains("EPERM") || text.contains("Operation not permitted") ? "Android does not allow this." : "Android said: " + text;
    }

    private Map<String, StorageVolume> volumes() {
        Map<String, StorageVolume> out = new LinkedHashMap<>();
        for (StorageVolume volume : context.getSystemService(StorageManager.class).getStorageVolumes()) {
            File folder = volume.getDirectory();
            boolean mounted = Environment.MEDIA_MOUNTED.equals(volume.getState()) || Environment.MEDIA_MOUNTED_READ_ONLY.equals(volume.getState());
            if (folder != null && mounted) out.put(folder.getPath(), volume);
        }
        return out;
    }

    private Paths paths() {
        return new Paths(new ArrayList<>(volumes().keySet()), context.getPackageName(), Paths.disk());
    }

    private JSONObject roots() throws JSONException {
        JSONArray storages = new JSONArray();
        for (Map.Entry<String, StorageVolume> entry : volumes().entrySet()) {
            File folder = new File(entry.getKey());
            storages.put(new JSONObject().put("path", entry.getKey()).put("name", entry.getValue().getDescription(context)).put("total", folder.getTotalSpace()).put("free", folder.getUsableSpace()));
        }
        return new JSONObject().put("ok", true).put("storages", storages);
    }

    private static File folder(Paths paths, String path) throws Paths.Refused, IOException, Fault {
        File folder = new File(paths.inside(path));
        if (!folder.isDirectory()) throw new Fault("missing", "This folder is not on the phone now.");
        return folder;
    }

    private static boolean exists(File file) {
        return Files.exists(file.toPath(), LinkOption.NOFOLLOW_LINKS);
    }

    private JSONObject list(Paths paths, JSONObject job) throws JSONException, Paths.Refused, IOException, Fault {
        File folder = folder(paths, job.getString("path"));
        File[] found = folder.listFiles();
        if (found == null) throw new Fault("failed", "Android does not let an app open this folder.");
        JSONArray entries = new JSONArray();
        boolean more = false;
        for (File file : found) {
            if (isPart(file.getName())) continue;
            if (entries.length() >= MAX_LIST) {
                more = true;
                break;
            }
            JSONObject entry = new JSONObject().put("n", file.getName());
            try {
                BasicFileAttributes facts = Files.readAttributes(file.toPath(), BasicFileAttributes.class, LinkOption.NOFOLLOW_LINKS);
                entry.put("d", facts.isDirectory()).put("s", facts.isRegularFile() ? facts.size() : 0).put("m", facts.lastModifiedTime().toMillis());
            } catch (IOException | InvalidPathException e) {
                entry.put("d", false).put("s", 0).put("m", JSONObject.NULL);
            }
            entries.put(entry);
        }
        return new JSONObject().put("ok", true).put("entries", entries).put("more", more).put("free", folder.getUsableSpace());
    }

    private JSONObject named(File file) throws JSONException {
        MediaScannerConnection.scanFile(context, new String[] {file.getPath()}, null, null);
        return new JSONObject().put("ok", true).put("name", file.getName());
    }

    private JSONObject mkdir(Paths paths, JSONObject job) throws JSONException, Paths.Refused, IOException, Fault {
        File folder = folder(paths, job.getString("folder"));
        String name = job.getString("name");
        for (int count = 1; count <= MAX_TRIES; count++) {
            File made = new File(paths.child(folder.getPath(), Paths.numbered(name, count, true)));
            try {
                Files.createDirectory(made.toPath());
                return named(made);
            } catch (FileAlreadyExistsException e) {
                if (!job.optBoolean("free")) throw taken(name);
            }
        }
        throw taken(name);
    }

    private static Fault taken(String name) {
        return new Fault("exists", "\"" + name + "\" exists already on the phone.");
    }

    private JSONObject rename(Paths paths, JSONObject job) throws JSONException, Paths.Refused, IOException, Fault {
        File from = new File(paths.changeable(job.getString("path")));
        if (!exists(from)) throw new Fault("missing", "It is not on the phone now.");
        String name = job.getString("name");
        File to = new File(paths.changeable(paths.child(from.getParent(), name)));
        if (name.equalsIgnoreCase(from.getName())) {
            File between = new File(from.getParent(), PART + UUID.randomUUID() + PART_END);
            if (!name.equals(from.getName()) && !(from.renameTo(between) && (between.renameTo(to) || !between.renameTo(from)))) throw new Fault("failed", "Android did not rename it.");
        } else {
            if (exists(to)) throw taken(name);
            try {
                Files.move(from.toPath(), to.toPath());
            } catch (FileAlreadyExistsException e) {
                throw taken(name);
            }
        }
        MediaScannerConnection.scanFile(context, new String[] {from.getPath()}, null, null);
        return named(to);
    }

    private JSONObject delete(Paths paths, JSONObject job) throws JSONException {
        JSONArray wanted = job.getJSONArray("paths");
        JSONArray failed = new JSONArray();
        List<String> gone = new ArrayList<>();
        for (int i = 0; i < wanted.length(); i++) {
            String path = wanted.getString(i);
            wake.acquire(AWAKE);
            try {
                File file = new File(paths.changeable(path));
                remove(file.toPath());
                gone.add(file.getPath());
            } catch (Paths.Refused e) {
                if (failed.length() < MAX_FAILED) failed.put(new JSONObject().put("path", path).put("error", e.getMessage()));
            } catch (IOException | RuntimeException e) {
                if (failed.length() < MAX_FAILED) failed.put(new JSONObject().put("path", path).put("error", plain(e)));
            }
        }
        if (!gone.isEmpty()) MediaScannerConnection.scanFile(context, gone.toArray(new String[0]), null, null);
        return new JSONObject().put("ok", true).put("deleted", gone.size()).put("failed", failed);
    }

    private static void remove(Path path) throws IOException {
        if (Files.isDirectory(path, LinkOption.NOFOLLOW_LINKS)) {
            List<Path> inside = new ArrayList<>();
            try (DirectoryStream<Path> stream = Files.newDirectoryStream(path)) {
                for (Path item : stream) inside.add(item);
            }
            for (Path item : inside) remove(item);
        }
        Files.delete(path);
    }

    private static Link.Failure network(Link.Failure e) throws IOException {
        if (e.getCause() instanceof DiskFault) throw ((DiskFault) e.getCause()).disk;
        return e;
    }

    private JSONArray read(Store.Pc pc, String id, Paths paths, JSONObject job) throws JSONException, Paths.Refused, IOException, Fault, Link.Failure {
        File file = new File(paths.inside(job.getString("path")));
        if (!file.isFile()) throw new Fault("missing", "This file is not on the phone now.");
        try (FileInputStream in = new FileInputStream(file)) {
            long size = in.getChannel().size();
            return link.upload(pc, UPLOAD + id, size, (out, stream) -> pump(in, out, size, stream, true));
        } catch (Link.Failure e) {
            throw network(e);
        }
    }

    private JSONObject write(Store.Pc pc, String id, Paths paths, JSONObject job) throws JSONException, Paths.Refused, IOException, Fault, Link.Failure {
        File folder = folder(paths, job.getString("folder"));
        String name = job.getString("name");
        long size = job.getLong("size");
        paths.child(folder.getPath(), name);
        if (size < 0 || folder.getUsableSpace() < size + SPARE) throw new Fault("space", "The phone has not enough free space.");
        File part = new File(folder, PART + id + PART_END);
        store.addPartFolder(folder.getPath());
        try {
            try (FileOutputStream out = new FileOutputStream(part)) {
                link.download(pc, DOWNLOAD + id, size, (in, stream) -> pump(in, out, size, stream, false));
                out.getFD().sync();
            } catch (Link.Failure e) {
                throw network(e);
            }
            if (!job.isNull("modified") && !part.setLastModified(job.getLong("modified"))) note("cannot set the time of " + name);
            return named(place(paths, folder, name, part));
        } finally {
            if (part.exists() && !part.delete()) note("cannot delete " + part);
        }
    }

    private static File place(Paths paths, File folder, String name, File part) throws Paths.Refused, IOException, Fault {
        for (int count = 1; count <= MAX_TRIES; count++) {
            File target = new File(paths.child(folder.getPath(), Paths.numbered(name, count, false)));
            try {
                Files.createFile(target.toPath());
            } catch (FileAlreadyExistsException e) {
                continue;
            }
            try {
                Files.move(part.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
                return target;
            } catch (IOException e) {
                if (!target.delete()) note("cannot delete " + target);
                throw e;
            }
        }
        throw taken(name);
    }

    private void pump(InputStream in, OutputStream out, long size, HttpURLConnection stream, boolean fromDisk) throws IOException {
        byte[] buffer = new byte[BUFFER];
        long left = size;
        long awake = SystemClock.elapsedRealtime();
        streams.put(stream, awake);
        try {
            while (left > 0) {
                int count;
                try {
                    count = in.read(buffer, 0, (int) Math.min(buffer.length, left));
                } catch (IOException e) {
                    throw fromDisk ? new DiskFault(e) : e;
                }
                if (count < 0) throw new IOException("The file ended too early.");
                try {
                    out.write(buffer, 0, count);
                } catch (IOException e) {
                    throw fromDisk ? e : new DiskFault(e);
                }
                left -= count;
                long now = SystemClock.elapsedRealtime();
                streams.put(stream, now);
                if (now - awake > AWAKE / 4) {
                    awake = now;
                    wake.acquire(AWAKE);
                }
            }
        } finally {
            streams.remove(stream);
        }
    }
}
