#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>
@interface NativeAudio : NSObject <WKScriptMessageHandlerWithReply>
@property(nonatomic, weak) WKWebView *engine;
@property(nonatomic, copy) void (^listeningChanged)(NSString *owner, NSString *title, NSString *artist);
- (void)setArtwork:(UIImage *)image forTrack:(NSString *)identifier;
- (void)pause;
@end
