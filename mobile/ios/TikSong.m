#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>
#import <SafariServices/SafariServices.h>
#import "BrowserLogin.h"
#import "ShareInbox.h"
#import <AVFoundation/AVAudioSession.h>

static NSString *const LibraryOrigin = @"https://tiksong.lovable.app/";
static NSString *const UpdateSource = @"https://github.com/Sleepyyan111/tiksong/releases/latest/download/altstore.json";

@interface MusicSession : NSObject <WKScriptMessageHandler>
@property(nonatomic, weak) WKWebView *web;
@property(nonatomic) BOOL wantsMusic;
@property(nonatomic) BOOL interrupted;
@end
@implementation MusicSession
- (instancetype)init {
    if ((self = [super init])) {
        NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
        AVAudioSession *audio = AVAudioSession.sharedInstance;
        [center addObserver:self selector:@selector(interruption:) name:AVAudioSessionInterruptionNotification object:audio];
        [center addObserver:self selector:@selector(routeChange:) name:AVAudioSessionRouteChangeNotification object:audio];
    }
    return self;
}
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    WKSecurityOrigin *origin = message.frameInfo.securityOrigin;
    if (!message.frameInfo.mainFrame || ![origin.protocol isEqual:@"https"] || ![origin.host isEqual:@"tiksong.lovable.app"]) return;
    if ([message.body isEqual:@"playing"]) {
        if (!self.wantsMusic) [AVAudioSession.sharedInstance setActive:YES error:nil];
        self.wantsMusic = YES;
    } else if ([message.body isEqual:@"paused"] || [message.body isEqual:@"ended"]) {
        self.wantsMusic = NO;
        self.interrupted = NO;
    }
}
- (void)command:(NSString *)action {
    [self.web evaluateJavaScript:[NSString stringWithFormat:@"window.tikSongMusic?.command('%@')", action] completionHandler:nil];
}
- (void)interruption:(NSNotification *)note {
    NSDictionary *info = note.userInfo;
    dispatch_async(dispatch_get_main_queue(), ^{
        if ([info[AVAudioSessionInterruptionTypeKey] unsignedIntegerValue] == AVAudioSessionInterruptionTypeBegan) {
            self.interrupted = self.wantsMusic;
            if (self.interrupted) [self command:@"interrupt"];
        } else if (self.interrupted) {
            self.interrupted = NO;
            BOOL allowed = ([info[AVAudioSessionInterruptionOptionKey] unsignedIntegerValue] & AVAudioSessionInterruptionOptionShouldResume) != 0;
            if (allowed && self.wantsMusic && [AVAudioSession.sharedInstance setActive:YES error:nil]) [self command:@"resume"];
            else [self command:@"cancel"];
        }
    });
}
- (void)routeChange:(NSNotification *)note {
    if ([note.userInfo[AVAudioSessionRouteChangeReasonKey] unsignedIntegerValue] == AVAudioSessionRouteChangeReasonOldDeviceUnavailable)
        dispatch_async(dispatch_get_main_queue(), ^{ self.interrupted = NO; [self command:@"pause"]; });
}
- (void)dealloc { [NSNotificationCenter.defaultCenter removeObserver:self]; }
@end

@interface PlayerController : UIViewController <WKNavigationDelegate, WKDownloadDelegate, UIDocumentInteractionControllerDelegate, SFSafariViewControllerDelegate>
@property(nonatomic, strong) WKWebView *webView;
@property(nonatomic, strong) BrowserLogin *login;
@property(nonatomic, strong) SFSafariViewController *browser;
@property(nonatomic, copy) NSString *deviceHTML;
@property(nonatomic) BOOL browsingCloud;
- (void)deliverShares;
@property(nonatomic, strong) WKDownload *fileDownload;
@property(nonatomic, strong) NSURL *temporaryDirectory;
@property(nonatomic, strong) NSURL *audioFile;
@property(nonatomic, strong) UIDocumentInteractionController *preview;
@end

