#import "NativeAudio.h"
#import <AVFoundation/AVFoundation.h>
#import <MediaPlayer/MediaPlayer.h>

static BOOL SafeKey(NSString *value) {
  static NSCharacterSet *unsafe;
  static dispatch_once_t once;
  dispatch_once(&once, ^{
    unsafe = [[NSCharacterSet
        characterSetWithCharactersInString:
            @"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_"] invertedSet];
  });
  return [value isKindOfClass:NSString.class] && value.length && value.length <= 128 &&
         [value rangeOfCharacterFromSet:unsafe].location == NSNotFound;
}
static CGFloat Bound(double value, double high) {
  return isfinite(value) ? MAX(0, MIN(value, high)) : 0;
}
static double Seconds(CMTime time) {
  double v = CMTimeGetSeconds(time);
  return isfinite(v) ? MAX(0, v) : 0;
}

@interface MediaWrite : NSObject
@property(nonatomic, copy) NSString *song, *token;
@property(nonatomic, strong) NSURL *temporary, *final;
@property(nonatomic, strong) NSFileHandle *handle;
@property(nonatomic) unsigned long long offset, size;
@end
@implementation MediaWrite
@end

@interface NativeAudio ()
@property(nonatomic, copy) NSString *bufferingTrack;
@property(nonatomic, strong) AVPlayer *player;
@property(nonatomic, strong) id clock;
@property(nonatomic, strong) NSMutableDictionary<NSString *, MediaWrite *> *writes;
@property(nonatomic, strong) NSMutableDictionary<NSString *, NSURL *> *files;
@property(nonatomic, strong) NSURL *directory;
@property(nonatomic, strong) NSArray<NSDictionary *> *queue;
@property(nonatomic, strong) NSMutableArray<NSNumber *> *shuffleHistory;
@property(nonatomic) NSInteger index;
@property(nonatomic, copy) NSString *owner, *repeatMode, *problem;
@property(nonatomic, strong) NSCache *covers;
@property(nonatomic) BOOL wantsPlay, held, online, shuffle, fade;
@property(nonatomic) double volume, fadeTime, pendingSeconds;
@property(nonatomic) BOOL resumeEnabled;
@property(nonatomic) NSInteger reportedSecond;
@property(nonatomic, strong) NSMutableDictionary *remoteTargets;
@end

