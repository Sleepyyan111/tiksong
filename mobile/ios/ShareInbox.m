#import "ShareInbox.h"

NSURL *TikSongShareDirectory(void) {
    // AltStore records the actual group names after provisioning for the user's team.
    NSString *base = @"group.app.tiksong.player";
    NSMutableArray *groups = [NSMutableArray arrayWithObject:base];
    NSBundle *bundle = NSBundle.mainBundle;
    NSMutableArray *bundles = [NSMutableArray arrayWithObject:bundle];
    if ([bundle.bundlePath.pathExtension isEqual:@"appex"]) {
        NSURL *app = bundle.bundleURL.URLByDeletingLastPathComponent.URLByDeletingLastPathComponent;
        NSBundle *parent = [NSBundle bundleWithURL:app];
        if (parent) [bundles addObject:parent];
    }
    for (NSBundle *candidate in bundles) {
        id mapped = [candidate objectForInfoDictionaryKey:@"ALTAppGroups"];
        if ([mapped isKindOfClass:NSArray.class]) for (NSString *group in mapped)
            if ([group isKindOfClass:NSString.class] && [group hasPrefix:[base stringByAppendingString:@"."]]) [groups addObject:group];
        NSString *identifier = candidate.bundleIdentifier;
        if ([identifier hasPrefix:@"app.tiksong.player."])
            [groups addObject:[base stringByAppendingFormat:@".%@", identifier.pathExtension]];
    }
    NSFileManager *fm = NSFileManager.defaultManager;
    for (NSString *group in groups) {
        NSURL *root = [fm containerURLForSecurityApplicationGroupIdentifier:group];
        if (!root) continue;
        NSURL *dir = [root URLByAppendingPathComponent:@"TikSongLinks" isDirectory:YES];
        if ([fm createDirectoryAtURL:dir withIntermediateDirectories:YES attributes:nil error:nil]) return dir;
    }
    return nil;
}

NSString *TikSongSharedLink(NSString *text) {
    if (!text.length) return nil;
    static NSRegularExpression *regex;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        regex = [NSRegularExpression regularExpressionWithPattern:
            @"https?://(?:(?:www\\.|m\\.)?tiktok\\.com/@[\\w.-]+/(?:video|photo)/[0-9]+|(?:vm|vt)\\.tiktok\\.com/[\\w-]+/?|(?:www\\.)?tiktok\\.com/t/[\\w-]+/?|m\\.tiktok\\.com/v/[0-9]+|"
             "(?:www\\.|m\\.)?soundcloud\\.com/(?!search/|discover/|sets/)[\\w-]+/(?!sets\\b)[\\w-]+/?(?=[?#\\s),.\\]]|$)|"
             "(?:on\\.soundcloud\\.com|spotify\\.link)/[\\w-]+/?(?=[?#\\s),.\\]]|$)|"
             "open\\.spotify\\.com/(?:intl-[a-z]{2,3}/)?(?:embed/)?track/[a-z0-9]{22}/?(?=[?#\\s),.\\]]|$))"
            options:NSRegularExpressionCaseInsensitive error:nil];
    });
    NSTextCheckingResult *match = [regex firstMatchInString:text options:0 range:NSMakeRange(0, MIN(text.length, 16384))];
    if (!match) return nil;
    NSString *url = [text substringWithRange:match.range];
    NSURLComponents *parts = [NSURLComponents componentsWithString:url];
    NSString *path = parts.percentEncodedPath;
    if ([path hasSuffix:@"/"]) path = [path substringToIndex:path.length - 1];
    NSString *host = parts.host.lowercaseString;
    if ([host isEqual:@"open.spotify.com"]) path = [@"/track/" stringByAppendingString:path.lastPathComponent];
    if ([host isEqual:@"www.soundcloud.com"] || [host isEqual:@"m.soundcloud.com"]) host = @"soundcloud.com";
    return [NSString stringWithFormat:@"https://%@%@", host, path];
}
