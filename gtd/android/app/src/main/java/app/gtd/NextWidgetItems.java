package app.gtd;

import android.content.Intent;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;
import org.json.JSONArray;
import org.json.JSONObject;

/** The widget's rows. */
public class NextWidgetItems extends RemoteViewsService {

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new Rows();
    }

    private class Rows implements RemoteViewsFactory {

        private JSONArray tasks = new JSONArray();

        @Override
        public void onDataSetChanged() {
            JSONObject today = Store.today(NextWidgetItems.this);
            JSONArray next = today == null ? null : today.optJSONArray("next");
            tasks = next == null ? new JSONArray() : next;
        }

        @Override
        public int getCount() {
            return tasks.length();
        }

        @Override
        public RemoteViews getViewAt(int position) {
            RemoteViews row = new RemoteViews(getPackageName(), R.layout.next_widget_item);
            JSONObject task = tasks.optJSONObject(position);
            if (task == null) return row;
            row.setTextViewText(R.id.task, task.optString("title"));
            String context = task.isNull("context") ? "" : task.optString("context");
            row.setTextViewText(R.id.context, context);
            row.setViewVisibility(R.id.context, context.isEmpty() ? View.GONE : View.VISIBLE);
            row.setOnClickFillInIntent(R.id.row, new Intent().putExtra(MainActivity.PATH, "/tasks/" + task.optString("id")));
            return row;
        }

        @Override
        public RemoteViews getLoadingView() {
            return null;
        }

        @Override
        public int getViewTypeCount() {
            return 1;
        }

        @Override
        public long getItemId(int position) {
            return position;
        }

        @Override
        public boolean hasStableIds() {
            return false;
        }

        @Override
        public void onCreate() {}

        @Override
        public void onDestroy() {}
    }
}
