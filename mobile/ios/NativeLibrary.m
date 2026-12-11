#import "NativeLibrary.h"
#import "DiscordPresence.h"
#import <AVKit/AVKit.h>
#import <PhotosUI/PhotosUI.h>
#import "ClassicStyle.h"
#import "NativeAudio.h"
#import "PlayerGeometry.h"
#import "Preferences.h"
#import "StaffDashboard.h"
#import "TrackLinks.h"

// UIKit can request cells synchronously while a new screen is being laid out.
static NSArray *TSTableRows(NSDictionary *screen) {
  if ([screen[@"profile"] isKindOfClass:NSDictionary.class]) return @[];
  NSArray *rows = screen[@"rows"];
  return [rows isKindOfClass:NSArray.class] ? rows : @[];
}

static NSDictionary *TSTableRow(NSArray *rows, NSIndexPath *index) {
  if (index.length != 2 || index.section != 0 || (NSUInteger)index.row >= rows.count) return nil;
  id row = rows[index.row];
  return [row isKindOfClass:NSDictionary.class] ? row : nil;
}

// Volume feedback changes one scalar. Updating its existing control preserves the drag.
static NSNumber *TSChangedVolume(NSArray *before, NSArray *after) {
  if (before.count != after.count) return nil;
  NSNumber *volume = nil;
  for (NSUInteger i = 0; i < after.count; i++) {
    NSDictionary *old = before[i], *row = after[i];
    if ([old isEqual:row]) continue;
    if (volume || ![row isKindOfClass:NSDictionary.class] ||
        ![row[@"kind"] isEqual:@"slider"] || ![row[@"action"] isEqual:@"volume"] ||
        ![row[@"value"] isKindOfClass:NSNumber.class]) return nil;
    NSMutableDictionary *copy = [row mutableCopy];
    if (![old isKindOfClass:NSDictionary.class]) return nil;
    copy[@"value"] = old[@"value"];
    if (![copy isEqual:old]) return nil;
    volume = row[@"value"];
  }
  return volume;
}

static NSString *TSSeekClock(NSInteger seconds) {
  return [NSString stringWithFormat:@"%ld:%02ld", (long)(seconds / 60), (long)(seconds % 60)];
}

static void TSSetDragPose(UIView *track, BOOL mini, CGFloat offset, CGFloat angle) {
  CGAffineTransform translation = CGAffineTransformMakeTranslation(offset, 0);
  if (mini) {
    track.transform = CGAffineTransformRotate(translation, angle * .5);
  } else {
    track.transform = translation;
    for (UIView *cover in track.subviews)
      cover.transform = CGAffineTransformMakeRotation(angle);
  }
}

@interface NativeLibrary () <UITableViewDataSource,
                             UITableViewDelegate,
                             UITableViewDragDelegate,
                             UITableViewDropDelegate,
                             UITextFieldDelegate,
                             UIGestureRecognizerDelegate,
                             UIColorPickerViewControllerDelegate,
                             UIAdaptivePresentationControllerDelegate,
                             PHPickerViewControllerDelegate>
