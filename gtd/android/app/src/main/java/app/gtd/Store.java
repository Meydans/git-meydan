package app.gtd;

import android.content.Context;
import android.content.SharedPreferences;
import android.webkit.CookieManager;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.ZoneId;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** What the native side remembers between runs. */
final class Store {

    private static final String SNAPSHOT = "snapshot";
    private static final String SHARED = "shared";
    private static final String VERIFIER = "verifier";
    private static final String ASKED = "asked";

    private Store() {}

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("gtd", Context.MODE_PRIVATE);
    }

    static synchronized void setSnapshot(Context context, String json) {
        prefs(context).edit().putString(SNAPSHOT, json).commit();
    }

    static boolean signedIn(Context context) {
        return prefs(context).contains(SNAPSHOT);
    }

    /** Today's part of the snapshot, or null. The site's days are Israel's (lib/labels.ts). */
    static JSONObject today(Context context) {
        String json = prefs(context).getString(SNAPSHOT, null);
        if (json == null) return null;
        String date = LocalDate.now(ZoneId.of("Asia/Jerusalem")).toString();
        try {
            JSONArray days = new JSONObject(json).getJSONArray("days");
            for (int i = 0; i < days.length(); i++) {
                if (date.equals(days.getJSONObject(i).getString("date"))) return days.getJSONObject(i);
            }
        } catch (JSONException e) {
            // Falls through: the site sends a new one the next time it opens.
        }
        return null;
    }

    /** Fetches a fresh snapshot, for when the app is closed. Not on the main thread. Keeps the old one if it can't. */
    static void refresh(Context context) {
        String cookie = CookieManager.getInstance().getCookie(BuildConfig.SERVER);
        if (cookie == null || !signedIn(context)) return;
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(BuildConfig.SERVER + "/api/device").openConnection();
            connection.setRequestProperty("Cookie", cookie);
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(4000);
            connection.setReadTimeout(4000);
            if (connection.getResponseCode() != 200) return;
            String json;
            try (InputStream in = connection.getInputStream()) {
                json = new String(in.readAllBytes(), StandardCharsets.UTF_8);
            }
            synchronized (Store.class) {
                // Signed out meanwhile: nothing of the account may come back.
                if (signedIn(context)) setSnapshot(context, json);
            }
        } catch (IOException e) {
            // No network. The snapshot covers a week.
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    static synchronized void addShared(Context context, String text, String subject) {
        JSONArray items = shared(context);
        try {
            items.put(new JSONObject().put("text", text).putOpt("subject", subject));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        prefs(context).edit().putString(SHARED, items.toString()).commit();
    }

    static synchronized JSONArray takeShared(Context context) {
        JSONArray items = shared(context);
        prefs(context).edit().remove(SHARED).commit();
        return items;
    }

    private static JSONArray shared(Context context) {
        try {
            return new JSONArray(prefs(context).getString(SHARED, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    static void setVerifier(Context context, String verifier) {
        prefs(context).edit().putString(VERIFIER, verifier).commit();
    }

    static String takeVerifier(Context context) {
        String verifier = prefs(context).getString(VERIFIER, null);
        prefs(context).edit().remove(VERIFIER).commit();
        return verifier;
    }

    /** True once: the question about notifications isn't repeated. */
    static boolean firstAsk(Context context) {
        if (prefs(context).getBoolean(ASKED, false)) return false;
        prefs(context).edit().putBoolean(ASKED, true).apply();
        return true;
    }
}
