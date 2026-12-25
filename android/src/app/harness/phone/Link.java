package app.harness.phone;

import android.net.Uri;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.ConnectException;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.URLConnection;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.spec.ECGenParameterSpec;
import java.util.Base64;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLException;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public final class Link {
    public static final String KEY_ALIAS = "harness-device";
    private static final int MAX_JSON = 1024 * 1024;
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Map<String, Long> CLOCKS = new ConcurrentHashMap<>();

    public enum Kind { NAME, SILENT, ABSENT, UNKNOWN_PHONE, DOOR, OTHER }

    public static final class Failure extends Exception {
        public final int status;
        public final String address;
        public final Kind kind;

        Failure(String address, int status, String message, Throwable cause) {
            this(Kind.OTHER, address, status, message, cause);
        }

        Failure(Kind kind, String address, int status, String message, Throwable cause) {
            super(message, cause);
            this.kind = kind;
            this.address = address;
            this.status = status;
        }
    }

    public static final class Reply {
        public final int status;
        public final String body;
        final String time;
        final String answer;

        Reply(int status, String body, String time, String answer) {
            this.status = status;
            this.body = body;
            this.time = time;
            this.answer = answer;
        }

        public JSONObject json(String address) throws Failure {
            try {
                return new JSONObject(body);
            } catch (JSONException e) {
                throw new Failure(address, status, "The PC sent an answer that is not JSON: " + e.getMessage(), e);
            }
        }
    }

    public interface Source {
        void write(OutputStream out, HttpURLConnection stream) throws IOException;
    }

    public interface Sink {
        void take(InputStream in, HttpURLConnection stream) throws IOException;
    }

    private static final class Signed {
        final String nonce;
        final String[] headers;

        Signed(String nonce, String[] headers) {
            this.nonce = nonce;
            this.headers = headers;
        }
    }

    private static final int STREAM_READ = 90000;

    private final Store store;
    private final String deviceName;

    public Link(Store store, String deviceName) {
        this.store = store;
        this.deviceName = deviceName;
    }

    public static String checkOrigin(String text) {
        return Wire.origin(text, BuildFlags.DEBUG);
    }

    public boolean hasKey() throws GeneralSecurityException, IOException {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        return ks.containsAlias(KEY_ALIAS);
    }

    public String publicKey() throws GeneralSecurityException, IOException {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (!ks.containsAlias(KEY_ALIAS)) {
            KeyPairGenerator generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore");
            generator.initialize(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_SIGN)
                    .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
                    .setDigests(KeyProperties.DIGEST_SHA256)
                    .build());
            generator.generateKeyPair();
        }
        return Base64.getEncoder().encodeToString(ks.getCertificate(KEY_ALIAS).getPublicKey().getEncoded());
    }

    private String sign(String text) throws GeneralSecurityException, IOException {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        PrivateKey key = (PrivateKey) ks.getKey(KEY_ALIAS, null);
        if (key == null) throw new GeneralSecurityException("The key of this phone is gone. Pair the phone again.");
        Signature signer = Signature.getInstance("SHA256withECDSA");
        signer.initSign(key);
        signer.update(text.getBytes(StandardCharsets.UTF_8));
        return Base64.getEncoder().encodeToString(signer.sign());
    }

    public static Reply call(String origin, String method, String path, String json, String[] headers) throws Failure {
        return call(origin, method, path, json, headers, 20000);
    }

    private static Reply call(String origin, String method, String path, String json, String[] headers, int readTimeout) throws Failure {
        String address = origin + path;
        HttpURLConnection c = null;
        try {
            c = open(address, method, headers, readTimeout);
            if (json != null) {
                byte[] body = json.getBytes(StandardCharsets.UTF_8);
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json");
                c.setFixedLengthStreamingMode(body.length);
                try (OutputStream out = c.getOutputStream()) {
                    out.write(body);
                }
            }
            int status = c.getResponseCode();
            InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
            return new Reply(status, in == null ? "" : new String(read(in), StandardCharsets.UTF_8), c.getHeaderField("x-harness-time"), c.getHeaderField("x-harness-answer"));
        } catch (IOException e) {
            throw failure(origin, address, e);
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static HttpURLConnection open(String address, String method, String[] headers, int readTimeout) throws IOException {
        URLConnection made = new URL(address).openConnection();
        if (!(made instanceof HttpsURLConnection) && !(BuildFlags.DEBUG && made instanceof HttpURLConnection)) throw new IOException("The app talks only over HTTPS.");
        HttpURLConnection c = (HttpURLConnection) made;
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(Math.min(10000, readTimeout));
        c.setReadTimeout(readTimeout);
        c.setRequestMethod(method);
        c.setRequestProperty("Accept", "application/json");
        c.setUseCaches(false);
        for (int i = 0; i + 1 < headers.length; i += 2) c.setRequestProperty(headers[i], headers[i + 1]);
        return c;
    }

    private static Failure failure(String origin, String address, IOException e) {
        if (e instanceof UnknownHostException) return noName(address, e);
        if (e instanceof ConnectException) return absent(address, 0, e);
        if (e instanceof SSLException) return new Failure(address, 0, "The HTTPS certificate of the PC is not valid. Check that HTTPS certificates are on in the Tailscale admin console.", e);
        return silent(address, e);
    }

    public static Failure noName(String address, Throwable cause) {
        return new Failure(Kind.NAME, address, 0, "Tailscale is probably off on this phone. Open Tailscale and turn it on.", cause);
    }

    public static Failure silent(String address, Throwable cause) {
        return new Failure(Kind.SILENT, address, 0, "The PC is off or asleep, or Tailscale is off on the PC or on this phone.", cause);
    }

    public static Failure absent(String address, int status, Throwable cause) {
        return new Failure(Kind.ABSENT, address, status, "The PC is on, but the Harness is not open there, or its device link is off.", cause);
    }

    public static Failure answered(String address, int status) {
        return status == 404 || status >= 500 ? absent(address, status, null) : new Failure(address, status, "The PC gave an answer that the app does not know (" + status + ").", null);
    }

    private static byte[] read(InputStream in) throws IOException {
        try (InputStream input = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int n;
            while ((n = input.read(buffer)) > 0) {
                out.write(buffer, 0, n);
                if (out.size() > MAX_JSON) throw new IOException("The answer of the PC is larger than 1 MB.");
            }
            return out.toByteArray();
        }
    }

    public Reply signed(Store.Pc pc, String method, String path, String json) throws Failure {
        return signed(pc, method, path, json, 20000);
    }

    public Reply signed(Store.Pc pc, String method, String path, String json, int readTimeout) throws Failure {
        byte[] body = json == null ? new byte[0] : json.getBytes(StandardCharsets.UTF_8);
        Signed signed = sign(pc, method, path, body);
        Reply reply = call(pc.origin, method, path, json, signed.headers, readTimeout);
        if (reply.status != 401 || !learnClock(pc, signed.nonce, reply)) return reply;
        return call(pc.origin, method, path, json, sign(pc, method, path, body).headers, readTimeout);
    }

    private boolean learnClock(Store.Pc pc, String nonce, Reply reply) {
        long time = Wire.pcTime(pc.publicKey, store.deviceId(), nonce, reply.time, reply.answer);
        if (time >= 0) CLOCKS.put(pc.deviceId, time - System.currentTimeMillis());
        return time >= 0;
    }

    public static long ahead(String deviceId) {
        Long ahead = CLOCKS.get(deviceId);
        return ahead == null ? 0 : ahead;
    }

    private Signed sign(Store.Pc pc, String method, String path, byte[] body) throws Failure {
        try {
            byte[] random = new byte[16];
            RANDOM.nextBytes(random);
            String nonce = Wire.requestNonce(random);
            long time = System.currentTimeMillis() + ahead(pc.deviceId);
            String text = body == null ? Wire.signedStream(method, path, time, nonce, pc.deviceId) : Wire.signedText(method, path, time, nonce, body, pc.deviceId);
            return new Signed(nonce, new String[] {
                    "x-harness-device", store.deviceId(),
                    "x-harness-time", Long.toString(time),
                    "x-harness-nonce", nonce,
                    "x-harness-signature", sign(text),
            });
        } catch (GeneralSecurityException | IOException e) {
            throw new Failure(pc.origin + path, 0, "The phone cannot sign the request: " + e.getMessage(), e);
        }
    }

    public JSONArray jobs(Store.Pc pc, String path, String json) throws Failure {
        byte[] body = json.getBytes(StandardCharsets.UTF_8);
        return signedAnswer(pc, "POST", path, sign(pc, "POST", path, body), "application/json", body.length, (out, stream) -> out.write(body), "jobs");
    }

    public JSONArray upload(Store.Pc pc, String path, long size, Source source) throws Failure {
        return signedAnswer(pc, "POST", path, sign(pc, "POST", path, null), "application/octet-stream", size, source, "jobs");
    }

    public JSONArray otherPcs(Store.Pc pc) throws Failure {
        String path = "/device/pcs";
        return signedAnswer(pc, "GET", path, sign(pc, "GET", path, new byte[0]), null, 0, null, "pcs");
    }

    private JSONArray signedAnswer(Store.Pc pc, String method, String path, Signed signed, String type, long size, Source source, String key) throws Failure {
        String address = pc.origin + path;
        HttpURLConnection c = null;
        boolean done = false;
        try {
            c = open(address, method, signed.headers, STREAM_READ);
            if (source != null) {
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", type);
                c.setFixedLengthStreamingMode(size);
                try (OutputStream out = c.getOutputStream()) {
                    source.write(out, c);
                }
            }
            int status = c.getResponseCode();
            if (status != 200) throw new Failure(address, status, pc.name + " answered " + status + ".", null);
            byte[] answer = read(c.getInputStream());
            if (!Wire.signedBy(pc.publicKey, Wire.answerText(store.deviceId(), signed.nonce, answer), c.getHeaderField("x-harness-answer"))) {
                throw new Failure(address, status, "The answer of " + pc.name + " has no valid signature of that PC, so the app did nothing.", null);
            }
            JSONArray list = new JSONObject(new String(answer, StandardCharsets.UTF_8)).getJSONArray(key);
            done = true;
            return list;
        } catch (IOException e) {
            throw failure(pc.origin, address, e);
        } catch (GeneralSecurityException | JSONException e) {
            throw new Failure(address, 0, "The app cannot read the answer of " + pc.name + ": " + e.getMessage(), e);
        } finally {
            if (c != null && !done) c.disconnect();
        }
    }

    public void download(Store.Pc pc, String path, long size, Sink sink) throws Failure {
        String address = pc.origin + path;
        HttpURLConnection c = null;
        boolean done = false;
        try {
            c = open(address, "GET", sign(pc, "GET", path, new byte[0]).headers, STREAM_READ);
            c.setRequestProperty("Accept-Encoding", "identity");
            int status = c.getResponseCode();
            if (status != 200) throw new Failure(address, status, pc.name + " answered " + status + " to a file job.", null);
            if (c.getContentLengthLong() != size) throw new Failure(address, status, pc.name + " gave a file with another size.", null);
            try (InputStream in = c.getInputStream()) {
                sink.take(in, c);
            }
            done = true;
        } catch (IOException e) {
            throw failure(pc.origin, address, e);
        } finally {
            if (c != null && !done) c.disconnect();
        }
    }

    public static JSONObject hello(String origin) throws Failure {
        return hello(origin, 20000);
    }

    public static JSONObject hello(Store.Pc pc, int wait) throws Failure {
        JSONObject hello = hello(pc.origin, wait);
        if (!pc.deviceId.equals(hello.optString("deviceId"))) throw new Failure(Kind.UNKNOWN_PHONE, pc.origin + "/device/hello", 200, "The Harness at this address has another Device ID than the PC that this phone paired with. Pair the phone again.", null);
        return hello;
    }

    private static JSONObject hello(String origin, int wait) throws Failure {
        Reply reply = call(origin, "GET", "/device/hello", null, new String[0], wait);
        if (reply.status != 200) throw answered(origin + "/device/hello", reply.status);
        JSONObject hello = reply.json(origin + "/device/hello");
        if (!"harness".equals(hello.optString("app")) || hello.optInt("v") != Wire.VERSION) {
            throw new Failure(origin + "/device/hello", reply.status, "This address is not a Harness that speaks pairing version " + Wire.VERSION + ".", null);
        }
        return hello;
    }

    private static String field(JSONObject o, String key) {
        if (!o.has(key)) return Wire.MISSING;
        return o.isNull(key) ? null : o.optString(key);
    }

    public Store.Pc pair(String origin, String code, JSONObject hello) throws Failure {
        String address = origin + "/device/pair/finish";
        try {
            String publicKey = publicKey();
            Reply start = call(origin, "POST", "/device/pair/start", "{\"v\":1}", new String[0]);
            if (start.status == 429) throw new Failure(origin + "/device/pair/start", 429, "Too many tries. Wait a minute, then show a new code on the PC.", null);
            if (start.status != 200) throw new Failure(origin + "/device/pair/start", start.status, "The PC shows no code now, or this code was used already. Open the Devices page of the PC and click \"Code for a phone\".", null);
            String nonce = start.json(origin + "/device/pair/start").getString("nonce");
            byte[] key = Wire.pairKey(code, nonce);
            String phone = Wire.canonical(store.deviceId(), deviceName, "phone", "phone", publicKey, null);
            String body = "{\"v\":1,\"nonce\":" + Wire.json(nonce) + ",\"device\":" + phone + ",\"proof\":" + Wire.json(Wire.proof(key, phone)) + "}";
            Reply finish = call(origin, "POST", "/device/pair/finish", body, new String[0]);
            if (finish.status == 403) throw new Failure(address, 403, "The code is wrong or too old. Open the Devices page of the PC and click \"Code for a phone\".", null);
            if (finish.status == 429) throw new Failure(address, 429, "Too many tries. Wait a minute, then show a new code on the PC.", null);
            if (finish.status != 200) throw new Failure(address, finish.status, "The PC refused the pairing. " + reason(finish), null);
            JSONObject answer = finish.json(address);
            JSONObject pc = answer.getJSONObject("device");
            String pcCanonical = Wire.canonical(field(pc, "deviceId"), field(pc, "name"), field(pc, "kind"), field(pc, "icon"), field(pc, "publicKey"), field(pc, "origin"));
            String expected = Wire.hostProof(key, pcCanonical, publicKey);
            if (!Wire.sameProof(expected, answer.optString("proof", null))) {
                throw new Failure(address, finish.status, "The answer of the PC has a wrong proof, so the app did not trust it. Nothing was paired on this phone.", null);
            }
            String deviceId = pc.getString("deviceId");
            if (!deviceId.equals(hello.optString("deviceId"))) {
                throw new Failure(address, finish.status, "The PC answered with another Device ID than in its hello. Nothing was paired on this phone.", null);
            }
            Store.Pc saved = new Store.Pc(deviceId, pc.optString("name", hello.optString("name", "PC")), origin, pc.getString("publicKey"));
            store.savePc(saved);
            return saved;
        } catch (JSONException | GeneralSecurityException | IOException e) {
            throw new Failure(address, 0, "Pairing failed: " + e.getMessage(), e);
        }
    }

    private static String reason(Reply reply) {
        try {
            return new JSONObject(reply.body).optString("error");
        } catch (JSONException e) {
            return "";
        }
    }

    private static Failure refused(String address, Reply reply) {
        String why = reason(reply);
        if (why.equals("The device is not trusted.")) return new Failure(Kind.UNKNOWN_PHONE, address, reply.status, "This phone is not on the Devices page of the PC any more, or the PC did not approve it yet.", null);
        if (why.contains("share")) return new Failure(Kind.DOOR, address, reply.status, "The share Sessions is off for this phone. Turn it on: Devices page of the PC, card of this phone.", null);
        if (why.contains("time")) return new Failure(Kind.DOOR, address, reply.status, "The clocks of this phone and of the PC are more than two minutes apart. Set both to the automatic time.", null);
        return new Failure(Kind.UNKNOWN_PHONE, address, reply.status, why.isEmpty() ? "The PC refused this phone (" + reply.status + ")." : why, null);
    }

    public String ticket(Store.Pc pc, String window) throws Failure {
        String path = "/device/ticket";
        Reply reply = signed(pc, "POST", path, "{\"window\":" + Wire.json(window) + ",\"hostOrigin\":null}", 8000);
        if (reply.status == 401 || reply.status == 403) throw refused(pc.origin + path, reply);
        if (reply.status != 200) throw answered(pc.origin + path, reply.status);
        try {
            return reply.json(pc.origin + path).getString("ticket");
        } catch (JSONException e) {
            throw new Failure(pc.origin + path, reply.status, "The ticket answer of the PC has no ticket.", e);
        }
    }
}
