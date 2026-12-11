#import "Preferences.h"

static UIStackView *Card(void) {
  UIStackView *card = TSStack(YES, 0);
  [TSGlass behind:card];
  TSRound(card, 17);
  card.layer.borderColor = TSBorder().CGColor;
  card.layer.borderWidth = 0.6;
  return card;
}
static UIView *AddRow(UIStackView *card, UIView *content) {
  if (card.arrangedSubviews.count) {
    UIView *rule = [UIView new];
    rule.backgroundColor = TSBorder();
    TSHeight(rule, .5);
    [card addArrangedSubview:rule];
  }
  UIView *row = [UIView new];
  TSFill(content, row, UIEdgeInsetsMake(9, 14, 9, 14));
  [row.heightAnchor constraintGreaterThanOrEqualToConstant:48].active = YES;
  [card addArrangedSubview:row];
  return row;
}
static UIStackView *Pair(NSString *label, UIView *control) {
  UIStackView *line = TSStack(NO, 8);
  line.alignment = UIStackViewAlignmentCenter;
  UILabel *text = TSLabel(label, 14, 600, TSText());
  text.numberOfLines = 0;
  [line addArrangedSubview:text];
  [line addArrangedSubview:control];
  [control setContentHuggingPriority:UILayoutPriorityRequired
                             forAxis:UILayoutConstraintAxisHorizontal];
  return line;
}
static UILabel *Caption(NSString *text) {
  UILabel *label = TSLabel(text.uppercaseString, 11, 700, TSMuted());
  label.accessibilityTraits = UIAccessibilityTraitHeader;
  return label;
}
static UISegmentedControl *Segments(NSArray *labels, NSArray *keys, NSString *key,
                                    NSDictionary *prefs, TSPreferenceAction change) {
  UISegmentedControl *s = [[UISegmentedControl alloc] initWithItems:labels];
  s.selectedSegmentTintColor = TSBackground();
  [s setTitleTextAttributes:@{
    NSFontAttributeName : TSFont(11, 650),
    NSForegroundColorAttributeName : TSMuted()
  }
                   forState:UIControlStateNormal];
  [s setTitleTextAttributes:@{NSForegroundColorAttributeName : TSText()}
                   forState:UIControlStateSelected];
  s.selectedSegmentIndex = [keys indexOfObject:prefs[key]];
  [s addAction:[UIAction actionWithHandler:^(UIAction *action) {
       UISegmentedControl *sender = action.sender;
       if (sender.selectedSegmentIndex >= 0) change(key, keys[sender.selectedSegmentIndex]);
     }]
      forControlEvents:UIControlEventValueChanged];
  return s;
}
static UISwitch *Toggle(NSString *key, NSString *label, NSDictionary *prefs, UIColor *accent,
                        TSPreferenceAction change) {
  UISwitch *s = [UISwitch new];
  s.onTintColor = accent;
  s.on = [prefs[key] boolValue];
  s.thumbTintColor = s.on ? TSAccentInk(accent) : nil;
  s.accessibilityLabel = label;
  [s addAction:[UIAction actionWithHandler:^(UIAction *action) {
       UISwitch *toggle = action.sender;
       toggle.thumbTintColor = toggle.on ? TSAccentInk(accent) : nil;
       change(key, toggle.on ? @"on" : @"off");
     }]
      forControlEvents:UIControlEventValueChanged];
  return s;
}
static UIButton *Pill(NSString *label, BOOL active, UIColor *accent, void (^tap)(void)) {
  UIButton *b = TSButton(label, nil, label, NO);
  TSRound(b, 14);
  TSHeight(b, 40);
  b.layer.borderWidth = active ? 1.5 : 1;
  b.layer.borderColor = (active ? accent : TSBorder()).CGColor;
  if (active) {
    b.backgroundColor = [accent colorWithAlphaComponent:.10];
    b.accessibilityTraits |= UIAccessibilityTraitSelected;
  }
  TSRespond(b, tap);
  return b;
}
static UIStackView *Block(NSString *label) {
  UIStackView *stack = TSStack(YES, 9);
  [stack addArrangedSubview:TSLabel(label, 14, 600, TSText())];
  return stack;
}
UIStackView *TSMenu(NSArray<NSDictionary *> *rows, TSPreferenceAction select) {
  UIStackView *card = Card();
  for (NSDictionary *r in rows) {
    NSString *key = r[@"action"];
    NSDictionary *icons = @{
      @"people" : @"magnifying-glass",
      @"history" : @"history",
      @"settings" : @"settings",
      @"dashboard" : @"shield"
    };
    UIButton *b = TSButton(r[@"title"], icons[key], r[@"title"], NO);
    UIButtonConfiguration *c = b.configuration;
    c.imagePadding = 12;
    b.configuration = c;
    b.contentHorizontalAlignment = UIControlContentHorizontalAlignmentLeading;
    UIStackView *line = TSStack(NO, 4);
    [line addArrangedSubview:b];
    UIImageView *arrow = [[UIImageView alloc] initWithImage:TSIcon(@"caret-right", 16)];
    arrow.tintColor = TSMuted();
    arrow.contentMode = UIViewContentModeCenter;
    TSWidth(arrow, 18);
    [line addArrangedSubview:arrow];
    UIView *row = AddRow(card, line);
    b.userInteractionEnabled = NO;
    b.isAccessibilityElement = NO;
    UIButton *hit = TSButton(nil, nil, r[@"title"], NO);
    hit.enabled = ![r[@"disabled"] boolValue];
    b.enabled = hit.enabled;
    TSFill(hit, row, UIEdgeInsetsZero);
    TSRespond(hit, ^{
      select(key, @"");
    });
  }
  return card;
}
UIStackView *TSPreferences(NSDictionary *model, UIColor *accent, CGFloat width,
                           TSPreferenceAction change) {
  NSDictionary *prefs = model[@"preferences"];
  UIStackView *stack = TSStack(YES, 8);
  [stack addArrangedSubview:Caption(@"Appearance")];
  UIStackView *card = Card();
  [stack addArrangedSubview:card];
  AddRow(card,
         Pair(@"Theme", Segments(@[ @"Dark", @"Light", @"System" ],
                                 @[ @"dark", @"light", @"system" ], @"theme", prefs, change)));
  UIStackView *colors = Block(@"Accent");
  NSArray *names = @[
    @"coral", @"rose", @"amber", @"lime", @"teal", @"sky", @"violet", @"mint", @"gold", @"mono"
  ];
  NSUInteger capacity = MAX(3, MIN(7, (NSInteger)((width - 30) / 45)));
  UIStackView *line = nil;
  for (NSUInteger i = 0; i < names.count; i++) {
    if (i % capacity == 0) {
      line = TSStack(NO, 3);
      [colors addArrangedSubview:line];
    }
    NSString *name = names[i];
    BOOL selected = [prefs[@"accent"] isEqual:name];
    UIButton *hit = TSButton(nil, nil, name.capitalizedString, NO);
    TSWidth(hit, 42);
    TSHeight(hit, 44);
    UIView *dot = [[UIView alloc] initWithFrame:CGRectMake(3, 4, 36, 36)];
    dot.backgroundColor = TSAccentNamed(name);
    dot.layer.cornerRadius = 18;
    dot.layer.borderColor = [TSText() colorWithAlphaComponent:.28].CGColor;
    dot.layer.borderWidth = 1;
    dot.userInteractionEnabled = NO;
    [hit addSubview:dot];
    if (selected) {
      UIImageView *check = [[UIImageView alloc] initWithImage:TSIcon(@"check", 18)];
      check.frame = CGRectMake(9, 9, 18, 18);
      check.tintColor = TSAccentInk(dot.backgroundColor);
      [dot addSubview:check];
      hit.accessibilityTraits |= UIAccessibilityTraitSelected;
    }
    TSRespond(hit, ^{
      change(@"accent", name);
    });
    [line addArrangedSubview:hit];
    if (i % capacity == capacity - 1 || i + 1 == names.count)
      [line addArrangedSubview:[UIView new]];
  }
  UIStackView *match = TSStack(NO, 0);
  [match addArrangedSubview:Pill(@"Match cover", [prefs[@"accent"] isEqual:@"cover"], accent, ^{
           change(@"accent", @"cover");
         })];
  [match addArrangedSubview:[UIView new]];
  [colors addArrangedSubview:match];
  AddRow(card, colors);
  UIStackView *player = Block(@"Player color");
  UILabel *hint =
      TSLabel(@"Color behind the bottom player and full-screen player.", 13, 500, TSMuted());
  hint.numberOfLines = 0;
  [player addArrangedSubview:hint];
  UIStackView *modes = TSStack(NO, 8);
  modes.distribution = UIStackViewDistributionFillEqually;
  BOOL custom = [prefs[@"playerColor"] isKindOfClass:NSString.class];
  [modes addArrangedSubview:Pill(@"From song cover", !custom, accent, ^{
           change(@"playerColor", @"");
         })];
  [modes addArrangedSubview:Pill(@"Pick color", custom, accent, ^{
           change(@"picker", @"");
         })];
  [player addArrangedSubview:modes];
  AddRow(card, player);
  UIStackView *backgrounds = Block(@"Background");
  NSArray *keys = @[ @"default", @"black", @"warm", @"navy", @"forest", @"plum" ],
          *labels = @[ @"Graphite", @"Pure black", @"Warm", @"Deep sea", @"Forest", @"Plum" ];
  for (NSUInteger i = 0; i < keys.count; i += 2) {
    UIStackView *pair = TSStack(NO, 8);
    pair.distribution = UIStackViewDistributionFillEqually;
    for (NSUInteger j = i; j < i + 2; j++) {
      NSString *key = keys[j];
      [pair addArrangedSubview:Pill(labels[j], [prefs[@"background"] isEqual:key], accent, ^{
              change(@"background", key);
            })];
    }
    [backgrounds addArrangedSubview:pair];
  }
  AddRow(card, backgrounds);
  AddRow(card,
         Pair(@"Corners", Segments(@[ @"Sharp", @"Soft", @"Round" ],
                                   @[ @"sharp", @"soft", @"round" ], @"radius", prefs, change)));
  AddRow(card, Pair(@"Text size", Segments(@[ @"S", @"M", @"L" ], @[ @"s", @"m", @"l" ],
                                           @"textSize", prefs, change)));
  [stack setCustomSpacing:24 afterView:card];
  [stack addArrangedSubview:Caption(@"Playback")];
  UIStackView *play = Card();
  [stack addArrangedSubview:play];
  AddRow(play, Pair(@"Resume where I left off",
                    Toggle(@"resumePosition", @"Resume where I left off", prefs, accent, change)));
  AddRow(play, Pair(@"Fade out at song end",
                    Toggle(@"crossfade", @"Fade out at song end", prefs, accent, change)));
  if ([prefs[@"crossfade"] boolValue]) {
    UISlider *slider = [UISlider new];
    slider.minimumValue = 1;
    slider.maximumValue = 12;
    slider.value = [prefs[@"crossfadeSeconds"] floatValue];
    slider.continuous = NO;
    TSStyleSlider(slider, accent);
    slider.accessibilityLabel = @"Fade length";
    TSWidth(slider, 112);
    [slider addAction:[UIAction actionWithHandler:^(UIAction *action) {
              change(@"seconds", [@(lroundf([(UISlider *)action.sender value])) stringValue]);
            }]
        forControlEvents:UIControlEventValueChanged];
    AddRow(play, Pair([NSString stringWithFormat:@"Fade length · %@s", prefs[@"crossfadeSeconds"]],
                      slider));
  }
  AddRow(play,
         Pair(@"Import quality", Segments(@[ @"Highest", @"Standard" ], @[ @"high", @"standard" ],
                                          @"quality", prefs, change)));
  [stack setCustomSpacing:24 afterView:play];
  if ([model[@"owner"] length] && [model[@"discordButton"] length]) {
    [stack addArrangedSubview:Caption(@"Discord")];
    UIStackView *presence = Card();
    [stack addArrangedSubview:presence];
    UIButton *button = Pill(model[@"discordButton"], NO, accent, ^{ change(@"discord", @""); });
    AddRow(presence, Pair(@"Listening activity", button));
    UILabel *status = TSLabel(model[@"discordStatus"], 13, 500, TSMuted());
    status.numberOfLines = 0;
    AddRow(presence, status);
    [stack setCustomSpacing:24 afterView:presence];
  }
  [stack addArrangedSubview:Caption(@"Account")];
  UIStackView *account = Card();
  [stack addArrangedSubview:account];
  if ([model[@"owner"] length]) {
    UILabel *email = TSLabel(model[@"email"], 13, 500, TSMuted());
    email.lineBreakMode = NSLineBreakByTruncatingMiddle;
    AddRow(account, Pair(@"Signed in as", email));
    UIButton *logout = TSButton(@"Log out", nil, @"Log out", NO);
    UIButtonConfiguration *c = logout.configuration;
    c.baseForegroundColor = UIColor.systemRedColor;
    logout.configuration = c;
    logout.contentHorizontalAlignment = UIControlContentHorizontalAlignmentLeading;
    TSRespond(logout, ^{
      change(@"logout", @"");
    });
    AddRow(account, logout);
  } else
    AddRow(account, TSLabel(@"Signed out", 14, 500, TSMuted()));
  return stack;
}
