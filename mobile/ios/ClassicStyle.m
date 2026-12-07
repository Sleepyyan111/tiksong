#import "ClassicStyle.h"
#import <CoreText/CoreText.h>

UIColor *TSColor(unsigned rgb) {
  return [UIColor colorWithRed:((rgb >> 16) & 255) / 255.0
                         green:((rgb >> 8) & 255) / 255.0
                          blue:(rgb & 255) / 255.0
                         alpha:1];
}
UIColor *TSBackground(void) { return TSColor(0x191a1d); }
UIColor *TSSurface(void) { return TSColor(0x28292e); }
UIColor *TSText(void) { return TSColor(0xf3f4f6); }
UIColor *TSMuted(void) { return TSColor(0xa4a7b0); }
UIColor *TSPrimary(void) { return TSColor(0xe1e5eb); }
UIFont *TSFont(CGFloat size, NSInteger weight) {
  UIFont *base = [UIFont fontWithName:@"Manrope-ExtraLight" size:size];
  UIFontDescriptor *variable = [base.fontDescriptor fontDescriptorByAddingAttributes:@{
    (__bridge NSString *)kCTFontVariationAttribute : @{@(0x77676874) : @(weight)}
  }];
  UIFont *font = variable ? [UIFont fontWithDescriptor:variable size:size]
                          : [UIFont systemFontOfSize:size
                                              weight:weight >= 700   ? UIFontWeightBold
                                                     : weight >= 600 ? UIFontWeightSemibold
                                                                     : UIFontWeightMedium];
  return [[UIFontMetrics metricsForTextStyle:UIFontTextStyleBody] scaledFontForFont:font
                                                                   maximumPointSize:size * 1.35];
}
UILabel *TSLabel(NSString *text, CGFloat size, NSInteger weight, UIColor *color) {
  UILabel *label = [UILabel new];
  label.font = TSFont(size, weight);
  label.textColor = color;
  label.text = text;
  label.lineBreakMode = NSLineBreakByTruncatingTail;
  label.adjustsFontForContentSizeCategory = YES;
  return label;
}
UIImage *TSIcon(NSString *name, CGFloat size) {
  UIImage *asset = [UIImage imageNamed:[@"Outline/" stringByAppendingString:name]];
  if (!asset.CGImage || size <= 0) return nil;
  CGFloat scale = CGImageGetWidth(asset.CGImage) / size;
  UIImage *icon = [UIImage imageWithCGImage:asset.CGImage scale:scale orientation:UIImageOrientationUp];
  return [icon imageWithRenderingMode:UIImageRenderingModeAlwaysTemplate];
}
UIStackView *TSStack(BOOL vertical, CGFloat spacing) {
  UIStackView *s = [UIStackView new];
  s.axis = vertical ? UILayoutConstraintAxisVertical : UILayoutConstraintAxisHorizontal;
  s.spacing = spacing;
  return s;
}
void TSHeight(UIView *v, CGFloat n) { [v.heightAnchor constraintEqualToConstant:n].active = YES; }
void TSWidth(UIView *v, CGFloat n) { [v.widthAnchor constraintEqualToConstant:n].active = YES; }
void TSFill(UIView *child, UIView *parent, UIEdgeInsets inset) {
  child.translatesAutoresizingMaskIntoConstraints = NO;
  [parent addSubview:child];
  [NSLayoutConstraint activateConstraints:@[
    [child.leadingAnchor constraintEqualToAnchor:parent.leadingAnchor constant:inset.left],
    [child.trailingAnchor constraintEqualToAnchor:parent.trailingAnchor constant:-inset.right],
    [child.topAnchor constraintEqualToAnchor:parent.topAnchor constant:inset.top],
    [child.bottomAnchor constraintEqualToAnchor:parent.bottomAnchor constant:-inset.bottom]
  ]];
}
void TSRound(UIView *v, CGFloat r) {
  v.layer.cornerRadius = r;
  v.layer.cornerCurve = kCACornerCurveContinuous;
  v.clipsToBounds = YES;
}
void TSRespond(UIButton *button, void (^handler)(void)) {
  [button addAction:[UIAction actionWithHandler:^(UIAction *action) {
            handler();
          }]
      forControlEvents:UIControlEventTouchUpInside];
}
@interface TSFeedbackButton : UIButton
@end
@implementation TSFeedbackButton
- (void)setHighlighted:(BOOL)highlighted {
  [super setHighlighted:highlighted];
  if (UIAccessibilityIsReduceMotionEnabled()) return;
  [UIView animateWithDuration:highlighted ? .09 : .2
                        delay:0
       usingSpringWithDamping:.88
        initialSpringVelocity:0
                      options:UIViewAnimationOptionAllowUserInteraction |
                              UIViewAnimationOptionBeginFromCurrentState
                   animations:^{
                     self.transform = highlighted ? CGAffineTransformMakeScale(.965, .965)
                                                  : CGAffineTransformIdentity;
                   }
                   completion:nil];
}
@end
UIButton *TSButton(NSString *text, NSString *symbol, NSString *label, BOOL primary) {
  UIButton *button = [TSFeedbackButton buttonWithType:UIButtonTypeCustom];
  UIButtonConfiguration *c = UIButtonConfiguration.plainButtonConfiguration;
  c.contentInsets = NSDirectionalEdgeInsetsMake(2, 4, 2, 4);
  c.imagePadding = 7;
  c.title = text.length ? text : nil;
  if (text.length)
    c.attributedTitle =
        [[NSAttributedString alloc] initWithString:text
                                        attributes:@{NSFontAttributeName : TSFont(14, 650)}];
  if (symbol) c.image = TSIcon(symbol, 16);
  c.baseForegroundColor = primary ? TSColor(0x181a20) : TSText();
  button.configuration = c;
  button.accessibilityLabel = label ?: text;
  button.backgroundColor = primary ? TSPrimary() : UIColor.clearColor;
  return button;
}
@implementation TSSurfaceView
- (void)setAccent:(UIColor *)accent {
  if ([_accent isEqual:accent]) return;
  _accent = accent;
  [self setNeedsDisplay];
}
- (void)setStriped:(BOOL)striped {
  _striped = striped;
  [self setNeedsDisplay];
}
- (void)drawRect:(CGRect)rect {
  CGContextRef c = UIGraphicsGetCurrentContext();
  CGRect bounds = self.bounds;
  UIColor *base = TSColor(0x232428);
  [base setFill];
  UIRectFill(bounds);
  CGColorSpaceRef space = CGColorSpaceCreateDeviceRGB();
  CGFloat r = 0, g = 0, b = 0, a = 1;
  [(_accent ?: TSPrimary()) getRed:&r green:&g blue:&b alpha:&a];
  NSArray *colors = @[
    (id)[UIColor colorWithRed:.137 * .87 + r * .13
                        green:.141 * .87 + g * .13
                         blue:.157 * .87 + b * .13
                        alpha:1]
        .CGColor,
    (id)base.CGColor
  ];
  CGGradientRef gradient = CGGradientCreateWithColors(space, (__bridge CFArrayRef)colors, NULL);
  CGFloat w = bounds.size.width, h = bounds.size.height;
  CGContextDrawLinearGradient(c, gradient, CGPointZero, CGPointMake(w, h * .48),
                              kCGGradientDrawsAfterEndLocation);
  CGGradientRelease(gradient);
  CGColorSpaceRelease(space);
  if (_striped) {
    [[[UIColor whiteColor] colorWithAlphaComponent:.045] setFill];
    UIBezierPath *path = [UIBezierPath new];
    [path moveToPoint:CGPointMake(w * .84, 0)];
    [path addLineToPoint:CGPointMake(w, 0)];
    [path addLineToPoint:CGPointMake(w, h)];
    [path addLineToPoint:CGPointMake(w * .84 - h * .42, h)];
    [path closePath];
    [path fill];
    [[[UIColor whiteColor] colorWithAlphaComponent:.12] setStroke];
    UIBezierPath *line = [UIBezierPath new];
    [line moveToPoint:CGPointMake(w * .74, 0)];
    [line addLineToPoint:CGPointMake(w * .74 - h * .42, h)];
    [line stroke];
  }
}
@end
