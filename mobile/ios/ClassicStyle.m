#import "ClassicStyle.h"
#import "AccentContrast.h"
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
UIColor *TSTrackColor(void) { return TSPair(0x484a50, 0xbec1c9); }

static unsigned TSRGBValue(UIColor *color) {
  CGFloat r = 0, g = 0, b = 0;
  [color getRed:&r green:&g blue:&b alpha:nil];
  return ((unsigned)lround(r * 255) << 16) | ((unsigned)lround(g * 255) << 8) |
         (unsigned)lround(b * 255);
}

UIColor *TSContrastAccent(UIColor *source, UITraitCollection *traits) {
  unsigned rgb = TSRGBValue([source resolvedColorWithTraitCollection:traits]);
  return TSColor(TSReadableAccent(rgb, traits.userInterfaceStyle == UIUserInterfaceStyleLight));
}
UIColor *TSAccentInk(UIColor *color) {
  return TSColor(TSAccentInkRGB(TSRGBValue(color)));
}
void TSFillButton(UIButton *button, UIColor *accent) {
  if (!button || [button.backgroundColor isEqual:accent]) return;
  button.backgroundColor = accent;
  UIButtonConfiguration *configuration = button.configuration;
  configuration.baseForegroundColor = TSAccentInk(accent);
  button.configuration = configuration;
}
void TSStyleSlider(UISlider *slider, UIColor *accent) {
  if (!slider || [slider.minimumTrackTintColor isEqual:accent]) return;
  slider.minimumTrackTintColor = accent;
  slider.maximumTrackTintColor = TSTrackColor();
  // A two-tone thumb keeps its edge visible even on a fully filled silver rail.
  UIGraphicsImageRenderer *renderer =
      [[UIGraphicsImageRenderer alloc] initWithSize:CGSizeMake(20, 20)];
  UIImage *thumb = [renderer imageWithActions:^(UIGraphicsImageRendererContext *context) {
    [accent setFill];
    CGContextFillEllipseInRect(context.CGContext, CGRectMake(0, 0, 20, 20));
    [TSAccentInk(accent) setFill];
    CGContextFillEllipseInRect(context.CGContext, CGRectMake(2, 2, 16, 16));
    [accent setFill];
    CGContextFillEllipseInRect(context.CGContext, CGRectMake(4, 4, 12, 12));
  }];
  [slider setThumbImage:thumb forState:UIControlStateNormal];
  [slider setThumbImage:thumb forState:UIControlStateHighlighted];
}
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
  c.baseForegroundColor = primary ? TSAccentInk(TSPrimary()) : TSText();
  button.configuration = c;
  button.accessibilityLabel = label ?: text;
  button.backgroundColor = primary ? TSPrimary() : UIColor.clearColor;
  if (primary) button.tag = 710;
  return button;
}
@implementation TSSearchScopes {
  UIStackView *_choices;
  NSLayoutConstraint *_height;
  NSString *_selection;
  UIColor *_accent;
}
- (instancetype)initWithTitles:(NSArray<NSString *> *)titles choose:(void (^)(NSString *))choose {
  if ((self = [super initWithFrame:CGRectZero])) {
    self.showsHorizontalScrollIndicator = NO;
    self.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
    self.accessibilityLabel = @"Search filters";
    self.alwaysBounceHorizontal = NO;
    self.delaysContentTouches = NO;
    _height = [self.heightAnchor constraintEqualToConstant:0];
    _height.active = YES;
    _choices = TSStack(NO, 7);
    _choices.translatesAutoresizingMaskIntoConstraints = NO;
    [self addSubview:_choices];
    [NSLayoutConstraint activateConstraints:@[
      [_choices.leadingAnchor constraintEqualToAnchor:self.contentLayoutGuide.leadingAnchor],
      [_choices.trailingAnchor constraintEqualToAnchor:self.contentLayoutGuide.trailingAnchor],
      [_choices.topAnchor constraintEqualToAnchor:self.contentLayoutGuide.topAnchor constant:10],
      [_choices.bottomAnchor constraintEqualToAnchor:self.contentLayoutGuide.bottomAnchor],
      [_choices.widthAnchor constraintGreaterThanOrEqualToAnchor:self.frameLayoutGuide.widthAnchor],
      [_choices.heightAnchor constraintEqualToConstant:36]
    ]];
    _choices.distribution = UIStackViewDistributionFillProportionally;
    for (NSString *title in titles) {
      UIButton *button = TSButton(title, nil, title, NO);
      button.accessibilityIdentifier = title;
      UIButtonConfiguration *c = button.configuration;
      c.contentInsets = NSDirectionalEdgeInsetsMake(2, 13, 2, 13);
      c.attributedTitle = [[NSAttributedString alloc] initWithString:title
                                                          attributes:@{NSFontAttributeName: TSFont(13, 650)}];
      button.configuration = c;
      [button setContentCompressionResistancePriority:UILayoutPriorityRequired
                                             forAxis:UILayoutConstraintAxisHorizontal];
      TSRound(button, 19);
      TSRespond(button, ^{ choose(title); });
      [_choices addArrangedSubview:button];
    }
  }
  return self;
}
- (BOOL)showSelection:(NSString *)selection accent:(UIColor *)accent {
  BOOL resized = !!selection.length != !!_selection.length;
  BOOL changed = ![_selection isEqual:selection];
  if (!changed && [_accent isEqual:accent]) return NO;
  _height.constant = selection.length ? 46 : 0;
  _selection = [selection copy];
  _accent = accent;
  self.accessibilityElementsHidden = !selection.length;
  if (!selection.length) {
    self.contentOffset = CGPointZero;
    return resized;
  }
  BOOL animate = self.window && !resized && !UIAccessibilityIsReduceMotionEnabled();
  for (UIButton *button in _choices.arrangedSubviews) {
    BOOL active = [button.accessibilityIdentifier isEqual:selection];
    button.accessibilityTraits = UIAccessibilityTraitButton | (active ? UIAccessibilityTraitSelected : 0);
    UIButtonConfiguration *c = button.configuration;
    c.baseForegroundColor = active ? TSAccentInk(accent) : TSMuted();
    button.configuration = c;
    [UIView animateWithDuration:animate ? .17 : 0 delay:0
                        options:UIViewAnimationOptionAllowUserInteraction | UIViewAnimationOptionBeginFromCurrentState
                     animations:^{ button.backgroundColor = active ? accent : TSSurface(); }
                     completion:nil];
    if (active && changed)
      dispatch_async(dispatch_get_main_queue(), ^{
        if (self.window && [self->_selection isEqual:selection]) {
          [self layoutIfNeeded];
          [self scrollRectToVisible:[button convertRect:button.bounds toView:self] animated:animate];
        }
      });
  }
  return resized;
}
@end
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
  BOOL neutral = _wash && TSNeutral(TSRGBValue(_wash));
  self.contentView.backgroundColor = _wash ? [TSBackground() colorWithAlphaComponent:neutral ? .65 : .38]
                                          : UIColor.clearColor;
  _sheen.colors = @[
    (id)[tint colorWithAlphaComponent:neutral ? .075 : _wash ? .18 : .065].CGColor,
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
