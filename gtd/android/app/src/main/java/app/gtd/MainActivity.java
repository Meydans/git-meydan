package app.gtd;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.CapConfig;

/** The site's screens, plus what arrives from outside: shared text, widget taps and sign-in. */
public class MainActivity extends BridgeActivity {

    /** The page to open, e.g. /tasks/123. */
    static final String PATH = "path";

    private boolean reopened;

    @Override
    protected void onCreate(Bundle state) {
        // Android repeats the last intent when it brings back a closed app. It was handled already.
        reopened = state != null || (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        registerPlugin(GtdPlugin.class);
        config = new CapConfig.Builder(this)
            .setServerUrl(BuildConfig.SERVER)
            .setStartPath("/inbox")
            .setErrorPath("error.html")
            // The site's service worker talks to the network itself.
            .setResolveServiceWorkerRequests(false)
            .setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
            .setLoggingEnabled(BuildConfig.DEBUG)
            .create();
        super.onCreate(state);
        if (bridge == null) return;
        // Until the first page is drawn, instead of white.
        bridge.getWebView().setBackgroundColor(getColor(R.color.background));
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (bridge.getWebView().canGoBack()) bridge.getWebView().goBack();
                else moveTaskToBack(true);
            }
        });
    }

    // Also called by the bridge for the intent that started the app.
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (bridge == null || intent == null) return;
        if (reopened) {
            reopened = false;
            return;
        }
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            if (text == null) return;
            Store.addShared(this, text.toString(), intent.getStringExtra(Intent.EXTRA_SUBJECT));
            GtdPlugin plugin = (GtdPlugin) bridge.getPlugin("Gtd").getInstance();
            plugin.sharedArrived();
        } else if (Intent.ACTION_VIEW.equals(intent.getAction()) && intent.getData() != null) {
            open(SignIn.finish(this, intent.getData()));
        } else {
            String path = intent.getStringExtra(PATH);
            // Other apps can start this one too, so only screens can be opened, not API addresses.
            if (path != null && path.matches("/(?!api/)[\\w-]+(/[\\w-]+)?(\\?capture=1)?")) open(path);
        }
    }

    private void open(String path) {
        bridge.getWebView().loadUrl(BuildConfig.SERVER + path);
    }

    static Intent intentFor(android.content.Context context, String path) {
        // The data makes each page's intent distinct; without it Android would reuse the first one.
        return new Intent(context, MainActivity.class)
            .setData(Uri.parse("gtd-page:" + path))
            .putExtra(PATH, path)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }
}
