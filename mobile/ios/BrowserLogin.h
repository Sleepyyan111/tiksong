#import <Foundation/Foundation.h>
@interface BrowserLogin : NSObject
- (NSURL *)startWithCompletion:(void (^)(NSData *session))completion;
- (void)cancel;
@end
