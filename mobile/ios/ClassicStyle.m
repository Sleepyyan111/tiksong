#import "ClassicStyle.h"
#import <CoreText/CoreText.h>

UIColor *TSColor(unsigned rgb) {
  return [UIColor colorWithRed:((rgb >> 16) & 255) / 255.0
                         green:((rgb >> 8) & 255) / 255.0
                          blue:(rgb & 255) / 255.0
                         alpha:1];
}
static NSDictionary *preferences;
void TSSetPreferences(NSDictionary *value) { preferences = [value copy]; }
static UIColor *TSPair(unsigned dark, unsigned light) {
  return [UIColor colorWithDynamicProvider:^UIColor *(UITraitCollection *traits) {
    return TSColor(traits.userInterfaceStyle == UIUserInterfaceStyleLight ? light : dark);
  }];
}
UIColor *TSBackground(void) {
  NSDictionary *colors = @{
    @"black" : @[ @0, @0xffffff ],
    @"warm" : @[ @0x221c18, @0xfaf5ef ],
    @"navy" : @[ @0x121d2b, @0xf0f6fc ],
    @"forest" : @[ @0x14241a, @0xf2f9f2 ],
    @"plum" : @[ @0x241925, @0xfaf3fa ]
  };
  NSArray *pair = colors[preferences[@"background"] ?: @"default"];
  return pair ? TSPair([pair[0] unsignedIntValue], [pair[1] unsignedIntValue])
              : TSPair(0x191a1d, 0xf8f8fa);
}
UIColor *TSSurface(void) { return TSPair(0x28292e, 0xe9eaee); }
UIColor *TSText(void) { return TSPair(0xf3f4f6, 0x18191d); }
UIColor *TSMuted(void) { return TSPair(0xa4a7b0, 0x60636c); }
UIColor *TSPrimary(void) { return TSPair(0xe1e5eb, 0xadb8c6); }
UIColor *TSBorder(void) { return TSPair(0x3a3b40, 0xcacbd0); }
UIColor *TSChrome(void) { return TSPair(0x101114, 0xf1f1f4); }
UIColor *TSAccentNamed(NSString *name) {
  NSDictionary *colors = @{
    @"coral" : @0xfb5654,
    @"rose" : @0xf24483,
    @"amber" : @0xf6a322,
    @"lime" : @0x9bd348,
    @"teal" : @0x21baad,
    @"sky" : @0x20abe5,
    @"violet" : @0xa580ef,
    @"mint" : @0x71dba9,
    @"gold" : @0xecc750,
    @"mono" : @0xdedede
  };
  NSNumber *rgb = colors[name ?: @""];
  return rgb ? TSColor(rgb.unsignedIntValue) : nil;
}
UIFont *TSFont(CGFloat size, NSInteger weight) {
  NSString *textSize = preferences[@"textSize"];
  size *= [textSize isEqual:@"l"] ? 1.125 : ([textSize isEqual:@"s"] ? .9375 : 1);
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
  if (r >= 6 && r <= 18) {
    if ([preferences[@"radius"] isEqual:@"sharp"]) r = 4;
    if ([preferences[@"radius"] isEqual:@"round"]) r = MIN(r * 1.4, 24);
  }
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
@implementation TSGlass {
  CAGradientLayer *_sheen;
}
+ (instancetype)behind:(UIView *)view {
  TSGlass *glass = [[self alloc] initWithEffect:nil];
  glass.frame = view.bounds;
  glass.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
  glass.accessibilityElementsHidden = YES;
  glass.userInteractionEnabled = NO;
  glass->_sheen = [CAGradientLayer layer];
  glass->_sheen.startPoint = CGPointZero;
  glass->_sheen.endPoint = CGPointMake(1, 1);
  [glass.contentView.layer addSublayer:glass->_sheen];
  [view insertSubview:glass atIndex:0];
  [NSNotificationCenter.defaultCenter
      addObserver:glass
         selector:@selector(refreshMaterial)
             name:UIAccessibilityReduceTransparencyStatusDidChangeNotification
           object:nil];
  [glass refreshMaterial];
  return glass;
}
- (void)setWash:(UIColor *)wash {
  if ([_wash isEqual:wash]) return;
  _wash = wash;
  [self updateSheen];
}
- (void)updateSheen {
  UIColor *tint = _wash ?: TSText();
  _sheen.colors = @[
    (id)[tint colorWithAlphaComponent:_wash ? .18 : .065].CGColor,
    (id)[tint colorWithAlphaComponent:.025].CGColor
  ];
}
- (void)refreshMaterial {
  BOOL solid = UIAccessibilityIsReduceTransparencyEnabled();
  self.effect = solid ? nil : [UIBlurEffect effectWithStyle:UIBlurEffectStyleSystemThinMaterial];
  self.backgroundColor = solid ? TSSurface() : UIColor.clearColor;
  [self updateSheen];
}
- (void)layoutSubviews {
  [super layoutSubviews];
  _sheen.frame = self.contentView.bounds;
}
- (void)traitCollectionDidChange:(UITraitCollection *)previous {
  [super traitCollectionDidChange:previous];
  if ([self.traitCollection hasDifferentColorAppearanceComparedToTraitCollection:previous])
    [self updateSheen];
}
@end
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
  UIColor *base = [TSSurface() resolvedColorWithTraitCollection:self.traitCollection];
  [base setFill];
  UIRectFill(bounds);
  CGColorSpaceRef space = CGColorSpaceCreateDeviceRGB();
  CGFloat r = 0, g = 0, b = 0, a = 1;
  [(_accent ?: TSPrimary()) getRed:&r green:&g blue:&b alpha:&a];
  CGFloat br = 0, bg = 0, bb = 0;
  [base getRed:&br green:&bg blue:&bb alpha:nil];
  NSArray *colors = @[
    (id)[UIColor colorWithRed:br * .84 + r * .16
                        green:bg * .84 + g * .16
                         blue:bb * .84 + b * .16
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