@implementation NativeAudio
- (instancetype)init {
  if ((self = [super init])) {
    self.player = [AVPlayer new];
    [self.player addObserver:self forKeyPath:@"timeControlStatus"
                     options:NSKeyValueObservingOptionNew context:NULL];
    self.volume = 1;
    self.online = YES;
    self.repeatMode = @"off";
    self.queue = @[];
    self.shuffleHistory = [NSMutableArray new];
    self.index = NSNotFound;
    self.writes = [NSMutableDictionary new];
    self.files = [NSMutableDictionary new];
    self.covers = [NSCache new];
    self.covers.countLimit = 16;
    self.covers.totalCostLimit = 16 * 1024 * 1024;
    self.remoteTargets = [NSMutableDictionary new];
    __weak NativeAudio *weak = self;
    self.clock = [self.player addPeriodicTimeObserverForInterval:CMTimeMake(1, 4)
                                                           queue:dispatch_get_main_queue()
                                                      usingBlock:^(CMTime time) {
                                                        NativeAudio *s = weak;
                                                        if (!s) return;
                                                        [s applyVolume];
                                                        NSInteger second = (NSInteger)Seconds(time);
                                                        if (second != s.reportedSecond) {
                                                          s.reportedSecond = second;
                                                          if (second > 0 && second % 5 == 0)
                                                            [s savePosition];
                                                          [s report];
                                                        }
                                                      }];
    NSNotificationCenter *nc = NSNotificationCenter.defaultCenter;
    [nc addObserver:self
           selector:@selector(ended:)
               name:AVPlayerItemDidPlayToEndTimeNotification
             object:nil];
    [nc addObserver:self
           selector:@selector(itemFailed:)
               name:AVPlayerItemFailedToPlayToEndTimeNotification
             object:nil];
    [nc addObserver:self
           selector:@selector(interrupt:)
               name:AVAudioSessionInterruptionNotification
             object:AVAudioSession.sharedInstance];
    [nc addObserver:self
           selector:@selector(routeChanged:)
               name:AVAudioSessionRouteChangeNotification
             object:AVAudioSession.sharedInstance];
    [nc addObserver:self
           selector:@selector(foreground:)
               name:UIApplicationDidBecomeActiveNotification
             object:nil];
    MPRemoteCommandCenter *remote = MPRemoteCommandCenter.sharedCommandCenter;
    NSArray *commands = @[
      remote.playCommand, remote.pauseCommand, remote.togglePlayPauseCommand,
      remote.nextTrackCommand, remote.previousTrackCommand, remote.changePlaybackPositionCommand
    ];
    NSArray *ops = @[ @"play", @"pause", @"toggle", @"next", @"previous", @"seek" ];
    for (NSUInteger i = 0; i < ops.count; i++) {
      MPRemoteCommand *cmd = commands[i];
      NSString *op = ops[i];
      cmd.enabled = YES;
      id target =
          [cmd addTargetWithHandler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *event) {
            double time = [event isKindOfClass:MPChangePlaybackPositionCommandEvent.class]
                              ? ((MPChangePlaybackPositionCommandEvent *)event).positionTime
                              : 0;
            dispatch_async(dispatch_get_main_queue(), ^{
              [weak transport:op value:time];
            });
            return MPRemoteCommandHandlerStatusSuccess;
          }];
      self.remoteTargets[op] = @[ cmd, target ];
    }
  }
  return self;
}
- (NSDictionary *)song {
  return self.index >= 0 && self.index < (NSInteger)self.queue.count ? self.queue[self.index] : nil;
}
- (double)duration {
  double duration = self.player.currentItem ? Seconds(self.player.currentItem.duration) : 0;
  return duration > 0 ? duration : [self.song[@"duration"] doubleValue];
}
- (void)foreground:(NSNotification *)note {
  [self report];
  [self nowPlaying];
}
- (NSString *)resumeKey {
  return [@"position:" stringByAppendingString:self.owner ?: @""];
}
- (void)savePosition {
  if (!self.resumeEnabled || !self.song || !self.player.currentItem || self.pendingSeconds > 0)
    return;
  double time = Seconds(self.player.currentTime);
  if (self.duration > 0 && time >= self.duration - .4) time = 0;
  [NSUserDefaults.standardUserDefaults setObject:@{@"id" : self.song[@"id"], @"time" : @(time)}
                                          forKey:self.resumeKey];
}
- (void)report {
  if (UIApplication.sharedApplication.applicationState == UIApplicationStateBackground) return;
  NSDictionary *song = self.song;
  NSDictionary *state = @{
    @"id" : song[@"id"] ?: @"",
    @"title" : song[@"title"] ?: @"",
    @"artist" : song[@"artist"] ?: @"",
    @"playing" : @(self.wantsPlay && !self.held),
    @"time" : @(self.pendingSeconds > 0 ? self.pendingSeconds : Seconds(self.player.currentTime)),
    @"duration" : @(self.duration),
    @"volume" : @(self.volume),
    @"shuffle" : @(self.shuffle),
    @"repeat" : self.repeatMode,
    @"error" : self.problem ?: @""
  };
  NSData *encoded = [NSJSONSerialization dataWithJSONObject:state options:0 error:nil];
  if (!encoded) return;
  NSString *json = [[NSString alloc] initWithData:encoded encoding:NSUTF8StringEncoding];
  [self.engine evaluateJavaScript:[NSString stringWithFormat:@"window.tsAudioState?.(%@)", json]
                completionHandler:nil];
}
- (void)updateListening {
  BOOL waiting = self.wantsPlay && !self.held &&
      (!self.player.currentItem || self.player.timeControlStatus == AVPlayerTimeControlStatusWaitingToPlayAtSpecifiedRate);
  NSString *track = waiting ? self.song[@"id"] : nil;
  if (track != self.bufferingTrack && ![self.bufferingTrack isEqual:track]) {
    self.bufferingTrack = track;
    if (self.bufferingChanged) self.bufferingChanged(track);
  }
  if (!self.listeningChanged) return;
  BOOL playing = self.wantsPlay && !self.held && self.player.currentItem &&
                 self.player.timeControlStatus == AVPlayerTimeControlStatusPlaying;
  NSDictionary *song = playing ? self.song : nil;
  self.listeningChanged(self.owner, song[@"title"], song[@"artist"]);
}
- (void)nowPlaying {
  [self updateListening];
  NSDictionary *song = self.song;
  if (!song) {
    MPNowPlayingInfoCenter.defaultCenter.nowPlayingInfo = nil;
    return;
  }
  NSMutableDictionary *info = [@{
    MPMediaItemPropertyTitle : song[@"title"] ?: @"Nova",
    MPMediaItemPropertyArtist : song[@"artist"] ?: @"",
    MPMediaItemPropertyPlaybackDuration : @(self.duration),
    MPNowPlayingInfoPropertyElapsedPlaybackTime : @(Seconds(self.player.currentTime)),
    MPNowPlayingInfoPropertyPlaybackRate : @(self.wantsPlay && !self.held ? 1 : 0)
  } mutableCopy];
  UIImage *cover = [self.covers objectForKey:song[@"id"]];
  if (cover)
    info[MPMediaItemPropertyArtwork] =
        [[MPMediaItemArtwork alloc] initWithBoundsSize:cover.size
                                        requestHandler:^UIImage *(CGSize size) {
                                          return cover;
                                        }];
  MPNowPlayingInfoCenter.defaultCenter.nowPlayingInfo = info;
}
- (void)setArtwork:(UIImage *)image forTrack:(NSString *)identifier {
  if (!image || !identifier) return;
  UIImage *previous = [self.covers objectForKey:identifier];
  if (previous.size.width > image.size.width) return;
  NSUInteger cost = CGImageGetBytesPerRow(image.CGImage) * CGImageGetHeight(image.CGImage);
  [self.covers setObject:image forKey:identifier cost:cost];
  if ([self.song[@"id"] isEqual:identifier]) [self nowPlaying];
}
- (void)applyVolume {
  double duration = self.duration, time = Seconds(self.player.currentTime);
  self.player.volume = self.volume * (self.fade && duration > 0 && self.fadeTime > 0
                                          ? Bound((duration - time) / self.fadeTime, 1)
                                          : 1);
}
- (void)pause {
  [self savePosition];
  self.wantsPlay = NO;
  self.held = NO;
  [self.player pause];
  [self nowPlaying];
  [self report];
}
- (void)play {
  if (!self.song) return;
  self.held = NO;
  self.wantsPlay = YES;
  NSError *error = nil;
  [AVAudioSession.sharedInstance setCategory:AVAudioSessionCategoryPlayback error:&error];
  if (![AVAudioSession.sharedInstance setActive:YES error:&error]) {
    self.problem = error.localizedDescription;
    [self pause];
    return;
  }
  if (self.player.currentItem) {
    if (self.duration > 0 && Seconds(self.player.currentTime) >= self.duration - .05)
      [self.player seekToTime:kCMTimeZero];
    [self.player play];
  } else
    [self startItem];
  [self nowPlaying];
  [self report];
}
- (void)replace:(AVPlayerItem *)item {
  AVPlayerItem *old = self.player.currentItem;
  if (old) [old removeObserver:self forKeyPath:@"status"];
  [self.player replaceCurrentItemWithPlayerItem:item];
  if (item)
    [item addObserver:self forKeyPath:@"status" options:NSKeyValueObservingOptionNew context:NULL];
}
- (void)observeValueForKeyPath:(NSString *)key
                      ofObject:(id)object
                        change:(NSDictionary *)change
                       context:(void *)context {
  dispatch_async(dispatch_get_main_queue(), ^{
    if (object == self.player && [key isEqual:@"timeControlStatus"]) {
      [self updateListening];
      return;
    }
    if (object != self.player.currentItem) return;
    if (self.player.currentItem.status == AVPlayerItemStatusFailed) {
      self.problem =
          self.player.currentItem.error.localizedDescription ?: @"Cannot play this song.";
      [self replace:nil];
      [self pause];
    } else {
      if (self.player.currentItem.status == AVPlayerItemStatusReadyToPlay &&
          self.pendingSeconds > 0) {
        double seconds = self.pendingSeconds;
        self.pendingSeconds = 0;
        if (self.duration > 0) seconds = MIN(seconds, self.duration);
        [self.player seekToTime:CMTimeMakeWithSeconds(seconds, 600)];
      }
      [self applyVolume];
      [self nowPlaying];
      [self report];
    }
  });
}
- (void)startItem {
  NSDictionary *song = self.song;
  if (!song) return;
  NSURL *url = self.files[song[@"id"]];
  if (url && ![NSFileManager.defaultManager fileExistsAtPath:url.path]) {
    [self.files removeObjectForKey:song[@"id"]];
    url = nil;
  }
  if (!url && ![song[@"local"] boolValue] && self.online) {
    NSURL *remote = [NSURL URLWithString:song[@"url"] ?: @""];
    if ([remote.scheme isEqual:@"https"]) url = remote;
  }
  [self replace:nil];
  self.problem = nil;
  self.reportedSecond = -1;
  if (url) {
    [self replace:[AVPlayerItem playerItemWithURL:url]];
    [self applyVolume];
    if (self.wantsPlay && !self.held) [self.player play];
  } else if (![song[@"local"] boolValue]) {
    self.problem = @"Download this song to play it offline.";
    self.wantsPlay = NO;
  }
  [self nowPlaying];
  [self report];
}
- (void)advance:(NSInteger)direction automatic:(BOOL)automatic {
  NSInteger count = self.queue.count;
  if (!count) return;
  if (automatic && [self.repeatMode isEqual:@"one"]) {
    [self startItem];
    return;
  }
  NSMutableArray<NSNumber *> *choices = [NSMutableArray new];
  for (NSInteger step = 1; step <= count; step++) {
    NSInteger raw = self.index + step * direction;
    if (automatic && !self.shuffle && [self.repeatMode isEqual:@"off"] && raw >= count) break;
    NSInteger index = (raw + count) % count;
    NSDictionary *item = self.queue[index];
    if (!self.online && ![item[@"local"] boolValue] && !self.files[item[@"id"]]) continue;
    if (self.shuffle && index == self.index && choices.count) continue;
    [choices addObject:@(index)];
    if (!self.shuffle) break;
  }
  if (!choices.count) {
    [self pause];
    return;
  }
  self.pendingSeconds = 0;
  NSNumber *next = nil;
  if (self.shuffle && direction < 0) {
    while (self.shuffleHistory.count && !next) {
      NSNumber *played = self.shuffleHistory.lastObject;
      [self.shuffleHistory removeLastObject];
      if ([choices containsObject:played]) next = played;
    }
  } else if (self.shuffle) {
    [self.shuffleHistory addObject:@(self.index)];
    if (self.shuffleHistory.count > 256) [self.shuffleHistory removeObjectAtIndex:0];
  }
  self.index = (next ?: choices[self.shuffle ? arc4random_uniform((uint32_t)choices.count) : 0])
                   .integerValue;
  self.wantsPlay = YES;
  self.held = NO;
  [self replace:nil];
  [self play];
}
- (void)ended:(NSNotification *)note {
  if (note.object == self.player.currentItem && self.wantsPlay) [self advance:1 automatic:YES];
}
- (void)itemFailed:(NSNotification *)note {
  if (note.object == self.player.currentItem) {
    self.problem = @"Playback interrupted. Tap Play to retry.";
    [self replace:nil];
    [self pause];
  }
}
- (void)interrupt:(NSNotification *)note {
  NSDictionary *info = note.userInfo;
  dispatch_async(dispatch_get_main_queue(), ^{
    if ([info[AVAudioSessionInterruptionTypeKey] unsignedIntegerValue] ==
        AVAudioSessionInterruptionTypeBegan) {
      self.held = self.wantsPlay;
      [self.player pause];
      [self nowPlaying];
      [self report];
    } else if (self.held) {
      self.held = NO;
      if (self.wantsPlay && ([info[AVAudioSessionInterruptionOptionKey] unsignedIntegerValue] &
                             AVAudioSessionInterruptionOptionShouldResume))
        [self play];
      else
        [self pause];
    }
  });
}
- (void)routeChanged:(NSNotification *)note {
  if ([note.userInfo[AVAudioSessionRouteChangeReasonKey] unsignedIntegerValue] ==
      AVAudioSessionRouteChangeReasonOldDeviceUnavailable)
    dispatch_async(dispatch_get_main_queue(), ^{
      [self pause];
    });
}
- (void)transport:(NSString *)op value:(double)value {
  if ([op isEqual:@"pause"] || ([op isEqual:@"toggle"] && self.wantsPlay)) {
    [self pause];
    return;
  }
  if ([op isEqual:@"play"] || [op isEqual:@"toggle"]) {
    [self play];
    return;
  }
  if ([op isEqual:@"next"]) {
    [self advance:1 automatic:NO];
    return;
  }
  if ([op isEqual:@"skipBack"]) {
    [self advance:-1 automatic:NO];
    return;
  }
  if ([op isEqual:@"previous"]) {
    if (Seconds(self.player.currentTime) > 3)
      [self transport:@"seek" value:0];
    else
      [self advance:-1 automatic:NO];
    return;
  }
  if ([op isEqual:@"seek"]) {
    if (self.player.currentItem)
      [self.player seekToTime:CMTimeMakeWithSeconds(Bound(value, self.duration), 600)
            completionHandler:^(BOOL done) {
              if (done) {
                [self nowPlaying];
                [self report];
              }
            }];
    return;
  }
  if ([op isEqual:@"volume"]) self.volume = Bound(value, 1);
  if ([op isEqual:@"shuffle"]) {
    self.shuffle = !self.shuffle;
    [self.shuffleHistory removeAllObjects];
  }
  if ([op isEqual:@"repeat"])
    self.repeatMode = [self.repeatMode isEqual:@"off"]   ? @"all"
                      : [self.repeatMode isEqual:@"all"] ? @"one"
                                                         : @"off";
  [self applyVolume];
  [self nowPlaying];
  [self report];
  if (self.owner)
    [NSUserDefaults.standardUserDefaults setObject:@{
      @"volume" : @(self.volume),
      @"shuffle" : @(self.shuffle),
      @"repeat" : self.repeatMode
    }
                                            forKey:[@"audio:" stringByAppendingString:self.owner]];
}
- (void)discard:(MediaWrite *)write {
  if (!write) return;
  [write.handle closeFile];
  [NSFileManager.defaultManager removeItemAtURL:write.temporary error:nil];
  [self.writes removeObjectForKey:write.token];
}
- (void)useScope:(NSString *)owner {
  if ([owner isEqual:self.owner]) {
    [self report];
    return;
  }
  self.wantsPlay = NO;
  self.held = NO;
  [self.player pause];
  [self replace:nil];
  self.queue = @[];
  self.index = NSNotFound;
  self.owner = owner;
  self.pendingSeconds = 0;
  self.resumeEnabled = NO;
  self.problem = nil;
  for (MediaWrite *w in self.writes.allValues) [self discard:w];
  [self.files removeAllObjects];
  [self.covers removeAllObjects];
  NSDictionary *prefs = [NSUserDefaults.standardUserDefaults
      dictionaryForKey:[@"audio:" stringByAppendingString:owner]];
  self.volume = prefs[@"volume"] ? Bound([prefs[@"volume"] doubleValue], 1) : 1;
  self.shuffle = [prefs[@"shuffle"] boolValue];
  self.repeatMode = prefs[@"repeat"] ?: @"off";
  NSFileManager *fm = NSFileManager.defaultManager;
  NSURL *root = [[fm URLsForDirectory:NSCachesDirectory inDomains:NSUserDomainMask].firstObject
      URLByAppendingPathComponent:@"TikSongPlayback"];
  self.directory = [root URLByAppendingPathComponent:owner.length ? owner : @"guest"];
  [fm createDirectoryAtURL:self.directory
      withIntermediateDirectories:YES
                       attributes:@{
                         NSFileProtectionKey : NSFileProtectionCompleteUntilFirstUserAuthentication
                       }
                            error:nil];
  for (NSURL *url in [fm contentsOfDirectoryAtURL:self.directory
                       includingPropertiesForKeys:nil
                                          options:0
                                            error:nil]) {
    if ([url.pathExtension isEqual:@"partial"])
      [fm removeItemAtURL:url error:nil];
    else if (SafeKey(url.URLByDeletingPathExtension.lastPathComponent))
      self.files[url.URLByDeletingPathExtension.lastPathComponent] = url;
  }
  [self nowPlaying];
  [self report];
}
- (NSDictionary *)handle:(NSDictionary *)m error:(NSString **)error {
  NSString *op = m[@"op"], *identifier = m[@"id"];
  if ([op isEqual:@"scope"]) {
    NSString *owner = m[@"owner"];
    if (![owner isEqual:@""] && !SafeKey(owner)) {
      *error = @"Invalid account";
      return nil;
    }
    [self useScope:owner];
    return @{};
  }
  if (m[@"owner"] && ![self.owner isEqual:m[@"owner"]]) {
    *error = @"Account changed";
    return nil;
  }
  if ([op isEqual:@"resumePreference"]) {
    self.resumeEnabled = [m[@"enabled"] boolValue];
    if (!self.resumeEnabled) {
      self.pendingSeconds = 0;
      [NSUserDefaults.standardUserDefaults removeObjectForKey:self.resumeKey];
      return @{};
    }
    NSDictionary *point = [NSUserDefaults.standardUserDefaults dictionaryForKey:self.resumeKey];
    return @{@"id" : point[@"id"] ?: @""};
  }
  if ([op isEqual:@"halt"]) {
    self.queue = @[];
    self.index = NSNotFound;
    [self replace:nil];
    [self pause];
    return @{};
  }
  if ([op isEqual:@"network"]) {
    self.online = [m[@"online"] boolValue];
    return @{};
  }
  if ([op isEqual:@"fade"]) {
    self.fade = [m[@"enabled"] boolValue];
    self.fadeTime = Bound([m[@"seconds"] doubleValue], 30);
    [self applyVolume];
    return @{};
  }
  if ([op isEqual:@"has"]) {
    NSURL *url = identifier ? self.files[identifier] : nil;
    BOOL ready = url && [NSFileManager.defaultManager fileExistsAtPath:url.path];
    if (url && !ready) [self.files removeObjectForKey:identifier];
    return @{@"ready" : @(ready)};
  }
  if ([op isEqual:@"forget"] && SafeKey(identifier)) {
    for (MediaWrite *w in self.writes.allValues)
      if ([w.song isEqual:identifier]) [self discard:w];
    NSURL *url = self.files[identifier];
    if (url) [NSFileManager.defaultManager removeItemAtURL:url error:nil];
    [self.files removeObjectForKey:identifier];
    // The active queue predates this removal. Don't keep waiting for a local
    // file on a subsequent skip, or select the removed song while offline.
    NSMutableArray *updated = nil;
    for (NSUInteger i = 0; i < self.queue.count; i++) {
      NSDictionary *item = self.queue[i];
      if (![item[@"id"] isEqual:identifier] || ![item[@"local"] boolValue]) continue;
      if (!updated) updated = [self.queue mutableCopy];
      NSMutableDictionary *remote = [item mutableCopy];
      remote[@"local"] = @NO;
      updated[i] = remote;
    }
    if (updated) self.queue = [updated copy];
    return @{};
  }
  if ([op isEqual:@"begin"]) {
    if (!SafeKey(identifier) || !self.directory) {
      *error = @"Invalid song";
      return nil;
    }
    if (self.files[identifier]) return @{@"ready" : @YES};
    MediaWrite *w = [MediaWrite new];
    w.song = identifier;
    w.size = [m[@"size"] unsignedLongLongValue];
    w.token = NSUUID.UUID.UUIDString;
    NSString *ext = [m[@"path"] pathExtension].lowercaseString;
    if (![@[ @"mp3", @"m4a", @"aac", @"wav", @"flac", @"ogg", @"opus", @"aiff", @"webm", @"mp4" ]
            containsObject:ext]) {
      NSDictionary *exts = @{
        @"audio/mp4" : @"m4a",
        @"audio/wav" : @"wav",
        @"audio/x-wav" : @"wav",
        @"audio/flac" : @"flac",
        @"audio/aac" : @"aac",
        @"audio/ogg" : @"ogg"
      };
      ext = exts[m[@"mime"] ?: @""] ?: @"mp3";
    }
    w.final = [self.directory
        URLByAppendingPathComponent:[identifier stringByAppendingPathExtension:ext]];
    w.temporary = [self.directory
        URLByAppendingPathComponent:[w.token stringByAppendingPathExtension:@"partial"]];
    if (!w.size ||
        ![NSFileManager.defaultManager
            createFileAtPath:w.temporary.path
                    contents:nil
                  attributes:@{
                    NSFileProtectionKey : NSFileProtectionCompleteUntilFirstUserAuthentication
                  }]) {
      *error = @"Cannot prepare local audio";
      return nil;
    }
    w.handle = [NSFileHandle fileHandleForWritingToURL:w.temporary error:nil];
    if (!w.handle) {
      *error = @"Cannot open local audio";
      return nil;
    }
    self.writes[w.token] = w;
    return @{@"token" : w.token};
  }
  if (m[@"token"]) {
    MediaWrite *w = self.writes[m[@"token"]];
    if (!w) {
      *error = @"Download changed";
      return nil;
    }
    if ([op isEqual:@"abort"]) {
      [self discard:w];
      return @{};
    }
    if ([op isEqual:@"chunk"]) {
      NSString *text = m[@"data"];
      NSData *bytes =
          text.length <= 270000 ? [[NSData alloc] initWithBase64EncodedString:text options:0] : nil;
      if (!bytes.length || w.offset != [m[@"offset"] unsignedLongLongValue] ||
          bytes.length > w.size - w.offset) {
        *error = @"Incomplete audio";
        return nil;
      }
      NSError *failure = nil;
      if (![w.handle writeData:bytes error:&failure]) {
        *error = failure.localizedDescription ?: @"Could not write audio";
        return nil;
      }
      w.offset += bytes.length;
      return @{};
    }
    if ([op isEqual:@"finish"]) {
      if (w.offset != w.size) {
        *error = @"Incomplete download";
        return nil;
      }
      [w.handle closeFile];
      w.handle = nil;
      NSError *failure = nil;
      if (![NSFileManager.defaultManager moveItemAtURL:w.temporary toURL:w.final error:&failure]) {
        *error = failure.localizedDescription;
        return nil;
      }
      self.files[w.song] = w.final;
      [self.writes removeObjectForKey:w.token];
      if ([self.song[@"id"] isEqual:w.song] && !self.player.currentItem) [self startItem];
      return @{};
    }
  }
  if ([op isEqual:@"queue"] || [op isEqual:@"restoreQueue"]) {
    BOOL restore = [op isEqual:@"restoreQueue"];
    if (restore && (self.queue.count || !self.resumeEnabled)) return @{};
    NSArray *items = m[@"tracks"];
    if (![items isKindOfClass:NSArray.class]) return @{};
    NSInteger index = 0;
    for (NSDictionary *item in items) {
      if ([item[@"id"] isEqual:identifier]) break;
      index++;
    }
    if (index < (NSInteger)items.count) {
      [self.shuffleHistory removeAllObjects];
      self.queue = items;
      self.index = index;
      self.wantsPlay = !restore;
      self.held = NO;
      self.pendingSeconds = 0;
      [self replace:nil];
      if (restore) {
        NSDictionary *point = [NSUserDefaults.standardUserDefaults dictionaryForKey:self.resumeKey];
        if ([identifier isEqual:point[@"id"]]) self.pendingSeconds = [point[@"time"] doubleValue];
        [self startItem];
      } else
        [self play];
    }
  } else if ([op isEqual:@"failed"]) {
    if ([self.song[@"id"] isEqual:identifier] && !self.player.currentItem) {
      self.problem = @"Couldn’t open the downloaded song.";
      [self pause];
    }
  } else
    [self transport:op value:[(m[@"time"] ?: m[@"volume"]) doubleValue]];
  return @{};
}
- (void)userContentController:(WKUserContentController *)controller
      didReceiveScriptMessage:(WKScriptMessage *)message
                 replyHandler:(void (^)(id, NSString *))reply {
  WKSecurityOrigin *origin = message.frameInfo.securityOrigin;
  if (message.webView != self.engine || !message.frameInfo.mainFrame ||
      ![origin.protocol isEqual:@"https"] || ![origin.host isEqual:@"tiksong.lovable.app"] ||
      ![message.body isKindOfClass:NSDictionary.class]) {
    reply(nil, @"Unavailable");
    return;
  }
  NSString *error = nil;
  NSDictionary *result = [self handle:message.body error:&error];
  reply(result, error);
}
- (void)dealloc {
  [NSNotificationCenter.defaultCenter removeObserver:self];
  [_player removeObserver:self forKeyPath:@"timeControlStatus"];
  if (_clock) [_player removeTimeObserver:_clock];
  if (_player.currentItem) [_player.currentItem removeObserver:self forKeyPath:@"status"];
  for (NSArray *pair in _remoteTargets.allValues) [pair[0] removeTarget:pair[1]];
  for (MediaWrite *w in _writes.allValues) [self discard:w];
}
@end
