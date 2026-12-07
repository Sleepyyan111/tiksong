#import "NativeLibrary.h"
#import "NativeAudio.h"

static UIColor *Paper(void) { return [UIColor colorWithRed:.07 green:.08 blue:.09 alpha:1]; }
static UIColor *Mint(void) { return [UIColor colorWithRed:.64 green:.90 blue:.78 alpha:1]; }
static UIColor *Tint(NSString *hex) {
  if (hex.length != 7) return Paper();
  unsigned rgb = 0;
  [[NSScanner scannerWithString:[hex substringFromIndex:1]] scanHexInt:&rgb];
  return [UIColor colorWithRed:((rgb >> 16) & 255) / 510.0
                         green:((rgb >> 8) & 255) / 510.0
                          blue:(rgb & 255) / 510.0
                         alpha:1];
}
static UILabel *Text(CGFloat size, UIFontWeight weight) {
  UILabel *label = [UILabel new];
  label.font = [UIFontMetrics.defaultMetrics scaledFontForFont:[UIFont systemFontOfSize:size
                                                                                 weight:weight]];
  label.adjustsFontForContentSizeCategory = YES;
  label.textColor = UIColor.whiteColor;
  label.lineBreakMode = NSLineBreakByTruncatingTail;
  return label;
}
@interface ArtworkHeader : UIView
@end
@implementation ArtworkHeader
+ (Class)layerClass {
  return CAGradientLayer.class;
}
@end

@interface NativeLibrary () <UITableViewDataSource, UITableViewDelegate, UISearchBarDelegate>
@property(nonatomic, strong) NSDictionary *model;
@property(nonatomic, strong) UITableView *table;
@property(nonatomic, strong) UILabel *titleLabel, *notice, *caption;
@property(nonatomic, strong) UISearchBar *search;
@property(nonatomic, strong) UIStackView *dock, *tabs, *head, *stack;
@property(nonatomic, strong) UIButton *back;
@property(nonatomic, strong) NSCache *images, *colors;
@property(nonatomic, strong) NSMutableSet *loading;
@property(nonatomic, strong) NSMutableDictionary<NSString *, NSNumber *> *offsets;
@property(nonatomic) float position;
@property(nonatomic, strong) NSURL *artDirectory;
@property(nonatomic, strong) dispatch_queue_t artQueue;
@end

