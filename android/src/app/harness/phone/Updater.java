package app.harness.phone;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONException;
import org.json.JSONObject;

public final class Updater {
    public static final long MAX_APK = 64L * 1024 * 1024;

    public interface Progress {
        void at(long done, long total);
    }

    public static final class Latest {
        public final long versionCode;
        public final String versionName;
        public final String sha256;
        public final long size;
        public final String signer;

        Latest(JSONObject o) throws JSONException {
            versionCode = o.getLong("versionCode");
            versionName = o.optString("versionName", "?");
            sha256 = o.getString("sha256").toLowerCase(java.util.Locale.ROOT);
            size = o.getLong("size");
            signer = o.isNull("signer") ? null : o.optString("signer", null);
        }
    }

    private Updater() {
    }

    public static Latest latest(String origin) throws Link.Failure {
        String address = origin + "/phone/latest.json";
        Link.Reply reply = Link.call(origin, "GET", "/phone/latest.json", null, new String[0]);
        if (reply.status == 404) throw new Link.Failure(address, 404, "The PC has no phone app to give. Run npm run android on the PC.", null);
        if (reply.status != 200) throw new Link.Failure(address, reply.status, "The PC answered " + reply.status + " to the update check.", null);
        try {
            return new Latest(reply.json(address));
        } catch (JSONException e) {
            throw new Link.Failure(address, reply.status, "The update file of the PC is damaged: " + e.getMessage(), e);
        }
    }

    public static PackageInfo own(Context context) throws PackageManager.NameNotFoundException {
        return context.getPackageManager().getPackageInfo(context.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
    }

    public static String ownSigner(Context context) throws PackageManager.NameNotFoundException, GeneralSecurityException {
        Signature[] signers = own(context).signingInfo.getApkContentsSigners();
        return Wire.sha256Hex(signers[0].toByteArray());
    }

    public static File download(String origin, Latest latest, File into, Progress progress) throws Link.Failure {
        String address = origin + "/phone/app.apk";
        if (latest.size <= 0 || latest.size > MAX_APK) throw new Link.Failure(address, 0, "The update file of the PC gives a wrong size: " + latest.size, null);
        HttpsURLConnection c = null;
        try {
            c = (HttpsURLConnection) new URL(address).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(10000);
            c.setReadTimeout(30000);
            c.setUseCaches(false);
            int status = c.getResponseCode();
            if (status != 200) throw new Link.Failure(address, status, "The PC answered " + status + " to the download.", null);
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            long done = 0;
            try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(into)) {
                byte[] buffer = new byte[64 * 1024];
                int n;
                while ((n = in.read(buffer)) > 0) {
                    done += n;
                    if (done > latest.size) throw new Link.Failure(address, status, "The download is larger than the PC said. Nothing was installed.", null);
                    digest.update(buffer, 0, n);
                    out.write(buffer, 0, n);
                    progress.at(done, latest.size);
                }
            }
            if (done != latest.size) throw new Link.Failure(address, status, "The download stopped at " + done + " of " + latest.size + " bytes. Nothing was installed.", null);
            StringBuilder hex = new StringBuilder();
            for (byte b : digest.digest()) hex.append(String.format(java.util.Locale.ROOT, "%02x", b & 0xff));
            if (!hex.toString().equals(latest.sha256)) {
                throw new Link.Failure(address, status, "The SHA-256 of the download does not match the update file of the PC. The PC made a new build during the download, or the file is damaged. Nothing was installed.", null);
            }
            return into;
        } catch (IOException | GeneralSecurityException e) {
            throw new Link.Failure(address, 0, "The download failed: " + e.getClass().getSimpleName() + ": " + e.getMessage(), e);
        } finally {
            if (c != null) c.disconnect();
        }
    }

    public static void install(Context context, File apk) throws IOException {
        PackageInstaller installer = context.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(context.getPackageName());
        params.setSize(apk.length());
        int id = installer.createSession(params);
        try (PackageInstaller.Session session = installer.openSession(id)) {
            try (InputStream in = new FileInputStream(apk); OutputStream out = session.openWrite("app.apk", 0, apk.length())) {
                byte[] buffer = new byte[64 * 1024];
                int n;
                while ((n = in.read(buffer)) > 0) out.write(buffer, 0, n);
                session.fsync(out);
            }
            Intent done = new Intent(context, InstallReceiver.class);
            PendingIntent pending = PendingIntent.getBroadcast(context, id, done, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE);
            session.commit(pending.getIntentSender());
        }
    }
}
