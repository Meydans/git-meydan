package app.gtd;

import android.Manifest;
import android.net.Uri;
import android.os.Build;
import android.webkit.CookieManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/** What the site can ask of the phone. Its side of this is lib/local/android.ts. */
@CapacitorPlugin(name = "Gtd", permissions = @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }))
public class GtdPlugin extends Plugin {

    /** The widget's list and the reminders for the coming days (lib/local/snapshot.ts). */
    @PluginMethod
    public void update(PluginCall call) {
        Store.setSnapshot(getContext(), call.getString("snapshot"));
        // The background refresh reads the session from here, also if the app is closed right away.
        CookieManager.getInstance().flush();
        NextWidget.redraw(getContext());
        Reminder.schedule(getContext());
        boolean ask = Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED;
        if (ask && Store.firstAsk(getContext())) requestPermissionForAlias("notifications", call, "asked");
        else call.resolve();
    }

    @PermissionCallback
    private void asked(PluginCall call) {
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        Store.setSnapshot(getContext(), null);
        NextWidget.redraw(getContext());
        Reminder.cancel(getContext());
        call.resolve();
    }

    @PluginMethod
    public void takeShared(PluginCall call) {
        call.resolve(new JSObject().put("items", Store.takeShared(getContext())));
    }

    void sharedArrived() {
        notifyListeners("shared", new JSObject());
    }

    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        Uri server = Uri.parse(BuildConfig.SERVER);
        if (!SignIn.START.equals(url.getPath()) || !server.getAuthority().equals(url.getAuthority())) return null;
        SignIn.start(getActivity(), url);
        return true;
    }
}