@implementation NativeLibrary
- (void)act:(NSString *)action value:(NSString *)value {
  NSData *data = [NSJSONSerialization dataWithJSONObject:@[ action, value ?: @"" ]
                                                 options:0
                                                   error:nil];
  NSString *args = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
  [self.engine evaluateJavaScript:[NSString stringWithFormat:@"window.tsNative?.act(...%@)", args]
                completionHandler:nil];
}
- (UIButton *)button:(NSString *)title action:(NSString *)action {
  UIButton *b = [UIButton buttonWithType:UIButtonTypeSystem];
  [b setTitle:title forState:UIControlStateNormal];
  b.tintColor = Mint();
  __weak NativeLibrary *owner = self;
  [b addAction:[UIAction actionWithHandler:^(UIAction *a) {
       [owner act:action value:nil];
     }]
      forControlEvents:UIControlEventTouchUpInside];
  return b;
}
- (void)viewDidLoad {
  [super viewDidLoad];
  self.overrideUserInterfaceStyle = UIUserInterfaceStyleDark;
  self.view.backgroundColor = Paper();
  self.images = [NSCache new];
  self.images.countLimit = 80;
  self.colors = [NSCache new];
  self.loading = [NSMutableSet new];
  self.offsets = [NSMutableDictionary new];
  self.artQueue = dispatch_queue_create("app.tiksong.artwork", DISPATCH_QUEUE_SERIAL);
  self.stack = [UIStackView new];
  self.stack.axis = UILayoutConstraintAxisVertical;
  self.stack.translatesAutoresizingMaskIntoConstraints = NO;
  [self.view addSubview:self.stack];
  UILayoutGuide *safe = self.view.safeAreaLayoutGuide;
  [NSLayoutConstraint activateConstraints:@[
    [self.stack.topAnchor constraintEqualToAnchor:safe.topAnchor],
    [self.stack.bottomAnchor constraintEqualToAnchor:safe.bottomAnchor],
    [self.stack.leadingAnchor constraintEqualToAnchor:safe.leadingAnchor],
    [self.stack.trailingAnchor constraintEqualToAnchor:safe.trailingAnchor]
  ]];
  self.head = [UIStackView new];
  self.head.axis = UILayoutConstraintAxisVertical;
  self.head.layoutMarginsRelativeArrangement = YES;
  self.head.directionalLayoutMargins = NSDirectionalEdgeInsetsMake(10, 20, 8, 20);
  [self.stack addArrangedSubview:self.head];
  self.back = [self button:@"‹   Back" action:@"back"];
  self.back.contentHorizontalAlignment = UIControlContentHorizontalAlignmentLeading;
  [self.head addArrangedSubview:self.back];
  self.back.hidden = YES;
  self.caption = Text(13, UIFontWeightMedium);
  self.caption.textColor = UIColor.secondaryLabelColor;
  [self.head addArrangedSubview:self.caption];
  self.titleLabel = Text(32, UIFontWeightBold);
  self.titleLabel.text = @"Library";
  [self.head addArrangedSubview:self.titleLabel];
  self.search = [UISearchBar new];
  self.search.searchBarStyle = UISearchBarStyleMinimal;
  self.search.placeholder = @"Songs, artists and playlists";
  self.search.delegate = self;
  self.search.hidden = YES;
  [self.head addArrangedSubview:self.search];
  self.table = [[UITableView alloc] initWithFrame:CGRectZero style:UITableViewStylePlain];
  self.table.backgroundColor = Paper();
  self.table.separatorStyle = UITableViewCellSeparatorStyleNone;
  self.table.dataSource = self;
  self.table.delegate = self;
  self.table.keyboardDismissMode = UIScrollViewKeyboardDismissModeOnDrag;
  self.table.rowHeight = 63;
  [self.stack addArrangedSubview:self.table];
  self.notice = Text(13, UIFontWeightMedium);
  self.notice.textAlignment = NSTextAlignmentCenter;
  self.notice.textColor = UIColor.secondaryLabelColor;
  self.notice.numberOfLines = 2;
  [self.stack addArrangedSubview:self.notice];
  self.dock = [UIStackView new];
  self.dock.backgroundColor = UIColor.secondarySystemBackgroundColor;
  self.dock.layer.cornerRadius = 10;
  self.dock.directionalLayoutMargins = NSDirectionalEdgeInsetsMake(4, 12, 4, 12);
  self.dock.layoutMarginsRelativeArrangement = YES;
  [self.stack addArrangedSubview:self.dock];
  self.dock.hidden = YES;
  self.tabs = [UIStackView new];
  self.tabs.distribution = UIStackViewDistributionFillEqually;
  [self.stack addArrangedSubview:self.tabs];
  [self.tabs.heightAnchor constraintEqualToConstant:54].active = YES;
  NSArray *keys = @[ @"library", @"search", @"import", @"profile" ],
          *names = @[ @"Library", @"Search", @"Import", @"Settings" ],
          *icons =
              @[ @"rectangle.stack", @"magnifyingglass", @"plus.circle", @"slider.horizontal.3" ];
  for (int i = 0; i < 4; i++) {
    UIButton *b = [self button:names[i] action:[@"tab:" stringByAppendingString:keys[i]]];
    UIButtonConfiguration *c = UIButtonConfiguration.plainButtonConfiguration;
    c.title = names[i];
    c.image = [UIImage systemImageNamed:icons[i]];
    c.imagePlacement = NSDirectionalRectEdgeTop;
    c.imagePadding = 2;
    c.preferredSymbolConfigurationForImage =
        [UIImageSymbolConfiguration configurationWithPointSize:17];
    b.configuration = c;
    [self.tabs addArrangedSubview:b];
  }
}
- (void)searchBar:(UISearchBar *)bar textDidChange:(NSString *)value {
  [self act:@"query" value:value];
}
- (void)searchBarSearchButtonClicked:(UISearchBar *)bar {
  [bar resignFirstResponder];
}
- (void)userContentController:(WKUserContentController *)controller
      didReceiveScriptMessage:(WKScriptMessage *)message {
  WKSecurityOrigin *origin = message.frameInfo.securityOrigin;
  if (!message.frameInfo.mainFrame || ![origin.protocol isEqual:@"https"] ||
      ![origin.host isEqual:@"tiksong.lovable.app"] || ![message.body isKindOfClass:NSString.class])
    return;
  NSDictionary *m =
      [NSJSONSerialization JSONObjectWithData:[message.body dataUsingEncoding:NSUTF8StringEncoding]
                                      options:0
                                        error:nil];
  if (![m isKindOfClass:NSDictionary.class]) return;
  if (m[@"progress"]) {
    self.position = [m[@"progress"] floatValue];
    UISlider *slider = (UISlider *)[self.table viewWithTag:83];
    if (slider && !slider.tracking) slider.value = [m[@"progress"] floatValue];
    return;
  }
  if ([m[@"system"] isEqual:@"credentials"]) {
    NSString *mode = m[@"mode"];
    UIAlertController *a = [UIAlertController
        alertControllerWithTitle:[mode isEqual:@"email"] ? @"Sign in" : @"Create account"
                         message:nil
                  preferredStyle:UIAlertControllerStyleAlert];
    [a addTextFieldWithConfigurationHandler:^(UITextField *f) {
      f.placeholder = @"Email";
      f.keyboardType = UIKeyboardTypeEmailAddress;
      f.autocapitalizationType = UITextAutocapitalizationTypeNone;
    }];
    [a addTextFieldWithConfigurationHandler:^(UITextField *f) {
      f.placeholder = @"Password";
      f.secureTextEntry = YES;
    }];
    [a addAction:[UIAlertAction actionWithTitle:@"Cancel"
                                          style:UIAlertActionStyleCancel
                                        handler:nil]];
    [a addAction:[UIAlertAction actionWithTitle:@"Continue"
                                          style:UIAlertActionStyleDefault
                                        handler:^(UIAlertAction *action) {
                                          NSDictionary *c = @{
                                            @"email" : a.textFields[0].text ?: @"",
                                            @"password" : a.textFields[1].text ?: @""
                                          };
                                          [self act:mode
                                              value:[[NSString alloc]
                                                        initWithData:[NSJSONSerialization
                                                                         dataWithJSONObject:c
                                                                                    options:0
                                                                                      error:nil]
                                                            encoding:NSUTF8StringEncoding]];
                                        }]];
    [self presentViewController:a animated:YES completion:nil];
    return;
  }
  if (m[@"screen"]) {
    [self render:m[@"screen"]];
    return;
  }
  if (m[@"art"]) {
    NSString *key = [m[@"art"] stringByAppendingString:[m[@"large"] boolValue] ? @"@" : @""];
    UIImage *im = [UIImage imageWithData:[[NSData alloc] initWithBase64EncodedString:m[@"image"]
                                                                             options:0]];
    if (im) {
      NSURL *file = [self artworkFile:key];
      NSData *bytes = [[NSData alloc] initWithBase64EncodedString:m[@"image"] options:0];
      if (file && bytes)
        dispatch_async(self.artQueue, ^{
          [bytes writeToURL:file options:NSDataWritingAtomic error:nil];
        });
      [self.images setObject:im forKey:key];
      [self.audio setArtwork:im forTrack:m[@"art"]];
      [self.colors setObject:Tint(m[@"color"]) forKey:m[@"art"]];
      [self paint:self.view key:key image:im];
      [self tintHeader];
    }
    [self.loading removeObject:key];
    return;
  }
  if (m[@"system"] && self.systemAction) self.systemAction(m[@"system"], m[@"version"]);
}
- (void)paint:(UIView *)view key:(NSString *)key image:(UIImage *)image {
  if ([view isKindOfClass:UIImageView.class] && [view.accessibilityIdentifier isEqual:key]) {
    ((UIImageView *)view).contentMode = UIViewContentModeScaleAspectFill;
    ((UIImageView *)view).image = image;
  }
  for (UIView *child in view.subviews) [self paint:child key:key image:image];
}
- (NSURL *)artworkFile:(NSString *)key {
  if (!key.length || key.length > 170 ||
      [key rangeOfCharacterFromSet:
               [[NSCharacterSet
                   characterSetWithCharactersInString:
                       @"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-@_"]
                   invertedSet]]
              .location != NSNotFound)
    return nil;
  return
      [self.artDirectory URLByAppendingPathComponent:[key stringByAppendingPathExtension:@"jpg"]];
}
- (UIImageView *)art:(NSString *)song large:(BOOL)large {
  UIImageView *v = [UIImageView new];
  v.backgroundColor = UIColor.secondarySystemBackgroundColor;
  v.clipsToBounds = YES;
  v.layer.cornerRadius = large ? 3 : 6;
  v.contentMode = UIViewContentModeScaleAspectFill;
  if (!song.length) return v;
  NSString *key = [song stringByAppendingString:large ? @"@" : @""];
  v.accessibilityIdentifier = key;
  v.image = [self.images objectForKey:key];
  if (!v.image) {
    v.image = [UIImage systemImageNamed:@"music.note"];
    v.tintColor = UIColor.tertiaryLabelColor;
    v.contentMode = UIViewContentModeCenter;
  }
  if (![self.images objectForKey:key] && ![self.loading containsObject:key]) {
    [self.loading addObject:key];
    NSURL *file = [self artworkFile:key];
    NSURL *directory = self.artDirectory;
    if (file)
      dispatch_async(self.artQueue, ^{
        UIImage *cached = [UIImage imageWithContentsOfFile:file.path];
        if (cached)
          dispatch_async(dispatch_get_main_queue(), ^{
            if (![directory isEqual:self.artDirectory] || [self.images objectForKey:key]) return;
            [self.images setObject:cached forKey:key];
            [self paint:self.view key:key image:cached];
            [self.audio setArtwork:cached forTrack:song];
          });
      });
    NSData *data = [NSJSONSerialization dataWithJSONObject:@[ song, @(large) ] options:0 error:nil];
    [self.engine
        evaluateJavaScript:[NSString stringWithFormat:@"window.tsNative?.art(...%@)",
                                                      [[NSString alloc]
                                                          initWithData:data
                                                              encoding:NSUTF8StringEncoding]]
         completionHandler:nil];
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 4 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
      [self.loading removeObject:key];
    });
  }
  return v;
}
- (void)tintHeader {
  NSString *first = [self.model[@"heroes"] firstObject];
  BOOL match = [self.model[@"coverAccent"] boolValue];
  UIColor *tone = (match && first) ? [self.colors objectForKey:first] : nil;
  self.head.backgroundColor = tone ?: Paper();
  if ([self.table.tableHeaderView isKindOfClass:ArtworkHeader.class]) {
    CAGradientLayer *layer = (CAGradientLayer *)self.table.tableHeaderView.layer;
    layer.colors = @[ (id)(tone ?: Paper()).CGColor, (id)Paper().CGColor ];
  }
  id mini = self.model[@"mini"];
  UIColor *miniTone = (match && [mini isKindOfClass:NSDictionary.class])
                          ? [self.colors objectForKey:mini[@"id"]]
                          : nil;
  self.dock.backgroundColor = miniTone ?: UIColor.secondarySystemBackgroundColor;
}
- (void)hero:(NSArray *)heroes {
  BOOL detail = [self.model[@"page"] hasPrefix:@"list:"] ||
                [self.model[@"page"] hasPrefix:@"song:"] || [self.model[@"page"] isEqual:@"player"];
  if (!heroes.count && !detail) {
    self.table.tableHeaderView = nil;
    return;
  }
  CGFloat edge = MIN(280, MAX(170, self.view.bounds.size.width - 80));
  if (!heroes.count) edge = 0;
  UIView *wrapper = [[ArtworkHeader alloc]
      initWithFrame:CGRectMake(0, 0, self.view.bounds.size.width, edge + (detail ? 90 : 24))];
  UIView *mosaic = [[UIView alloc]
      initWithFrame:CGRectMake((wrapper.bounds.size.width - edge) / 2, 8, edge, edge)];
  mosaic.autoresizingMask =
      UIViewAutoresizingFlexibleLeftMargin | UIViewAutoresizingFlexibleRightMargin;
  [wrapper addSubview:mosaic];
  int side = heroes.count >= 4 ? 2 : 1;
  for (int i = 0; heroes.count && i < side * side; i++) {
    UIImageView *v = [self art:heroes[i] large:YES];
    CGFloat w = edge / side;
    v.frame = CGRectMake(i % side * w, i / side * w, w, w);
    [mosaic addSubview:v];
  }
  if ([self.model[@"page"] isEqual:@"player"]) {
    UIPanGestureRecognizer *pan =
        [[UIPanGestureRecognizer alloc] initWithTarget:self action:@selector(panCover:)];
    pan.maximumNumberOfTouches = 1;
    pan.delegate = (id<UIGestureRecognizerDelegate>)self;
    [mosaic addGestureRecognizer:pan];
  }
  if (detail) {
    UILabel *name = Text(29, UIFontWeightBold);
    name.text = self.model[@"title"];
    name.frame = CGRectMake(20, edge + 16, wrapper.bounds.size.width - 40, 36);
    [wrapper addSubview:name];
    UILabel *meta = Text(14, UIFontWeightMedium);
    meta.text = self.model[@"subtitle"];
    meta.textColor = UIColor.secondaryLabelColor;
    meta.frame = CGRectMake(20, edge + 52, wrapper.bounds.size.width - 40, 22);
    [wrapper addSubview:meta];
  }
  self.table.tableHeaderView = wrapper;
}
- (BOOL)gestureRecognizerShouldBegin:(UIGestureRecognizer *)gesture {
  if (![gesture isKindOfClass:UIPanGestureRecognizer.class]) return YES;
  CGPoint velocity = [(UIPanGestureRecognizer *)gesture velocityInView:gesture.view];
  return fabs(velocity.x) > fabs(velocity.y);
}
- (void)panCover:(UIPanGestureRecognizer *)pan {
  UIView *art = pan.view;
  CGFloat width = MAX(1, art.bounds.size.width);
  CGFloat x = [pan translationInView:self.view].x, speed = [pan velocityInView:self.view].x;
  BOOL reduced = UIAccessibilityIsReduceMotionEnabled();
  if (pan.state == UIGestureRecognizerStateChanged) {
    if (!reduced) {
      art.transform = CGAffineTransformMakeTranslation(MAX(-width, MIN(width, x)) * .78, 0);
      art.alpha = 1 - .25 * MIN(1, fabs(x) / width);
    }
  } else if (pan.state == UIGestureRecognizerStateEnded ||
             pan.state == UIGestureRecognizerStateCancelled) {
    BOOL skip = pan.state == UIGestureRecognizerStateEnded &&
                (fabs(x) > width * .22 || (fabs(x) > 15 && fabs(speed) > 550));
    if (skip) [self act:x < 0 ? @"next" : @"previous" value:nil];
    [UIView animateWithDuration:reduced ? 0 : .19
                          delay:0
                        options:UIViewAnimationOptionBeginFromCurrentState |
                                UIViewAnimationOptionAllowUserInteraction
                     animations:^{
                       art.transform = CGAffineTransformIdentity;
                       art.alpha = 1;
                     }
                     completion:nil];
  }
}
- (void)render:(NSDictionary *)model {
  [self loadViewIfNeeded];
  NSDictionary *previous = self.model;
  self.model = model;
  NSString *owner = model[@"owner"];
  if (![owner isEqual:previous[@"owner"]]) {
    [self.images removeAllObjects];
    [self.colors removeAllObjects];
    [self.loading removeAllObjects];
    [self.offsets removeAllObjects];
    NSURL *root = [[NSFileManager.defaultManager URLsForDirectory:NSCachesDirectory
                                                        inDomains:NSUserDomainMask]
                       .firstObject URLByAppendingPathComponent:@"TikSongArtwork"];
    NSString *scope = [[NSUUID alloc] initWithUUIDString:owner] ? owner : @"device";
    self.artDirectory = [root URLByAppendingPathComponent:scope];
    NSURL *directory = self.artDirectory;
    dispatch_async(self.artQueue, ^{
      [NSFileManager.defaultManager createDirectoryAtURL:directory
                             withIntermediateDirectories:YES
                                              attributes:nil
                                                   error:nil];
    });
    self.search.text = @"";
  }
  BOOL moved = ![previous[@"page"] isEqual:model[@"page"]];
  if (moved && previous[@"page"]) self.offsets[previous[@"page"]] = @(self.table.contentOffset.y);
  self.titleLabel.text = model[@"title"];
  self.titleLabel.hidden = [model[@"page"] hasPrefix:@"list:"] ||
                           [model[@"page"] hasPrefix:@"song:"] ||
                           [model[@"page"] isEqual:@"player"];
  self.caption.hidden = self.titleLabel.hidden;
  self.caption.text = model[@"subtitle"];
  self.back.hidden = ![model[@"back"] boolValue];
  self.search.hidden = ![model[@"search"] boolValue];
  if (moved && self.search.hidden) [self.search resignFirstResponder];
  if (moved || ![previous[@"heroes"] isEqual:model[@"heroes"]] ||
      ![previous[@"subtitle"] isEqual:model[@"subtitle"]] ||
      ![previous[@"title"] isEqual:model[@"title"]])
    [self hero:model[@"heroes"]];
  [self tintHeader];
  if (moved || ![previous[@"rows"] isEqual:model[@"rows"]]) [self.table reloadData];
  if (moved) {
    CGFloat y = MAX(0, MIN([self.offsets[model[@"page"]] doubleValue],
                           self.table.contentSize.height - self.table.bounds.size.height));
    [self.table setContentOffset:CGPointMake(0, y) animated:NO];
    if (!UIAccessibilityIsReduceMotionEnabled()) {
      self.table.alpha = .55;
      NSArray *order = @[ @"library", @"search", @"import", @"profile" ];
      NSInteger delta = (NSInteger)[order indexOfObject:model[@"tab"]] -
                        (NSInteger)[order indexOfObject:previous[@"tab"] ?: @"library"];
      if (!delta) delta = [model[@"depth"] integerValue] - [previous[@"depth"] integerValue];
      self.table.transform = CGAffineTransformMakeTranslation(delta < 0 ? -22 : 22, 0);
      [UIView animateWithDuration:.18
                       animations:^{
                         self.table.alpha = 1;
                         self.table.transform = CGAffineTransformIdentity;
                       }];
    }
  }
  NSString *notice = model[@"notice"];
  self.notice.text =
      notice.length ? notice : ([model[@"offline"] boolValue] ? @"You’re offline" : @"");
  self.notice.hidden = !self.notice.text.length;
  NSDictionary *mini = [model[@"mini"] isKindOfClass:NSDictionary.class] ? model[@"mini"] : nil;
  if (moved || ![previous[@"mini"] isEqual:model[@"mini"]]) {
    for (UIView *v in self.dock.arrangedSubviews) [v removeFromSuperview];
    self.dock.hidden = !mini || [model[@"page"] isEqual:@"player"];
    if (mini && !self.dock.hidden) {
      UIImageView *v = [self art:mini[@"id"] large:NO];
      [self.dock addArrangedSubview:v];
      [v.widthAnchor constraintEqualToConstant:42].active = YES;
      [v.heightAnchor constraintEqualToConstant:42].active = YES;
      UIButton *name = [self button:mini[@"title"] action:@"player"];
      name.titleLabel.lineBreakMode = NSLineBreakByTruncatingTail;
      [self.dock addArrangedSubview:name];
      UIButton *play = [self button:[mini[@"playing"] boolValue] ? @"Pause" : @"Play"
                             action:@"toggle"];
      [self.dock addArrangedSubview:play];
      [play.widthAnchor constraintEqualToConstant:56].active = YES;
    }
  }
  NSArray *keys = @[ @"library", @"search", @"import", @"profile" ];
  for (NSUInteger i = 0; i < 4; i++)
    self.tabs.arrangedSubviews[i].tintColor =
        [keys[i] isEqual:model[@"tab"]] ? Mint() : UIColor.secondaryLabelColor;
}
- (NSInteger)tableView:(UITableView *)table numberOfRowsInSection:(NSInteger)section {
  return [self.model[@"rows"] count];
}
- (UITableViewCell *)tableView:(UITableView *)table cellForRowAtIndexPath:(NSIndexPath *)index {
  UITableViewCell *cell = [table dequeueReusableCellWithIdentifier:@"row"]
                              ?: [[UITableViewCell alloc] initWithStyle:UITableViewCellStyleSubtitle
                                                        reuseIdentifier:@"row"];
  NSDictionary *r = self.model[@"rows"][index.row];
  cell.backgroundColor = [r[@"action"] isEqual:@"list:saved"]
                             ? [UIColor colorWithRed:.15 green:.23 blue:.21 alpha:1]
                             : Paper();
  cell.accessoryView = nil;
  cell.accessoryType = UITableViewCellAccessoryNone;
  for (UIView *v in [cell.contentView.subviews copy])
    if (v.tag == 55) [v removeFromSuperview];
  UIListContentConfiguration *c = UIListContentConfiguration.subtitleCellConfiguration;
  c.text = r[@"title"];
  c.secondaryText = r[@"sub"];
  c.textProperties.font = [UIFont systemFontOfSize:17 weight:UIFontWeightSemibold];
  c.secondaryTextProperties.color = UIColor.secondaryLabelColor;
  UIImageView *art = nil;
  if (r[@"art"]) {
    UIImageView *v = [self art:r[@"art"] large:NO];
    v.tag = 55;
    v.frame = CGRectMake(18, 8, 47, 47);
    art = v;
    c.directionalLayoutMargins = NSDirectionalEdgeInsetsMake(5, 79, 5, 8);
  }
  cell.contentConfiguration = c;
  if (art) [cell.contentView addSubview:art];
  cell.contentView.alpha = [r[@"disabled"] boolValue] ? .42 : 1;
  cell.accessibilityTraits =
      [r[@"disabled"] boolValue] ? UIAccessibilityTraitNotEnabled : UIAccessibilityTraitNone;
  if (r[@"more"]) {
    UIButton *button = [self button:@"•••" action:r[@"more"]];
    button.frame = CGRectMake(0, 0, 44, 44);
    button.accessibilityLabel = [@"Options for " stringByAppendingString:r[@"title"]];
    cell.accessoryView = button;
  }
  if ([r[@"kind"] isEqual:@"playlist"])
    cell.accessoryType = UITableViewCellAccessoryDisclosureIndicator;
  if ([r[@"kind"] isEqual:@"playlistControls"]) {
    c.text = @"";
    cell.contentConfiguration = c;
    UIStackView *controls = [UIStackView new];
    controls.tag = 55;
    controls.spacing = 12;
    controls.frame = CGRectInset(cell.contentView.bounds, 18, 6);
    controls.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    UIView *spacer = [UIView new];
    [controls addArrangedSubview:spacer];
    UIButton *shuffle = [self button:@"" action:@"mix"];
    shuffle.accessibilityLabel = @"Shuffle playlist";
    [shuffle setImage:[UIImage systemImageNamed:@"shuffle"] forState:UIControlStateNormal];
    [controls addArrangedSubview:shuffle];
    [shuffle.widthAnchor constraintEqualToConstant:48].active = YES;
    UIButton *play = [self button:@"" action:@"first"];
    play.accessibilityLabel = @"Play playlist";
    [play setImage:[UIImage systemImageNamed:@"play.fill"] forState:UIControlStateNormal];
    play.backgroundColor = Mint();
    play.tintColor = Paper();
    play.layer.cornerRadius = 25;
    [controls addArrangedSubview:play];
    [play.widthAnchor constraintEqualToConstant:50].active = YES;
    play.enabled = shuffle.enabled = ![r[@"disabled"] boolValue];
    [cell.contentView addSubview:controls];
  }
  if ([r[@"kind"] isEqual:@"transport"]) {
    c.text = @"";
    cell.contentConfiguration = c;
    UIStackView *controls = [UIStackView new];
    controls.tag = 55;
    controls.distribution = UIStackViewDistributionFillEqually;
    controls.frame = CGRectInset(cell.contentView.bounds, 20, 3);
    controls.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    NSArray *icons =
                @[
                  @"backward.end.fill",
                  [r[@"title"] isEqual:@"Pause"] ? @"pause.circle.fill" : @"play.circle.fill",
                  @"forward.end.fill"
                ],
            *actions = @[ @"previous", @"toggle", @"next" ];
    for (int i = 0; i < 3; i++) {
      UIButton *b = [self button:@"" action:actions[i]];
      b.accessibilityLabel = i == 1 ? r[@"title"] : actions[i];
      [b setImage:[UIImage systemImageNamed:icons[i]
                          withConfiguration:[UIImageSymbolConfiguration
                                                configurationWithPointSize:i == 1 ? 43 : 23]]
          forState:UIControlStateNormal];
      [controls addArrangedSubview:b];
    }
    [cell.contentView addSubview:controls];
  }
  if ([r[@"kind"] isEqual:@"slider"]) {
    UISlider *slider = [[UISlider alloc] initWithFrame:CGRectMake(0, 0, 145, 44)];
    slider.continuous = NO;
    if ([r[@"action"] isEqual:@"seek"]) slider.tag = 83;
    slider.value = slider.tag == 83 ? self.position : [r[@"value"] floatValue];
    slider.accessibilityLabel = r[@"title"];
    slider.accessibilityIdentifier = r[@"action"];
    [slider addTarget:self action:@selector(slid:) forControlEvents:UIControlEventValueChanged];
    cell.accessoryView = slider;
  }
  return cell;
}
- (void)slid:(UISlider *)slider {
  [self act:slider.accessibilityIdentifier value:@(slider.value).stringValue];
}
- (void)tableView:(UITableView *)table didSelectRowAtIndexPath:(NSIndexPath *)idx {
  [table deselectRowAtIndexPath:idx animated:YES];
  NSDictionary *r = self.model[@"rows"][idx.row];
  if ([r[@"disabled"] boolValue] || ![r[@"action"] length] || [r[@"kind"] isEqual:@"slider"])
    return;
  if (!r[@"prompt"]) {
    [self act:r[@"action"] value:nil];
    return;
  }
  UIAlertController *a = [UIAlertController alertControllerWithTitle:r[@"title"]
                                                             message:nil
                                                      preferredStyle:UIAlertControllerStyleAlert];
  [a addTextFieldWithConfigurationHandler:^(UITextField *f) {
    f.placeholder = r[@"prompt"];
  }];
  [a addAction:[UIAlertAction actionWithTitle:@"Cancel"
                                        style:UIAlertActionStyleCancel
                                      handler:nil]];
  [a addAction:[UIAlertAction actionWithTitle:@"Continue"
                                        style:UIAlertActionStyleDefault
                                      handler:^(UIAlertAction *action) {
                                        [self act:r[@"action"] value:a.textFields.firstObject.text];
                                      }]];
  [self presentViewController:a animated:YES completion:nil];
}
@end
