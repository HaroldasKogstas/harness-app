package app.harness.phone;

import android.net.Uri;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.net.URL;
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
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLException;
import org.json.JSONException;
import org.json.JSONObject;

public final class Link {
    public static final String KEY_ALIAS = "harness-device";
    private static final int MAX_JSON = 1024 * 1024;
    private static final SecureRandom RANDOM = new SecureRandom();

    public static final class Failure extends Exception {
        public final int status;
        public final String address;

        Failure(String address, int status, String message, Throwable cause) {
            super(message, cause);
            this.address = address;
            this.status = status;
        }
    }

    public static final class Reply {
        public final int status;
        public final String body;

        Reply(int status, String body) {
            this.status = status;
            this.body = body;
        }

        public JSONObject json(String address) throws Failure {
            try {
                return new JSONObject(body);
            } catch (JSONException e) {
                throw new Failure(address, status, "The PC sent an answer that is not JSON: " + e.getMessage(), e);
            }
        }
    }

    private final Store store;
    private final String deviceName;

    public Link(Store store, String deviceName) {
        this.store = store;
        this.deviceName = deviceName;
    }

    public static String checkOrigin(String text) {
        return Wire.pcOrigin(text);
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
        HttpsURLConnection c = null;
        try {
            c = (HttpsURLConnection) new URL(address).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(10000);
            c.setReadTimeout(readTimeout);
            c.setRequestMethod(method);
            c.setRequestProperty("Accept", "application/json");
            c.setUseCaches(false);
            for (int i = 0; i + 1 < headers.length; i += 2) c.setRequestProperty(headers[i], headers[i + 1]);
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
            return new Reply(status, in == null ? "" : read(in));
        } catch (UnknownHostException e) {
            throw new Failure(address, 0, "The phone cannot find " + Uri.parse(origin).getHost() + ". The Tailscale app on this phone is off, or the PC is not in your tailnet.", e);
        } catch (SocketTimeoutException e) {
            throw new Failure(address, 0, "The PC did not answer in time. The PC is off or asleep, or a VPN program on the PC blocks Tailscale.", e);
        } catch (ConnectException e) {
            throw new Failure(address, 0, "The PC refused the connection. The device link on the PC is off, or the Harness does not run there.", e);
        } catch (SSLException e) {
            throw new Failure(address, 0, "The HTTPS certificate of the PC is not valid: " + e.getMessage(), e);
        } catch (IOException e) {
            throw new Failure(address, 0, e.getClass().getSimpleName() + ": " + e.getMessage(), e);
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static String read(InputStream in) throws IOException {
        try (InputStream input = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int n;
            while ((n = input.read(buffer)) > 0) {
                out.write(buffer, 0, n);
                if (out.size() > MAX_JSON) throw new IOException("The answer of the PC is larger than 1 MB.");
            }
            return out.toString("UTF-8");
        }
    }

    public Reply signed(Store.Pc pc, String method, String path, String json) throws Failure {
        return signed(pc, method, path, json, 20000);
    }

    public Reply signed(Store.Pc pc, String method, String path, String json, int readTimeout) throws Failure {
        try {
            byte[] random = new byte[16];
            RANDOM.nextBytes(random);
            String nonce = Wire.requestNonce(random);
            long time = System.currentTimeMillis();
            byte[] body = json == null ? new byte[0] : json.getBytes(StandardCharsets.UTF_8);
            String text = Wire.signedText(method, path, time, nonce, body, pc.deviceId);
            return call(pc.origin, method, path, json, new String[] {
                    "x-harness-device", store.deviceId(),
                    "x-harness-time", Long.toString(time),
                    "x-harness-nonce", nonce,
                    "x-harness-signature", sign(text),
            }, readTimeout);
        } catch (GeneralSecurityException | IOException e) {
            throw new Failure(pc.origin + path, 0, "The phone cannot sign the request: " + e.getMessage(), e);
        }
    }

    public static JSONObject hello(String origin) throws Failure {
        Reply reply = call(origin, "GET", "/device/hello", null, new String[0]);
        if (reply.status != 200) throw new Failure(origin + "/device/hello", reply.status, "The PC answered " + reply.status + " to hello. Is this the address of a Harness?", null);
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
            if (start.status != 200) throw new Failure(origin + "/device/pair/start", start.status, "The PC has no open pairing offer (" + start.status + "). Show a new code on the Devices page of the PC.", null);
            String nonce = start.json(origin + "/device/pair/start").getString("nonce");
            byte[] key = Wire.pairKey(code, nonce);
            String phone = Wire.canonical(store.deviceId(), deviceName, "phone", "phone", publicKey, null);
            String body = "{\"v\":1,\"nonce\":" + Wire.json(nonce) + ",\"device\":" + phone + ",\"proof\":" + Wire.json(Wire.proof(key, phone)) + "}";
            Reply finish = call(origin, "POST", "/device/pair/finish", body, new String[0]);
            if (finish.status == 403) throw new Failure(address, 403, "The PC refused the code. The code is wrong or expired. Show a new code on the Devices page of the PC.", null);
            if (finish.status == 429) throw new Failure(address, 429, "Too many tries. Wait a minute, then show a new code on the PC.", null);
            if (finish.status != 200) throw new Failure(address, finish.status, "The PC refused the pairing (" + finish.status + "): " + finish.body, null);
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

    public String ticket(Store.Pc pc, String window) throws Failure {
        String path = "/device/ticket";
        Reply reply = signed(pc, "POST", path, "{\"window\":" + Wire.json(window) + ",\"hostOrigin\":null}");
        if (reply.status == 401 || reply.status == 403) {
            throw new Failure(pc.origin + path, reply.status, "The PC does not accept this phone (" + reply.status + "). The phone was removed on the PC, the PC was not approved, the share \"sessions\" is off for this phone, or the clock of the phone is wrong.", null);
        }
        if (reply.status != 200) throw new Failure(pc.origin + path, reply.status, "The PC answered " + reply.status + " to the ticket request: " + reply.body, null);
        try {
            return reply.json(pc.origin + path).getString("ticket");
        } catch (JSONException e) {
            throw new Failure(pc.origin + path, reply.status, "The ticket answer of the PC has no ticket.", e);
        }
    }
}
