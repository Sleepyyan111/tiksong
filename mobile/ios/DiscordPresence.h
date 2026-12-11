#import <Foundation/Foundation.h>

@interface NovaDiscordPresence : NSObject
@property(nonatomic, copy) void (^settingsChanged)(void);
@property(nonatomic, readonly) NSString *buttonTitle;
@property(nonatomic, readonly) NSString *statusText;
- (void)useAccount:(NSString *)account;
- (void)updatePlaybackForAccount:(NSString *)account title:(NSString *)title artist:(NSString *)artist;
- (void)toggleSharing;
@end