@implementation PlayerController
- (void)deliverShares {
    if (!self.isViewLoaded) return;
    NSURL *directory = TikSongShareDirectory();
    if (!directory) return;
    NSFileManager *fm = NSFileManager.defaultManager;
    NSArray *names = [[fm contentsOfDirectoryAtPath:directory.path error:nil] sortedArrayUsingSelector:@selector(compare:)];
    NSMutableArray *links = [NSMutableArray array];
    for (NSString *name in names) {
        if (![name.pathExtension isEqual:@"link"]) continue;
        NSURL *file = [directory URLByAppendingPathComponent:name];
        NSString *link = TikSongSharedLink([NSString stringWithContentsOfURL:file encoding:NSUTF8StringEncoding error:nil]);
        if (link) [links addObject:link];
    }
    if (!links.count) return;
    NSData *encoded = [NSJSONSerialization dataWithJSONObject:links options:0 error:nil];
    NSString *json = [[NSString alloc] initWithData:encoded encoding:NSUTF8StringEncoding];
    NSString *js = [NSString stringWithFormat:@"location.origin === 'https://tiksong.lovable.app' && (window.tikSongFinishShare = url => location.assign('app.tiksong.player://share-finished?url='+encodeURIComponent(url)), window.tikSongReceiveShares?.(%@))", json];
    [self.webView evaluateJavaScript:js completionHandler:nil];
}
- (void)webView:(WKWebView *)webView didFinishNavigation:(WKNavigation *)navigation { [self deliverShares]; }
- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = [UIColor colorWithRed:25/255.0 green:26/255.0 blue:29/255.0 alpha:1];
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    config.websiteDataStore = WKWebsiteDataStore.defaultDataStore;
    config.allowsInlineMediaPlayback = YES;
    MusicSession *music = [MusicSession new];
    [config.userContentController addScriptMessageHandler:music name:@"tikSongPlayback"];
    NSString *onlineTheme = [NSString stringWithContentsOfURL:[[NSBundle mainBundle] URLForResource:@"online-theme" withExtension:@"js"] encoding:NSUTF8StringEncoding error:nil];
    NSString *earlyStyles = [NSString stringWithContentsOfURL:[[NSBundle mainBundle] URLForResource:@"early-styles" withExtension:@"js"] encoding:NSUTF8StringEncoding error:nil];
    [config.userContentController addUserScript:[[WKUserScript alloc] initWithSource:earlyStyles
        injectionTime:WKUserScriptInjectionTimeAtDocumentStart forMainFrameOnly:YES]];
    [config.userContentController addUserScript:[[WKUserScript alloc] initWithSource:onlineTheme
        injectionTime:WKUserScriptInjectionTimeAtDocumentEnd forMainFrameOnly:YES]];
    [config.userContentController addUserScript:[[WKUserScript alloc] initWithSource:@"window.tikSongFilePlayer = true"
        injectionTime:WKUserScriptInjectionTimeAtDocumentStart forMainFrameOnly:YES]];
    config.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
    self.webView = [[WKWebView alloc] initWithFrame:CGRectZero configuration:config];
    music.web = self.webView;
    self.webView.navigationDelegate = self;
    self.webView.opaque = NO;
    self.webView.backgroundColor = self.view.backgroundColor;
    self.webView.scrollView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;

    self.webView.translatesAutoresizingMaskIntoConstraints = NO;
    [self.view addSubview:self.webView];
    UILayoutGuide *safe = self.view.safeAreaLayoutGuide;
    [NSLayoutConstraint activateConstraints:@[
        [self.webView.topAnchor constraintEqualToAnchor:safe.topAnchor],
        [self.webView.bottomAnchor constraintEqualToAnchor:safe.bottomAnchor],
        [self.webView.leadingAnchor constraintEqualToAnchor:safe.leadingAnchor],
        [self.webView.trailingAnchor constraintEqualToAnchor:safe.trailingAnchor]
    ]];
    self.deviceHTML = [NSString stringWithContentsOfURL:[[NSBundle mainBundle] URLForResource:@"device" withExtension:@"html"]
                                               encoding:NSUTF8StringEncoding error:nil];
    [[AVAudioSession sharedInstance] setCategory:AVAudioSessionCategoryPlayback error:nil];
    [self openLibrary:nil];
}
- (void)openLibrary:(NSData *)session {
    NSString *html = [NSString stringWithContentsOfURL:[[NSBundle mainBundle] URLForResource:@"login" withExtension:@"html"]
        encoding:NSUTF8StringEncoding error:nil];
    html = [html stringByReplacingOccurrencesOfString:@"TIKSONG_SESSION_DATA" withString:session ? [session base64EncodedStringWithOptions:0] : @""];
    self.browsingCloud = YES;
    [self.webView loadHTMLString:html baseURL:[NSURL URLWithString:LibraryOrigin]];
}
- (void)startGoogle {
    [self.login cancel];
    self.login = [BrowserLogin new];
    __weak PlayerController *weakSelf = self;
    NSURL *url = [self.login startWithCompletion:^(NSData *session) {
        PlayerController *owner = weakSelf;
        if (!owner) return;
        [owner.browser dismissViewControllerAnimated:YES completion:^{ if (!session) [owner loginUnavailable]; }];
        owner.browser = nil;
        owner.login = nil;
        if (!session) return;
        [owner openLibrary:session];
    }];
    if (!url) { [self loginUnavailable]; return; }
    self.browser = [[SFSafariViewController alloc] initWithURL:url];
    self.browser.delegate = self;
    [self presentViewController:self.browser animated:YES completion:nil];
}
- (void)loginUnavailable {
    UIAlertController *alert = [UIAlertController alertControllerWithTitle:@"Sign-in didn't finish" message:@"Try Continue with Google again." preferredStyle:UIAlertControllerStyleAlert];
    [alert addAction:[UIAlertAction actionWithTitle:@"OK" style:UIAlertActionStyleDefault handler:nil]];
    [self presentViewController:alert animated:YES completion:nil];
}
- (void)safariViewControllerDidFinish:(SFSafariViewController *)controller {
    [self.login cancel]; self.login = nil; self.browser = nil;
}
- (void)dealloc { [_login cancel]; }
- (UIStatusBarStyle)preferredStatusBarStyle { return UIStatusBarStyleLightContent; }
- (void)showDownloads {
    self.browsingCloud = NO;
    [self.webView stopLoading];
    [self.webView loadHTMLString:self.deviceHTML baseURL:[NSURL URLWithString:LibraryOrigin]];
}
- (void)webView:(WKWebView *)webView decidePolicyForNavigationAction:(WKNavigationAction *)action
 decisionHandler:(void (^)(WKNavigationActionPolicy))decision {
    NSURL *url = action.request.URL;
    BOOL library = [url.scheme isEqualToString:@"https"] && [url.host isEqualToString:@"tiksong.lovable.app"] && !url.port;
    BOOL top = !action.targetFrame || action.targetFrame.mainFrame;
    if (top && [url.scheme isEqual:@"app.tiksong.player"] && [url.host isEqual:@"share-finished"]) {
        decision(WKNavigationActionPolicyCancel);
        WKSecurityOrigin *origin = action.sourceFrame.securityOrigin;
        if (!action.sourceFrame.mainFrame || ![origin.protocol isEqual:@"https"] || ![origin.host isEqual:@"tiksong.lovable.app"]) return;
        NSURL *directory = TikSongShareDirectory();
        if (!directory) return;
        for (NSURLQueryItem *item in [NSURLComponents componentsWithURL:url resolvingAgainstBaseURL:NO].queryItems) {
            if (![item.name isEqual:@"url"]) continue;
            NSFileManager *fm = NSFileManager.defaultManager;
            for (NSURL *file in [fm contentsOfDirectoryAtURL:directory includingPropertiesForKeys:nil options:0 error:nil]) {
                if (![file.pathExtension isEqual:@"link"]) continue;
                NSString *stored = [NSString stringWithContentsOfURL:file encoding:NSUTF8StringEncoding error:nil];
                if ([TikSongSharedLink(stored) isEqual:item.value]) [fm removeItemAtURL:file error:nil];
            }
        }
        return;
    }
    if (top && self.browsingCloud && library && [url.path isEqualToString:@"/~oauth/initiate"]) {
        for (NSURLQueryItem *item in [NSURLComponents componentsWithURL:url resolvingAgainstBaseURL:NO].queryItems) {
            if ([item.name isEqual:@"provider"] && [item.value isEqual:@"google"]) {
                decision(WKNavigationActionPolicyCancel); [self startGoogle]; return;
            }
        }
    }
    if (top && self.browsingCloud && [url.absoluteString isEqual:@"app.tiksong.player://downloads"]) {
        decision(WKNavigationActionPolicyCancel); [self showDownloads]; return;
    }
    if ([url.scheme isEqualToString:@"altstore-classic"] && [url.host isEqualToString:@"source"]) {
        decision(WKNavigationActionPolicyCancel);
        if (!action.sourceFrame.mainFrame || action.navigationType != WKNavigationTypeLinkActivated) return;
        NSURLComponents *source = [NSURLComponents componentsWithString:@"altstore-classic://source"];
        source.queryItems = @[[NSURLQueryItem queryItemWithName:@"url" value:UpdateSource]];
        [[UIApplication sharedApplication] openURL:source.URL options:@{} completionHandler:^(BOOL opened) {
            if (opened) return;
            UIAlertController *alert = [UIAlertController alertControllerWithTitle:@"Add TikSong to AltStore Classic"
                message:@"Open Sources in AltStore Classic and add this source to receive updates."
                preferredStyle:UIAlertControllerStyleAlert];
            [alert addAction:[UIAlertAction actionWithTitle:@"Copy source URL" style:UIAlertActionStyleDefault
                handler:^(UIAlertAction *action) { UIPasteboard.generalPasteboard.string = UpdateSource; }]];
            [alert addAction:[UIAlertAction actionWithTitle:@"Close" style:UIAlertActionStyleCancel handler:nil]];
            [self presentViewController:alert animated:YES completion:nil];
        }];
        return;
    }
    if (action.shouldPerformDownload && [url.absoluteString hasPrefix:@"blob:https://tiksong.lovable.app/"]
        && action.sourceFrame.mainFrame) {
        decision(self.fileDownload || self.preview ? WKNavigationActionPolicyCancel : WKNavigationActionPolicyDownload);
        return;
    }
    if (action.targetFrame && !action.targetFrame.mainFrame) { decision(WKNavigationActionPolicyAllow); return; }
    if (library || [url.absoluteString isEqualToString:@"about:blank"]) {
        if (!self.browsingCloud && library && action.navigationType == WKNavigationTypeLinkActivated && [url.absoluteString isEqual:LibraryOrigin]) {
            decision(WKNavigationActionPolicyCancel); [self openLibrary:nil]; return;
        }
        if (library && action.navigationType == WKNavigationTypeLinkActivated) {
            self.browsingCloud = YES;
        }
        decision(WKNavigationActionPolicyAllow);
    } else {
        decision(WKNavigationActionPolicyCancel);
        if ([url.scheme isEqualToString:@"https"]) [[UIApplication sharedApplication] openURL:url options:@{} completionHandler:nil];
    }
}
- (void)webView:(WKWebView *)webView navigationAction:(WKNavigationAction *)action didBecomeDownload:(WKDownload *)download {
    self.fileDownload = download;
    download.delegate = self;
}
- (void)download:(WKDownload *)download decideDestinationUsingResponse:(NSURLResponse *)response
 suggestedFilename:(NSString *)name completionHandler:(void (^)(NSURL *))destination {
    // Let WebKit stream the saved Blob to a file the system media player can open.
    NSURL *directory = [[NSURL fileURLWithPath:NSTemporaryDirectory() isDirectory:YES]
        URLByAppendingPathComponent:NSUUID.UUID.UUIDString isDirectory:YES];
    if (![NSFileManager.defaultManager createDirectoryAtURL:directory withIntermediateDirectories:NO attributes:nil error:nil]) {
        destination(nil); self.fileDownload = nil; return;
    }
    self.temporaryDirectory = directory;
    NSString *ext = name.pathExtension.lowercaseString;
    NSSet *audioTypes = [NSSet setWithArray:@[@"mp3", @"m4a", @"wav", @"ogg", @"webm", @"flac", @"aiff", @"opus", @"aac"]];
    self.audioFile = [directory URLByAppendingPathComponent:[@"Audio" stringByAppendingPathExtension:[audioTypes containsObject:ext] ? ext : @"mp3"]];
    destination(self.audioFile);
}
- (void)clearPreview {
    self.preview = nil;
    self.fileDownload = nil;
    if (self.temporaryDirectory) [NSFileManager.defaultManager removeItemAtURL:self.temporaryDirectory error:nil];
    self.temporaryDirectory = nil;
    self.audioFile = nil;
}
- (void)previewFailed {
    [self clearPreview];
    UIAlertController *alert = [UIAlertController alertControllerWithTitle:@"Couldn’t open audio"
        message:@"Try another audio file." preferredStyle:UIAlertControllerStyleAlert];
    [alert addAction:[UIAlertAction actionWithTitle:@"OK" style:UIAlertActionStyleDefault handler:nil]];
    [self presentViewController:alert animated:YES completion:nil];
}
- (void)downloadDidFinish:(WKDownload *)download {
    self.fileDownload = nil;
    self.preview = [UIDocumentInteractionController interactionControllerWithURL:self.audioFile];
    self.preview.delegate = self;
    if (![self.preview presentPreviewAnimated:YES]) [self previewFailed];
}
- (void)download:(WKDownload *)download didFailWithError:(NSError *)error resumeData:(NSData *)resumeData {
    [self previewFailed];
}
- (UIViewController *)documentInteractionControllerViewControllerForPreview:(UIDocumentInteractionController *)controller { return self; }
- (void)documentInteractionControllerDidEndPreview:(UIDocumentInteractionController *)controller { [self clearPreview]; }
- (void)cloudFailed {
    if (!self.browsingCloud) return;
    [self showDownloads];

}
- (void)webView:(WKWebView *)webView decidePolicyForNavigationResponse:(WKNavigationResponse *)response
 decisionHandler:(void (^)(WKNavigationResponsePolicy))decision {
    if (self.browsingCloud && response.forMainFrame && [response.response isKindOfClass:NSHTTPURLResponse.class]
        && [(NSHTTPURLResponse *)response.response statusCode] >= 500) {
        decision(WKNavigationResponsePolicyCancel); [self showDownloads]; return;
    }
    decision(WKNavigationResponsePolicyAllow);
}
- (void)webView:(WKWebView *)webView didFailProvisionalNavigation:(WKNavigation *)nav withError:(NSError *)error {
    if (error.code != NSURLErrorCancelled) [self cloudFailed];
}
- (void)webView:(WKWebView *)webView didFailNavigation:(WKNavigation *)nav withError:(NSError *)error {
    if (error.code != NSURLErrorCancelled) [self cloudFailed];
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)webView { [self showDownloads]; }
@end

@interface PlayerScene : UIResponder <UIWindowSceneDelegate>
@property(nonatomic, strong) UIWindow *window;
@end
@implementation PlayerScene
- (void)sceneDidBecomeActive:(UIScene *)scene { [(PlayerController *)self.window.rootViewController deliverShares]; }
- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)session options:(UISceneConnectionOptions *)options {
    self.window = [[UIWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
    self.window.rootViewController = [PlayerController new];
    [self.window makeKeyAndVisible];
}
@end
@interface AppDelegate : UIResponder <UIApplicationDelegate>
@end
@implementation AppDelegate
@end
int main(int argc, char **argv) {
    @autoreleasepool { return UIApplicationMain(argc, argv, nil, NSStringFromClass(AppDelegate.class)); }
}
