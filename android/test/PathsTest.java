import app.harness.phone.Paths;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.Map;

public class PathsTest {
    private static final String ROOT = "/storage/emulated/0";
    private static final String CARD = "/storage/0000-0000";
    private static final String APP = "app.harness.phone";
    private static final Map<String, String> LINKS = new LinkedHashMap<>();
    private static int failures = 0;
    private static int checks = 0;

    static {
        LINKS.put(ROOT + "/out", "/data/local/tmp");
        LINKS.put(ROOT + "/other", CARD + "/Music");
        LINKS.put(ROOT + "/camera", ROOT + "/DCIM/Camera");
        LINKS.put(ROOT + "/mine", ROOT + "/Android/data/" + APP);
        LINKS.put(ROOT + "/up", "/storage/emulated");
        LINKS.put(ROOT + "/almost", ROOT + "1/x");
    }

    private static String real(String path) {
        for (Map.Entry<String, String> link : LINKS.entrySet()) {
            if (path.equals(link.getKey())) return link.getValue();
            if (path.startsWith(link.getKey() + "/")) return link.getValue() + path.substring(link.getKey().length());
        }
        return path;
    }

    private static final Paths PATHS = new Paths(Arrays.asList(ROOT, CARD), APP, PathsTest::real);

    public static void main(String[] args) throws Exception {
        for (String path : new String[] {ROOT, ROOT + "/DCIM/Camera", ROOT + "/DCIM/IMG_1 (2).jpg", ROOT + "/a:b \"c\" <d>", ROOT + "/..hidden", ROOT + "/x..", CARD, CARD + "/Music/a.mp3", ROOT + "/Android/media/com.example.app/x", ROOT + "/Android/data", ROOT + "/DCIM/Android/data/" + APP}) {
            same("opens " + path, path, inside(path));
        }
        same("a link inside the storage gives its real path", ROOT + "/DCIM/Camera/a.jpg", inside(ROOT + "/camera/a.jpg"));
        String[] outside = {
            null, "", "/", "storage/emulated/0", ROOT + "/", ROOT + "/DCIM/", ROOT + "//DCIM", "/" + ROOT, ROOT + "/.", ROOT + "/..", ROOT + "/../1", ROOT + "/DCIM/../../../../data", ROOT + "/./DCIM",
            "/storage/emulated", "/storage/emulated/01", "/storage/emulated/0x/DCIM", "/storage/emulated/1", "/storage", "/sdcard", "/storage/self/primary", "/data/data/" + APP, "/data/user/0/" + APP + "/shared_prefs", "/data/local/tmp", "/proc/self/mem", "/etc/hosts", "/storage/1111-1111",
            ROOT + "/a\u0000b", ROOT + "/a\nb", ROOT + "/a\u007fb", ROOT + "/" + repeat("x", 4096),
            ROOT + "/out", ROOT + "/out/secret", ROOT + "/other", ROOT + "/other/a.mp3", ROOT + "/up", ROOT + "/up/1/DCIM", ROOT + "/almost",
        };
        for (String path : outside) same("refuses " + shown(path), Paths.OUTSIDE, inside(path));
        String[] own = {
            ROOT + "/Android/data/" + APP, ROOT + "/Android/data/" + APP + "/files/x", ROOT + "/Android/obb/" + APP, ROOT + "/Android/media/" + APP + "/x", CARD + "/Android/data/" + APP,
            ROOT + "/android/DATA/App.Harness.Phone", ROOT + "/Android/da\u200bta/" + APP, ROOT + "/Andr\u00adoid/data/app.harness\u200d.phone/x", ROOT + "/Android/data/" + APP + ".", ROOT + "/Android /data/" + APP + " ", ROOT + "/mine", ROOT + "/mine/files",
        };
        for (String path : own) same("refuses the own folder " + shown(path), Paths.OWN, inside(path));

        same("a file can go", ROOT + "/DCIM/a.jpg", changeable(ROOT + "/DCIM/a.jpg"));
        same("the media of another app can go", ROOT + "/Android/media/com.example.app", changeable(ROOT + "/Android/media/com.example.app"));
        for (String path : new String[] {ROOT, CARD, ROOT + "/Android", ROOT + "/android", ROOT + "/Android/data", ROOT + "/Android/media", ROOT + "/ANDROID/obb", CARD + "/Android"}) same("keeps " + path, Paths.FIXED, changeable(path));
        same("no change outside", Paths.OUTSIDE, changeable(ROOT + "/out/secret"));
        same("no change in the own folder", Paths.OWN, changeable(ROOT + "/Android/data/" + APP + "/x"));

        same("a new name", ROOT + "/DCIM/new.txt", child(ROOT + "/DCIM", "new.txt"));
        same("a name with a colon", ROOT + "/a:b", child(ROOT, "a:b"));
        for (String name : new String[] {null, "", ".", "..", "a/b", "../x", "/x", "a\u0000", "a\nb", "a\u007f", repeat("x", 256), repeat("\u65e5", 86)}) same("refuses the name " + shown(name), Paths.NAME, child(ROOT + "/DCIM", name));
        same("a name of 255 bytes", ROOT + "/" + repeat("x", 255), child(ROOT, repeat("x", 255)));
        same("a name that makes the own folder", Paths.OWN, child(ROOT + "/Android/data", APP));
        same("a name that is a link out", Paths.OUTSIDE, child(ROOT, "out"));
        same("a folder outside", Paths.OUTSIDE, child("/data/local/tmp", "x"));

        for (String name : new String[] {"table.csv", "release-0.12.0.zip", "log.tar.gz", "LICENSE", "Bericht f\u00fcr M\u00e4rz 2026.zip"}) same("a saved file keeps its name " + shown(name), name, Paths.given("attachment; filename=\"" + name + "\""));
        for (String none : new String[] {null, "", "attachment", "attachment; filename=\"\"", "attachment; filename=\"a.txt", "attachment; filename=\"../a.txt\""}) same("no name in " + shown(none), "null", String.valueOf(Paths.given(none)));

        same("first name", "a.txt", Paths.numbered("a.txt", 1, false));
        same("second name", "a (2).txt", Paths.numbered("a.txt", 2, false));
        same("a hidden file", ".nomedia (2)", Paths.numbered(".nomedia", 2, false));
        same("a folder with a dot", "a.b (3)", Paths.numbered("a.b", 3, true));
        same("no ending", "README (2)", Paths.numbered("README", 2, false));
        for (String name : new String[] {repeat("x", 251) + ".jpg", repeat("\ud83d\ude00", 62) + ".jpg"}) {
            String next = Paths.numbered(name, 12, false);
            same("a long name stays a good name", true, Paths.goodName(next) && next.endsWith(" (12).jpg") && !next.contains("\ufffd") && new String(next.getBytes(StandardCharsets.UTF_8), StandardCharsets.UTF_8).equals(next));
        }
        System.out.println(checks + " path checks, " + failures + " failures");
        System.exit(failures == 0 ? 0 : 1);
    }

    private interface Rule {
        String run() throws Paths.Refused, IOException;
    }

    private static String answer(Rule rule) throws IOException {
        try {
            return rule.run();
        } catch (Paths.Refused e) {
            return e.getMessage();
        }
    }

    private static String inside(String path) throws IOException {
        return answer(() -> PATHS.inside(path));
    }

    private static String changeable(String path) throws IOException {
        return answer(() -> PATHS.changeable(path));
    }

    private static String child(String folder, String name) throws IOException {
        return answer(() -> PATHS.child(folder, name));
    }

    private static String repeat(String text, int count) {
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < count; i++) out.append(text);
        return out.toString();
    }

    private static String shown(String text) {
        return text == null ? "null" : text.length() > 80 ? text.length() + " characters" : text.replace("\u0000", "\\0").replace("\n", "\\n");
    }

    private static void same(String what, Object expected, Object actual) {
        checks++;
        if (expected.equals(actual)) return;
        failures++;
        System.out.println("FAIL " + what + "\n  expected: " + expected + "\n  actual:   " + actual);
    }
}
