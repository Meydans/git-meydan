package app.gtd;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

/** The "הבאות" widget. */
public class NextWidget extends AppWidgetProvider {

    // Every half hour (res/xml/next_widget.xml), and when a widget is added.
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        redraw(context);
        PendingResult pending = goAsync();
        new Thread(() -> {
            try {
                Store.refresh(context);
                redraw(context);
            } finally {
                pending.finish();
            }
        }).start();
    }

    static void redraw(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, NextWidget.class));
        if (ids.length == 0) return;
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.next_widget);
        views.setRemoteAdapter(R.id.list, new Intent(context, NextWidgetItems.class));
        views.setEmptyView(R.id.list, R.id.empty);
        views.setTextViewText(R.id.empty, context.getString(Store.signedIn(context) ? R.string.widget_empty : R.string.widget_signed_out));
        views.setOnClickPendingIntent(R.id.title, page(context, "/next"));
        views.setOnClickPendingIntent(R.id.empty, page(context, "/next"));
        views.setOnClickPendingIntent(R.id.add, page(context, "/inbox?capture=1"));
        // Each row fills in its own task. Mutable for that; it can only open this app's activity.
        views.setPendingIntentTemplate(
            R.id.list,
            PendingIntent.getActivity(
                context,
                1,
                new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_UPDATE_CURRENT | (android.os.Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0)
            )
        );
        manager.updateAppWidget(ids, views);
        manager.notifyAppWidgetViewDataChanged(ids, R.id.list);
    }

    private static PendingIntent page(Context context, String path) {
        return PendingIntent.getActivity(context, 0, MainActivity.intentFor(context, path), PendingIntent.FLAG_IMMUTABLE);
    }
}
