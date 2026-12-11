#import "TrackLinks.h"
#import "ShareInbox.h"
#import <UIKit/UIKit.h>

// Only public, canonical track links can enter this bridge. The browser engine
// receives display metadata and availability, never the provider's page scripts.
static NSString *TrackURL(NSString *raw) {
  if (![raw isKindOfClass:NSString.class] || raw.length > 2000)
    return nil;
  NSString *link = TikSongSharedLink(raw);
  NSString *host = [NSURL URLWithString:link ?: @""].host;
  if (![@[ @"open.spotify.com", @"spotify.link", @"soundcloud.com", @"on.soundcloud.com" ]
          containsObject:host ?: @""])
    return nil;
  return link;
}

static void SoundCloudDetails(NSString *html, NSMutableDictionary *info) {
  NSRange start = [html rangeOfString:@"window.__sc_hydration = "];
  if (start.location == NSNotFound)
    return;
  NSRange tail = NSMakeRange(NSMaxRange(start), html.length - NSMaxRange(start));
  NSRange end = [html rangeOfString:@";</script>" options:0 range:tail];
  if (end.location == NSNotFound)
    return;
  NSString *json =
      [html substringWithRange:NSMakeRange(tail.location, end.location - tail.location)];
  id items = [NSJSONSerialization JSONObjectWithData:[json dataUsingEncoding:NSUTF8StringEncoding]
                                             options:0
                                               error:nil];
  if (![items isKindOfClass:NSArray.class])
    return;
  for (id item in items) {
    if (![item isKindOfClass:NSDictionary.class] || ![item[@"hydratable"] isEqual:@"sound"])
      continue;
    NSDictionary *track = item[@"data"];
    if (![track isKindOfClass:NSDictionary.class])
      return;
    if ([track[@"title"] isKindOfClass:NSString.class])
      info[@"title"] = track[@"title"];
    NSDictionary *user = track[@"user"];
    if ([user isKindOfClass:NSDictionary.class] && [user[@"username"] isKindOfClass:NSString.class])
      info[@"artist"] = user[@"username"];
    NSNumber *duration = track[@"full_duration"];
    if (![duration isKindOfClass:NSNumber.class])
      duration = track[@"duration"];
    if ([duration isKindOfClass:NSNumber.class])
      info[@"duration"] = @(duration.doubleValue / 1000.);
    info[@"downloadable"] = @([track[@"downloadable"] isEqual:@YES]);
    NSDictionary *media = track[@"media"];
    NSArray *formats = [media isKindOfClass:NSDictionary.class] ? media[@"transcodings"] : nil;
    BOOL restricted = [track[@"policy"] isEqual:@"SNIP"] || [track[@"policy"] isEqual:@"BLOCK"] ||
                      [track[@"streamable"] isEqual:@NO];
    if ([formats isKindOfClass:NSArray.class] && formats.count) {
      BOOL supported = NO;
      for (id entry in formats) {
        if (![entry isKindOfClass:NSDictionary.class] || [entry[@"snipped"] isEqual:@YES])
          continue;
        NSDictionary *format = entry[@"format"];
        if (![format isKindOfClass:NSDictionary.class])
          continue;
        NSString *protocol = format[@"protocol"];
        if ([protocol isEqual:@"progressive"] || [protocol isEqual:@"hls"])
          supported = YES;
      }
      restricted |= !supported;
    }
    info[@"restricted"] = @(restricted);
    break;
  }
}

