#import <UIKit/UIKit.h>

UIColor *TSColor(unsigned rgb);
void TSSetPreferences(NSDictionary *preferences);
UIColor *TSAccentNamed(NSString *name);
UIColor *TSBorder(void);
UIColor *TSChrome(void);
UIColor *TSBackground(void);
UIColor *TSSurface(void);
UIColor *TSText(void);
UIColor *TSMuted(void);
UIColor *TSPrimary(void);
UIFont *TSFont(CGFloat size, NSInteger weight);
UILabel *TSLabel(NSString *text, CGFloat size, NSInteger weight, UIColor *color);
UIImage *TSIcon(NSString *symbol, CGFloat size);
UIStackView *TSStack(BOOL vertical, CGFloat spacing);
void TSHeight(UIView *view, CGFloat height);
void TSWidth(UIView *view, CGFloat width);
void TSFill(UIView *child, UIView *parent, UIEdgeInsets insets);
void TSRound(UIView *view, CGFloat radius);
void TSRespond(UIButton *button, void (^handler)(void));
UIButton *TSButton(NSString *text, NSString *symbol, NSString *label, BOOL primary);
@interface TSGlass : UIVisualEffectView
@property(nonatomic, strong) UIColor *wash;
+ (instancetype)behind:(UIView *)view;
@end
@interface TSSurfaceView : UIView
@property(nonatomic) BOOL striped;
@property(nonatomic, strong) UIColor *accent;
@end
