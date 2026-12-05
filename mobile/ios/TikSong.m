#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>
#import <AVFoundation/AVAudioSession.h>

static NSString *const LibraryOrigin = @"https://tiksong.lovable.app/";
static NSString *const UpdateSource = @"https://github.com/Sleepyyan111/tiksong/releases/latest/download/altstore.json";

@interface PlayerController : UIViewController <WKNavigationDelegate, WKDownloadDelegate, UIDocumentInteractionControllerDelegate>
@property(nonatomic, strong) WKWebView *webView;
@property(nonatomic, strong) UIButton *downloadsButton;
@property(nonatomic, copy) NSString *deviceHTML;
@property(nonatomic) BOOL browsingCloud;
@property(nonatomic, strong) WKDownload *fileDownload;
@property(nonatomic, strong) NSURL *temporaryDirectory;
@property(nonatomic, strong) NSURL *audioFile;
@property(nonatomic, strong) UIDocumentInteractionController *preview;
@end

@implementation PlayerController
- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = [UIColor colorWithRed:25/255.0 green:26/255.0 blue:29/255.0 alpha:1];
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    config.websiteDataStore = WKWebsiteDataStore.defaultDataStore;
    config.allowsInlineMediaPlayback = YES;
    NSString *onlineTheme = [NSString stringWithContentsOfURL:[[NSBundle mainBundle] URLForResource:@"online-theme" withExtension:@"js"] encoding:NSUTF8StringEncoding error:nil];
    [config.userContentController addUserScript:[[WKUserScript alloc] initWithSource:onlineTheme
        injectionTime:WKUserScriptInjectionTimeAtDocumentEnd forMainFrameOnly:YES]];
    [config.userContentController addUserScript:[[WKUserScript alloc] initWithSource:@"window.tikSongFilePlayer = true"
        injectionTime:WKUserScriptInjectionTimeAtDocumentStart forMainFrameOnly:YES]];
    config.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
    self.webView = [[WKWebView alloc] initWithFrame:CGRectZero configuration:config];
    self.webView.navigationDelegate = self;
    self.webView.opaque = NO;
    self.webView.backgroundColor = self.view.backgroundColor;
    self.webView.scrollView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;

    self.downloadsButton = [UIButton buttonWithType:UIButtonTypeSystem];
    [self.downloadsButton setTitle:@"‹   Device downloads" forState:UIControlStateNormal];
    self.downloadsButton.tintColor = UIColor.whiteColor;
    self.downloadsButton.contentHorizontalAlignment = UIControlContentHorizontalAlignmentLeading;
    UIButtonConfiguration *buttonStyle = UIButtonConfiguration.plainButtonConfiguration;
    buttonStyle.contentInsets = NSDirectionalEdgeInsetsMake(0, 16, 0, 0);
    self.downloadsButton.configuration = buttonStyle;
    NSLayoutConstraint *height = [self.downloadsButton.heightAnchor constraintGreaterThanOrEqualToConstant:44];
    height.priority = UILayoutPriorityDefaultHigh;
    height.active = YES;
    [self.downloadsButton addTarget:self action:@selector(showDownloads) forControlEvents:UIControlEventTouchUpInside];
    UIStackView *stack = [[UIStackView alloc] initWithArrangedSubviews:@[self.downloadsButton, self.webView]];
    stack.axis = UILayoutConstraintAxisVertical;
    stack.translatesAutoresizingMaskIntoConstraints = NO;
    [self.view addSubview:stack];
    UILayoutGuide *safe = self.view.safeAreaLayoutGuide;
    [NSLayoutConstraint activateConstraints:@[
        [stack.topAnchor constraintEqualToAnchor:safe.topAnchor],
        [stack.bottomAnchor constraintEqualToAnchor:safe.bottomAnchor],
        [stack.leadingAnchor constraintEqualToAnchor:safe.leadingAnchor],
        [stack.trailingAnchor constraintEqualToAnchor:safe.trailingAnchor]
    ]];
    self.deviceHTML = [NSString stringWithContentsOfURL:[[NSBundle mainBundle] URLForResource:@"device" withExtension:@"html"]
                                               encoding:NSUTF8StringEncoding error:nil];
    [[AVAudioSession sharedInstance] setCategory:AVAudioSessionCategoryPlayback error:nil];
    [self showDownloads];
}
- (UIStatusBarStyle)preferredStatusBarStyle { return UIStatusBarStyleLightContent; }
- (void)showDownloads {
    self.browsingCloud = NO;
    self.downloadsButton.hidden = YES;
    [self.webView stopLoading];
    [self.webView loadHTMLString:self.deviceHTML baseURL:[NSURL URLWithString:LibraryOrigin]];
}
- (void)webView:(WKWebView *)webView decidePolicyForNavigationAction:(WKNavigationAction *)action
 decisionHandler:(void (^)(WKNavigationActionPolicy))decision {
    NSURL *url = action.request.URL;
    if ([url.scheme isEqualToString:@"altstore-classic"] && [url.host isEqualToString:@"source"]) {
        decision(WKNavigationActionPolicyCancel);
        if (self.browsingCloud || !action.sourceFrame.mainFrame || action.navigationType != WKNavigationTypeLinkActivated) return;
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
        && action.sourceFrame.mainFrame && !self.browsingCloud) {
        decision(self.fileDownload || self.preview ? WKNavigationActionPolicyCancel : WKNavigationActionPolicyDownload);
        return;
    }
    if (action.targetFrame && !action.targetFrame.mainFrame) { decision(WKNavigationActionPolicyAllow); return; }
    BOOL library = [url.scheme isEqualToString:@"https"] && [url.host isEqualToString:@"tiksong.lovable.app"];
    if (library || [url.absoluteString isEqualToString:@"about:blank"]) {
        if (library && action.navigationType == WKNavigationTypeLinkActivated) {
            self.browsingCloud = YES;
            self.downloadsButton.hidden = NO;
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
    UIAlertController *alert = [UIAlertController alertControllerWithTitle:@"Online library unavailable"
        message:@"You can still listen to your downloads." preferredStyle:UIAlertControllerStyleAlert];
    [alert addAction:[UIAlertAction actionWithTitle:@"OK" style:UIAlertActionStyleDefault handler:nil]];
    [self presentViewController:alert animated:YES completion:nil];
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