static void ReadTrack(NSURLSession *session, NSString *link, BOOL embed,
                      void (^reply)(id, NSString *)) {
  BOOL spotify =
      [link hasPrefix:@"https://open.spotify.com/"] || [link hasPrefix:@"https://spotify.link/"];
  NSURLComponents *url = [NSURLComponents componentsWithString:link];
  if (embed) {
    url = [NSURLComponents componentsWithString:@"https://open.spotify.com/oembed"];
    url.queryItems = @[ [NSURLQueryItem queryItemWithName:@"url" value:link] ];
  }
  NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:url.URL];
  request.timeoutInterval = 9;
  [request setValue:@"en" forHTTPHeaderField:@"Accept-Language"];
  [request setValue:embed ? @"application/json" : @"text/html" forHTTPHeaderField:@"Accept"];
  [[session
      dataTaskWithRequest:request
        completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
          NSHTTPURLResponse *http = (NSHTTPURLResponse *)response;
          BOOL ok = !error && http.statusCode == 200 && data.length && data.length < 2500000 &&
                    [http.URL.scheme isEqual:@"https"];
          NSMutableDictionary *info = nil;
          if (ok && embed && [http.URL.host isEqual:@"open.spotify.com"]) {
            id meta = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
            if ([meta isKindOfClass:NSDictionary.class] &&
                [meta[@"title"] isKindOfClass:NSString.class]) {
              NSString *canonical = TrackURL(meta[@"iframe_url"]);
              if ([canonical hasPrefix:@"https://open.spotify.com/track/"]) {
                info = [@{@"url" : canonical, @"title" : meta[@"title"]} mutableCopy];
                if ([meta[@"thumbnail_url"] isKindOfClass:NSString.class])
                  info[@"coverUrl"] = meta[@"thumbnail_url"];
              }
            }
          } else if (ok && !embed && [http.MIMEType isEqual:@"text/html"]) {
            NSString *canonical = TrackURL(http.URL.absoluteString);
            if ([canonical hasPrefix:spotify ? @"https://open.spotify.com/track/"
                                             : @"https://soundcloud.com/"]) {
              NSString *html = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
              if (html && [html containsString:@"og:title"]) {
                info = [@{@"url" : canonical} mutableCopy];
                NSRegularExpression *re = [NSRegularExpression
                    regularExpressionWithPattern:@"<meta\\s+[^>]{0,512}(?:og:title|og:description|"
                                                 @"og:image|music:duration)[^>]{0,2048}>"
                                         options:NSRegularExpressionCaseInsensitive
                                           error:nil];
                NSMutableString *tags = [NSMutableString string];
                for (NSTextCheckingResult *tag in
                     [re matchesInString:html
                                 options:0
                                   range:NSMakeRange(0, MIN(html.length, 150000))])
                  [tags appendString:[html substringWithRange:tag.range]];
                info[@"meta"] = tags;
                if (!spotify)
                  SoundCloudDetails(html, info);
                if (spotify && ![tags containsString:@"og:title"])
                  info = nil;
              }
            }
          }
          if (!info && spotify && !embed && http.statusCode != 429) {
            ReadTrack(session, link, YES, reply);
            return;
          }
          dispatch_async(dispatch_get_main_queue(), ^{
            reply(info, info ? nil
                        : http.statusCode == 429
                            ? @"Too many lookups. Try again shortly."
                            : @"Couldn't read this song. Share a public track link.");
          });
        }] resume];
}

void TSHandleTrackLink(NSDictionary *request, void (^reply)(id, NSString *)) {
  NSString *link = TrackURL(request[@"url"]);
  if (!link || ![link isEqual:request[@"url"]]) {
    reply(nil, @"Paste a Spotify or SoundCloud track link.");
    return;
  }
  if ([request[@"open"] isEqual:@YES]) {
    [[UIApplication sharedApplication] openURL:[NSURL URLWithString:link]
        options:@{}
        completionHandler:^(BOOL opened) {
          reply(opened ? @{} : nil, opened ? nil : @"Unable to open this song.");
        }];
    return;
  }
  static NSURLSession *session;
  static dispatch_once_t once;
  dispatch_once(&once, ^{
    NSURLSessionConfiguration *cfg = NSURLSessionConfiguration.ephemeralSessionConfiguration;
    cfg.HTTPCookieStorage = nil;
    cfg.URLCredentialStorage = nil;
    cfg.URLCache = nil;
    cfg.timeoutIntervalForResource = 12;
    cfg.HTTPMaximumConnectionsPerHost = 3;
    session = [NSURLSession sessionWithConfiguration:cfg];
  });
  ReadTrack(session, link, NO, reply);
}