@property(nonatomic, strong) NSDictionary *model, *tableScreen, *headerKey;
@property(nonatomic, strong) UITableView *table;
@property(nonatomic, strong) UILabel *notice, *elapsed, *remaining;
@property(nonatomic, strong) UILabel *noticeDetail;
@property(nonatomic, strong) UIView *banner;
@property(nonatomic, strong) NSLayoutConstraint *bannerHeight;
@property(nonatomic, strong) UIProgressView *noticeProgress;
@property(nonatomic, weak) UIButton *playlistPlay, *playlistDownload, *playlistShuffle, *playlistFilter;
@property(nonatomic, weak) UILabel *playlistAvailability;
@property(nonatomic, weak) UIButton *playerNext, *dockNext;
@property(nonatomic, weak) UIButton *playerPlay, *dockPlay;
@property(nonatomic, copy) NSString *bufferingTrack;
@property(nonatomic) NSUInteger bufferingGeneration;
@property(nonatomic, strong) UITextField *search, *displayName, *username, *linkField;
@property(nonatomic, weak) UIButton *previewButton;
@property(nonatomic, strong) UITextView *bio;
@property(nonatomic, strong) UIStackView *tabs, *chrome, *content, *head;
@property(nonatomic, strong) UIView *header, *dockSpace, *indicator;
@property(nonatomic, strong) UIView *dock;
@property(nonatomic, strong) TSGlass *dockGlass;
@property(nonatomic, weak) UIView *dockTrack;
@property(nonatomic, strong) UIPanGestureRecognizer *dockPan;
@property(nonatomic, strong) UIScreenEdgePanGestureRecognizer *edgeBack;
@property(nonatomic, strong) UIView *compactBar;
@property(nonatomic, strong) UIButton *compactBack, *compactSearch;
@property(nonatomic, strong) UILabel *compactTitle;
@property(nonatomic, strong) TSSearchScopes *scopes;
@property(nonatomic, strong) UIRefreshControl *refresh;
@property(nonatomic) BOOL focusLibrarySearch;
@property(nonatomic, weak) AVPlayerViewController *staffPreview;
@property(nonatomic, strong) UIProgressView *progress;
@property(nonatomic, weak) UISlider *seek, *volumeSlider;
@property(nonatomic, strong) CAGradientLayer *playerWash;
@property(nonatomic, copy) NSString *elapsedText, *remainingText, *progressTrack;
@property(nonatomic) NSInteger durationSeconds;
@property(nonatomic, strong) NSCache *images, *colors;
@property(nonatomic, strong) UIColor *accentSource, *resolvedAccent, *settingsAccent;
@property(nonatomic) UIUserInterfaceStyle accentStyle;
@property(nonatomic, strong) NSHashTable<UIButton *> *accentButtons;
@property(nonatomic, strong) NSURLSession *searchSession;
@property(nonatomic, strong) NSURLSessionDataTask *soundCloudRequest;
@property(nonatomic, strong) NSMutableSet *loading;
@property(nonatomic, strong) NSMutableDictionary<NSString *, NSNumber *> *offsets;
@property(nonatomic, strong) NSURL *artDirectory;
@property(nonatomic, strong) dispatch_queue_t artQueue;
@property(nonatomic) CGFloat position, lastWidth, lastHeight;
@property(nonatomic, weak) UIView *coverStrip;
@property(nonatomic, weak) UIView *coverFrame;
@property(nonatomic) NSInteger skipDirection;
@property(nonatomic) NSUInteger swipeGeneration;
@property(nonatomic, copy) NSString *photoOwner, *photoAction, *draftLink;
@property(nonatomic, copy) NSString *staffDraft, *staffOriginalName, *revealStaff;
@end
@implementation NativeLibrary
- (void)act:(NSString *)action value:(NSString *)value {
  if ([action hasPrefix:@"tab:"] && ![self.model[@"back"] boolValue] &&
      [[action substringFromIndex:4] isEqual:self.model[@"page"]]) {
    [self.view endEditing:YES];
    [self.table setContentOffset:CGPointZero animated:!UIAccessibilityIsReduceMotionEnabled()];
    return;
  }
  NSData *data = [NSJSONSerialization dataWithJSONObject:@[ action, value ?: @"" ]
                                                 options:0
                                                   error:nil];
  NSString *args = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
  [self.engine evaluateJavaScript:[NSString stringWithFormat:@"window.tsNative?.act(...%@)", args]
                completionHandler:nil];
}
- (UIButton *)control:(NSString *)title
                 icon:(NSString *)icon
                label:(NSString *)label
               action:(NSString *)action
              primary:(BOOL)primary {
  UIButton *b = TSButton(title, icon, label, primary);
  if (primary) TSFillButton(b, [self accent]);
  __weak NativeLibrary *owner = self;
  TSRespond(b, ^{
    [owner act:action value:nil];
  });
  return b;
}
- (UIColor *)accent {
  NSDictionary *mini =
      [self.model[@"mini"] isKindOfClass:NSDictionary.class] ? self.model[@"mini"] : nil;
  UIColor *color =
      mini && [self.model[@"coverAccent"] boolValue] ? [self.colors objectForKey:mini[@"id"]] : nil;
  UIColor *source = TSAccentNamed(self.model[@"preferences"][@"accent"]) ?: color ?: TSPrimary();
  UIUserInterfaceStyle style = self.traitCollection.userInterfaceStyle;
  if (style != self.accentStyle || ![self.accentSource isEqual:source]) {
    self.accentStyle = style;
    self.accentSource = source;
    self.resolvedAccent = TSContrastAccent(source, self.traitCollection);
  }
  return self.resolvedAccent;
}
- (UIColor *)playerColor {
  NSString *hex = self.model[@"preferences"][@"playerColor"];
  unsigned rgb = 0;
  if ([hex isKindOfClass:NSString.class] && hex.length == 7 &&
      [[NSScanner scannerWithString:[hex substringFromIndex:1]] scanHexInt:&rgb])
    return TSColor(rgb);
  NSDictionary *mini =
      [self.model[@"mini"] isKindOfClass:NSDictionary.class] ? self.model[@"mini"] : nil;
  return mini ? [self.colors objectForKey:mini[@"id"]] ?: [self accent] : [self accent];
}
- (UIStatusBarStyle)preferredStatusBarStyle {
  return self.traitCollection.userInterfaceStyle == UIUserInterfaceStyleLight
             ? UIStatusBarStyleDarkContent
             : UIStatusBarStyleLightContent;
}
- (void)traitCollectionDidChange:(UITraitCollection *)previous {
  [super traitCollectionDidChange:previous];
  if (self.model &&
      [self.traitCollection hasDifferentColorAppearanceComparedToTraitCollection:previous]) {
    [self tintHeader];
    [self.dock setNeedsDisplay];
    [self.parentViewController setNeedsStatusBarAppearanceUpdate];
  }
}
- (void)viewDidLoad {
  [super viewDidLoad];
  self.overrideUserInterfaceStyle = UIUserInterfaceStyleDark;
  self.view.backgroundColor = TSBackground();
  self.images = [NSCache new];
  self.images.countLimit = 100;
  self.images.totalCostLimit = 36 * 1024 * 1024;
  self.colors = [NSCache new];
  self.accentButtons = [NSHashTable weakObjectsHashTable];
  [NSNotificationCenter.defaultCenter addObserver:self
                                        selector:@selector(motionPreferenceChanged:)
                                            name:UIAccessibilityReduceMotionStatusDidChangeNotification
                                          object:nil];
  self.loading = [NSMutableSet new];
  self.offsets = [NSMutableDictionary new];
  self.artQueue = dispatch_queue_create("app.tiksong.artwork", DISPATCH_QUEUE_SERIAL);
  self.content = TSStack(YES, 0);
  self.content.translatesAutoresizingMaskIntoConstraints = NO;
  [self.view addSubview:self.content];
  UILayoutGuide *safe = self.view.safeAreaLayoutGuide;
  NSLayoutConstraint *width = [self.content.widthAnchor constraintEqualToAnchor:safe.widthAnchor];
  width.priority = 999;
  NSLayoutConstraint *bottom =
      [self.content.bottomAnchor constraintEqualToAnchor:safe.bottomAnchor];
  bottom.priority = 998;
  [NSLayoutConstraint activateConstraints:@[
    width, bottom, [self.content.widthAnchor constraintLessThanOrEqualToConstant:576],
    [self.content.centerXAnchor constraintEqualToAnchor:safe.centerXAnchor],
    [self.content.topAnchor constraintEqualToAnchor:safe.topAnchor],
    [self.content.bottomAnchor constraintLessThanOrEqualToAnchor:safe.bottomAnchor],
    [self.content.bottomAnchor
        constraintLessThanOrEqualToAnchor:self.view.keyboardLayoutGuide.topAnchor]
  ]];
  self.table = [[UITableView alloc] initWithFrame:CGRectZero style:UITableViewStylePlain];
  self.table.backgroundColor = UIColor.clearColor;
  UIView *wash = [UIView new];
  wash.userInteractionEnabled = NO;
  self.playerWash = [CAGradientLayer layer];
  [wash.layer addSublayer:self.playerWash];
  self.table.backgroundView = wash;
  self.table.separatorStyle = UITableViewCellSeparatorStyleNone;
  self.table.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
  self.table.dataSource = self;
  self.table.delegate = self;
  self.table.dragDelegate = self;
  self.table.dropDelegate = self;
  self.table.dragInteractionEnabled = YES;
  self.table.keyboardDismissMode = UIScrollViewKeyboardDismissModeInteractive;
  self.edgeBack =
      [[UIScreenEdgePanGestureRecognizer alloc] initWithTarget:self
                                                        action:@selector(swipeBack:)];
  self.edgeBack.edges = UIRectEdgeLeft;
  self.edgeBack.enabled = NO;
  [self.table addGestureRecognizer:self.edgeBack];
  self.refresh = [UIRefreshControl new];
  [self.refresh addTarget:self action:@selector(refreshLibrary) forControlEvents:UIControlEventValueChanged];
  self.table.estimatedRowHeight = 64;
  [self buildBanner];
  [self.content addArrangedSubview:self.table];
  [self buildCompactBar];
  self.chrome = TSStack(YES, 0);
  self.chrome.hidden = YES;
  self.chrome.backgroundColor = TSColor(0x101114);
  [self.content addArrangedSubview:self.chrome];
  UIView *rule = [UIView new];
  rule.backgroundColor = TSColor(0x232428);
  TSHeight(rule, 1);
  [self.chrome addArrangedSubview:rule];
  self.tabs = TSStack(NO, 0);
  self.tabs.distribution = UIStackViewDistributionFillEqually;
  TSHeight(self.tabs, 60);
  [self.chrome addArrangedSubview:self.tabs];
  NSArray *keys = @[ @"library", @"import", @"profile" ],
          *labels = @[ @"Song", @"Import", @"Profile" ],
          *icons = @[ @"playlist", @"link-simple", @"user" ];
  for (NSUInteger i = 0; i < keys.count; i++) {
    UIButton *b = [self control:labels[i]
                           icon:icons[i]
                          label:labels[i]
                         action:[@"tab:" stringByAppendingString:keys[i]]
                        primary:NO];
    UIButtonConfiguration *c = b.configuration;
    c.imagePlacement = NSDirectionalRectEdgeTop;
    c.imagePadding = 4;
    c.image = TSIcon(icons[i], 19);
    c.attributedTitle =
        [[NSAttributedString alloc] initWithString:labels[i]
                                        attributes:@{NSFontAttributeName : TSFont(11, 600)}];
    b.configuration = c;
    b.accessibilityIdentifier = keys[i];
    [self.tabs addArrangedSubview:b];
  }
  self.indicator = [UIView new];
  self.indicator.userInteractionEnabled = NO;
  self.indicator.backgroundColor = TSPrimary();
  TSRound(self.indicator, 1);
  [self.chrome addSubview:self.indicator];
  self.dockSpace = [UIView new];
  self.dockSpace.translatesAutoresizingMaskIntoConstraints = NO;
  [self.view addSubview:self.dockSpace];
  [NSLayoutConstraint activateConstraints:@[
    [self.dockSpace.leadingAnchor constraintEqualToAnchor:self.content.leadingAnchor constant:12],
    [self.dockSpace.trailingAnchor constraintEqualToAnchor:self.content.trailingAnchor
                                                  constant:-12],
    [self.dockSpace.bottomAnchor constraintEqualToAnchor:self.table.bottomAnchor constant:-7],
    [self.dockSpace.heightAnchor constraintEqualToConstant:64]
  ]];
  self.dockSpace.hidden = YES;
  self.dock = [UIView new];
  self.dockGlass = [TSGlass behind:self.dock];
  self.dockPan = [[UIPanGestureRecognizer alloc] initWithTarget:self action:@selector(panCover:)];
  self.dockPan.maximumNumberOfTouches = 1;
  self.dockPan.delegate = self;
  [self.dock addGestureRecognizer:self.dockPan];
  TSRound(self.dock, 18);
  self.dock.layer.borderWidth = 1;
  self.dock.layer.borderColor = TSColor(0x48494d).CGColor;
  TSFill(self.dock, self.dockSpace, UIEdgeInsetsZero);
  __weak NativeLibrary *owner = self;
  self.audio.bufferingChanged = ^(NSString *track) {
    [owner waitingForTrack:track];
  };
}
- (void)waitingForTrack:(NSString *)track {
  NSUInteger generation = ++self.bufferingGeneration;
  self.bufferingTrack = nil;
  [self updateBuffering];
  if (!track.length) return;
  // Avoid flashing a spinner between tracks that are already on the device.
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 400 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
    if (generation != self.bufferingGeneration) return;
    self.bufferingTrack = track;
    [self updateBuffering];
  });
}
- (void)updateBuffering {
  NSDictionary *mini = [self.model[@"mini"] isKindOfClass:NSDictionary.class] ? self.model[@"mini"] : nil;
  BOOL waiting = [mini[@"playing"] boolValue] && [self.bufferingTrack isEqual:mini[@"id"]];
  UIButton *button = [self.model[@"page"] isEqual:@"player"] ? self.playerPlay : self.dockPlay;
  if (!button || button.configuration.showsActivityIndicator == waiting) return;
  UIButtonConfiguration *c = button.configuration;
  c.showsActivityIndicator = waiting;
  button.configuration = c;
  button.accessibilityValue = waiting ? @"Buffering" : nil;
}
- (void)refreshLibrary {
  if ([self.model[@"canRefresh"] boolValue] && ![self.model[@"refreshing"] boolValue])
    [self act:@"refresh" value:nil];
  else [self.refresh endRefreshing];
}
- (void)buildCompactBar {
  self.compactBar = [UIView new];
  self.compactBar.translatesAutoresizingMaskIntoConstraints = NO;
  self.compactBar.alpha = 0;
  [self.view addSubview:self.compactBar];
  [NSLayoutConstraint activateConstraints:@[
    [self.compactBar.topAnchor constraintEqualToAnchor:self.table.topAnchor],
    [self.compactBar.leadingAnchor constraintEqualToAnchor:self.table.leadingAnchor],
    [self.compactBar.trailingAnchor constraintEqualToAnchor:self.table.trailingAnchor],
    [self.compactBar.heightAnchor constraintEqualToConstant:48]
  ]];
  [TSGlass behind:self.compactBar];
  UIStackView *nav = TSStack(NO, 6);
  nav.alignment = UIStackViewAlignmentCenter;
  TSFill(nav, self.compactBar, UIEdgeInsetsMake(2, 10, 2, 10));
  self.compactBack = [self control:nil icon:@"arrow-left" label:@"Back" action:@"back" primary:NO];
  self.compactSearch = TSButton(nil, @"magnifying-glass", @"Search", NO);
  __weak NativeLibrary *owner = self;
  TSRespond(self.compactSearch, ^{
    [owner.search becomeFirstResponder];
    [owner revealSearch];
  });
  self.compactTitle = TSLabel(nil, 16, 750, TSText());
  self.compactTitle.accessibilityTraits = UIAccessibilityTraitHeader;
  [self.compactTitle setContentCompressionResistancePriority:740 forAxis:UILayoutConstraintAxisHorizontal];
  self.compactTitle.textAlignment = NSTextAlignmentCenter;
  for (UIButton *button in @[ self.compactBack, self.compactSearch ]) {
    TSHeight(button, 44);
    TSWidth(button, 44);
  }
  [nav addArrangedSubview:self.compactBack];
  [nav addArrangedSubview:self.compactTitle];
  [nav addArrangedSubview:self.compactSearch];
}
- (void)scrollViewDidScroll:(UIScrollView *)scroll {
  if (scroll != self.table || !self.compactBar) return;
  BOOL back = self.edgeBack.enabled;
  BOOL searchable = self.search && [self.search isDescendantOfView:self.header];
  if (!back && !searchable) {
    self.compactBar.alpha = 0;
    return;
  }
  CGFloat threshold = back ? 80 : self.header.bounds.size.height;
  CGFloat amount = MIN(1, MAX(0, (scroll.contentOffset.y - threshold) / 22));
  self.compactBar.alpha = amount;
  self.compactBar.userInteractionEnabled = amount > .75;
}
- (void)revealSearch {
  if (!self.search || ![self.search isDescendantOfView:self.header]) return;
  CGRect frame = [self.search convertRect:self.search.bounds toView:self.table];
  CGFloat target = MAX(0, frame.origin.y - (self.edgeBack.enabled ? 60 : 12));
  if (self.table.contentOffset.y > target ||
      CGRectGetMaxY(frame) + 108 > CGRectGetMaxY(self.table.bounds))
    [self.table setContentOffset:CGPointMake(0, target) animated:!UIAccessibilityIsReduceMotionEnabled()];
}
- (void)textFieldDidBeginEditing:(UITextField *)field {
  if (field == self.search) [self revealSearch];
}
- (void)buildBanner {
  UIView *slot = [UIView new];
  slot.clipsToBounds = YES;
  [self.content addArrangedSubview:slot];
  self.bannerHeight = [slot.heightAnchor constraintEqualToConstant:0];
  self.bannerHeight.active = YES;
  self.banner = [UIView new];
  self.banner.translatesAutoresizingMaskIntoConstraints = NO;
  self.banner.alpha = 0;
  TSRound(self.banner, 14);
  [slot addSubview:self.banner];
  [TSGlass behind:self.banner];
  [NSLayoutConstraint activateConstraints:@[
    [self.banner.leadingAnchor constraintEqualToAnchor:slot.leadingAnchor constant:12],
    [self.banner.trailingAnchor constraintEqualToAnchor:slot.trailingAnchor constant:-12],
    [self.banner.bottomAnchor constraintEqualToAnchor:slot.bottomAnchor constant:-4],
    [self.banner.heightAnchor constraintEqualToConstant:48]
  ]];
  UIStackView *labels = TSStack(NO, 8);
  labels.alignment = UIStackViewAlignmentCenter;
  self.notice = TSLabel(nil, 13, 650, TSText());
  self.notice.numberOfLines = 2;
  self.noticeDetail = TSLabel(nil, 12, 600, TSMuted());
  [self.noticeDetail setContentCompressionResistancePriority:UILayoutPriorityRequired
                                                    forAxis:UILayoutConstraintAxisHorizontal];
  [labels addArrangedSubview:self.notice];
  [labels addArrangedSubview:self.noticeDetail];
  TSFill(labels, self.banner, UIEdgeInsetsMake(4, 14, 10, 14));
  self.noticeProgress = [[UIProgressView alloc] initWithProgressViewStyle:UIProgressViewStyleDefault];
  self.noticeProgress.translatesAutoresizingMaskIntoConstraints = NO;
  [self.banner addSubview:self.noticeProgress];
  [NSLayoutConstraint activateConstraints:@[
    [self.noticeProgress.leadingAnchor constraintEqualToAnchor:self.banner.leadingAnchor constant:14],
    [self.noticeProgress.trailingAnchor constraintEqualToAnchor:self.banner.trailingAnchor constant:-14],
    [self.noticeProgress.bottomAnchor constraintEqualToAnchor:self.banner.bottomAnchor constant:-6]
  ]];
}
- (void)updateBanner {
  NSDictionary *m = self.model;
  NSDictionary *job = [m[@"transfer"] isKindOfClass:NSDictionary.class] ? m[@"transfer"] : nil;
  NSString *text = m[@"notice"];
  if (!text.length) text = job[@"text"];
  if (!text.length && [m[@"offline"] boolValue] && ![m[@"page"] isEqual:@"dashboard"])
    text = @"You’re offline";
  BOOL visible = text.length > 0, wasVisible = self.bannerHeight.constant > 0;
  BOOL reduced = UIAccessibilityIsReduceMotionEnabled();
  if (visible) {
    BOOL changed = ![self.notice.text isEqual:text];
    self.notice.textColor = TSText();
    self.noticeDetail.textColor = TSMuted();
    self.notice.text = text;
    self.noticeDetail.text = job[@"detail"];
    self.noticeProgress.trackTintColor = TSTrackColor();
    if (changed && !job) self.noticeProgress.progress = 0;
    [self.noticeProgress setProgress:job ? [job[@"progress"] floatValue] : 1
                           animated:!reduced];
    if (changed && UIAccessibilityIsVoiceOverRunning())
      UIAccessibilityPostNotification(UIAccessibilityAnnouncementNotification, text);
  }
  if (visible == wasVisible) return;
  self.bannerHeight.constant = visible ? 56 : 0;
  [UIView animateWithDuration:reduced ? 0 : .28
                        delay:0
                      options:UIViewAnimationOptionBeginFromCurrentState |
                              UIViewAnimationOptionAllowUserInteraction | UIViewAnimationOptionCurveEaseOut
                   animations:^{
                     self.banner.alpha = visible ? 1 : 0;
                     [self.view layoutIfNeeded];
                   }
                   completion:nil];
}
- (void)viewDidLayoutSubviews {
  [super viewDidLayoutSubviews];
  CGFloat w = self.table.bounds.size.width;
  CGFloat h = self.table.bounds.size.height;
  BOOL widthChanged = fabs(w - self.lastWidth) > .5, heightChanged = fabs(h - self.lastHeight) > .5;
  if (w > 0 && h > 0 && self.model && (widthChanged || heightChanged)) {
    self.lastWidth = w;
    self.lastHeight = h;
    NSString *page = self.model[@"page"];
    if ([page isEqual:@"player"] || [page hasPrefix:@"song:"] ||
        ([page isEqual:@"settings"] && widthChanged) || [page isEqual:@"signin"])
      [self buildHeader];
    else if (widthChanged)
      [self sizeHeader];
  }
  self.playerWash.frame = self.table.backgroundView.bounds;
  [self positionTab:NO];
}
- (void)positionTab:(BOOL)animated {
  NSUInteger i =
      [@[ @"library", @"import", @"profile" ] indexOfObject:self.model[@"tab"] ?: @"library"];
  if (i == NSNotFound) i = 0;
  CGRect bounds = self.tabs.bounds;
  CGRect frame = CGRectMake((i + .5) * bounds.size.width / 3 - 9, 0, 18, 2);
  void (^apply)(void) = ^{
    self.indicator.frame = frame;
  };
  if (animated && !UIAccessibilityIsReduceMotionEnabled())
    [UIView animateWithDuration:.26
                          delay:0
         usingSpringWithDamping:.88
          initialSpringVelocity:0
                        options:UIViewAnimationOptionBeginFromCurrentState
                     animations:apply
                     completion:nil];
  else
    apply();
}
- (void)sizeHeader {
  if (!self.header) return;
  BOOL keepEditing = self.search.isFirstResponder;
  CGFloat w = MAX(1, self.table.bounds.size.width);
  CGFloat h = [self.header systemLayoutSizeFittingSize:CGSizeMake(w, 0)
                         withHorizontalFittingPriority:UILayoutPriorityRequired
                               verticalFittingPriority:UILayoutPriorityFittingSizeLevel]
                  .height;
  self.header.frame = CGRectMake(0, 0, w, ceil(h));
  self.table.tableHeaderView = self.header;
  if (keepEditing && !self.search.isFirstResponder) [self.search becomeFirstResponder];
}
- (void)queryChanged:(UITextField *)field {
  NSString *page = self.model[@"page"];
  [self act:[page hasPrefix:@"list:"]     ? @"listQuery"
            : [page isEqual:@"import"]    ? @"cloudQuery"
            : [page isEqual:@"pickPlaylist"] ? @"destinationQuery"
            : [page isEqual:@"dashboard"] ? @"staffQuery"
            : [page isEqual:@"people"]    ? @"peopleQuery"
                                          : @"query"
      value:field.text];
}
- (void)swipeBack:(UIScreenEdgePanGestureRecognizer *)pan {
  if (pan.state == UIGestureRecognizerStateEnded && [pan translationInView:self.table].x > 50 &&
      [self.model[@"back"] boolValue] && !self.presentedViewController)
    [self act:@"back" value:nil];
}
- (BOOL)accessibilityPerformEscape {
  if (!self.edgeBack.enabled) return [super accessibilityPerformEscape];
  [self act:@"back" value:nil];
  return YES;
}
- (NSString *)trimmedLink {
  return [self.linkField.text stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
}
- (void)updatePreviewButton {
  UIButton *button = self.previewButton;
  if (!button) return;
  BOOL reading = [self.model[@"previewing"] boolValue];
  button.enabled = !reading && [self.model[@"online"] boolValue] && self.trimmedLink.length > 0;
  button.alpha = button.enabled || reading ? 1 : .5;
  UIButtonConfiguration *config = button.configuration;
  if (config.showsActivityIndicator != reading) {
    config.showsActivityIndicator = reading;
    button.configuration = config;
  }
}
- (void)submitLink {
  if (!self.previewButton.enabled || !self.trimmedLink.length) return;
  [self.linkField resignFirstResponder];
  [self act:@"preview" value:self.trimmedLink];
}
- (BOOL)textFieldShouldReturn:(UITextField *)field {
  if (field == self.linkField && self.previewButton.enabled) {
    [self submitLink];
    return YES;
  }
  [field resignFirstResponder];
  return YES;
}
- (void)editLink:(UITextField *)field {
  self.draftLink = field.text;
  [self updatePreviewButton];
  [self act:@"clearPreview" value:nil];
}
- (void)editStaffName:(UITextField *)field {
  self.staffDraft = field.text;
}
- (void)slid:(UISlider *)slider {
  [self act:slider.accessibilityIdentifier value:@(slider.value).stringValue];
}
// Preview locally while dragging. The noncontinuous slider still sends a single
// valueChanged on release and supports VoiceOver's standard adjustment actions.
- (void)previewSeek:(UISlider *)slider {
  NSInteger seconds = lround(slider.value * self.durationSeconds);
  self.elapsed.text = TSSeekClock(seconds);
  self.remaining.text = [@"-" stringByAppendingString:TSSeekClock(self.durationSeconds - seconds)];
  slider.accessibilityValue = self.elapsed.text;
}
- (void)restoreSeek:(UISlider *)slider {
  slider.enabled = self.durationSeconds > 0;
  slider.value = self.position;
  self.elapsed.text = self.elapsedText;
  self.remaining.text = self.remainingText;
  slider.accessibilityValue = self.elapsedText;
}

- (void)userContentController:(WKUserContentController *)controller
      didReceiveScriptMessage:(WKScriptMessage *)message
                 replyHandler:(void (^)(id, NSString *))reply {
  WKSecurityOrigin *origin = message.frameInfo.securityOrigin;
  BOOL allowed = message.frameInfo.mainFrame && [origin.protocol isEqual:@"https"] &&
                 [origin.host isEqual:@"tiksong.lovable.app"] && [self.model[@"owner"] length] &&
                 ![self.model[@"blocked"] boolValue] && [self.model[@"online"] boolValue];
  if ([message.name isEqual:@"novaTrackLink"]) {
    if (!allowed || ![message.body isKindOfClass:NSDictionary.class]) {
      reply(nil, @"Connect and sign in to open track links.");
      return;
    }
    TSHandleTrackLink(message.body, reply);
    return;
  }
  NSString *query = [message.body isKindOfClass:NSString.class] ? message.body : nil;
  if (!allowed || (![self.model[@"importForm"] boolValue] && ![self.model[@"page"] isEqual:@"versions"]) ||
      ![self.model[@"importMode"] isEqual:@"soundcloud"] || query.length < 2 ||
      query.length > 120) {
    reply(nil, @"Open SoundCloud search in Import to find tracks.");
    return;
  }
  [self.soundCloudRequest cancel];
  if (!self.searchSession) {
    NSURLSessionConfiguration *cfg = NSURLSessionConfiguration.ephemeralSessionConfiguration;
    cfg.HTTPCookieStorage = nil;
    cfg.URLCredentialStorage = nil;
    cfg.URLCache = nil;
    self.searchSession = [NSURLSession sessionWithConfiguration:cfg];
  }
  NSURLComponents *url =
      [NSURLComponents componentsWithString:@"https://m.soundcloud.com/search/sounds"];
  url.queryItems = @[ [NSURLQueryItem queryItemWithName:@"q" value:query] ];
  // SoundCloud decodes search parameters as a form, where a literal plus must be escaped.
  url.percentEncodedQuery = [url.percentEncodedQuery stringByReplacingOccurrencesOfString:@"+"
                                                                               withString:@"%2B"];
  NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:url.URL];
  request.timeoutInterval = 15;
  [request setValue:@"text/html" forHTTPHeaderField:@"Accept"];
  [request setValue:@"en" forHTTPHeaderField:@"Accept-Language"];
  self.soundCloudRequest = [self.searchSession
      dataTaskWithRequest:request
        completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
          NSHTTPURLResponse *http = (NSHTTPURLResponse *)response;
          NSString *main = nil;
          if (!error && http.statusCode == 200 && [http.URL.host isEqual:@"m.soundcloud.com"] &&
              [http.MIMEType isEqual:@"text/html"] && data.length <= 2 * 1024 * 1024) {
            NSString *html = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
            NSRange start = [html rangeOfString:@"<main" options:NSCaseInsensitiveSearch];
            if (html && start.location != NSNotFound) {
              NSRange rest = NSMakeRange(start.location, html.length - start.location);
              NSRange end = [html rangeOfString:@"</main>"
                                        options:NSCaseInsensitiveSearch
                                          range:rest];
              if (end.location != NSNotFound)
                main = [html substringWithRange:NSMakeRange(start.location,
                                                            NSMaxRange(end) - start.location)];
            }
          }
          dispatch_async(dispatch_get_main_queue(), ^{
            reply(main, main                     ? nil
                        : http.statusCode == 429 ? @"SoundCloud is busy. Try again shortly."
                                                 : @"Couldn’t load SoundCloud results. Try again.");
          });
        }];
  [self.soundCloudRequest resume];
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
    // A skip from the lock screen must not apply the previous song's drag to the new one.
    if (self.seek.tracking && ![self.progressTrack isEqual:m[@"trackId"]])
      [self.seek cancelTrackingWithEvent:nil];
    self.progressTrack = m[@"trackId"];
    self.durationSeconds = MAX(0, [m[@"duration"] integerValue]);
    self.position = [m[@"progress"] floatValue];
    self.progress.progress = self.position;
    self.elapsedText = m[@"elapsed"];
    self.remainingText = m[@"remaining"];
    if (self.seek && !self.seek.tracking) [self restoreSeek:self.seek];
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
  if ([m[@"system"] isEqual:@"staffPreview"]) {
    NSURL *url = [NSURL URLWithString:m[@"url"]];
    if ([self.model[@"owner"] isEqual:m[@"owner"]] &&
        [self.model[@"staffPreviewTarget"] isEqual:m[@"target"]] && [m[@"target"] length] &&
        [url.scheme isEqual:@"https"] && !self.presentedViewController) {
      AVPlayerViewController *preview = [AVPlayerViewController new];
      preview.modalPresentationStyle = UIModalPresentationPageSheet;
      preview.presentationController.delegate = self;
      preview.allowsPictureInPicturePlayback = NO;
      preview.player = [AVPlayer playerWithURL:url];
      self.staffPreview = preview;
      [self presentViewController:preview
                         animated:YES
                       completion:^{
                         [preview.player play];
                       }];
    }
    return;
  }
  if (m[@"screen"]) {
    [self render:m[@"screen"]];
    return;
  }
  if (m[@"art"]) {
    if (![self.model[@"owner"] isEqual:m[@"owner"]]) return;
    NSString *key = [m[@"art"] stringByAppendingString:[m[@"large"] boolValue] ? @"@" : @""];
    NSURL *file = [self artworkFile:key];
    NSURL *directory = self.artDirectory;
    // Decode once off the UI thread, including JPEG decompression. No artwork
    // or colors from an earlier account may cross a sign-out while this runs.
    dispatch_async(self.artQueue, ^{
      NSData *bytes = [[NSData alloc] initWithBase64EncodedString:m[@"image"] options:0];
      UIImage *source = [UIImage imageWithData:bytes];
      UIImage *im = [source imageByPreparingForDisplay] ?: source;
      NSString *hex = m[@"color"] ?: m[@"accent"];
      dispatch_async(dispatch_get_main_queue(), ^{
        if (![directory isEqual:self.artDirectory] || ![self.model[@"owner"] isEqual:m[@"owner"]]) return;
        [self.loading removeObject:key];
        if (im) [self displayArtwork:im key:key track:m[@"art"] color:hex];
      });
      if (file && im) {
        [bytes writeToURL:file options:NSDataWritingAtomic error:nil];
        if (hex.length == 7)
          [hex writeToURL:[file URLByAppendingPathExtension:@"color"] atomically:YES
                 encoding:NSUTF8StringEncoding error:nil];
      }
    });
    return;
  }
  if (m[@"system"] && self.systemAction) self.systemAction(m[@"system"], m[@"version"]);
}
- (void)displayArtwork:(UIImage *)image key:(NSString *)key track:(NSString *)song color:(NSString *)hex {
  NSUInteger cost = CGImageGetBytesPerRow(image.CGImage) * CGImageGetHeight(image.CGImage);
  [self.images setObject:image forKey:key cost:cost];
  [self.audio setArtwork:image forTrack:song];
  [self paint:self.view key:key image:image];
  if (hex.length != 7) return;
  unsigned n = 0;
  if (![[NSScanner scannerWithString:[hex substringFromIndex:1]] scanHexInt:&n]) return;
  UIColor *color = TSColor(n);
  if ([color isEqual:[self.colors objectForKey:song]]) return;
  [self.colors setObject:color forKey:song];
  NSDictionary *mini = self.model[@"mini"];
  if ([mini isKindOfClass:NSDictionary.class] && [song isEqual:mini[@"id"]]) [self tintHeader];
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
  v.backgroundColor = TSSurface();
  v.clipsToBounds = YES;
  v.layer.cornerRadius = large ? 3 : 6;
  v.contentMode = UIViewContentModeScaleAspectFill;
  if (!song.length) {
    v.image = TSIcon(@"music-note", 18);
    v.contentMode = UIViewContentModeCenter;
    v.tintColor = TSMuted();
    return v;
  }
  NSString *key = [song stringByAppendingString:large ? @"@" : @""];
  v.accessibilityIdentifier = key;
  v.image = [self.images objectForKey:key];
  if (!v.image && large) v.image = [self.images objectForKey:song];
  if (!v.image) {
    v.image = TSIcon(@"music-note", 18);
    v.tintColor = TSMuted();
    v.contentMode = UIViewContentModeCenter;
  }
  if (![self.images objectForKey:key] && ![self.loading containsObject:key]) {
    [self.loading addObject:key];
    NSURL *file = [self artworkFile:key];
    NSURL *directory = self.artDirectory;
    if (file)
      dispatch_async(self.artQueue, ^{
        UIImage *source = [UIImage imageWithContentsOfFile:file.path];
        UIImage *cached = [source imageByPreparingForDisplay] ?: source;
        NSString *hex =
            cached ? [NSString stringWithContentsOfURL:[file URLByAppendingPathExtension:@"color"]
                                              encoding:NSUTF8StringEncoding
                                                 error:nil]
                   : nil;
        if (cached)
          dispatch_async(dispatch_get_main_queue(), ^{
            if (![directory isEqual:self.artDirectory] || [self.images objectForKey:key]) return;
            [self displayArtwork:cached key:key track:song color:hex];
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

- (void)motionPreferenceChanged:(NSNotification *)notification {
  for (UITableViewCell *cell in self.table.visibleCells)
    [self updateTrackIn:cell.contentView accent:[self accent]];
}
- (void)updateTrackIn:(UIView *)content accent:(UIColor *)color {
  UILabel *title = (UILabel *)[content viewWithTag:713];
  if (!title) return;
  UIView *cover = [content viewWithTag:714];
  UIView *badge = [cover viewWithTag:715];
  NSDictionary *mini = [self.model[@"mini"] isKindOfClass:NSDictionary.class] ? self.model[@"mini"] : nil;
  BOOL active = [title.accessibilityIdentifier isEqual:mini[@"id"]];
  BOOL playing = [mini[@"playing"] boolValue];
  if (!active) {
    if (badge) {
      [badge removeFromSuperview];
      title.textColor = TSText();
      title.font = TSFont(15, 620);
      title.accessibilityValue = nil;
    }
    return;
  }
  title.textColor = color;
  title.accessibilityValue = playing ? @"Playing" : @"Paused";
  // White titles can be indistinguishable from their neighbors. Keep a second,
  // non-color cue inside the artwork without taking space from the song name.
  if (!badge) {
    title.font = TSFont(15, 770);
    badge = [[UIView alloc] initWithFrame:CGRectMake(25, 25, 20, 20)];
    badge.tag = 715;
    badge.layer.cornerRadius = 10;
    badge.layer.borderWidth = 1;
    badge.userInteractionEnabled = NO;
    [cover addSubview:badge];
    for (int i = 0; i < 3; i++) {
      CGFloat h = i == 1 ? 11 : (i == 0 ? 6 : 8);
      UIView *bar = [[UIView alloc] initWithFrame:CGRectMake(5 + 4 * i, 10 - h / 2, 2, h)];
      bar.layer.cornerRadius = 1;
      [badge addSubview:bar];
    }
  }
  UIColor *ink = TSAccentInk(color);
  badge.backgroundColor = color;
  badge.layer.borderColor = ink.CGColor;
  NSUInteger i = 0;
  for (UIView *bar in badge.subviews) {
    bar.backgroundColor = ink;
    if (!playing || UIAccessibilityIsReduceMotionEnabled()) {
      [bar.layer removeAnimationForKey:@"meter"];
    } else if (![bar.layer animationForKey:@"meter"]) {
      CABasicAnimation *pulse = [CABasicAnimation animationWithKeyPath:@"transform.scale.y"];
      pulse.fromValue = @1;
      pulse.toValue = @.36;
      pulse.duration = .30 + .08 * i;
      pulse.autoreverses = YES;
      pulse.repeatCount = HUGE_VALF;
      [bar.layer addAnimation:pulse forKey:@"meter"];
    }
    i++;
  }
}
- (void)tintHeader {
  UIColor *color = [self accent];
  self.refresh.tintColor = color;
  [self.scopes showSelection:self.model[@"searchScope"] accent:color];
  if (self.settingsAccent && ![self.settingsAccent isEqual:color] &&
      [self.model[@"page"] isEqual:@"settings"] && ![self.model[@"blocked"] boolValue])
    [self buildHeader];
  UIColor *wash = [self playerColor];
  self.dockGlass.wash = wash;
  self.playerWash.hidden = ![self.model[@"page"] isEqual:@"player"];
  CGFloat amount =
      [self.model[@"preferences"][@"playerColor"] isKindOfClass:NSString.class] ? .32 : .15;
  CGFloat saturation = 0;
  [wash getHue:nil saturation:&saturation brightness:nil alpha:nil];
  if (saturation < .12) amount = MIN(amount, .10);
  self.playerWash.colors = @[
    (id)[wash colorWithAlphaComponent:amount].CGColor, (id)[wash colorWithAlphaComponent:0].CGColor
  ];
  self.playerWash.endPoint = CGPointMake(.5, .82);
  TSStyleSlider(self.volumeSlider, color);
  for (UIButton *tab in self.tabs.arrangedSubviews) {
    UIButtonConfiguration *c = tab.configuration;
    c.baseForegroundColor =
        (tab.accessibilityTraits & UIAccessibilityTraitSelected) ? color : TSMuted();
    tab.configuration = c;
  }
  for (UIButton *button in self.accentButtons) {
    UIButtonConfiguration *config = button.configuration;
    if ([config.baseForegroundColor isEqual:color]) continue;
    config.baseForegroundColor = color;
    button.configuration = config;
    [button viewWithTag:716].backgroundColor = color;
  }
  self.indicator.backgroundColor = color;
  self.content.tintColor = color;
  self.progress.progressTintColor = color;
  self.noticeProgress.progressTintColor = color;
  BOOL dashboard = [self.model[@"page"] isEqual:@"dashboard"];
  for (UITableViewCell *cell in self.table.visibleCells) {
    if (dashboard)
      TSUpdateStaffAccent(cell, color);
    else
      [self updateTrackIn:cell.contentView accent:color];
  }
  TSStyleSlider(self.seek, color);
  for (UIView *root in @[ self.header ?: [UIView new], self.dock, self.table ]) {
    TSFillButton((UIButton *)[root viewWithTag:710], color);
    UIView *tile = [root viewWithTag:711];
    if (tile) {
      tile.backgroundColor = color;
      tile.tintColor = TSAccentInk(color);
    }
    UIView *feature = [root viewWithTag:712];
    if ([feature isKindOfClass:TSSurfaceView.class]) ((TSSurfaceView *)feature).accent = color;
  }
}
- (void)space:(CGFloat)n in:(UIStackView *)stack {
  UIView *spacer = [UIView new];
  TSHeight(spacer, n);
  [stack addArrangedSubview:spacer];
}
- (void)add:(UIView *)view gap:(CGFloat)gap {
  [self.head addArrangedSubview:view];
  if (gap) [self.head setCustomSpacing:gap afterView:view];
}
- (UILabel *)label:(NSString *)title size:(CGFloat)size weight:(NSInteger)weight muted:(BOOL)muted {
  return TSLabel(title, size, weight, muted ? TSMuted() : TSText());
}
- (UITextField *)field:(NSString *)placeholder value:(NSString *)value {
  UITextField *f = [UITextField new];
  f.font = TSFont(14, 500);
  f.textColor = TSText();
  f.backgroundColor = TSSurface();
  TSRound(f, 16);
  f.placeholder = placeholder;
  f.text = value;
  f.delegate = self;
  f.leftView = [[UIView alloc] initWithFrame:CGRectMake(0, 0, 12, 1)];
  f.leftViewMode = UITextFieldViewModeAlways;
  f.returnKeyType = UIReturnKeyDone;
  TSHeight(f, 44);
  f.accessibilityLabel = placeholder;
  return f;
}
- (UITextField *)searchField:(NSString *)placeholder {
  UITextField *f = [self field:placeholder value:self.model[@"query"]];
  f.autocorrectionType = UITextAutocorrectionTypeNo;
  f.autocapitalizationType = UITextAutocapitalizationTypeNone;
  f.clearButtonMode = UITextFieldViewModeWhileEditing;
  f.returnKeyType = UIReturnKeySearch;
  f.attributedPlaceholder =
      [[NSAttributedString alloc] initWithString:placeholder
                                      attributes:@{NSForegroundColorAttributeName : TSMuted()}];
  UIView *inset = [[UIView alloc] initWithFrame:CGRectMake(0, 0, 35, 42)];
  UIImageView *icon = [[UIImageView alloc] initWithImage:TSIcon(@"magnifying-glass", 15)];
  icon.tintColor = TSMuted();
  icon.frame = CGRectMake(13, 13, 16, 16);
  [inset addSubview:icon];
  f.leftView = inset;
  [f addTarget:self action:@selector(queryChanged:) forControlEvents:UIControlEventEditingChanged];
  self.search = f;
  return f;
}
- (UIButton *)pill:(NSString *)title
              icon:(NSString *)icon
             label:(NSString *)label
            action:(NSString *)action
           primary:(BOOL)primary {
  UIButton *b = [self control:title icon:icon label:label action:action primary:primary];
  TSRound(b, 17);
  if (!primary) b.backgroundColor = TSSurface();
  TSHeight(b, 44);
  return b;
}
- (void)prompt:(NSString *)title placeholder:(NSString *)hint action:(NSString *)action {
  NSString *page = self.model[@"page"], *scope = self.model[@"owner"];
  BOOL rename = [action hasPrefix:@"rename:"];
  UIAlertController *a = [UIAlertController alertControllerWithTitle:title
                                                             message:nil
                                                      preferredStyle:UIAlertControllerStyleAlert];
  [a addTextFieldWithConfigurationHandler:^(UITextField *f) {
    f.placeholder = hint;
    if (rename) f.text = self.model[@"title"];
    if ([action isEqual:@"newDestination"])
      f.text = [self.model[@"query"] stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
  }];
  [a addAction:[UIAlertAction actionWithTitle:@"Cancel"
                                        style:UIAlertActionStyleCancel
                                      handler:nil]];
  __weak NativeLibrary *owner = self;
  [a addAction:[UIAlertAction actionWithTitle:rename ? @"Save" : @"Continue"
                                        style:UIAlertActionStyleDefault
                                      handler:^(UIAlertAction *item) {
                                        if ([owner.model[@"page"] isEqual:page] &&
                                            [owner.model[@"owner"] isEqual:scope])
                                          [owner act:action value:a.textFields.firstObject.text];
                                      }]];
  [self presentViewController:a animated:YES completion:nil];
}
- (void)refreshDiscordSettings {
  if ([self.model[@"page"] isEqual:@"settings"] && ![self.model[@"blocked"] boolValue])
    [self buildHeader];
}
- (void)buildHeader {
  self.search = nil;
  self.scopes = nil;
  self.header = [UIView new];
  self.head = TSStack(YES, 0);
  BOOL fullPlayer = [self.model[@"page"] isEqual:@"player"];
  TSFill(self.head, self.header,
         UIEdgeInsetsMake(0, fullPlayer ? 28 : 20, 0, fullPlayer ? 28 : 20));
  NSDictionary *m = self.model;
  NSString *page = m[@"page"], *title = m[@"title"];
  BOOL list = [page hasPrefix:@"list:"], player = [page isEqual:@"player"],
       library = [page isEqual:@"library"] && ![m[@"blocked"] boolValue];
  BOOL online = [m[@"online"] boolValue];
  if ([page isEqual:@"signin"]) {
    UIStackView *identity = TSStack(YES, 10);
    identity.alignment = UIStackViewAlignmentCenter;
    UIImageView *logo = [[UIImageView alloc] initWithImage:[UIImage imageNamed:@"Icon60"]];
    TSRound(logo, 18);
    TSWidth(logo, 76);
    TSHeight(logo, 76);
    [identity addArrangedSubview:logo];
    [identity addArrangedSubview:[self label:@"Nova" size:36 weight:750 muted:NO]];
    [identity addArrangedSubview:[self label:m[@"subtitle"] size:15 weight:500 muted:YES]];
    [self space:MAX(28, MIN(120, self.table.bounds.size.height * .16)) in:self.head];
    [self add:identity gap:28];
    if (![m[@"restoring"] boolValue]) {
      for (NSArray *item in @[
             @[ @"Continue with Google", @"login" ], @[ @"Sign in with email", @"email" ],
             @[ @"Create account", @"signup" ]
           ]) {
        UIButton *b = [self pill:item[0]
                            icon:nil
                           label:item[0]
                          action:item[1]
                         primary:[item[1] isEqual:@"login"]];
        b.enabled = online;
        [self add:b gap:10];
      }
    }
    [self space:12 in:self.head];
    [self sizeHeader];
    return;
  }
  if ([page isEqual:@"dashboard"] && ![m[@"blocked"] boolValue]) {
    [self space:14 in:self.head];
    UIButton *back = [self control:@"Profile" icon:@"arrow-left" label:@"Back to profile"
                            action:@"back" primary:NO];
    TSHeight(back, 44);
    back.contentHorizontalAlignment = UIControlContentHorizontalAlignmentLeading;
    [self add:back gap:14];
    [self add:[self label:[title hasPrefix:@"Owner"] ? @"OWNER" : @"ADMIN"
                     size:11
                   weight:650
                    muted:YES]
          gap:4];
    [self add:[self label:title size:32 weight:750 muted:NO] gap:18];
    if ([m[@"search"] boolValue]) [self add:[self searchField:m[@"staffPlaceholder"]] gap:0];
    [self space:16 in:self.head];
    [self sizeHeader];
    return;
  }
  [self space:player ? 8 : (list ? 24 : 36) in:self.head];
  __weak NativeLibrary *owner = self;
  if ([m[@"back"] boolValue]) {
    UIStackView *nav = TSStack(NO, 4);
    UIButton *back = [self control:player ? @"" : (list ? @"Playlists" : @"Back")
                              icon:player ? @"caret-down" : @"arrow-left"
                             label:@"Back"
                            action:@"back"
                           primary:NO];
    UIButtonConfiguration *cfg = back.configuration;
    cfg.baseForegroundColor = TSMuted();
    back.configuration = cfg;
    TSHeight(back, 42);
    [nav addArrangedSubview:back];
    [nav addArrangedSubview:[UIView new]];
    if (list && [m[@"editAction"] length]) {
      UIButton *edit = [self control:@"Edit" icon:@"pencil" label:@"Edit playlist"
                              action:m[@"editAction"] primary:NO];
      edit.enabled = online;
      TSHeight(edit, 44);
      [nav addArrangedSubview:edit];
    }
    if (player) {
      NSString *source = m[@"playerSource"];
      NSString *captionText = source.length
          ? [@"PLAYING FROM " stringByAppendingString:source.uppercaseString] : @"NOW PLAYING";
      UILabel *caption = [self label:captionText size:11 weight:650 muted:YES];
      caption.textAlignment = NSTextAlignmentCenter;
      [nav addArrangedSubview:caption];
      [nav addArrangedSubview:[UIView new]];
      [nav addArrangedSubview:[self control:nil
                                       icon:@"playlist"
                                      label:@"Queue"
                                     action:@"queue"
                                    primary:NO]];
    }
    if (player) {
      UIButton *queue = (UIButton *)nav.arrangedSubviews.lastObject;
      for (UIButton *button in @[ back, queue ]) {
        TSWidth(button, 44);
        UIButtonConfiguration *c = button.configuration;
        c.image = TSIcon(button == back ? @"caret-down" : @"playlist", 24);
        c.baseForegroundColor = TSText();
        button.configuration = c;
      }
      [nav.arrangedSubviews[1].widthAnchor
          constraintEqualToAnchor:nav.arrangedSubviews[3].widthAnchor]
          .active = YES;
    }
    [self add:nav gap:player ? MAX(16, MIN(42, self.table.bounds.size.height * .045)) : 17];
  }
  if ([m[@"profile"] isKindOfClass:NSDictionary.class]) {
    [self buildProfile:m[@"profile"]];
    [self add:TSMenu(m[@"rows"],
                     ^(NSString *action, NSString *unused) {
                       [owner act:action value:nil];
                     })
          gap:0];
    [self sizeHeader];
    return;
  }
  if ([page isEqual:@"settings"] && ![m[@"blocked"] boolValue]) {
    self.settingsAccent = [self accent];
    [self add:[self label:@"PREFERENCES" size:11 weight:700 muted:YES] gap:4];
    [self add:[self label:@"Settings" size:34 weight:750 muted:NO] gap:20];
    NSMutableDictionary *settings = [m mutableCopy];
    settings[@"discordButton"] = self.discord.buttonTitle;
    settings[@"discordStatus"] = self.discord.statusText;
    [self add:TSPreferences(settings, self.settingsAccent, self.table.bounds.size.width - 40,
                            ^(NSString *key, NSString *value) {
                              if ([key isEqual:@"picker"]) {
                                UIColorPickerViewController *picker =
                                    [UIColorPickerViewController new];
                                picker.supportsAlpha = NO;
                                picker.selectedColor = [owner playerColor];
                                picker.delegate = owner;
                                [owner presentViewController:picker animated:YES completion:nil];
                              } else if ([key isEqual:@"discord"])
                                [owner.discord toggleSharing];
                              else if ([key isEqual:@"logout"])
                                [owner act:@"logout" value:nil];
                              else if ([key isEqual:@"seconds"])
                                [owner act:@"fadeTime"
                                     value:[@(value.doubleValue / 12.0) stringValue]];
                              else
                                [owner act:[@"pref:" stringByAppendingString:key] value:value];
                            })
          gap:0];
    [self space:16 in:self.head];
    [self sizeHeader];
    return;
  }
  if ([page hasPrefix:@"options:"] && ![m[@"blocked"] boolValue]) {
    UIStackView *summary = TSStack(NO, 16);
    summary.alignment = UIStackViewAlignmentCenter;
    UIImageView *picture = [self art:m[@"playlistArt"] large:YES];
    TSWidth(picture, 88);
    TSHeight(picture, 88);
    TSRound(picture, 17);
    [summary addArrangedSubview:picture];
    UIStackView *labels = TSStack(YES, 4);
    UILabel *name = [self label:title size:25 weight:750 muted:NO];
    name.numberOfLines = 2;
    [labels addArrangedSubview:name];
    [labels addArrangedSubview:[self label:m[@"subtitle"] size:13 weight:500 muted:YES]];
    [summary addArrangedSubview:labels];
    [self add:summary gap:0];
    [self space:20 in:self.head];
    [self sizeHeader];
    return;
  }
  if (library || list) {
    [self add:[self label:library ? @"LIBRARY" : @"PLAYLIST" size:11 weight:650 muted:YES] gap:4];
    UIStackView *line = TSStack(NO, 8);
    line.alignment = UIStackViewAlignmentCenter;
    if (list && [m[@"playlistArt"] length]) {
      UIImageView *picture = [self art:m[@"playlistArt"] large:NO];
      TSWidth(picture, 44);
      TSHeight(picture, 44);
      TSRound(picture, 11);
      [line addArrangedSubview:picture];
    }
    UILabel *name = [self label:title size:library ? 34 : 32 weight:750 muted:NO];
    [name setContentCompressionResistancePriority:740 forAxis:UILayoutConstraintAxisHorizontal];
    [line addArrangedSubview:name];
    [line addArrangedSubview:[UIView new]];
    if (library && [m[@"owner"] length]) {
      UIButton *b = TSButton(@"New playlist", nil, @"New playlist", NO);
      TSRound(b, 22);
      b.layer.borderWidth = 1;
      b.layer.borderColor = TSColor(0x3d3e42).CGColor;
      b.backgroundColor = TSSurface();
      TSHeight(b, 44);
      TSWidth(b, 110);
      b.enabled = online;
      TSRespond(b, ^{
        [owner prompt:@"New playlist" placeholder:@"Playlist name" action:@"create"];
      });
      [line addArrangedSubview:b];
    }
    if (list) {
      UIButton *b = [self control:nil
                             icon:@"arrows-clockwise"
                            label:@"Refresh playlist"
                           action:@"refresh"
                          primary:NO];
      TSWidth(b, 36);
      TSHeight(b, 36);
      TSRound(b, 18);
      b.backgroundColor = TSSurface();
      b.enabled = online;
      [line addArrangedSubview:b];
    }
    [self add:line gap:library ? 14 : 4];
    if (list) {
      [self add:[self label:m[@"subtitle"] size:13 weight:500 muted:YES] gap:12];
      if ([m[@"playlistAvailability"] length]) {
        UIStackView *line2 = TSStack(NO, 6);
        UIButton *device = [self control:@"On this device" icon:@"download-simple"
                                  label:@"Filter to downloaded songs" action:@"deviceOnly" primary:NO];
        UIButtonConfiguration *c = device.configuration;
        c.baseForegroundColor = TSMuted();
        device.configuration = c;
        TSHeight(device, 44);
        [line2 addArrangedSubview:device];
        UILabel *availability = [self label:m[@"playlistAvailability"] size:13 weight:500 muted:YES];
        availability.textAlignment = NSTextAlignmentRight;
        availability.adjustsFontSizeToFitWidth = YES;
        availability.minimumScaleFactor = .8;
        [availability setContentCompressionResistancePriority:740 forAxis:UILayoutConstraintAxisHorizontal];
        [availability setContentHuggingPriority:240 forAxis:UILayoutConstraintAxisHorizontal];
        [line2 addArrangedSubview:availability];
        self.playlistFilter = device;
        self.playlistAvailability = availability;
        [self add:line2 gap:14];
      }
      UIButton *play = [self pill:@"Play"
                             icon:@"play"
                            label:@"Play playlist"
                           action:@"first"
                          primary:YES],
               *save = [self pill:nil
                             icon:@"download-simple"
                            label:@"Download playlist"
                           action:@"downloadList"
                          primary:NO],
               *mix = [self pill:@"Shuffle"
                            icon:@"shuffle"
                           label:@"Shuffle playlist"
                          action:@"mix"
                         primary:NO];
      UIStackView *controls = [[UIStackView alloc] initWithArrangedSubviews:@[ play, save, mix ]];
      controls.spacing = 8;
      self.playlistPlay = play;
      self.playlistDownload = save;
      self.playlistShuffle = mix;
      [self updatePlaylistControls];
      TSWidth(save, 44);
      [play.widthAnchor constraintEqualToAnchor:mix.widthAnchor].active = YES;
      [self add:controls gap:16];
    }
    [self add:[self searchField:library ? @"Search songs, playlists and people"
                                        : [@"Search " stringByAppendingString:title]]
          gap:0];
    if (library) {
      self.scopes = [[TSSearchScopes alloc] initWithTitles:m[@"searchScopes"]
                                                   choose:^(NSString *scope) {
        [owner act:[@"scope:" stringByAppendingString:scope] value:nil];
      }];
      [self.scopes showSelection:m[@"searchScope"] accent:[self accent]];
      [self.head addArrangedSubview:self.scopes];
    }
    [self space:library ? 12 : 10 in:self.head];
  } else if (player || [page hasPrefix:@"song:"]) {
    NSString *first = [m[@"heroes"] firstObject];
    UIView *frame = [UIView new];
    frame.clipsToBounds = YES;
    self.coverFrame = frame;
    CGFloat w = TSPlayerCoverSide(self.table.bounds.size.width, self.table.bounds.size.height);
    UIView *holder = [UIView new];
    CGFloat tiltMargin = MIN(16, ceil(w * .045));
    TSHeight(holder, w + 2 * tiltMargin);
    frame.translatesAutoresizingMaskIntoConstraints = NO;
    [holder addSubview:frame];
    [NSLayoutConstraint activateConstraints:@[
      [frame.widthAnchor constraintEqualToConstant:w + 2 * tiltMargin],
      [frame.centerXAnchor constraintEqualToAnchor:holder.centerXAnchor],
      [frame.topAnchor constraintEqualToAnchor:holder.topAnchor],
      [frame.bottomAnchor constraintEqualToAnchor:holder.bottomAnchor]
    ]];
    UIView *strip = [UIView new];
    strip.translatesAutoresizingMaskIntoConstraints = NO;
    [frame addSubview:strip];
    self.coverStrip = strip;
    [NSLayoutConstraint activateConstraints:@[
      [strip.widthAnchor constraintEqualToConstant:w],
      [strip.heightAnchor constraintEqualToConstant:w],
      [strip.centerXAnchor constraintEqualToAnchor:frame.centerXAnchor],
      [strip.centerYAnchor constraintEqualToAnchor:frame.centerYAnchor]
    ]];
    for (NSInteger n = -1; n <= 1; n++) {
      NSArray *neighbors = m[@"neighbors"];
      NSString *key = n == 0 ? first : neighbors.count == 2 ? neighbors[n < 0 ? 0 : 1] : nil;
      if (n != 0 && (!key.length || !player)) continue;
      UIImageView *art = [self art:key large:YES];
      TSRound(art, 18);
      art.frame = CGRectMake(n * (w + 18), 0, w, w);
      [strip addSubview:art];
    }
    if (player && [m[@"canSkip"] boolValue]) {
      UIPanGestureRecognizer *pan =
          [[UIPanGestureRecognizer alloc] initWithTarget:self action:@selector(panCover:)];
      pan.maximumNumberOfTouches = 1;
      pan.delegate = self;
      [frame addGestureRecognizer:pan];
    }
    [self add:holder gap:player ? MAX(16, MIN(40, self.table.bounds.size.height * .045)) : 22];
    UILabel *name = [self label:title size:24 weight:750 muted:NO];
    name.numberOfLines = 2;
    UIStackView *details = TSStack(YES, 4);
    [details addArrangedSubview:name];
    [details addArrangedSubview:[self label:m[@"subtitle"] size:15 weight:500 muted:YES]];
    UIStackView *trackLine = TSStack(NO, 8);
    trackLine.alignment = UIStackViewAlignmentCenter;
    [trackLine addArrangedSubview:details];
    if (player && first.length &&
        ([m[@"currentDownloaded"] boolValue] || [m[@"currentDownloadable"] boolValue] ||
         [m[@"currentDownloading"] boolValue])) {
      BOOL saved = [m[@"currentDownloaded"] boolValue];
      BOOL downloading = [m[@"currentDownloading"] boolValue];
      UIButton *download =
          [self control:nil
                   icon:saved ? @"check-circle" : @"arrow-circle-down"
                  label:downloading ? @"Cancel download" : saved ? @"Download options" : @"Download song"
                 action:[(downloading ? @"cancel:" : saved ? @"song:" : @"download:") stringByAppendingString:first]
                primary:NO];
      UIButtonConfiguration *c = download.configuration;
      c.image = TSIcon(saved ? @"check-circle" : @"arrow-circle-down", 21);
      c.showsActivityIndicator = downloading;
      c.baseForegroundColor = [self accent];
      [self.accentButtons addObject:download];
      download.configuration = c;
      TSWidth(download, 44);
      TSHeight(download, 44);
      [trackLine addArrangedSubview:download];
    }
    [self add:trackLine gap:0];
    [self space:16 in:self.head];
  } else {
    if ([page hasPrefix:@"person:"]) {
      UIStackView *avatarLine = TSStack(YES, 0);
      avatarLine.alignment = UIStackViewAlignmentLeading;
      UIImageView *avatar = [self art:m[@"personArt"] large:YES];
      TSWidth(avatar, 78);
      TSHeight(avatar, 78);
      TSRound(avatar, 39);
      if (![m[@"personArt"] length]) avatar.image = TSIcon(@"user", 35);
      [avatarLine addArrangedSubview:avatar];
      [self add:avatarLine gap:12];
    }
    [self add:[self label:title size:33 weight:750 muted:NO] gap:6];
    if ([m[@"subtitle"] length]) {
      UILabel *sub = [self label:m[@"subtitle"] size:13 weight:500 muted:YES];
      sub.numberOfLines = 0;
      [self add:sub gap:0];
    }
    [self space:16 in:self.head];
    if ([m[@"importForm"] boolValue]) {
      BOOL searching = [m[@"importMode"] isEqual:@"soundcloud"];
      UISegmentedControl *mode =
          [[UISegmentedControl alloc] initWithItems:@[ @"Paste link", @"SoundCloud" ]];
      mode.selectedSegmentIndex = searching ? 1 : 0;
      mode.accessibilityLabel = @"Import method";
      [mode addAction:[UIAction actionWithHandler:^(UIAction *action) {
              UISegmentedControl *sender = action.sender;
              [owner.view endEditing:YES];
              [owner act:sender.selectedSegmentIndex == 1 ? @"importMode:soundcloud"
                                                          : @"importMode:link"
                   value:nil];
            }]
          forControlEvents:UIControlEventValueChanged];
      [self add:mode gap:14];
      if (searching) {
        UITextField *search = [self searchField:@"Search SoundCloud tracks"];
        search.enabled = online;
        [self add:search gap:0];
        [self space:12 in:self.head];
        [self sizeHeader];
        return;
      }
      UIStackView *entry = TSStack(NO, 6);
      entry.backgroundColor = TSSurface();
      entry.layoutMarginsRelativeArrangement = YES;
      entry.directionalLayoutMargins = NSDirectionalEdgeInsetsMake(4, 4, 4, 8);
      TSRound(entry, 18);
      self.linkField = [self field:@"Paste a song link" value:self.draftLink];
      self.linkField.keyboardType = UIKeyboardTypeURL;
      self.linkField.returnKeyType = UIReturnKeyGo;
      self.linkField.enablesReturnKeyAutomatically = YES;
      self.linkField.clearButtonMode = UITextFieldViewModeWhileEditing;
      self.linkField.autocapitalizationType = UITextAutocapitalizationTypeNone;
      self.linkField.autocorrectionType = UITextAutocorrectionTypeNo;
      [self.linkField addTarget:self
                         action:@selector(editLink:)
               forControlEvents:UIControlEventEditingChanged];
      [entry addArrangedSubview:self.linkField];
      UIButton *paste = TSButton(@"Paste", @"clipboard-text", @"Paste link", NO);
      TSWidth(paste, 72);
      TSRespond(paste, ^{
        NSString *text = [UIPasteboard.generalPasteboard.string
            stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
        if (!text.length) {
          [owner act:@"emptyPaste" value:nil];
          return;
        }
        owner.linkField.text = text;
        [owner editLink:owner.linkField];
      });
      [entry addArrangedSubview:paste];
      [self add:entry gap:14];
      UIButton *preview = TSButton(@"Preview link", nil, @"Preview link", YES);
      TSHeight(preview, 48);
      TSRound(preview, 17);
      self.previewButton = preview;
      [self updatePreviewButton];
      TSRespond(preview, ^{ [owner submitLink]; });
      [self add:preview gap:0];
      [self space:14 in:self.head];
    }
    if ([m[@"search"] boolValue]) {
      NSString *hint = [page isEqual:@"people"] ? @"Search name or @username"
                       : [page isEqual:@"pickPlaylist"] ? @"Search your playlists"
                                                        : @"Search songs, artists and playlists";
      [self add:[self searchField:hint] gap:0];
      if ([page isEqual:@"pickPlaylist"]) [self space:8 in:self.head];
    }
  }
  [self sizeHeader];
}
- (void)buildProfile:(NSDictionary *)p {
  BOOL online = [self.model[@"online"] boolValue];
  __weak NativeLibrary *owner = self;
  UIStackView *identity = TSStack(YES, 3);
  identity.alignment = UIStackViewAlignmentCenter;
  UIView *photo = [UIView new];
  TSWidth(photo, 96);
  TSHeight(photo, 96);
  UIImageView *avatar = [self art:p[@"art"] large:YES];
  TSFill(avatar, photo, UIEdgeInsetsZero);
  TSRound(avatar, 48);
  if (![p[@"art"] length]) {
    avatar.contentMode = UIViewContentModeCenter;
    avatar.image = TSIcon(@"user", 40);
  }
  UIButton *camera = TSButton(nil, @"camera", @"Change profile picture", NO);
  camera.frame = CGRectMake(64, 64, 32, 32);
  camera.backgroundColor = TSSurface();
  TSRound(camera, 16);
  camera.layer.borderWidth = 2;
  camera.layer.borderColor = TSBackground().CGColor;
  camera.enabled = online;
  TSRespond(camera, ^{
    [owner pickPhoto:@"photo"];
  });
  [photo addSubview:camera];
  [identity addArrangedSubview:photo];
  [identity setCustomSpacing:10 afterView:photo];
  [identity addArrangedSubview:[self label:p[@"name"] size:32 weight:750 muted:NO]];
  NSString *role = p[@"role"];
  if ([role isEqual:@"admin"] || [role isEqual:@"owner"]) {
    UIStackView *badge = TSStack(NO, 4);
    badge.alignment = UIStackViewAlignmentCenter;
    badge.layoutMarginsRelativeArrangement = YES;
    badge.directionalLayoutMargins = NSDirectionalEdgeInsetsMake(2, 8, 2, 8);
    badge.backgroundColor = TSSurface();
    TSRound(badge, 10);
    UIImageView *symbol = [[UIImageView alloc]
        initWithImage:TSIcon([role isEqual:@"owner"] ? @"crown" : @"shield", 12)];
    symbol.tintColor = TSText();
    [badge addArrangedSubview:symbol];
    [badge addArrangedSubview:[self label:role.uppercaseString size:11 weight:700 muted:NO]];
    [identity addArrangedSubview:badge];
  }
  if ([p[@"username"] length])
    [identity addArrangedSubview:[self label:[@"@" stringByAppendingString:p[@"username"]]
                                        size:14
                                      weight:500
                                       muted:YES]];
  if ([p[@"bio"] length]) {
    UILabel *bio = [self label:p[@"bio"] size:14 weight:500 muted:YES];
    bio.numberOfLines = 0;
    bio.textAlignment = NSTextAlignmentCenter;
    [identity addArrangedSubview:bio];
  }
  [self add:identity gap:24];
  UIStackView *stats = TSStack(NO, 8);
  stats.distribution = UIStackViewDistributionFillEqually;
  for (NSString *key in @[ @"songs", @"playlists", @"minutes" ]) {
    UIStackView *tile = TSStack(YES, 2);
    tile.backgroundColor = TSSurface();
    TSRound(tile, 17);
    tile.layoutMarginsRelativeArrangement = YES;
    tile.directionalLayoutMargins = NSDirectionalEdgeInsetsMake(12, 2, 12, 2);
    tile.alignment = UIStackViewAlignmentCenter;
    [tile addArrangedSubview:[self label:[p[key] stringValue] size:20 weight:750 muted:NO]];
    [tile addArrangedSubview:[self label:key.capitalizedString size:13 weight:500 muted:YES]];
    [stats addArrangedSubview:tile];
  }
  [self add:stats gap:22];
  [self add:[self label:@"Edit profile" size:18 weight:650 muted:NO] gap:12];
  [self add:[self label:@"Display name" size:13 weight:500 muted:YES] gap:6];
  self.displayName = [self field:@"Display name" value:p[@"display_name"]];
  self.displayName.enabled = online;
  [self add:self.displayName gap:14];
  [self add:[self label:@"Username" size:13 weight:500 muted:YES] gap:6];
  self.username = [self field:@"Username" value:p[@"username"]];
  self.username.autocapitalizationType = UITextAutocapitalizationTypeNone;
  self.username.autocorrectionType = UITextAutocorrectionTypeNo;
  UILabel *at = [self label:@"   @" size:14 weight:500 muted:YES];
  [at sizeToFit];
  self.username.leftView = at;
  self.username.enabled = online;
  [self add:self.username gap:14];
  [self add:[self label:@"Bio" size:13 weight:500 muted:YES] gap:6];
  self.bio = [UITextView new];
  self.bio.backgroundColor = TSSurface();
  self.bio.font = TSFont(14, 500);
  self.bio.textColor = TSText();
  self.bio.text = p[@"bio"];
  self.bio.accessibilityLabel = @"Bio";
  self.bio.editable = online;
  self.bio.textContainerInset = UIEdgeInsetsMake(10, 8, 10, 8);
  TSHeight(self.bio, 84);
  TSRound(self.bio, 16);
  [self add:self.bio gap:12];
  UIButton *save = TSButton(@"Save", nil, @"Save profile", YES);
  TSHeight(save, 44);
  TSRound(save, 16);
  save.enabled = online;
  TSRespond(save, ^{
    [owner.view endEditing:YES];
    NSData *d = [NSJSONSerialization dataWithJSONObject:@{
      @"display_name" : owner.displayName.text ?: @"",
      @"username" : owner.username.text ?: @"",
      @"bio" : owner.bio.text ?: @""
    }
                                                options:0
                                                  error:nil];
    [owner act:@"saveProfile"
         value:[[NSString alloc] initWithData:d encoding:NSUTF8StringEncoding]];
  });
  [self add:save gap:0];
  [self space:16 in:self.head];
}
- (void)colorPickerViewControllerDidFinish:(UIColorPickerViewController *)picker {
  CGFloat r = 0, g = 0, b = 0, a = 1;
  if ([picker.selectedColor getRed:&r green:&g blue:&b alpha:&a])
    [self act:@"pref:playerColor"
        value:[NSString stringWithFormat:@"#%02x%02x%02x", (int)lround(r * 255),
                                         (int)lround(g * 255), (int)lround(b * 255)]];
}
- (void)presentationControllerDidDismiss:(UIPresentationController *)controller {
  if (controller.presentedViewController == self.staffPreview) {
    [self.staffPreview.player pause];
    self.staffPreview.player = nil;
    self.staffPreview = nil;
  }
}
- (void)pickPhoto:(NSString *)action {
  self.photoOwner = self.model[@"owner"];
  self.photoAction = action;
  PHPickerConfiguration *config = [PHPickerConfiguration new];
  config.filter = PHPickerFilter.imagesFilter;
  config.selectionLimit = 1;
  PHPickerViewController *picker = [[PHPickerViewController alloc] initWithConfiguration:config];
  picker.delegate = self;
  [self presentViewController:picker animated:YES completion:nil];
}
- (void)picker:(PHPickerViewController *)picker
    didFinishPicking:(NSArray<PHPickerResult *> *)results {
  [picker dismissViewControllerAnimated:YES completion:nil];
  NSItemProvider *provider = results.firstObject.itemProvider;
  if (![provider canLoadObjectOfClass:UIImage.class]) return;
  NSString *scope = self.photoOwner, *action = self.photoAction, *page = self.model[@"page"];
  [provider loadObjectOfClass:UIImage.class
            completionHandler:^(id<NSItemProviderReading> obj, NSError *error) {
              if (![obj isKindOfClass:UIImage.class]) return;
              UIImage *im = (UIImage *)obj;
              CGFloat side = MIN(im.size.width, im.size.height);
              if (side <= 0) return;
              UIGraphicsImageRendererFormat *fmt = [UIGraphicsImageRendererFormat defaultFormat];
              fmt.scale = 1;
              fmt.opaque = YES;
              UIGraphicsImageRenderer *renderer =
                  [[UIGraphicsImageRenderer alloc] initWithSize:CGSizeMake(480, 480) format:fmt];
              NSData *data = [renderer
                  JPEGDataWithCompressionQuality:.82
                                         actions:^(UIGraphicsImageRendererContext *ctx) {
                                           CGFloat ratio = 480 / side;
                                           CGSize dest = CGSizeMake(im.size.width * ratio,
                                                                    im.size.height * ratio);
                                           [im drawInRect:CGRectMake((480 - dest.width) / 2,
                                                                     (480 - dest.height) / 2,
                                                                     dest.width, dest.height)];
                                         }];
              dispatch_async(dispatch_get_main_queue(), ^{
                if ([scope isEqual:self.model[@"owner"]] && [page isEqual:self.model[@"page"]])
                  [self act:action value:[data base64EncodedStringWithOptions:0]];
              });
            }];
}

- (BOOL)gestureRecognizerShouldBegin:(UIGestureRecognizer *)gesture {
  if (![gesture isKindOfClass:UIPanGestureRecognizer.class]) return YES;
  if (![self.model[@"canSkip"] boolValue] || ![self.model[@"owner"] length]) return NO;
  CGPoint velocity = [(UIPanGestureRecognizer *)gesture velocityInView:gesture.view];
  return fabs(velocity.x) > fabs(velocity.y);
}
- (void)panCover:(UIPanGestureRecognizer *)pan {
  BOOL mini = pan == self.dockPan;
  UIView *strip = mini ? self.dockTrack : self.coverStrip;
  if (!strip) return;
  CGFloat width = MAX(1, strip.bounds.size.width), x = [pan translationInView:pan.view].x,
          speed = [pan velocityInView:pan.view].x;
  BOOL reduced = UIAccessibilityIsReduceMotionEnabled();
  if (pan.state == UIGestureRecognizerStateBegan) {
    self.swipeGeneration++;
    [strip.layer removeAllAnimations];
    for (UIView *v in strip.subviews) [v.layer removeAllAnimations];
  }
  if (pan.state == UIGestureRecognizerStateChanged) {
    CGFloat offset = reduced ? 0 : MAX(-width, MIN(width, x)) * (mini ? .53 : 1);
    TSSetDragPose(strip, mini, offset, TSSwipeAngle(offset, width));
  } else if (pan.state == UIGestureRecognizerStateEnded ||
             pan.state == UIGestureRecognizerStateCancelled ||
             pan.state == UIGestureRecognizerStateFailed) {
    TSSetDragPose(strip, mini, strip.transform.tx, 0);
    NSInteger dir =
        pan.state == UIGestureRecognizerStateEnded ? TSSkipDirection(x, speed, width) : 0;
    BOOL skip = dir != 0;
    NSUInteger generation = ++self.swipeGeneration;
    if (skip) {
      self.skipDirection = dir;
      [self act:dir > 0 ? @"swipeNext" : @"swipePrevious" value:nil];
    }
    [UIView animateWithDuration:reduced ? 0 : (skip ? .18 : .28)
                          delay:0
         usingSpringWithDamping:.94
          initialSpringVelocity:0
                        options:UIViewAnimationOptionAllowUserInteraction |
                                UIViewAnimationOptionBeginFromCurrentState
                     animations:^{
                       CGFloat end = skip && !reduced ? -dir * (width + 18) : 0;
                       strip.transform = CGAffineTransformMakeTranslation(end * (mini ? .53 : 1), 0);
                     }
                     completion:nil];
    if (skip)
      dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 450 * NSEC_PER_MSEC),
                     dispatch_get_main_queue(), ^{
                       if (generation == self.swipeGeneration &&
                           strip == (mini ? self.dockTrack : self.coverStrip)) {
                         self.skipDirection = 0;
                         [UIView animateWithDuration:reduced ? 0 : .18
                                          animations:^{
                                            strip.transform = CGAffineTransformIdentity;
                                          }];
                       }
                     });
  }
}

- (void)awaitSession {
  [self render:@{
    @"owner" : @"",
    @"page" : @"signin",
    @"title" : @"Nova",
    @"subtitle" : @"Opening your account…",
    @"restoring" : @YES,
    @"rows" : @[],
    @"tab" : @"",
    @"preferences" : self.model[@"preferences"] ?: @{@"theme" : @"dark"}
  }];
}
- (void)render:(NSDictionary *)model {
  [self loadViewIfNeeded];
  BOOL swiped = self.skipDirection != 0;
  NSDictionary *previous = self.model;
  BOOL moved = ![previous[@"page"] isEqual:model[@"page"]],
       tabChanged = ![previous[@"tab"] isEqual:model[@"tab"]],
       accountChanged = previous && ![model[@"owner"] isEqual:previous[@"owner"]];
  if (previous && (moved || accountChanged)) {
    if (moved && !accountChanged && previous[@"page"])
      self.offsets[previous[@"page"]] = @(self.table.contentOffset.y);
    // endEditing: can synchronously ask for a cell from the outgoing screen.
    [self.view endEditing:YES];
  }
  self.model = model;
  [self.discord useAccount:([model[@"blocked"] boolValue] || [model[@"page"] isEqual:@"signin"])
                            ? nil : model[@"owner"]];
  BOOL styled = ![model[@"preferences"] isEqual:previous[@"preferences"]];
  if (styled) {
    TSSetPreferences(model[@"preferences"]);
    NSString *theme = model[@"preferences"][@"theme"];
    self.overrideUserInterfaceStyle = [theme isEqual:@"system"]  ? UIUserInterfaceStyleUnspecified
                                      : [theme isEqual:@"light"] ? UIUserInterfaceStyleLight
                                                                 : UIUserInterfaceStyleDark;
    self.view.backgroundColor = TSBackground();
    self.chrome.backgroundColor = TSChrome();
    [self.parentViewController setNeedsStatusBarAppearanceUpdate];
  }
  NSString *owner = model[@"owner"];
  if (![owner isEqual:previous[@"owner"]]) {
    [self.images removeAllObjects];
    [self.colors removeAllObjects];
    [self.loading removeAllObjects];
    [self.offsets removeAllObjects];
    self.draftLink = nil;
    NSURL *root = [[NSFileManager.defaultManager URLsForDirectory:NSCachesDirectory
                                                        inDomains:NSUserDomainMask]
                       .firstObject URLByAppendingPathComponent:@"TikSongArtwork"];
    self.artDirectory = [root
        URLByAppendingPathComponent:[[NSUUID alloc] initWithUUIDString:owner] ? owner : @"device"];
    NSURL *dir = self.artDirectory;
    dispatch_async(self.artQueue, ^{
      [NSFileManager.defaultManager createDirectoryAtURL:dir
                             withIntermediateDirectories:YES
                                              attributes:nil
                                                   error:nil];
    });
  }
  BOOL full = [model[@"page"] isEqual:@"player"] || [model[@"page"] isEqual:@"queue"];
  BOOL locked = [model[@"page"] isEqual:@"signin"] || [model[@"blocked"] boolValue];
  self.chrome.hidden = full || locked;
  BOOL staffClosed = [previous[@"staffPreviewTarget"] length] &&
                     ![previous[@"staffPreviewTarget"] isEqual:model[@"staffPreviewTarget"]];
  if (staffClosed || accountChanged) self.staffDraft = self.staffOriginalName = nil;
  if (moved || accountChanged || ![model[@"search"] boolValue]) self.revealStaff = nil;
  if ((accountChanged || staffClosed) &&
      [self.presentedViewController isKindOfClass:UIAlertController.class])
    [self.presentedViewController dismissViewControllerAnimated:NO completion:nil];
  if (self.staffPreview &&
      (staffClosed || accountChanged || ![model[@"staffPreviewTarget"] length])) {
    [self.staffPreview.player pause];
    self.staffPreview.player = nil;
    [self.staffPreview dismissViewControllerAnimated:NO completion:nil];
    self.staffPreview = nil;
  }
  NSArray *keys = @[
    @"page",
    @"title",
    @"subtitle",
    @"heroes",
    @"owner",
    @"blocked",
    @"profile",
    @"online",
    @"playlistArt",
    @"editAction",
    @"importForm",
    @"importMode",
    @"preferences",
    @"email",
    @"personArt",

    @"search",
    @"staffPlaceholder",
    @"restoring"
  ];
  NSMutableDictionary *signature = [NSMutableDictionary new];
  for (NSString *k in keys) signature[k] = model[k];
  if (![model[@"importMode"] isEqual:@"soundcloud"] || ![model[@"online"] boolValue]) {
    [self.soundCloudRequest cancel];
    self.soundCloudRequest = nil;
  }
  // Query changes only replace matching rows. The search field, caret, and scroll gesture survive.
  if ([model[@"page"] isEqual:@"player"]) {
    signature[@"playerSource"] = model[@"playerSource"];
    signature[@"currentDownloaded"] = model[@"currentDownloaded"];
    signature[@"currentDownloading"] = model[@"currentDownloading"];
    signature[@"currentDownloadable"] = model[@"currentDownloadable"];
    signature[@"neighbors"] = model[@"neighbors"];
    signature[@"canSkip"] = model[@"canSkip"];
  }
  if (![signature isEqual:self.headerKey]) {
    BOOL songChanged = !moved && [model[@"page"] isEqual:@"player"] &&
                       ![previous[@"heroes"] isEqual:model[@"heroes"]];
    CGFloat entering = 0;
    if (songChanged && self.skipDirection) {
      CGFloat shown = self.coverStrip.layer.presentationLayer
                          ? self.coverStrip.layer.presentationLayer.affineTransform.tx
                          : self.coverStrip.transform.tx;
      entering = self.skipDirection * (self.coverStrip.bounds.size.width + 18) + shown;
    }
    self.headerKey = signature;
    [self buildHeader];
    if (songChanged && !UIAccessibilityIsReduceMotionEnabled()) {
      self.coverStrip.transform = CGAffineTransformMakeTranslation(self.skipDirection ? entering : 22, 0);
      self.coverStrip.alpha = self.skipDirection ? 1 : .6;
      [UIView animateWithDuration:.22
                            delay:0
           usingSpringWithDamping:.95
            initialSpringVelocity:0
                          options:UIViewAnimationOptionAllowUserInteraction |
                                  UIViewAnimationOptionBeginFromCurrentState
                       animations:^{
                         self.coverStrip.transform = CGAffineTransformIdentity;
                         self.coverStrip.alpha = 1;
                       }
                       completion:nil];
    }
    if (songChanged || moved) self.skipDirection = 0;
  } else if (!self.search.isFirstResponder && [model[@"search"] boolValue] &&
             ![self.search.text isEqual:model[@"query"]])
    self.search.text = model[@"query"];
  if ([model[@"page"] hasPrefix:@"list:"]) [self updatePlaylistControls];
  if ([model[@"importMode"] isEqual:@"link"]) [self updatePreviewButton];
  BOOL staffScreen = [model[@"page"] isEqual:@"dashboard"];
  self.edgeBack.enabled = [model[@"back"] boolValue] && !locked;
  self.compactBack.alpha = self.edgeBack.enabled ? 1 : 0;
  self.compactSearch.alpha = self.search.enabled ? 1 : 0;
  self.compactTitle.text = [model[@"searchScope"] length] ? @"Search" : model[@"title"];
  if ([self.scopes showSelection:model[@"searchScope"] accent:[self accent]]) [self sizeHeader];
  BOOL pull = [model[@"canRefresh"] boolValue];
  if (!pull || ![model[@"refreshing"] boolValue]) [self.refresh endRefreshing];
  if (pull != !!self.table.refreshControl) self.table.refreshControl = pull ? self.refresh : nil;
  NSDictionary *mini = [model[@"mini"] isKindOfClass:NSDictionary.class] ? model[@"mini"] : nil;
  self.dockPan.enabled = [model[@"canSkip"] boolValue];
  self.playerNext.enabled = self.dockPan.enabled;
  self.dockNext.enabled = self.dockPan.enabled;
  self.dockSpace.hidden = !mini || full || locked;
  self.table.contentInset = UIEdgeInsetsMake(0, 0, self.dockSpace.hidden ? 12 : 82, 0);
  self.table.verticalScrollIndicatorInsets = self.table.contentInset;
  NSDictionary *presented = self.tableScreen;
  NSArray *before = TSTableRows(presented), *after = TSTableRows(model);
  BOOL rowsChanged = ![before isEqual:after];
  BOOL playerModes = full && (![presented[@"shuffle"] isEqual:model[@"shuffle"]] ||
                              ![presented[@"repeat"] isEqual:model[@"repeat"]]);
  BOOL reset = !presented || moved || styled || playerModes || accountChanged;
  NSNumber *volume = !reset && full && rowsChanged ? TSChangedVolume(before, after) : nil;
  if (!reset && staffScreen && rowsChanged && [model[@"staffPreviewTarget"] length] &&
      [model[@"staffPreviewTarget"] isEqual:presented[@"staffPreviewTarget"]] &&
      [self.table numberOfRowsInSection:0] == (NSInteger)before.count) {
    [self updateStaffRowsFrom:before to:after screen:model];
  } else {
    // No layout or other UIKit calls between publishing new rows and reloading.
    self.tableScreen = model;
    if (reset || (rowsChanged && !volume)) [self.table reloadData];
    else if (volume && !self.volumeSlider.tracking) self.volumeSlider.value = volume.floatValue;
  }
  if (!moved && [model[@"searchScope"] isKindOfClass:NSString.class] &&
      ![model[@"searchScope"] isEqual:previous[@"searchScope"]]) {
    if ([model[@"searchScope"] length]) [self revealSearch];
    else [self.table setContentOffset:CGPointZero animated:!UIAccessibilityIsReduceMotionEnabled()];
  }
  if (self.revealStaff && [self.revealStaff isEqual:model[@"staffPreviewTarget"]]) {
    NSUInteger detail =
        [after indexOfObjectPassingTest:^BOOL(NSDictionary *r, NSUInteger i, BOOL *stop) {
          return [r[@"kind"] isEqual:@"staffDetail"];
        }];
    self.revealStaff = nil;
    if (detail != NSNotFound && detail < (NSUInteger)[self.table numberOfRowsInSection:0]) {
      [self.table layoutIfNeeded];
      CGRect row = [self.table rectForRowAtIndexPath:[NSIndexPath indexPathForRow:detail inSection:0]];
      CGFloat max = MAX(0, self.table.contentSize.height + self.table.contentInset.bottom - self.table.bounds.size.height);
      [self.table setContentOffset:CGPointMake(0, MIN(max, MAX(0, row.origin.y - 56)))
                          animated:!UIAccessibilityIsReduceMotionEnabled()];
    }
  }
  if (!moved && swiped && [previous[@"mini"] isKindOfClass:NSDictionary.class] &&
      mini && ![previous[@"mini"][@"id"] isEqual:mini[@"id"]] && self.view.window)
    [[[UIImpactFeedbackGenerator alloc] initWithStyle:UIImpactFeedbackStyleSoft] impactOccurred];
  if (moved) {
    [self.table layoutIfNeeded];
    CGFloat max = MAX(0, self.table.contentSize.height - self.table.bounds.size.height +
                             self.table.contentInset.bottom);
    CGFloat offset = [self.offsets[model[@"page"]] doubleValue];
    // Reveal the current song only when opening Queue. Preserve the listener's
    // scroll position while browsing or returning from an individual song.
    if ([model[@"page"] isEqual:@"queue"] && [previous[@"page"] isEqual:@"player"]) {
      offset = 0;
      NSUInteger active =
          [after indexOfObjectPassingTest:^BOOL(NSDictionary *r, NSUInteger i, BOOL *stop) {
            return [r[@"art"] isEqual:mini[@"id"]];
          }];
      if (active != NSNotFound && active < (NSUInteger)[self.table numberOfRowsInSection:0]) {
        CGRect row = [self.table rectForRowAtIndexPath:[NSIndexPath indexPathForRow:active inSection:0]];
        CGFloat height = self.table.bounds.size.height;
        if (CGRectGetMaxY(row) > height * .8) offset = CGRectGetMidY(row) - height * .45;
      }
    }
    [self.table setContentOffset:CGPointMake(0, MAX(0, MIN(max, offset))) animated:NO];
    if (previous && !UIAccessibilityIsReduceMotionEnabled()) {
      BOOL opening = [model[@"depth"] integerValue] > [previous[@"depth"] integerValue];
      BOOL sheet = full || [previous[@"page"] isEqual:@"player"];
      NSArray *order = @[ @"library", @"import", @"profile" ];
      BOOL right =
          tabChanged ? [order indexOfObject:model[@"tab"]] > [order indexOfObject:previous[@"tab"]]
                     : opening;
      self.table.transform = CGAffineTransformMakeTranslation(sheet ? 0 : (right ? 24 : -24),
                                                              sheet ? (opening ? 28 : -12) : 0);
      self.table.alpha = .45;
      [UIView animateWithDuration:.29
                            delay:0
           usingSpringWithDamping:.94
            initialSpringVelocity:.3
                          options:UIViewAnimationOptionAllowUserInteraction |
                                  UIViewAnimationOptionBeginFromCurrentState
                       animations:^{
                         self.table.transform = CGAffineTransformIdentity;
                         self.table.alpha = 1;
                       }
                       completion:nil];
    }
  }
  if (mini && !full && !locked && (moved || styled || ![previous[@"mini"] isEqual:mini])) {
    NSDictionary *old =
        [previous[@"mini"] isKindOfClass:NSDictionary.class] ? previous[@"mini"] : nil;
    BOOL changed = old && ![old[@"id"] isEqual:mini[@"id"]] && !moved;
    NSInteger direction = self.skipDirection;
    [self buildDock:mini];
    if (changed && direction && !UIAccessibilityIsReduceMotionEnabled()) {
      [self.dock layoutIfNeeded];
      CGFloat entryOffset = direction * MIN(48, self.dockTrack.bounds.size.width * .25);
      self.dockTrack.transform = CGAffineTransformMakeTranslation(entryOffset, 0);
      self.dockTrack.alpha = .7;
      [UIView animateWithDuration:.24
                            delay:0
           usingSpringWithDamping:.92
            initialSpringVelocity:0
                          options:UIViewAnimationOptionAllowUserInteraction
                       animations:^{
                         self.dockTrack.transform = CGAffineTransformIdentity;
                         self.dockTrack.alpha = 1;
                       }
                       completion:nil];
    }
    if (changed || moved) self.skipDirection = 0;
  }
  for (UIButton *button in self.tabs.arrangedSubviews) {
    BOOL active =
        [button.accessibilityIdentifier isEqual:model[@"tab"]] ||
        ([model[@"tab"] isEqual:@"search"] && [button.accessibilityIdentifier isEqual:@"library"]);
    UIButtonConfiguration *cfg = button.configuration;
    cfg.baseForegroundColor = active ? [self accent] : TSMuted();
    button.configuration = cfg;
    button.accessibilityTraits =
        UIAccessibilityTraitButton | (active ? UIAccessibilityTraitSelected : 0);
  }
  [self positionTab:tabChanged && previous != nil];
  [self updateBuffering];
  [self scrollViewDidScroll:self.table];
  if (self.focusLibrarySearch && (moved || locked)) {
    self.focusLibrarySearch = NO;
    if (!locked && [model[@"page"] isEqual:@"library"]) {
      [self.table setContentOffset:CGPointZero animated:NO];
      [self.search becomeFirstResponder];
    }
  }
  [self updateBanner];
  [self tintHeader];
}
- (void)updatePlaylistControls {
  // Keep the search field and caret alive as each track becomes available.
  BOOL filtered = [self.model[@"deviceOnly"] boolValue];
  UIButton *filter = self.playlistFilter;
  if (filter && filter.selected != filtered) {
    filter.selected = filtered;
    UIButtonConfiguration *cfg = filter.configuration;
    cfg.image = TSIcon(filtered ? @"check-circle" : @"download-simple", 16);
    cfg.baseForegroundColor = filtered ? [self accent] : TSMuted();
    if (filtered) [self.accentButtons addObject:filter];
    else [self.accentButtons removeObject:filter];
    filter.configuration = cfg;
  }
  self.playlistAvailability.text = self.model[@"playlistAvailability"];
  self.playlistPlay.enabled = self.playlistShuffle.enabled = [self.model[@"canPlay"] boolValue];
  BOOL playing = [self.model[@"playlistPlaying"] boolValue];
  NSString *title = playing ? @"Pause" : @"Play";
  UIButtonConfiguration *cfg = self.playlistPlay.configuration;
  if (![cfg.attributedTitle.string isEqual:title]) {
    cfg.attributedTitle = [[NSAttributedString alloc] initWithString:title
                                                         attributes:@{NSFontAttributeName : TSFont(14, 650)}];
    cfg.image = TSIcon(playing ? @"pause" : @"play", 16);
    self.playlistPlay.accessibilityLabel = [title stringByAppendingString:@" playlist"];
    if (self.playlistPlay.window && !UIAccessibilityIsReduceMotionEnabled()) {
      [UIView transitionWithView:self.playlistPlay
                        duration:.16
                         options:UIViewAnimationOptionTransitionCrossDissolve |
                                 UIViewAnimationOptionAllowUserInteraction |
                                 UIViewAnimationOptionBeginFromCurrentState
                      animations:^{ self.playlistPlay.configuration = cfg; }
                      completion:nil];
    } else {
      self.playlistPlay.configuration = cfg;
    }
  }
  BOOL saving = [self.model[@"playlistDownloading"] boolValue];
  BOOL complete = !saving && [self.model[@"playlistDownloaded"] boolValue];
  NSString *label = saving ? @"Downloading songs" : complete ? @"All songs downloaded" : @"Download playlist";
  UIButtonConfiguration *download = self.playlistDownload.configuration;
  if (self.playlistDownload && ![self.playlistDownload.accessibilityLabel isEqual:label]) {
    download.showsActivityIndicator = saving;
    download.image = TSIcon(complete ? @"check-circle" : @"download-simple", complete ? 20 : 16);
    download.baseForegroundColor = complete || saving ? [self accent] : TSText();
    if (complete || saving) [self.accentButtons addObject:self.playlistDownload];
    else [self.accentButtons removeObject:self.playlistDownload];
    self.playlistDownload.configuration = download;
    self.playlistDownload.accessibilityLabel = label;
  }
  self.playlistDownload.enabled = [self.model[@"canDownload"] boolValue];
}
- (void)buildDock:(NSDictionary *)mini {
  for (UIView *v in self.dock.subviews)
    if (v != self.dockGlass) [v removeFromSuperview];
  UIStackView *line = TSStack(NO, 6);
  line.alignment = UIStackViewAlignmentCenter;
  TSFill(line, self.dock, UIEdgeInsetsMake(6, 9, 6, 9));
  UIView *viewport = [UIView new];
  viewport.clipsToBounds = YES;
  [line addArrangedSubview:viewport];
  TSHeight(viewport, 48);
  UIStackView *track = TSStack(NO, 10);
  track.alignment = UIStackViewAlignmentCenter;
  TSFill(track, viewport, UIEdgeInsetsZero);
  self.dockTrack = track;
  UIImageView *cover = [self art:mini[@"id"] large:NO];
  TSRound(cover, 11);
  TSWidth(cover, 44);
  TSHeight(cover, 44);
  [track addArrangedSubview:cover];
  UIStackView *titles = TSStack(YES, 1);
  for (UILabel *label in @[
         [self label:mini[@"title"] size:15 weight:650 muted:NO], [self label:mini[@"artist"]
                                                                         size:13
                                                                       weight:500
                                                                        muted:YES]
       ]) {
    [label setContentCompressionResistancePriority:UILayoutPriorityDefaultLow
                                           forAxis:UILayoutConstraintAxisHorizontal];
    [titles addArrangedSubview:label];
  }
  [track addArrangedSubview:titles];
  [viewport setContentCompressionResistancePriority:UILayoutPriorityDefaultLow
                                            forAxis:UILayoutConstraintAxisHorizontal];
  NSString *description =
      [NSString stringWithFormat:@"%@, %@. Now playing", mini[@"title"], mini[@"artist"]];
  UIButton *hit = [self control:nil icon:nil label:description action:@"player" primary:NO];
  hit.backgroundColor = UIColor.clearColor;
  TSFill(hit, viewport, UIEdgeInsetsZero);
  UIButton *play = [self control:nil
                            icon:[mini[@"playing"] boolValue] ? @"pause" : @"play"
                           label:[mini[@"playing"] boolValue] ? @"Pause" : @"Play"
                          action:@"toggle"
                         primary:YES];
  UIButtonConfiguration *playConfig = play.configuration;
  playConfig.image = TSIcon([mini[@"playing"] boolValue] ? @"pause" : @"play", 22);
  play.configuration = playConfig;
  self.dockPlay = play;
  TSRound(play, 22);
  TSWidth(play, 44);
  TSHeight(play, 44);
  [line addArrangedSubview:play];
  UIButton *next = [self control:nil
                            icon:@"skip-forward"
                           label:@"Next"
                          action:@"next"
                         primary:NO];
  UIButtonConfiguration *nextConfig = next.configuration;
  nextConfig.image = TSIcon(@"skip-forward", 21);
  next.configuration = nextConfig;
  self.dockNext = next;
  next.enabled = [self.model[@"canSkip"] boolValue];
  TSWidth(next, 44);
  TSHeight(next, 44);
  [line addArrangedSubview:next];
  self.progress = [[UIProgressView alloc] initWithProgressViewStyle:UIProgressViewStyleDefault];
  self.progress.trackTintColor = TSTrackColor();
  self.progress.progress = self.position;
  self.progress.translatesAutoresizingMaskIntoConstraints = NO;
  [self.dock addSubview:self.progress];
  [NSLayoutConstraint activateConstraints:@[
    [self.progress.leadingAnchor constraintEqualToAnchor:self.dock.leadingAnchor],
    [self.progress.trailingAnchor constraintEqualToAnchor:self.dock.trailingAnchor],
    [self.progress.bottomAnchor constraintEqualToAnchor:self.dock.bottomAnchor],
    [self.progress.heightAnchor constraintEqualToConstant:2]
  ]];
}

- (NSInteger)tableView:(UITableView *)table numberOfRowsInSection:(NSInteger)section {
  return section == 0 ? TSTableRows(self.tableScreen).count : 0;
}
- (void)updateStaffRowsFrom:(NSArray *)before to:(NSArray *)after screen:(NSDictionary *)screen {
  // Keep the username field and its selection alive while the song list arrives.
  NSInteger common = MIN(before.count, after.count);
  NSMutableArray *reload = [NSMutableArray array], *insert = [NSMutableArray array],
                 *remove = [NSMutableArray array];
  for (NSInteger i = 0; i < common; i++)
    if (![before[i] isEqual:after[i]] || (before.count != after.count && i == common - 1))
      [reload addObject:[NSIndexPath indexPathForRow:i inSection:0]];
  for (NSInteger i = common; i < (NSInteger)before.count; i++)
    [remove addObject:[NSIndexPath indexPathForRow:i inSection:0]];
  for (NSInteger i = common; i < (NSInteger)after.count; i++)
    [insert addObject:[NSIndexPath indexPathForRow:i inSection:0]];
  [UIView performWithoutAnimation:^{
    [self.table beginUpdates];
    self.tableScreen = screen;
    [self.table deleteRowsAtIndexPaths:remove withRowAnimation:UITableViewRowAnimationNone];
    [self.table insertRowsAtIndexPaths:insert withRowAnimation:UITableViewRowAnimationNone];
    [self.table reloadRowsAtIndexPaths:reload withRowAnimation:UITableViewRowAnimationNone];
    [self.table endUpdates];
  }];
}
- (CGFloat)tableView:(UITableView *)table heightForRowAtIndexPath:(NSIndexPath *)index {
  NSArray *rows = TSTableRows(self.tableScreen);
  NSString *k = TSTableRow(rows, index)[@"kind"];
  if ([k hasPrefix:@"staff"])
    return TSStaffRowHeight(k, index.row + 1 == (NSInteger)rows.count);
  if ([k isEqual:@"saved"]) return 120;
  if ([k isEqual:@"playlist"] || [k isEqual:@"destination"]) return 72;
  if ([k isEqual:@"section"]) return 53;
  if ([k isEqual:@"seeAll"]) return 44;
  if ([k isEqual:@"hint"]) return 36;
  if ([k isEqual:@"transport"]) return 85;
  return 64;
}
- (UIButton *)icon:(NSString *)icon
             label:(NSString *)label
            action:(NSString *)action
             width:(CGFloat)width {
  UIButton *b = [self control:nil icon:icon label:label action:action primary:NO];
  UIButtonConfiguration *c = b.configuration;
  c.baseForegroundColor = TSMuted();
  b.configuration = c;
  TSWidth(b, width);
  TSHeight(b, 44);
  return b;
}
- (UIButton *)optionsForSong:(NSDictionary *)row {
  NSString *song = row[@"art"], *page = self.tableScreen[@"page"], *account = self.tableScreen[@"owner"];
  NSString *title = row[@"title"];
  UIButton *more = TSButton(nil, @"dots-three", [@"Options for " stringByAppendingString:title], NO);
  TSWidth(more, 44);
  TSHeight(more, 44);
  UIButtonConfiguration *cfg = more.configuration;
  cfg.image = TSIcon(@"dots-three", 20);
  cfg.baseForegroundColor = TSMuted();
  more.configuration = cfg;
  if ([row[@"canMove"] boolValue]) more.accessibilityHint = @"Touch and hold the song to reorder.";
  NSMutableArray *actions = [NSMutableArray array];
  __weak NativeLibrary *owner = self;
  // Menus can outlive a cell when a sync changes the table underneath them.
  BOOL (^current)(void) = ^BOOL{
    return [owner.model[@"owner"] isEqual:account] && [owner.model[@"page"] isEqual:page];
  };
  if ([row[@"online"] boolValue] && ![song hasPrefix:@"device-"])
    [actions addObject:[UIAction actionWithTitle:@"Add to playlist…" image:TSIcon(@"list-plus", 18)
                                     identifier:nil handler:^(UIAction *action) {
      if (current() && [owner.model[@"online"] boolValue])
        [owner act:[@"add:" stringByAppendingString:song] value:nil];
    }]];
  [actions addObject:[UIAction actionWithTitle:@"Song details" image:TSIcon(@"music-note", 18)
                                   identifier:nil handler:^(UIAction *action) {
    if (current()) [owner act:row[@"more"] value:nil];
  }]];
  if ([row[@"canEdit"] boolValue]) {
    NSString *remove = [page isEqual:@"list:saved"] ? @"Remove from Saved" : @"Remove from playlist";
    UIAction *delete = [UIAction actionWithTitle:remove image:TSIcon(@"trash", 18)
                                      identifier:nil handler:^(UIAction *action) {
      if (!current() || ![owner.model[@"online"] boolValue]) return;
      [owner performRow:@{@"action": [@"deleteTrack:" stringByAppendingString:song],
                          @"title": remove, @"confirm": [NSString stringWithFormat:@"Remove “%@” from “%@”?", title, owner.model[@"title"]]}
                 value:nil];
    }];
    delete.attributes = UIMenuElementAttributesDestructive;
    [actions addObject:delete];
  }
  more.menu = [UIMenu menuWithTitle:title children:actions];
  more.showsMenuAsPrimaryAction = YES;
  return more;
}
- (void)fillSaved:(NSDictionary *)r in:(UIView *)view {
  TSSurfaceView *card = [TSSurfaceView new];
  card.striped = YES;
  card.accent = [self accent];
  card.tag = 712;
  TSRound(card, 19);
  card.layer.borderWidth = 1;
  card.layer.borderColor = TSColor(0x56575c).CGColor;
  TSFill(card, view, UIEdgeInsetsMake(4, 20, 14, 20));
  UIStackView *line = TSStack(NO, 16);
  line.alignment = UIStackViewAlignmentCenter;
  TSFill(line, card, UIEdgeInsetsMake(10, 18, 10, 20));
  UIImageView *icon = [[UIImageView alloc] initWithImage:TSIcon(@"books", 22)];
  icon.contentMode = UIViewContentModeCenter;
  icon.tintColor = TSAccentInk([self accent]);
  icon.backgroundColor = [self accent];
  icon.tag = 711;
  TSRound(icon, 11);
  TSWidth(icon, 52);
  TSHeight(icon, 56);
  [line addArrangedSubview:icon];
  UIStackView *titles = TSStack(YES, 4);
  [titles addArrangedSubview:[self label:r[@"title"] size:22 weight:750 muted:NO]];
  UILabel *summary = [self label:r[@"sub"] size:13 weight:500 muted:YES];
  summary.numberOfLines = 2;
  [titles addArrangedSubview:summary];
  [line addArrangedSubview:titles];
  UIImageView *arrow = [[UIImageView alloc] initWithImage:TSIcon(@"caret-right", 13)];
  arrow.contentMode = UIViewContentModeCenter;
  arrow.tintColor = TSMuted();
  TSWidth(arrow, 16);
  [line addArrangedSubview:arrow];
}
- (UITableViewCell *)tableView:(UITableView *)table cellForRowAtIndexPath:(NSIndexPath *)index {
  NSArray *rows = TSTableRows(self.tableScreen);
  NSDictionary *r = TSTableRow(rows, index);
  if (!r || (self.model != self.tableScreen && ![self.tableScreen[@"owner"] isEqual:self.model[@"owner"]])) {
    UITableViewCell *empty = [[UITableViewCell alloc] initWithStyle:UITableViewCellStyleDefault reuseIdentifier:nil];
    empty.backgroundColor = UIColor.clearColor;
    empty.userInteractionEnabled = NO;
    empty.accessibilityElementsHidden = YES;
    return empty;
  }
  NSString *kind = r[@"kind"], *action = r[@"action"], *title = r[@"title"];
  UITableViewCell *cell = [table dequeueReusableCellWithIdentifier:@"classic"]
                              ?: [[UITableViewCell alloc] initWithStyle:UITableViewCellStyleDefault
                                                        reuseIdentifier:@"classic"];
  for (UIView *v in cell.contentView.subviews) [v removeFromSuperview];
  cell.backgroundColor =
      [self.tableScreen[@"page"] isEqual:@"player"] ? UIColor.clearColor : TSBackground();
  cell.selectionStyle = action.length && ![r[@"disabled"] boolValue] &&
      ![kind isEqual:@"slider"] && ![kind isEqual:@"transport"]
      ? UITableViewCellSelectionStyleDefault : UITableViewCellSelectionStyleNone;
  UIView *selected = [UIView new];
  selected.backgroundColor = TSSurface();
  cell.selectedBackgroundView = selected;
  cell.accessibilityLabel = nil;
  cell.isAccessibilityElement = NO;
  cell.accessibilityTraits = UIAccessibilityTraitNone;
  if ([kind hasPrefix:@"staff"]) {
    UIImageView *photo = nil;
    if ([r[@"art"] length]) {
      photo = [self art:r[@"art"] large:NO];
      if (![self.images objectForKey:r[@"art"]]) photo.image = nil;
      photo.backgroundColor = UIColor.clearColor;
      photo.layer.cornerRadius = 0;
    }
    UITextField *username = nil;
    if ([kind isEqual:@"staffRename"]) {
      if (![self.staffOriginalName isEqual:r[@"username"]]) {
        self.staffOriginalName = r[@"username"];
        self.staffDraft = nil;
      }
      username = [self field:@"Username" value:self.staffDraft ?: r[@"username"]];
      UILabel *prefix = TSLabel(@"@", 14, 500, TSMuted());
      prefix.frame = CGRectMake(0, 0, 27, 44);
      prefix.textAlignment = NSTextAlignmentRight;
      username.leftView = prefix;
      username.autocapitalizationType = UITextAutocapitalizationTypeNone;
      username.autocorrectionType = UITextAutocorrectionTypeNo;
      NSDictionary *rename = [r[@"controls"] firstObject];
      username.enabled = [rename[@"action"] length] && ![rename[@"disabled"] boolValue];
      [username addTarget:self
                    action:@selector(editStaffName:)
          forControlEvents:UIControlEventEditingChanged];
    }
    __weak NativeLibrary *owner = self;
    TSFillStaffRow(cell, r, index.row + 1 == (NSInteger)rows.count, [self accent], photo,
                   username, ^(NSDictionary *control, NSString *value) {
                     [owner.view endEditing:YES];
                     [owner performRow:control value:value];
                   });
    return cell;
  }
  if ([kind isEqual:@"saved"]) {
    [self fillSaved:r in:cell.contentView];
    cell.isAccessibilityElement = YES;
    cell.accessibilityLabel = [NSString stringWithFormat:@"Saved, %@", r[@"sub"]];
    cell.accessibilityTraits = UIAccessibilityTraitButton;
    return cell;
  }
  if ([kind isEqual:@"seeAll"]) {
    UIStackView *link = TSStack(NO, 6);
    link.alignment = UIStackViewAlignmentCenter;
    TSFill(link, cell.contentView, UIEdgeInsetsMake(0, 20, 0, 20));
    [link addArrangedSubview:[self label:title size:14 weight:650 muted:NO]];
    UIImageView *arrow = [[UIImageView alloc] initWithImage:TSIcon(@"caret-right", 14)];
    arrow.tintColor = TSMuted();
    [link addArrangedSubview:arrow];
    [link addArrangedSubview:[UIView new]];
    cell.isAccessibilityElement = YES;
    cell.accessibilityLabel = title;
    cell.accessibilityTraits = UIAccessibilityTraitButton;
    return cell;
  }
  if ([kind isEqual:@"section"] || [kind isEqual:@"hint"]) {
    BOOL section = [kind isEqual:@"section"];
    UILabel *l = [self label:title
                        size:section ? 18 : 13
                      weight:section ? 650 : 500
                       muted:!section];
    l.numberOfLines = 2;
    TSFill(l, cell.contentView, UIEdgeInsetsMake(section ? 17 : 0, 20, section ? 0 : 4, 20));
    l.accessibilityTraits = section ? UIAccessibilityTraitHeader : UIAccessibilityTraitStaticText;
    return cell;
  }
  UIStackView *line = TSStack(NO, 10);
  line.alignment = UIStackViewAlignmentCenter;
  TSFill(line, cell.contentView, UIEdgeInsetsMake(2, 20, 2, 20));
  if ([kind isEqual:@"transport"]) {
    line.distribution = UIStackViewDistributionEqualSpacing;
    NSArray *icons =
                @[
                  @"shuffle", @"skip-back", [title isEqual:@"Pause"] ? @"pause" : @"play",
                  @"skip-forward",
                  [self.tableScreen[@"repeat"] isEqual:@"one"] ? @"repeat-one" : @"repeat"
                ],
            *actions = @[ @"shuffle", @"previous", @"toggle", @"next", @"repeat" ];
    for (int i = 0; i < 5; i++) {
      UIButton *b = [self control:nil
                             icon:icons[i]
                            label:i == 2 ? title : actions[i]
                           action:actions[i]
                          primary:i == 2];
      UIButtonConfiguration *config = b.configuration;
      config.image = TSIcon(icons[i], (i == 0 || i == 4) ? 21 : 35);
      b.configuration = config;
      TSHeight(b, i == 2 ? 64 : 44);
      TSWidth(b, i == 2 ? 64 : 44);
      if (i == 2) {
        TSRound(b, 32);
        self.playerPlay = b;
        [self updateBuffering];
      } else if (i == 3) {
        self.playerNext = b;
        b.enabled = [self.tableScreen[@"canSkip"] boolValue];
      } else if (i == 0 || i == 4) {
        UIButtonConfiguration *c = b.configuration;
        BOOL lit =
            i == 0 ? [self.tableScreen[@"shuffle"] boolValue] : ![self.tableScreen[@"repeat"] isEqual:@"off"];
        c.baseForegroundColor = lit ? [self accent] : TSMuted();
        b.configuration = c;
        if (lit) {
          b.accessibilityTraits |= UIAccessibilityTraitSelected;
          UIView *dot = [[UIView alloc] initWithFrame:CGRectMake(20, 37, 4, 4)];
          dot.tag = 716;
          dot.layer.cornerRadius = 2;
          dot.backgroundColor = [self accent];
          dot.userInteractionEnabled = NO;
          [b addSubview:dot];
          [self.accentButtons addObject:b];
        }
      }
      [line addArrangedSubview:b];
    }
    return cell;
  }
  if ([kind isEqual:@"slider"]) {
    BOOL seek = [action isEqual:@"seek"], volume = [action isEqual:@"volume"];
    UISlider *slider = [UISlider new];
    TSStyleSlider(slider, [self accent]);
    slider.accessibilityLabel = title;
    slider.accessibilityIdentifier = action;
    slider.continuous = volume;
    slider.value = seek ? self.position : [r[@"value"] floatValue];
    [slider addTarget:self action:@selector(slid:) forControlEvents:UIControlEventValueChanged];
    if (seek) {
      slider.enabled = self.durationSeconds > 0;
      slider.accessibilityValue = self.elapsedText;
      [slider addTarget:self action:@selector(previewSeek:)
         forControlEvents:UIControlEventTouchDragInside | UIControlEventTouchDragOutside];
      [slider addTarget:self action:@selector(restoreSeek:) forControlEvents:UIControlEventTouchCancel];
      UIStackView *vertical = TSStack(YES, 0);
      [line addArrangedSubview:vertical];
      [vertical addArrangedSubview:slider];
      self.seek = slider;
      UIStackView *times = TSStack(NO, 0);
      self.elapsed = [self label:self.elapsedText ?: @"0:00" size:12 weight:600 muted:YES];
      self.remaining = [self label:self.remainingText ?: r[@"sub"] size:12 weight:600 muted:YES];
      [times addArrangedSubview:self.elapsed];
      [times addArrangedSubview:[UIView new]];
      [times addArrangedSubview:self.remaining];
      [vertical addArrangedSubview:times];
    } else {
      if (volume) {
        self.volumeSlider = slider;
        UIImageView *v = [[UIImageView alloc] initWithImage:TSIcon(@"speaker-high", 16)];
        v.tintColor = TSMuted();
        [line addArrangedSubview:v];
      } else
        [line addArrangedSubview:[self label:title size:15 weight:600 muted:NO]];
      [line addArrangedSubview:slider];
    }
    return cell;
  }
  BOOL destination = [kind isEqual:@"destination"];
  BOOL playlist = [kind isEqual:@"playlist"] || destination, track = [kind isEqual:@"track"],
       global = [kind isEqual:@"globalSong"];
  if ([kind isEqual:@"follow"]) {
    UIButton *follow = [self pill:title
                             icon:[action isEqual:@"follow"] ? @"follow" : @"following"
                            label:[action isEqual:@"follow"] ? @"Follow" : @"Unfollow"
                           action:action
                          primary:[action isEqual:@"follow"]];
    follow.enabled = ![r[@"disabled"] boolValue];
    [line addArrangedSubview:follow];
    return cell;
  }
  BOOL person = [kind isEqual:@"person"];
  BOOL cloudResult = [kind isEqual:@"cloudResult"];
  BOOL destructive = [action hasPrefix:@"deletePlaylist:"] || [action hasPrefix:@"unlink:"];
  if ([r[@"icon"] length]) {
    UIImageView *icon = [[UIImageView alloc] initWithImage:TSIcon(r[@"icon"], 19)];
    icon.contentMode = UIViewContentModeCenter;
    icon.tintColor = destructive ? UIColor.systemRedColor : TSText();
    TSWidth(icon, 26);
    [line addArrangedSubview:icon];
  }
  if (person || playlist || track || global || cloudResult || [kind isEqual:@"preview"]) {
    UIImageView *v = [self art:r[@"art"] large:NO];
    if (track) v.tag = 714;
    v.contentMode = v.accessibilityIdentifier ? v.contentMode : UIViewContentModeCenter;
    if (destination && ![r[@"art"] length]) v.image = TSIcon(@"playlist", 20);
    if (global) v.image = TSIcon(@"music-note", 17);
    if (person && ![r[@"art"] length]) v.image = TSIcon(@"user", 22);
    TSRound(v, person ? 24 : playlist ? 14 : 12);
    CGFloat side = playlist ? 56 : 48;
    TSWidth(v, side);
    TSHeight(v, side);
    [line addArrangedSubview:v];
    v.alpha = [r[@"disabled"] boolValue] ? .4 : 1;
  }
  UIStackView *titles = TSStack(YES, 2);
  UILabel *name = [self label:title size:15 weight:620 muted:NO];
  if (destructive) name.textColor = UIColor.systemRedColor;
  if (track) {
    name.tag = 713;
    name.accessibilityIdentifier = r[@"art"];
  }
  UIStackView *titleLine = TSStack(NO, 5);
  titleLine.alignment = UIStackViewAlignmentCenter;
  [titleLine addArrangedSubview:name];
  if ([r[@"isPublic"] boolValue]) {
    UIImageView *globe = [[UIImageView alloc] initWithImage:TSIcon(@"globe", 12)];
    globe.tintColor = TSMuted();
    TSWidth(globe, 13);
    [titleLine addArrangedSubview:globe];
    [titleLine addArrangedSubview:[UIView new]];
  }
  [titles addArrangedSubview:titleLine];
  if ([r[@"sub"] length])
    [titles addArrangedSubview:[self label:r[@"sub"] size:13 weight:500 muted:YES]];
  [line addArrangedSubview:titles];
  if (track) [self updateTrackIn:cell.contentView accent:[self accent]];
  [titles setContentCompressionResistancePriority:200 forAxis:UILayoutConstraintAxisHorizontal];
  titles.alpha = [r[@"disabled"] boolValue] ? .4 : 1;
  BOOL downloading = [r[@"downloading"] boolValue];
  if (!track && downloading) {
    UIActivityIndicatorView *spinner = [[UIActivityIndicatorView alloc]
        initWithActivityIndicatorStyle:UIActivityIndicatorViewStyleMedium];
    spinner.color = [self accent];
    [spinner startAnimating];
    [line addArrangedSubview:spinner];
  }
  if (track && [self.tableScreen[@"page"] hasPrefix:@"list:"]) {
    NSString *song = r[@"art"];
    line.spacing = 2;
    [line setCustomSpacing:11 afterView:line.arrangedSubviews.firstObject];
    BOOL online = [r[@"online"] boolValue], cached = [r[@"downloaded"] boolValue];
    UIButton *download =
        [self icon:cached ? @"check-circle" : @"arrow-circle-down"
             label:downloading ? @"Cancel download" : cached ? @"Download options" : @"Download song"
            action:[(downloading ? @"cancel:" : cached ? @"song:" : @"download:") stringByAppendingString:song]
             width:44];
    if (downloading || cached) {
      UIButtonConfiguration *cfg = download.configuration;
      cfg.showsActivityIndicator = downloading;
      cfg.image = TSIcon(cached ? @"check-circle" : @"arrow-circle-down", 19);
      cfg.baseForegroundColor = [self accent];
      [self.accentButtons addObject:download];
      download.configuration = cfg;
    }
    download.enabled = online || cached || downloading;
    [line addArrangedSubview:download];
    [line addArrangedSubview:[self optionsForSong:r]];
  } else if ([kind isEqual:@"sharedLink"]) {
    UIButton *dismiss = [self control:nil icon:nil label:@"Dismiss shared link" action:r[@"more"] primary:NO];
    UIButtonConfiguration *cfg = dismiss.configuration;
    cfg.baseForegroundColor = TSMuted();
    cfg.image = [UIImage systemImageNamed:@"xmark.circle"];
    dismiss.configuration = cfg;
    TSWidth(dismiss, 44);
    TSHeight(dismiss, 44);
    [line addArrangedSubview:dismiss];
  } else if (cloudResult) {
    UIButton *add =
        [self icon:@"list-plus"
             label:[@"Choose playlist for " stringByAppendingString:title]
            action:action
             width:44];
    add.enabled = ![r[@"disabled"] boolValue];
    [line addArrangedSubview:add];
  } else if (r[@"more"])
    [line addArrangedSubview:[self icon:@"dots-three"
                                  label:@"Song options"
                                 action:r[@"more"]
                                  width:44]];
  if (action.length) {
    name.isAccessibilityElement = YES;
    name.accessibilityTraits =
        [r[@"disabled"] boolValue] ? UIAccessibilityTraitNotEnabled : UIAccessibilityTraitButton;
  }
  return cell;
}
- (void)tableView:(UITableView *)table didSelectRowAtIndexPath:(NSIndexPath *)index {
  NSDictionary *r = TSTableRow(TSTableRows(self.tableScreen), index);
  if (self.tableScreen != self.model || !r) return;
  [table deselectRowAtIndexPath:index animated:YES];
  if ([r[@"kind"] isEqual:@"destination"] || [r[@"action"] isEqual:@"newDestination"])
    [self.search resignFirstResponder];
  if ([r[@"kind"] isEqual:@"staffUser"]) {
    [self.view endEditing:YES];
    self.revealStaff = [r[@"selected"] boolValue] ? nil : [r[@"action"] substringFromIndex:5];
  }
  [self performRow:r value:nil];
}
- (void)performRow:(NSDictionary *)r value:(NSString *)value {
  if (![r[@"action"] length] || [r[@"disabled"] boolValue] || [r[@"kind"] isEqual:@"slider"] ||
      [r[@"kind"] isEqual:@"transport"])
    return;
  if ([r[@"action"] isEqual:@"clearListFilters"]) [self.search resignFirstResponder];
  if ([r[@"action"] isEqual:@"findSongs"]) self.focusLibrarySearch = YES;
  if ([r[@"action"] hasPrefix:@"cover:"]) {
    [self pickPhoto:r[@"action"]];
    return;
  }
  if ([r[@"confirm"] length]) {
    BOOL deleting = [r[@"action"] hasPrefix:@"deletePlaylist:"];
    BOOL removing = [r[@"action"] hasPrefix:@"deleteTrack:"] || [r[@"action"] hasPrefix:@"unlink:"];
    NSString *scope = self.model[@"owner"], *page = self.model[@"page"],
             *target = self.model[@"staffPreviewTarget"];
    UIAlertController *sheet =
        [UIAlertController alertControllerWithTitle:r[@"title"]
                                            message:r[@"confirm"]
                                     preferredStyle:UIAlertControllerStyleAlert];
    [sheet addAction:[UIAlertAction actionWithTitle:@"Cancel"
                                              style:UIAlertActionStyleCancel
                                            handler:nil]];
    [sheet
        addAction:[UIAlertAction actionWithTitle:deleting ? @"Delete" : removing ? @"Remove" : @"Confirm"
                                           style:(deleting || removing) ? UIAlertActionStyleDestructive : UIAlertActionStyleDefault
                                         handler:^(UIAlertAction *a) {
                                           if ([self.model[@"owner"] isEqual:scope] &&
                                               [self.model[@"page"] isEqual:page] &&
                                               (!target.length ||
                                                [target isEqual:self.model[@"staffPreviewTarget"]]))
                                             [self act:r[@"action"] value:nil];
                                         }]];
    [self presentViewController:sheet animated:YES completion:nil];
  } else if (r[@"prompt"])
    [self prompt:r[@"title"] placeholder:r[@"prompt"] action:r[@"action"]];
  else
    [self act:r[@"action"] value:value];
}
- (NSArray<UIDragItem *> *)tableView:(UITableView *)table
        itemsForBeginningDragSession:(id<UIDragSession>)session
                         atIndexPath:(NSIndexPath *)index {
  NSDictionary *r = TSTableRow(TSTableRows(self.tableScreen), index);
  if (self.tableScreen != self.model || ![r[@"canMove"] boolValue] || ![r[@"art"] length]) return @[];
  UIDragItem *drag = [[UIDragItem alloc]
      initWithItemProvider:[[NSItemProvider alloc] initWithObject:(NSString *)r[@"art"]]];
  drag.localObject = r[@"art"];
  return @[ drag ];
}
- (UITableViewDropProposal *)tableView:(UITableView *)table
                  dropSessionDidUpdate:(id<UIDropSession>)session
              withDestinationIndexPath:(NSIndexPath *)dest {
  BOOL valid = self.tableScreen == self.model && session.localDragSession &&
               [TSTableRow(TSTableRows(self.tableScreen), dest)[@"canMove"] boolValue];
  return [[UITableViewDropProposal alloc]
      initWithDropOperation:valid ? UIDropOperationMove : UIDropOperationCancel
                     intent:UITableViewDropIntentInsertAtDestinationIndexPath];
}
- (void)tableView:(UITableView *)table
    performDropWithCoordinator:(id<UITableViewDropCoordinator>)coordinator {
  NSIndexPath *dest = coordinator.destinationIndexPath;
  id<UITableViewDropItem> item = coordinator.items.firstObject;
  if (self.tableScreen != self.model) return;
  NSArray *rows = TSTableRows(self.tableScreen);
  NSDictionary *source = TSTableRow(rows, item.sourceIndexPath), *r = TSTableRow(rows, dest);
  NSString *song = item.dragItem.localObject;
  if (![source[@"canMove"] boolValue] || ![r[@"canMove"] boolValue] ||
      ![song isEqual:source[@"art"]] || ![r[@"art"] length]) return;
  [coordinator dropItem:item.dragItem toRowAtIndexPath:dest];
  [self act:[@"moveTrack:" stringByAppendingString:song] value:r[@"art"]];
}
@end
