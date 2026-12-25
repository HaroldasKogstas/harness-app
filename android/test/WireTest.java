import app.harness.phone.Wire;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.X509EncodedKeySpec;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class WireTest {
    private static int failures = 0;
    private static int checks = 0;

    public static void main(String[] args) throws Exception {
        String text = new String(Files.readAllBytes(Paths.get(args[0])), StandardCharsets.UTF_8);
        Map<String, Object> root = object(new Reader(text).value());
        for (Object item : list(root.get("pair"))) pair(object(item));
        for (Object item : list(root.get("requests"))) request(object(item));
        for (Object item : list(root.get("streams"))) stream(object(item));
        for (Object item : list(root.get("answers"))) answer(object(item));
        for (Object item : list(root.get("clocks"))) clock(object(item));
        for (Object item : list(root.get("names"))) {
            Map<String, Object> v = object(item);
            same("device name of " + v.get("raw"), v.get("name"), Wire.deviceName((String) v.get("raw")));
        }
        same("request nonce form", 22, Wire.requestNonce(new byte[16]).length());
        same("code check", "7K3M9QXA2HDR", Wire.pairCodeOk(" 7k3m-9qxa-2hdr "));
        same("code check reads I, L, O as 1, 1, 0", "7K3M9QXA2110", Wire.pairCodeOk("7K3M-9QXA-2ILO"));
        same("code check refuses U", null, Wire.pairCodeOk("7K3M-9QXA-2HDU"));
        same("code check drops the spaces that JavaScript drops", "7K3M9QXA2HDR", Wire.pairCodeOk("7k3m\u3000-9qxa\u00a0-2hdr\ufeff"));
        same("code check refuses a short code", null, Wire.pairCodeOk("7K3M-9QXA"));
        same("alerts off: no blocked line", false, Wire.alertsBlocked(false, false, false, false));
        same("alerts on and allowed: no blocked line", false, Wire.alertsBlocked(true, true, true, true));
        same("alerts on, permission refused: blocked line", true, Wire.alertsBlocked(true, false, true, true));
        same("alerts on, app notifications off: blocked line", true, Wire.alertsBlocked(true, true, false, true));
        same("alerts on, alert channel off: blocked line", true, Wire.alertsBlocked(true, true, true, false));
        same("a PC origin in the tailnet", "https://desk-pc.demo-net.ts.net:47811", Wire.pcOrigin("https://Desk-PC.demo-net.ts.net:47811/"));
        same("a PC origin on port 443", "https://desk-pc.demo-net.ts.net", Wire.pcOrigin("https://desk-pc.demo-net.ts.net:443"));
        String[] refused = {
            "http://desk-pc.demo-net.ts.net:47811",
            "http://127.0.0.1:47811",
            "https://127.0.0.1:47811",
            "https://localhost:47811",
            "https://100.64.0.1:47811",
            "https://desk-pc.demo-net.ts.net.example.com:47811",
            "https://example.com:47811",
            "https://ts.net:47811",
            "https://user@desk-pc.demo-net.ts.net:47811",
            "https://desk-pc.demo-net.ts.net:47811/phone",
            "https://desk-pc.demo-net.ts.net:47811?x=1",
            "https://desk-pc.demo-net.ts.net:47811#code",
            "file:///sdcard/x",
            "javascript:alert(1)",
            "",
            null,
        };
        for (String origin : refused) same("the release origin rule refuses " + origin, null, Wire.pcOrigin(origin));
        same("the release origin rule", null, Wire.origin("http://127.0.0.1:47931", false));
        same("the debug origin rule takes the loopback", "http://127.0.0.1:47931", Wire.origin("http://127.0.0.1:47931", true));
        same("the debug origin rule refuses another host", null, Wire.origin("http://10.0.2.2:47931", true));
        String desk = "https://desk-pc.demo-net.ts.net:47811";
        same("another PC of the same tailnet", true, Wire.sameTailnet(desk, "https://travel-laptop.demo-net.ts.net:47811"));
        same("the port can differ", true, Wire.sameTailnet(desk, "https://travel-laptop.demo-net.ts.net"));
        String[] foreign = {
            "https://travel-laptop.other-net.ts.net:47811",
            "https://demo-net.ts.net:47811",
            "https://travel-laptop.demo-net.ts.net.example.com:47811",
            "https://travel-laptop.xdemo-net.ts.net:47811",
            "https://a.travel-laptop.demo-net.ts.net:47811",
            "https://evil.demo-net.ts.net@example.com:47811",
            "http://travel-laptop.demo-net.ts.net:47811",
            "http://127.0.0.1:47811",
            "https://100.64.0.2:47811",
            "https://travel-laptop.demo-net.ts.net:47811/x",
            "",
            null,
        };
        for (String origin : foreign) same("not in the same tailnet: " + origin, false, Wire.sameTailnet(desk, origin));
        same("a PC with no tailnet name knows no other PC", false, Wire.sameTailnet("https://demo-net.ts.net:47811", "https://demo-net.ts.net:47811"));
        String id = "0a1b2c3d-0000-4000-8000-00000000d35c";
        String laptop = "https://travel-laptop.demo-net.ts.net:47811";
        same("the card of another PC", laptop, Wire.otherPc(desk, id, "pc", "MFkwEw==", laptop, false));
        same("a card of a phone", null, Wire.otherPc(desk, id, "phone", "MFkwEw==", laptop, false));
        same("a card with no key", null, Wire.otherPc(desk, id, "pc", "", laptop, false));
        same("a card with a bad key", null, Wire.otherPc(desk, id, "pc", "not a key", laptop, false));
        same("a card with a bad Device ID", null, Wire.otherPc(desk, "../x", "pc", "MFkwEw==", laptop, false));
        same("the card of the PC itself", null, Wire.otherPc(desk, id, "pc", "MFkwEw==", desk, false));
        same("a card in another tailnet", null, Wire.otherPc(desk, id, "pc", "MFkwEw==", foreign[0], false));
        same("a loopback card in the release app", null, Wire.otherPc(desk, id, "pc", "MFkwEw==", "http://127.0.0.1:47931", false));
        same("a loopback card in the debug app", "http://127.0.0.1:47932", Wire.otherPc("http://127.0.0.1:47931", id, "pc", "MFkwEw==", "http://127.0.0.1:47932", true));
        List<Long> none = Collections.emptyList();
        List<Long> two = Arrays.asList(5L, 7L);
        same("a poll for alerts and files", "/device/alerts?cursor=7&files=1", Wire.pollPath(true, 7, none, Wire.FILES_ON));
        same("a poll that names the notifications that show", "/device/alerts?cursor=7&shown=5,7&files=0", Wire.pollPath(true, 7, two, Wire.FILES_OFF));
        same("a first poll", "/device/alerts?files=0", Wire.pollPath(true, -1, two, Wire.FILES_OFF));
        same("a poll for files only", "/device/alerts?alerts=0&files=1", Wire.pollPath(false, 7, two, Wire.FILES_ON));
        same("no poll with all off", false, Wire.pollNeeded(false, Wire.FILES_OFF));
        same("no poll for files that Android does not allow", false, Wire.pollNeeded(false, Wire.FILES_NOT_ALLOWED));
        same("a debug start url", "http://127.0.0.1:47931", Wire.debugOrigin("http://127.0.0.1:47931/measure?x=1"));
        String[] debugRefused = {"https://127.0.0.1:47931/", "http://localhost:47931/", "http://10.0.2.2:47931/", "http://127.0.0.1/", "http://a@127.0.0.1:47931/", "http://127.0.0.1:47931", "http://desk-pc.demo-net.ts.net:47931/", null};
        for (String url : debugRefused) same("the debug url rule refuses " + url, null, Wire.debugOrigin(url));
        Map<String, Object> first = object(list(root.get("requests")).get(0));
        KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
        generator.initialize(new ECGenParameterSpec("secp256r1"));
        KeyPair pair = generator.generateKeyPair();
        Signature signer = Signature.getInstance("SHA256withECDSA");
        signer.initSign(pair.getPrivate());
        signer.update(((String) first.get("text")).getBytes(StandardCharsets.UTF_8));
        String publicKey = Base64.getEncoder().encodeToString(pair.getPublic().getEncoded());
        String signature = Base64.getEncoder().encodeToString(signer.sign());
        System.out.println("JAVA-SIGNED " + publicKey + " " + signature);
        System.out.println(checks + " checks, " + failures + " failures");
        System.exit(failures == 0 ? 0 : 1);
    }

    private static void pair(Map<String, Object> v) throws Exception {
        Map<String, Object> phone = object(v.get("phone"));
        Map<String, Object> host = object(v.get("host"));
        String phoneCanonical = canonical(phone);
        String hostCanonical = canonical(host);
        same("phone canonical", v.get("phoneCanonical"), phoneCanonical);
        same("host canonical", v.get("hostCanonical"), hostCanonical);
        same("plain code", v.get("plain"), Wire.pairCodeOk((String) v.get("code")));
        byte[] key = Wire.pairKey((String) v.get("code"), (String) v.get("nonce"));
        same("pair key", v.get("key"), hex(key));
        same("phone proof", v.get("phoneProof"), Wire.proof(key, phoneCanonical));
        String hostProof = Wire.hostProof(key, hostCanonical, (String) phone.get("publicKey"));
        same("host proof", v.get("hostProof"), hostProof);
        String given = (String) v.get("hostProof");
        same("the phone accepts the proof of the PC", true, Wire.sameProof(hostProof, given));
        char first = given.charAt(0);
        same("the phone refuses a changed proof of the PC", false, Wire.sameProof(hostProof, (first == 'A' ? 'B' : 'A') + given.substring(1)));
        same("the phone refuses a proof over the PC card alone", false, Wire.sameProof(hostProof, Wire.proof(key, hostCanonical)));
        same("the phone refuses a proof with another code", false, Wire.sameProof(Wire.hostProof(Wire.pairKey("0000-0000-0000", (String) v.get("nonce")), hostCanonical, (String) phone.get("publicKey")), given));
        same("the phone refuses no proof", false, Wire.sameProof(hostProof, null));
    }

    private static void request(Map<String, Object> v) throws Exception {
        byte[] body = ((String) v.get("body")).getBytes(StandardCharsets.UTF_8);
        same("body hash", v.get("bodyHash"), Wire.sha256Hex(body));
        String text = Wire.signedText((String) v.get("method"), (String) v.get("path"), ((Number) v.get("time")).longValue(), (String) v.get("nonce"), body, (String) v.get("receiver"));
        same("signed text", v.get("text"), text);
        Signature check = Signature.getInstance("SHA256withECDSA");
        check.initVerify(KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(Base64.getDecoder().decode((String) v.get("publicKey")))));
        check.update(text.getBytes(StandardCharsets.UTF_8));
        same("signature of node", true, check.verify(Base64.getDecoder().decode((String) v.get("signature"))));
    }

    private static void stream(Map<String, Object> v) {
        String text = Wire.signedStream((String) v.get("method"), (String) v.get("path"), ((Number) v.get("time")).longValue(), (String) v.get("nonce"), (String) v.get("receiver"));
        same("signed text of a stream", v.get("text"), text);
        same("signature of a stream", true, Wire.signedBy((String) v.get("publicKey"), text, (String) v.get("signature")));
    }

    private static void clock(Map<String, Object> v) throws Exception {
        String receiver = (String) v.get("receiver");
        String nonce = (String) v.get("nonce");
        String time = (String) v.get("time");
        String key = (String) v.get("publicKey");
        String signature = (String) v.get("signature");
        same("the phone takes the time of its PC", Long.parseLong(time), Wire.pcTime(key, receiver, nonce, time, signature));
        same("the phone refuses a changed time", -1L, Wire.pcTime(key, receiver, nonce, time.substring(1), signature));
        same("the phone refuses a time for another request", -1L, Wire.pcTime(key, receiver, "AAAAAAAAAAAAAAAAAAAAAA", time, signature));
        for (String bad : new String[] {null, "", "x", "-1", "12345678901234567"}) same("the phone refuses the time " + bad, -1L, Wire.pcTime(key, receiver, nonce, bad, signature));
        same("an older PC signs no time", -1L, Wire.pcTime(key, receiver, nonce, time, null));
    }

    private static void answer(Map<String, Object> v) throws Exception {
        byte[] body = ((String) v.get("body")).getBytes(StandardCharsets.UTF_8);
        String receiver = (String) v.get("receiver");
        String nonce = (String) v.get("nonce");
        String key = (String) v.get("publicKey");
        String signature = (String) v.get("signature");
        same("text of a signed answer", v.get("text"), Wire.answerText(receiver, nonce, body));
        same("the phone takes the answer of its PC", true, Wire.signedBy(key, Wire.answerText(receiver, nonce, body), signature));
        same("the phone refuses a changed answer", false, Wire.signedBy(key, Wire.answerText(receiver, nonce, "{}".getBytes(StandardCharsets.UTF_8)), signature));
        same("the phone refuses an old answer", false, Wire.signedBy(key, Wire.answerText(receiver, "AAAAAAAAAAAAAAAAAAAAAA", body), signature));
        same("the phone refuses the answer for another phone", false, Wire.signedBy(key, Wire.answerText("0a1b2c3d-0000-4000-8000-00000000f0f2", nonce, body), signature));
        KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
        generator.initialize(new ECGenParameterSpec("secp256r1"));
        String other = Base64.getEncoder().encodeToString(generator.generateKeyPair().getPublic().getEncoded());
        same("the phone refuses the answer of another PC", false, Wire.signedBy(other, Wire.answerText(receiver, nonce, body), signature));
        for (String bad : new String[] {null, "", "x", "AAAA", signature.substring(4)}) same("the phone refuses the signature " + bad, false, Wire.signedBy(key, Wire.answerText(receiver, nonce, body), bad));
        for (String bad : new String[] {null, "", "x", "AAAA"}) same("the phone refuses the key " + bad, false, Wire.signedBy(bad, Wire.answerText(receiver, nonce, body), signature));
    }

    private static String canonical(Map<String, Object> d) {
        return Wire.canonical(field(d, "deviceId"), field(d, "name"), field(d, "kind"), field(d, "icon"), field(d, "publicKey"), field(d, "origin"));
    }

    private static String field(Map<String, Object> d, String key) {
        return d.containsKey(key) ? (String) d.get(key) : Wire.MISSING;
    }

    private static void same(String what, Object expected, Object actual) {
        checks++;
        boolean ok = expected == null ? actual == null : expected.equals(actual);
        if (!ok) {
            failures++;
            System.out.println("FAIL " + what + "\n  expected: " + expected + "\n  actual:   " + actual);
        }
    }

    private static String hex(byte[] bytes) {
        StringBuilder out = new StringBuilder();
        for (byte b : bytes) out.append(String.format("%02x", b & 0xff));
        return out.toString();
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> object(Object value) {
        return (Map<String, Object>) value;
    }

    @SuppressWarnings("unchecked")
    private static List<Object> list(Object value) {
        return (List<Object>) value;
    }

    private static final class Reader {
        private final String s;
        private int i = 0;

        Reader(String s) {
            this.s = s;
        }

        Object value() {
            space();
            char c = s.charAt(i);
            if (c == '{') {
                Map<String, Object> map = new LinkedHashMap<>();
                i++;
                space();
                if (s.charAt(i) == '}') { i++; return map; }
                while (true) {
                    space();
                    String key = string();
                    space();
                    expect(':');
                    map.put(key, value());
                    space();
                    if (s.charAt(i) == ',') { i++; continue; }
                    expect('}');
                    return map;
                }
            }
            if (c == '[') {
                List<Object> items = new ArrayList<>();
                i++;
                space();
                if (s.charAt(i) == ']') { i++; return items; }
                while (true) {
                    items.add(value());
                    space();
                    if (s.charAt(i) == ',') { i++; continue; }
                    expect(']');
                    return items;
                }
            }
            if (c == '"') return string();
            if (s.startsWith("null", i)) { i += 4; return null; }
            if (s.startsWith("true", i)) { i += 4; return Boolean.TRUE; }
            if (s.startsWith("false", i)) { i += 5; return Boolean.FALSE; }
            int start = i;
            while (i < s.length() && "-+.eE0123456789".indexOf(s.charAt(i)) >= 0) i++;
            return Double.valueOf(s.substring(start, i));
        }

        private String string() {
            expect('"');
            StringBuilder out = new StringBuilder();
            while (true) {
                char c = s.charAt(i++);
                if (c == '"') return out.toString();
                if (c != '\\') { out.append(c); continue; }
                char e = s.charAt(i++);
                switch (e) {
                    case 'b': out.append('\b'); break;
                    case 'f': out.append('\f'); break;
                    case 'n': out.append('\n'); break;
                    case 'r': out.append('\r'); break;
                    case 't': out.append('\t'); break;
                    case 'u': out.append((char) Integer.parseInt(s.substring(i, i + 4), 16)); i += 4; break;
                    default: out.append(e);
                }
            }
        }

        private void space() {
            while (i < s.length() && Character.isWhitespace(s.charAt(i))) i++;
        }

        private void expect(char c) {
            if (s.charAt(i) != c) throw new IllegalStateException("Expected " + c + " at " + i);
            i++;
        }
    }
}
