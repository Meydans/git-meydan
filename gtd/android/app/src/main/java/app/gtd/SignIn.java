package app.gtd;

import android.app.Activity;
import android.content.Context;
import android.net.Uri;
import android.util.Base64;
import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsIntent;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;

/**
 * Google doesn't allow signing in inside an app's web view, so it happens in the browser. The browser
 * comes back with a code, which works only together with the secret made here (PKCE).
 * The server's side: app/api/auth.
 */
final class SignIn {

    static final String START = "/api/auth/google";

    private SignIn() {}

    static void start(Activity activity, Uri page) {
        byte[] random = new byte[32];
        new SecureRandom().nextBytes(random);
        String verifier = encode(random);
        Store.setVerifier(activity, verifier);

        Uri.Builder url = Uri.parse(BuildConfig.SERVER + START).buildUpon().appendQueryParameter("app", challenge(verifier));
        String next = page.getQueryParameter("next");
        if (next != null) url.appendQueryParameter("next", next);
        CustomTabsIntent tab = new CustomTabsIntent.Builder().build();
        // Named explicitly: otherwise the site, if also installed from Chrome, would open instead.
        tab.intent.setPackage(CustomTabsClient.getPackageName(activity, null));
        tab.launchUrl(activity, url.build());
    }

    /** The page that completes the sign-in. */
    static String finish(Context context, Uri result) {
        String code = result.getQueryParameter("code");
        String verifier = Store.takeVerifier(context);
        if (code == null || verifier == null) {
            return "/login?error=" + ("denied".equals(result.getQueryParameter("error")) ? "denied" : "failed");
        }
        return "/api/auth/app?code=" + Uri.encode(code) + "&verifier=" + verifier;
    }

    private static String challenge(String verifier) {
        try {
            return encode(MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String encode(byte[] bytes) {
        return Base64.encodeToString(bytes, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
    }
}
