package app.harness.phone;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

public final class Paths {
    public static final String OUTSIDE = "This path is not in the shared storage of the phone.";
    public static final String OWN = "The Harness app never opens its own data folder.";
    public static final String FIXED = "Android needs this folder.";
    public static final String NAME = "This name is not allowed on the phone.";
    private static final int MAX_PATH = 4096;
    private static final int MAX_NAME = 255;
    private static final String GIVEN = "filename=\"";

    public interface Real {
        String of(String path) throws IOException;
    }

    public static final class Refused extends Exception {
        Refused(String message) {
            super(message);
        }
    }

    private final List<String> roots;
    private final String app;
    private final Real real;

    public Paths(List<String> roots, String app, Real real) {
        this.roots = new ArrayList<>(roots);
        this.app = app;
        this.real = real;
    }

    public String inside(String path) throws Refused, IOException {
        if (path == null || path.length() > MAX_PATH || !path.startsWith("/") || path.length() < 2) throw new Refused(OUTSIDE);
        for (int i = 0; i < path.length(); i++) if (path.charAt(i) < 0x20 || path.charAt(i) == 0x7f) throw new Refused(OUTSIDE);
        for (String part : path.substring(1).split("/", -1)) if (part.isEmpty() || part.equals(".") || part.equals("..")) throw new Refused(OUTSIDE);
        for (String root : roots) {
            if (!within(root, path)) continue;
            String realRoot = real.of(root);
            String realPath = real.of(path);
            if (!within(realRoot, realPath)) throw new Refused(OUTSIDE);
            if (own(root, path) || own(realRoot, realPath)) throw new Refused(OWN);
            return realPath;
        }
        throw new Refused(OUTSIDE);
    }

    public String child(String folder, String name) throws Refused, IOException {
        if (!goodName(name)) throw new Refused(NAME);
        return inside(folder + "/" + name);
    }

    public String changeable(String path) throws Refused, IOException {
        String good = inside(path);
        for (String root : roots) {
            String realRoot = real.of(root);
            if (!within(realRoot, good)) continue;
            String[] parts = parts(realRoot, good);
            if (parts.length == 0 || (parts.length <= 2 && fold(parts[0]).equals("android"))) throw new Refused(FIXED);
        }
        return good;
    }

    public static boolean goodName(String name) {
        if (name == null || name.isEmpty() || name.equals(".") || name.equals("..")) return false;
        if (name.getBytes(StandardCharsets.UTF_8).length > MAX_NAME) return false;
        for (int i = 0; i < name.length(); i++) {
            char c = name.charAt(i);
            if (c < 0x20 || c == 0x7f || c == '/') return false;
        }
        return true;
    }

    public static String given(String disposition) {
        int at = disposition == null ? -1 : disposition.indexOf(GIVEN);
        int end = at < 0 ? -1 : disposition.indexOf('"', at + GIVEN.length());
        String name = end < 0 ? null : disposition.substring(at + GIVEN.length(), end);
        return goodName(name) ? name : null;
    }

    public static String numbered(String name, int count, boolean folder) {
        if (count <= 1) return name;
        int dot = folder ? -1 : name.lastIndexOf('.');
        String base = dot <= 0 ? name : name.substring(0, dot);
        String end = " (" + count + ")" + (dot <= 0 ? "" : name.substring(dot));
        while (!base.isEmpty() && (base + end).getBytes(StandardCharsets.UTF_8).length > MAX_NAME) base = base.substring(0, base.offsetByCodePoints(base.length(), -1));
        return base + end;
    }

    private static boolean within(String root, String path) {
        return path.equals(root) || path.startsWith(root.endsWith("/") ? root : root + "/");
    }

    private static String[] parts(String root, String path) {
        return path.equals(root) ? new String[0] : path.substring(root.length() + (root.endsWith("/") ? 0 : 1)).split("/");
    }

    private boolean own(String root, String path) {
        String[] parts = parts(root, path);
        return parts.length >= 3 && fold(parts[0]).equals("android") && fold(parts[2]).equals(fold(app));
    }

    private static String fold(String part) {
        StringBuilder out = new StringBuilder(part.length());
        for (char c : part.toCharArray()) if (c > 0x20 && c < 0x7f) out.append(c);
        while (out.length() > 0 && out.charAt(out.length() - 1) == '.') out.setLength(out.length() - 1);
        return out.toString().toLowerCase(Locale.ROOT);
    }

    public static Real disk() {
        return path -> new File(path).getCanonicalPath();
    }
}
