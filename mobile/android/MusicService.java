package app.tiksong.player;

import android.app.*;
import android.content.*;
import android.media.*;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.*;

public final class MusicService extends Service {
    private static final String CHANNEL = "playback";
    private static final int NOTICE = 21;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable expire = this::stopSelf;
    private MusicHost host;
    private MediaSession session;
    private String previousMode;
    private final BroadcastReceiver unplugged = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) command("pause");
        }
    };
    @Override public void onCreate() {
        super.onCreate();
        getSystemService(NotificationManager.class).createNotificationChannel(
            new NotificationChannel(CHANNEL, "Music playback", NotificationManager.IMPORTANCE_LOW));
        session = new MediaSession(this, "TikSong");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { command("play"); }
            @Override public void onPause() { command("pause"); }
            @Override public void onStop() { command("pause"); stopSelf(); }
            @Override public void onSkipToNext() { command("next"); }
            @Override public void onSkipToPrevious() { command("previous"); }
        }, main);
        session.setSessionActivity(openApp());
        IntentFilter filter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(unplugged, filter, Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(unplugged, filter);
    }
    @Override public int onStartCommand(Intent intent, int flags, int id) {
        host = MusicHost.current;
        if (host != null) { host.service = this; host.requested = false; }
        // Promote even if a rapid pause/navigation overtook the original start request.
        startForeground(NOTICE, notification());
        if (host == null) { stopSelf(); return START_NOT_STICKY; }
        session.setActive(true);
        refresh(true);
        if (intent != null && "stop".equals(intent.getAction())) {
            command("pause");
            stopSelf();
        } else if (intent != null && intent.getAction() != null) command(intent.getAction());
        return START_NOT_STICKY;
    }
    private void command(String action) { if (host != null) host.command(action); }
    private PendingIntent openApp() {
        return PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE);
    }
    private PendingIntent actionIntent(String action) {
        return PendingIntent.getService(this, 0, new Intent(this, MusicService.class).setAction(action),
            PendingIntent.FLAG_IMMUTABLE);
    }
    private Notification.Action button(String action, int icon, String label) {
        return new Notification.Action.Builder(icon, label, actionIntent(action)).build();
    }
    private Notification notification() {
        boolean playing = host != null && "playing".equals(host.mode);
        return new Notification.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_media_play).setContentIntent(openApp()).setDeleteIntent(actionIntent("stop"))
            .setContentTitle(host == null || host.title.isEmpty() ? "TikSong" : host.title)
            .setContentText(host == null ? "" : host.artist).setLargeIcon(host == null ? null : host.cover)
            .setOnlyAlertOnce(true).setShowWhen(false).setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(button("previous", android.R.drawable.ic_media_previous, "Previous"))
            .addAction(button(playing ? "pause" : "play", playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play, playing ? "Pause" : "Play"))
            .addAction(button("next", android.R.drawable.ic_media_next, "Next"))
            .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2))
            .build();
    }
    void refresh(boolean changed) {
        boolean playing = "playing".equals(host.mode);
        session.setPlaybackState(new PlaybackState.Builder().setActions(PlaybackState.ACTION_PLAY |
            PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP |
            PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS)
            .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, host.position, playing ? 1f : 0f)
            .build());
        if (changed) {
            MediaMetadata.Builder metadata = new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, host.title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, host.artist).putLong(MediaMetadata.METADATA_KEY_DURATION, host.duration);
            if (host.cover != null) metadata.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, host.cover);
            session.setMetadata(metadata.build());
            getSystemService(NotificationManager.class).notify(NOTICE, notification());
        }
        if (!host.mode.equals(previousMode)) {
            previousMode = host.mode;
            main.removeCallbacks(expire);
            if ("ended".equals(host.mode)) main.postDelayed(expire, 1500);
            else if ("starting".equals(host.mode)) main.postDelayed(expire, 60000);
            // A call may last longer than the idle timeout. Keep the queue available for focus gain.
            else if ("paused".equals(host.mode)) main.postDelayed(expire, 10 * 60 * 1000L);
        }
    }
    @Override public void onDestroy() {
        main.removeCallbacks(expire);
        unregisterReceiver(unplugged);
        session.release();
        stopForeground(STOP_FOREGROUND_REMOVE);
        if (host != null) { host.service = null; host.disposeIfIdle(); }
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent) { return null; }
}
