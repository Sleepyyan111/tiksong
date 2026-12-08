#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>

@class NativeAudio;
@interface NativeLibrary : UIViewController <WKScriptMessageHandler, WKScriptMessageHandlerWithReply>
@property(nonatomic, weak) WKWebView *engine;
@property(nonatomic, weak) NativeAudio *audio;
@property(nonatomic, copy) void (^systemAction)(NSString *, NSString *);
- (void)act:(NSString *)action value:(NSString *)value;
- (void)awaitSession;
@end
