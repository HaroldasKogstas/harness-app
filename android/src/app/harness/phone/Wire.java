package app.harness.phone;

import java.net.URI;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.Base64;
import java.util.Collection;
import java.util.Locale;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

public final class Wire {
    public static final String PAIR_INFO = "harness-pair-v1";
    public static final String SIGN_PREFIX = "harness-device-v1";
    public static final String ANSWER_PREFIX = "harness-answer-v1";
    public static final String STREAM = "stream";
    public static final int VERSION = 1;
    public static final int FILES_OFF = 0;
    public static final int FILES_ON = 1;
    public static final int FILES_NOT_ALLOWED = 2;

    private Wire() {
    }

    public static String json(String value) {
        if (value == null) return "null";
        StringBuilder out = new StringBuilder(value.length() + 2);
        out.append('"');
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            switch (c) {
                case '"': out.append("\\\""); break;
                case '\\': out.append("\\\\"); break;
                case '\b': out.append("\\b"); break;
                case '\f': out.append("\\f"); break;
                case '\n': out.append("\\n"); break;
                case '\r': out.append("\\r"); break;
                case '\t': out.append("\\t"); break;
                default:
                    if (c < 0x20) {
                        out.append(String.format(Locale.ROOT, "\\u%04x", (int) c));
                    } else if (Character.isHighSurrogate(c)) {
                        if (i + 1 < value.length() && Character.isLowSurrogate(value.charAt(i + 1))) {
                            out.append(c).append(value.charAt(++i));
                        } else {
                            out.append(String.format(Locale.ROOT, "\\u%04x", (int) c));
                        }
                    } else if (Character.isLowSurrogate(c)) {
                        out.append(String.format(Locale.ROOT, "\\u%04x", (int) c));
                    } else {
                        out.append(c);
                    }
            }
        }
        return out.append('"').toString();
    }

    public static final String MISSING = new String("missing");

    private static final String[] DEVICE_KEYS = {"deviceId", "name", "kind", "icon", "publicKey", "origin"};

    public static String canonical(String deviceId, String name, String kind, String icon, String publicKey, String origin) {
        String[] values = {deviceId, name, kind, icon, publicKey, origin};
        StringBuilder out = new StringBuilder("{");
        for (int i = 0; i < DEVICE_KEYS.length; i++) {
            if (values[i] == MISSING) continue;
            if (out.length() > 1) out.append(',');
            out.append('"').append(DEVICE_KEYS[i]).append("\":").append(json(values[i]));
        }
        return out.append('}').toString();
    }

    public static String normalizeCode(String code) {
        StringBuilder out = new StringBuilder();
        for (char c : code.toUpperCase(Locale.ROOT).toCharArray()) {
            if (c == '-' || space(c)) continue;
            out.append(c == 'I' || c == 'L' ? '1' : c == 'O' ? '0' : c);
        }
        return out.toString();
    }

    public static String deviceName(String raw) {
        StringBuilder kept = new StringBuilder();
        for (char c : (raw == null ? "" : raw).toCharArray()) {
            if (c > 0x1f && (c < 0x7f || c > 0x9f) && c != 0x2028 && c != 0x2029) kept.append(c);
        }
        String name = trim(kept.toString());
        if (name.length() > 64) name = trim(name.substring(0, Character.isHighSurrogate(name.charAt(63)) ? 63 : 64));
        return name.isEmpty() ? "Phone" : name;
    }

    private static String trim(String s) {
        int start = 0;
        int end = s.length();
        while (start < end && space(s.charAt(start))) start++;
        while (end > start && space(s.charAt(end - 1))) end--;
        return s.substring(start, end);
    }

    private static boolean space(char c) {
        return (c >= 0x09 && c <= 0x0d) || c == ' ' || c == 0xa0 || c == 0x1680 || (c >= 0x2000 && c <= 0x200a) || c == 0x2028 || c == 0x2029 || c == 0x202f || c == 0x205f || c == 0x3000 || c == 0xfeff;
    }

    public static byte[] hmac(byte[] key, byte[] data) throws GeneralSecurityException {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(key, "HmacSHA256"));
        return mac.doFinal(data);
    }

    public static byte[] pairKey(String code, String nonce) throws GeneralSecurityException {
        byte[] salt = Base64.getDecoder().decode(nonce);
        byte[] prk = hmac(salt, normalizeCode(code).getBytes(StandardCharsets.UTF_8));
        byte[] info = PAIR_INFO.getBytes(StandardCharsets.UTF_8);
        byte[] block = new byte[info.length + 1];
        System.arraycopy(info, 0, block, 0, info.length);
        block[info.length] = 1;
        return hmac(prk, block);
    }

    public static String proof(byte[] key, String canonical) throws GeneralSecurityException {
        return Base64.getEncoder().encodeToString(hmac(key, canonical.getBytes(StandardCharsets.UTF_8)));
    }

    public static String hostProof(byte[] key, String hostCanonical, String phonePublicKey) throws GeneralSecurityException {
        return proof(key, hostCanonical + "|" + phonePublicKey);
    }

    public static boolean sameProof(String expected, String given) {
        if (given == null) return false;
        return MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8), given.getBytes(StandardCharsets.UTF_8));
    }

    public static String sha256Hex(byte[] data) throws GeneralSecurityException {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(data);
        StringBuilder out = new StringBuilder(64);
        for (byte b : digest) out.append(String.format(Locale.ROOT, "%02x", b & 0xff));
        return out.toString();
    }

    public static String signedText(String method, String pathWithQuery, long time, String nonce, byte[] body, String receiver) throws GeneralSecurityException {
        return signedHash(method, pathWithQuery, time, nonce, sha256Hex(body), receiver);
    }

    public static String signedStream(String method, String pathWithQuery, long time, String nonce, String receiver) {
        return signedHash(method, pathWithQuery, time, nonce, STREAM, receiver);
    }

    private static String signedHash(String method, String pathWithQuery, long time, String nonce, String hash, String receiver) {
        return SIGN_PREFIX + "\n" + method + "\n" + pathWithQuery + "\n" + time + "\n" + nonce + "\n" + hash + "\n" + receiver;
    }

    public static String answerText(String receiver, String nonce, byte[] body) throws GeneralSecurityException {
        return answerLines(receiver, nonce, sha256Hex(body));
    }

    private static String answerLines(String receiver, String nonce, String last) {
        return ANSWER_PREFIX + "\n" + receiver + "\n" + nonce + "\n" + last;
    }

    public static long pcTime(String publicKey, String phone, String nonce, String time, String signature) {
        if (time == null || !time.matches("[0-9]{1,16}")) return -1;
        return signedBy(publicKey, answerLines(phone, nonce, "clock:" + time), signature) ? Long.parseLong(time) : -1;
    }

    public static boolean signedBy(String publicKey, String text, String signature) {
        if (publicKey == null || signature == null) return false;
        try {
            Signature check = Signature.getInstance("SHA256withECDSA");
            check.initVerify(KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(Base64.getDecoder().decode(publicKey))));
            check.update(text.getBytes(StandardCharsets.UTF_8));
            return check.verify(Base64.getDecoder().decode(signature));
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            return false;
        }
    }

    public static String pollPath(boolean alerts, long cursor, Collection<Long> shown, int files) {
        StringBuilder ids = new StringBuilder();
        for (Long id : shown) ids.append(ids.length() == 0 ? "shown=" : ",").append(id);
        return "/device/alerts?" + (alerts ? cursor < 0 ? "" : "cursor=" + cursor + "&" + (ids.length() == 0 ? "" : ids + "&") : "alerts=0&") + "files=" + files;
    }

    public static String tellPath(int files) {
        return "/device/alerts?alerts=0&files=" + files + "&hold=0";
    }

    public static boolean pollNeeded(boolean alerts, int files) {
        return alerts || files == FILES_ON;
    }

    public static String requestNonce(byte[] random) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(random);
    }

    public static String pcOrigin(String text) {
        if (text == null) return null;
        URI uri;
        try {
            uri = new URI(text.trim());
        } catch (URISyntaxException e) {
            return null;
        }
        String host = uri.getHost();
        if (!"https".equals(uri.getScheme()) || host == null || uri.getRawUserInfo() != null) return null;
        host = host.toLowerCase(Locale.ROOT);
        if (!host.matches("[a-z0-9-]+(\\.[a-z0-9-]+)*\\.ts\\.net")) return null;
        String path = uri.getRawPath();
        if ((path != null && !path.isEmpty() && !path.equals("/")) || uri.getRawQuery() != null || uri.getRawFragment() != null) return null;
        int port = uri.getPort();
        return "https://" + host + (port == -1 || port == 443 ? "" : ":" + port);
    }

    public static String otherPc(String teller, String deviceId, String kind, String publicKey, String origin, boolean debug) {
        if (deviceId == null || !deviceId.matches("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")) return null;
        if (!"pc".equals(kind) || publicKey == null || publicKey.length() > 200 || !publicKey.matches("[A-Za-z0-9+/]+={0,2}")) return null;
        String good = origin(origin, debug);
        if (good == null || good.equals(teller)) return null;
        return sameTailnet(teller, good) || (debug && debugOrigin(teller + "/") != null && debugOrigin(good + "/") != null) ? good : null;
    }

    public static boolean sameTailnet(String origin, String other) {
        String tailnet = tailnet(origin);
        return tailnet != null && tailnet.equals(tailnet(other));
    }

    private static String tailnet(String text) {
        String origin = pcOrigin(text);
        if (origin == null) return null;
        String[] parts = URI.create(origin).getHost().split("\\.");
        return parts.length == 4 ? parts[1] : null;
    }

    public static String origin(String text, boolean debug) {
        String origin = pcOrigin(text);
        return origin != null || !debug || text == null ? origin : debugOrigin(text.endsWith("/") ? text : text + "/");
    }

    public static String debugOrigin(String url) {
        if (url == null) return null;
        URI uri;
        try {
            uri = new URI(url.trim());
        } catch (URISyntaxException e) {
            return null;
        }
        if (!"http".equals(uri.getScheme()) || !"127.0.0.1".equals(uri.getHost()) || uri.getRawUserInfo() != null) return null;
        int port = uri.getPort();
        if (port < 1 || port > 65535) return null;
        String path = uri.getRawPath();
        if (path == null || !path.startsWith("/")) return null;
        return "http://127.0.0.1:" + port;
    }

    public static String pairCodeOk(String code) {
        String plain = normalizeCode(code);
        return plain.matches("[0-9A-HJKMNP-TV-Z]{12}") ? plain : null;
    }

    public static boolean alertsBlocked(boolean alertsOn, boolean permission, boolean appNotifications, boolean alertChannel) {
        return alertsOn && !(permission && appNotifications && alertChannel);
    }
}
