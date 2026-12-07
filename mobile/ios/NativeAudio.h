#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>
@interface NativeAudio : NSObject <WKScriptMessageHandlerWithReply>
@property(nonatomic, weak) WKWebView *engine;
- (void)setArtwork:(UIImage *)image forTrack:(NSString *)identifier;
- (void)pause;
@end
