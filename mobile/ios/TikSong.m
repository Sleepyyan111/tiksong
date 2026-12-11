#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>
#import <SafariServices/SafariServices.h>
#import "BrowserLogin.h"
#import "NativeLibrary.h"
#import "NativeAudio.h"
#import "DiscordPresence.h"
#import "ShareInbox.h"
#import <AVFoundation/AVAudioSession.h>

static NSString *const LibraryOrigin = @"https://tiksong.lovable.app/";
static NSString *const UpdateSource = @"https://github.com/Sleepyyan111/tiksong/releases/latest/download/altstore.json";

@interface PlayerController : UIViewController <WKNavigationDelegate, SFSafariViewControllerDelegate>
@property(nonatomic, strong) WKWebView *webView;
@property(nonatomic, strong) BrowserLogin *login;
@property(nonatomic, strong) NativeLibrary *library;
@property(nonatomic,strong) NativeAudio *audio;
@property(nonatomic, strong) SFSafariViewController *browser;
@property(nonatomic, copy) NSString *deviceHTML;
- (void)deliverShares;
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
    self.library=[NativeLibrary new];
    __weak PlayerController *owner=self;
    self.library.systemAction=^(NSString *action,NSString *version){
        if([action isEqual:@"ready"])[owner deliverShares];
        if([action isEqual:@"login"])[owner startGoogle];

        if([action isEqual:@"update"]){
            NSURLComponents *source=[NSURLComponents componentsWithString:@"altstore-classic://source"];
            source.queryItems=@[[NSURLQueryItem queryItemWithName:@"url" value:UpdateSource]];
            [[UIApplication sharedApplication] openURL:source.URL options:@{} completionHandler:^(BOOL opened){
                if(!opened){UIAlertController *alert=[UIAlertController alertControllerWithTitle:@"Add Nova in AltStore" message:UpdateSource preferredStyle:UIAlertControllerStyleAlert];
                [alert addAction:[UIAlertAction actionWithTitle:@"Copy source" style:UIAlertActionStyleDefault handler:^(UIAlertAction *a){UIPasteboard.generalPasteboard.string=UpdateSource;}]];
                [alert addAction:[UIAlertAction actionWithTitle:@"Close" style:UIAlertActionStyleCancel handler:nil]];[owner presentViewController:alert animated:YES completion:nil];}
            }];
        }
    };
    [config.userContentController addScriptMessageHandler:self.library name:@"tikSongLibrary"];
    [config.userContentController addScriptMessageHandlerWithReply:self.library contentWorld:WKContentWorld.pageWorld name:@"novaSoundCloudSearch"];
    [config.userContentController addScriptMessageHandlerWithReply:self.library contentWorld:WKContentWorld.pageWorld name:@"novaTrackLink"];
    self.audio=[NativeAudio new];
    self.library.discord = [NovaDiscordPresence new];
    self.library.discord.settingsChanged = ^{ [owner.library refreshDiscordSettings]; };
    self.audio.listeningChanged = ^(NSString *account, NSString *title, NSString *artist) {
        [owner.library.discord updatePlaybackForAccount:account title:title artist:artist];
    };
    self.library.audio=self.audio;
    [config.userContentController addScriptMessageHandlerWithReply:self.audio contentWorld:WKContentWorld.pageWorld name:@"tikSongAudio"];
    config.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
    self.webView = [[WKWebView alloc] initWithFrame:CGRectZero configuration:config];
    self.audio.engine = self.webView;
    self.webView.accessibilityElementsHidden=YES;
    self.library.engine=self.webView;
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
    [self addChildViewController:self.library];self.library.view.frame=self.view.bounds;
    self.library.view.autoresizingMask=UIViewAutoresizingFlexibleWidth|UIViewAutoresizingFlexibleHeight;
    [self.view addSubview:self.library.view];[self.library didMoveToParentViewController:self];
    [self showDownloads];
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
        [owner.library act:@"session" value:[[NSString alloc]initWithData:session encoding:NSUTF8StringEncoding]];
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
- (UIViewController *)childViewControllerForStatusBarStyle { return self.library; }
- (void)showDownloads {
    [self.library awaitSession];
    [self.webView stopLoading];
    [self.webView loadHTMLString:self.deviceHTML baseURL:[NSURL URLWithString:LibraryOrigin]];
}
- (void)webView:(WKWebView *)webView decidePolicyForNavigationAction:(WKNavigationAction *)action
 decisionHandler:(void (^)(WKNavigationActionPolicy))decision {
    NSURL *url = action.request.URL;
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
    BOOL localDocument=([url.absoluteString isEqual:@"about:blank"] || [url.absoluteString isEqual:LibraryOrigin]) && action.navigationType==WKNavigationTypeOther;
    decision(localDocument?WKNavigationActionPolicyAllow:WKNavigationActionPolicyCancel);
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
