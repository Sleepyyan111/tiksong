#import "DiscordPresence.h"
#import <Security/Security.h>
#import <UIKit/UIKit.h>
#define DISCORDPP_IMPLEMENTATION
#include <discord_partner_sdk/discordpp.h>
#include <memory>

using Client = discordpp::Client;

static NSDictionary *tokenQuery(NSString *account) {
  return @{(__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
           (__bridge id)kSecAttrService: @"app.tiksong.player.discord",
           (__bridge id)kSecAttrAccount: account};
}

static NSString *readToken(NSString *account) {
  NSMutableDictionary *query = [tokenQuery(account) mutableCopy];
  query[(__bridge id)kSecReturnData] = @YES;
  CFTypeRef data = NULL;
  if (SecItemCopyMatching((__bridge CFDictionaryRef)query, &data) != errSecSuccess) return nil;
  return [[NSString alloc] initWithData:CFBridgingRelease(data) encoding:NSUTF8StringEncoding];
}

static BOOL saveToken(NSString *account, NSString *token) {
  NSMutableDictionary *query = [tokenQuery(account) mutableCopy];
  NSDictionary *changes = @{(__bridge id)kSecValueData: [token dataUsingEncoding:NSUTF8StringEncoding],
                            (__bridge id)kSecAttrAccessible:
                                (__bridge id)kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly};
  OSStatus status = SecItemUpdate((__bridge CFDictionaryRef)query, (__bridge CFDictionaryRef)changes);
  if (status != errSecItemNotFound) return status == errSecSuccess;
  [query addEntriesFromDictionary:changes];
  return SecItemAdd((__bridge CFDictionaryRef)query, NULL) == errSecSuccess;
}

// Bound UTF-8 bytes without cutting emoji or other composed characters.
static NSString *activityLine(NSString *title, NSString *artist) {
  if (!title.length) return nil;
  NSString *line = artist.length ? [NSString stringWithFormat:@"%@ - %@", title, artist] : title;
  if ([line rangeOfComposedCharacterSequenceAtIndex:0].length == line.length)
    line = [@"♪ " stringByAppendingString:line];
  if ([line lengthOfBytesUsingEncoding:NSUTF8StringEncoding] <= 128) return line;
  __block NSUInteger bytes = 0, end = 0;
  [line enumerateSubstringsInRange:NSMakeRange(0, line.length)
                           options:NSStringEnumerationByComposedCharacterSequences
                        usingBlock:^(NSString *part, NSRange range, NSRange enclosing, BOOL *stop) {
    bytes += [part lengthOfBytesUsingEncoding:NSUTF8StringEncoding];
    if (bytes > 125) *stop = YES;
    else end = NSMaxRange(range);
  }];
  return [[line substringToIndex:end] stringByAppendingString:@"…"];
}

@interface NovaDiscordPresence ()
- (Client::TokenExchangeCallback)tokenCallback;
@end

@implementation NovaDiscordPresence {
  std::shared_ptr<Client> _client;
  uint64_t _appID;
  NSUInteger _session;
  NSTimer *_timer;
  NSString *_account, *_playbackAccount, *_track, *_sent, *_error;
  NSString *_displayedStatus, *_displayedButton;
  BOOL _enabled, _linking, _ready, _sending, _connectRequested;
  NSTimeInterval _nextUpdate;
}

- (instancetype)init {
  if ((self = [super init])) {
    _appID = [[[NSBundle mainBundle] objectForInfoDictionaryKey:@"NovaDiscordApplicationID"] longLongValue];
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(enteredBackground:)
        name:UIApplicationDidEnterBackgroundNotification object:nil];
  }
  return self;
}
- (void)changed {
  NSString *status = self.statusText, *button = self.buttonTitle;
  if ([status isEqual:_displayedStatus] && [button isEqual:_displayedButton]) return;
  _displayedStatus = status;
  _displayedButton = button;
  if (self.settingsChanged) self.settingsChanged();
}
- (NSString *)buttonTitle { return _enabled ? @"Disconnect" : _linking ? @"Cancel" : @"Connect"; }
- (NSString *)statusText {
  if (_error) return _error;
  if (_linking) return @"Waiting for Discord…";
  if (!_enabled) return @"Share the song and artist on your Discord profile.";
  if (!_track.length || ![_account isEqual:_playbackAccount]) return @"Connected · Playback paused";
  return _ready && [_sent isEqual:_track] ? @"Sharing now playing" : @"Connecting to Discord…";
}
- (NSString *)enabledKey { return [@"discord-sharing:" stringByAppendingString:_account]; }
- (void)closeSession {
  _session++;
  [_timer invalidate];
  _timer = nil;
  if (_client) {
    if (_linking) _client->AbortAuthorize();
    if (_ready) _client->ClearRichPresence();
    _client->Disconnect();
    _client.reset();
  }
  _ready = _linking = _sending = _connectRequested = NO;
  _sent = nil;
  _nextUpdate = 0;
}
- (void)useAccount:(NSString *)account {
  if ([_account isEqual:account] || (!_account && !account.length)) return;
  [self closeSession];
  _account = account.length ? [account copy] : nil;
  _error = nil;
  _enabled = _account && [NSUserDefaults.standardUserDefaults boolForKey:[self enabledKey]];
  [self syncPlayback];
}
- (void)enteredBackground:(NSNotification *)note {
  if (!_linking && !(_track.length && [_account isEqual:_playbackAccount])) [self closeSession];
}
- (void)updatePlaybackForAccount:(NSString *)account title:(NSString *)title artist:(NSString *)artist {
  NSString *line = activityLine(title, artist);
  if ([_playbackAccount isEqual:account] && (_track == line || [_track isEqual:line])) return;
  _playbackAccount = [account copy];
  _track = line;
  [self syncPlayback];
  [self changed];
}
- (void)syncPlayback {
  if (!_enabled || !_account) return;
  if (!_track.length || ![_account isEqual:_playbackAccount]) {
    if (_ready) _client->ClearRichPresence();
    _sent = nil;
    if (_client && !_linking) {
      NSUInteger generation = _session;
      // Reuse the connection when AVPlayer briefly waits between two tracks.
      dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 3 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        if (generation == self->_session && !self->_linking &&
            !(self->_track.length && [self->_account isEqual:self->_playbackAccount]))
          [self closeSession];
      });
    }
    return;
  }
  if (!_client) [self startSession:NO];
}
- (void)toggleSharing {
  if (!_account) return;
  if (_enabled || _linking) {
    [NSUserDefaults.standardUserDefaults removeObjectForKey:[self enabledKey]];
    SecItemDelete((__bridge CFDictionaryRef)tokenQuery(_account));
    _enabled = NO;
    _error = nil;
    [self closeSession];
  } else [self startSession:YES];
  [self changed];
}
- (void)failure:(NSString *)message relink:(BOOL)relink {
  [self closeSession];
  _error = message;
  if (relink && _account) {
    _enabled = NO;
    [NSUserDefaults.standardUserDefaults removeObjectForKey:[self enabledKey]];
    SecItemDelete((__bridge CFDictionaryRef)tokenQuery(_account));
  } else if (_enabled) {
    NSUInteger generation = _session;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 30 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
      if (self->_session == generation) [self syncPlayback];
    });
  }
  [self changed];
}
- (void)pump {
  auto keepAlive = _client;
  discordpp::RunCallbacks();
  if (!keepAlive || keepAlive != _client || !_ready || _sending || !_enabled || !_track.length ||
      ![_account isEqual:_playbackAccount] || [_sent isEqual:_track] ||
      NSProcessInfo.processInfo.systemUptime < _nextUpdate) return;
  NSString *line = _track;
  discordpp::Activity activity;
  activity.SetName("Nova");
  activity.SetType(discordpp::ActivityTypes::Listening);
  // Keep the listening card's title and subtitle separate from the compact status.
  activity.SetDetails("Nova");
  activity.SetState(line.UTF8String);
  activity.SetStatusDisplayType(discordpp::StatusDisplayTypes::Name);
  discordpp::ActivityAssets assets;
  assets.SetLargeImage("https://cdn.discordapp.com/app-icons/1581002436875653192/acffd9056cfb458ede9520c24f24b49a.png?size=512");
  activity.SetAssets(assets);
  _sending = YES;
  NSUInteger generation = _session;
  __weak NovaDiscordPresence *weak = self;
  _client->UpdateRichPresence(activity, [weak, generation, line](discordpp::ClientResult result) {
    NovaDiscordPresence *self = weak;
    if (!self || generation != self->_session) return;
    self->_sending = NO;
    if (!self->_track.length || ![self->_account isEqual:self->_playbackAccount]) {
      self->_client->ClearRichPresence();
      self->_sent = nil;
    } else if (result.Successful()) {
      self->_sent = line;
      self->_error = nil;
    } else self->_error = @"Discord couldn’t update your activity. Retrying…";
    self->_nextUpdate = NSProcessInfo.processInfo.systemUptime +
        (result.Successful() ? 1 : MAX(5, result.RetryAfter()));
    [self changed];
  });
}
- (void)startSession:(BOOL)interactive {
  [self closeSession];
  _error = nil;
  _linking = interactive;
  NSUInteger generation = _session;
  _client = std::make_shared<Client>();
  _client->SetEngineManagedAudioSession(true);
  _client->SetApplicationId(_appID);
  __weak NovaDiscordPresence *weak = self;
  _client->SetStatusChangedCallback([weak, generation](Client::Status status, Client::Error, int32_t) {
    NovaDiscordPresence *self = weak;
    if (!self || generation != self->_session) return;
    self->_ready = status == Client::Status::Ready;
    self->_sent = nil;
    if (status == Client::Status::Disconnected && self->_connectRequested) {
      [self failure:@"Discord disconnected. Reconnecting during playback…" relink:NO];
    } else {
      if (self->_ready) [self syncPlayback];
      [self changed];
    }
  });
  _client->SetTokenExpirationCallback([weak, generation]() {
    NovaDiscordPresence *self = weak;
    if (self && generation == self->_session) [self refresh];
  });
  _timer = [NSTimer timerWithTimeInterval:.20 repeats:YES block:^(NSTimer *timer) { [weak pump]; }];
  _timer.tolerance = .05;
  [NSRunLoop.mainRunLoop addTimer:_timer forMode:NSRunLoopCommonModes];
  if (!interactive) { [self refresh]; return; }
  auto verifier = _client->CreateAuthorizationCodeVerifier();
  discordpp::AuthorizationArgs args;
  args.SetClientId(_appID);
  args.SetScopes(Client::GetDefaultPresenceScopes());
  args.SetCodeChallenge(verifier.Challenge());
  _client->Authorize(args, [weak, generation, verifier](auto result, auto code, auto redirect) {
    NovaDiscordPresence *self = weak;
    if (!self || generation != self->_session) return;
    if (!result.Successful()) {
      [self failure:@"Discord sign-in didn’t finish. Tap Connect to try again." relink:NO];
      return;
    }
    self->_client->GetToken(self->_appID, code, verifier.Verifier(), redirect, [self tokenCallback]);
  });
}
- (Client::TokenExchangeCallback)tokenCallback {
  NSUInteger generation = _session;
  __weak NovaDiscordPresence *weak = self;
  return [weak, generation](auto result, auto access, auto refresh, auto type, int32_t, auto) {
    NovaDiscordPresence *self = weak;
    if (!self || generation != self->_session) return;
    if (!result.Successful()) {
      int status = static_cast<int>(result.Status());
      BOOL invalid = status == 400 || status == 401;
      [self failure:invalid ? @"Connect your Discord account again." : @"Couldn’t reach Discord."
             relink:invalid];
      return;
    }
    std::string_view token = refresh;
    NSString *saved = [[NSString alloc] initWithBytes:token.data() length:token.size()
                                              encoding:NSUTF8StringEncoding];
    if (!saved.length || !saveToken(self->_account, saved)) {
      [self failure:@"Couldn’t save the Discord connection on this device." relink:YES];
      return;
    }
    self->_enabled = YES;
    self->_linking = NO;
    [NSUserDefaults.standardUserDefaults setBool:YES forKey:[self enabledKey]];
    self->_client->UpdateToken(type, access, [weak, generation](auto result) {
      NovaDiscordPresence *self = weak;
      if (!self || generation != self->_session) return;
      if (!result.Successful()) { [self failure:@"Discord couldn’t sign in." relink:NO]; return; }
      if (!self->_ready && !self->_connectRequested) {
        self->_connectRequested = YES;
        self->_client->Connect();
      }
      [self changed];
    });
    [self changed];
  };
}
- (void)refresh {
  NSString *token = readToken(_account);
  if (!token.length) { [self failure:@"Connect your Discord account again." relink:YES]; return; }
  _client->RefreshToken(_appID, token.UTF8String, [self tokenCallback]);
}
- (void)dealloc {
  [NSNotificationCenter.defaultCenter removeObserver:self];
  [self closeSession];
}
@end
