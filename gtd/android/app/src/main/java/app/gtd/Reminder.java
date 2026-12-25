package app.gtd;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import java.time.ZonedDateTime;
import org.json.JSONArray;
import org.json.JSONObject;

/** One notification each morning with what's due, overdue or back on its list. Silent on days with nothing. */
public class Reminder extends BroadcastReceiver {

    private static final int HOUR = 8;
    private static final String CHANNEL = "today";
    private static final String MORNING = "app.gtd.MORNING";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (!Store.signedIn(context)) return;
        // Alarms don't survive a restart, an update or a clock change, so each of those sets it again.
        schedule(context);
        if (!MORNING.equals(intent.getAction())) return;
        PendingResult pending = goAsync();
        new Thread(() -> {
            try {
                Store.refresh(context);
                NextWidget.redraw(context);
                show(context);
            } finally {
                pending.finish();
            }
        }).start();
    }

    /** Not to the minute: Android may delay it a little to save battery, which needs no special permission. */
    static void schedule(Context context) {
        ZonedDateTime now = ZonedDateTime.now();
        ZonedDateTime at = now.toLocalDate().atTime(HOUR, 0).atZone(now.getZone());
        if (!at.isAfter(now)) at = at.plusDays(1);
        alarms(context).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at.toInstant().toEpochMilli(), morning(context));
    }

    static void cancel(Context context) {
        alarms(context).cancel(morning(context));
        notifications(context).cancelAll();
    }

    private static void show(Context context) {
        JSONObject today = Store.today(context);
        JSONObject reminder = today == null ? null : today.optJSONObject("reminder");
        if (reminder == null) return;
        JSONArray lines = reminder.optJSONArray("lines");
        if (lines == null || lines.length() == 0) return;
        Notification.InboxStyle style = new Notification.InboxStyle();
        for (int i = 0; i < lines.length(); i++) style.addLine(lines.optString(i));
        notifications(context).createNotificationChannel(
            new NotificationChannel(CHANNEL, context.getString(R.string.reminder_channel), NotificationManager.IMPORTANCE_DEFAULT)
        );
        Intent open = MainActivity.intentFor(context, reminder.optString("path", "/next"));
        notifications(context).notify(
            1,
            new Notification.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_notification)
                .setColor(context.getColor(R.color.accent))
                .setContentTitle(reminder.optString("title"))
                .setContentText(lines.optString(0))
                .setStyle(style)
                .setAutoCancel(true)
                .setContentIntent(PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE))
                .build()
        );
    }

    private static PendingIntent morning(Context context) {
        Intent intent = new Intent(context, Reminder.class).setAction(MORNING);
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_IMMUTABLE);
    }

    private static AlarmManager alarms(Context context) {
        return context.getSystemService(AlarmManager.class);
    }

    private static NotificationManager notifications(Context context) {
        return context.getSystemService(NotificationManager.class);
    }
}
