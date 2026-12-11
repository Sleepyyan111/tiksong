#import "StaffDashboard.h"
#import "ClassicStyle.h"

CGFloat TSStaffRowHeight(NSString *kind, BOOL last) {
  CGFloat pair = ceil(TSFont(15, 650).lineHeight + TSFont(13, 500).lineHeight) + 2;
  if ([kind isEqual:@"staffUser"]) return MAX(60, pair + 12);
  if ([kind isEqual:@"staffDetail"]) return 24 + 16 + MAX(43, pair + 6) + 12;
  if ([kind isEqual:@"staffSongs"]) return 50;
  CGFloat height = [kind isEqual:@"staffSong"] ? MAX(54, pair + 8) : 52;
  return height + (last ? 20 : 0);
}

// Retint visible rows in place when a cover arrives or the system theme changes.
// Replacing the rows would interrupt the username editor.
void TSUpdateStaffAccent(UITableViewCell *cell, UIColor *accent) {
  UIView *avatar = [cell.contentView viewWithTag:720];
  if (!avatar || [avatar.backgroundColor isEqual:accent]) return;
  avatar.backgroundColor = accent;
  ((UILabel *)[avatar viewWithTag:721]).textColor = TSAccentInk(accent);
  UIView *badge = [cell.contentView viewWithTag:722];
  badge.backgroundColor = [accent colorWithAlphaComponent:.06];
  badge.tintColor = accent;
  ((UILabel *)[badge viewWithTag:723]).textColor = accent;
}

static void TSFillStaffUser(UITableViewCell *cell, NSDictionary *r, UIColor *accent,
                            UIImageView *photo) {
  UIStackView *line = TSStack(NO, 12);
  line.alignment = UIStackViewAlignmentCenter;
  TSFill(line, cell.contentView, UIEdgeInsetsMake(2, 20, 2, 20));
  line.layoutMarginsRelativeArrangement = YES;
  line.directionalLayoutMargins = NSDirectionalEdgeInsetsMake(0, 8, 0, 8);
  if ([r[@"selected"] boolValue]) line.backgroundColor = TSSurface();
  TSRound(line, 12);
  NSString *title = r[@"title"];
  UIView *avatar = [UIView new];
  avatar.tag = 720;
  TSWidth(avatar, 40);
  TSHeight(avatar, 40);
  TSRound(avatar, 20);
  NSString *initial =
      title.length ? [[title substringWithRange:[title rangeOfComposedCharacterSequenceAtIndex:0]]
                         uppercaseString]
                   : @"?";
  UILabel *letter = TSLabel(initial, 16, 700, TSText());
  letter.tag = 721;
  letter.textAlignment = NSTextAlignmentCenter;
  TSFill(letter, avatar, UIEdgeInsetsZero);
  if (photo) TSFill(photo, avatar, UIEdgeInsetsZero);
  [line addArrangedSubview:avatar];
  UIStackView *labels = TSStack(YES, 2);
  UIStackView *name = TSStack(NO, 7);
  name.alignment = UIStackViewAlignmentCenter;
  UILabel *titleLabel = TSLabel(title, 15, 650, TSText());
  [titleLabel setContentCompressionResistancePriority:740 forAxis:UILayoutConstraintAxisHorizontal];
  [name addArrangedSubview:titleLabel];
  NSString *role = r[@"role"];
  if ([role isEqual:@"admin"] || [role isEqual:@"owner"]) {
    UIStackView *badge = TSStack(NO, 4);
    badge.alignment = UIStackViewAlignmentCenter;
    badge.layoutMarginsRelativeArrangement = YES;
    badge.directionalLayoutMargins = NSDirectionalEdgeInsetsMake(2, 8, 2, 8);
    badge.tag = 722;
    TSRound(badge, 11);
    UIImageView *icon = [[UIImageView alloc]
        initWithImage:TSIcon([role isEqual:@"owner"] ? @"crown" : @"shield", 12)];
    [badge addArrangedSubview:icon];
    UILabel *roleLabel = TSLabel(role.uppercaseString, 11, 700, accent);
    roleLabel.tag = 723;
    [badge addArrangedSubview:roleLabel];
    [name addArrangedSubview:badge];
  }
  if ([r[@"banned"] boolValue])
    [name addArrangedSubview:TSLabel(@"BANNED", 11, 700, UIColor.systemRedColor)];
  [name addArrangedSubview:[UIView new]];
  [labels addArrangedSubview:name];
  [labels addArrangedSubview:TSLabel(r[@"sub"], 13, 500, TSMuted())];
  [line addArrangedSubview:labels];
  TSUpdateStaffAccent(cell, accent);
  cell.isAccessibilityElement = YES;
  cell.accessibilityLabel =
      [NSString stringWithFormat:@"%@, %@%@, %@", title, role,
                                 [r[@"banned"] boolValue] ? @", banned" : @"", r[@"sub"]];
  cell.accessibilityTraits =
      UIAccessibilityTraitButton | ([r[@"selected"] boolValue] ? UIAccessibilityTraitSelected : 0);
}

static UIButton *TSStaffButton(NSDictionary *control, UITextField *field,
                               void (^submit)(NSDictionary *, NSString *)) {
  UIButton *b = TSButton(control[@"title"], control[@"icon"], control[@"title"], NO);
  UIButtonConfiguration *c = b.configuration;
  c.imagePadding = 5;
  c.baseForegroundColor =
      [control[@"action"] hasPrefix:@"moderate-ban:"] ? UIColor.systemRedColor : TSText();
  b.configuration = c;
  b.titleLabel.adjustsFontSizeToFitWidth = YES;
  b.titleLabel.minimumScaleFactor = .75;
  TSRound(b, 16);
  b.layer.borderWidth = 1;
  b.layer.borderColor = TSBorder().CGColor;
  b.enabled = ![control[@"disabled"] boolValue];
  b.alpha = b.enabled ? 1 : .45;
  TSRespond(b, ^{
    submit(control, field.text);
  });
  return b;
}

void TSFillStaffRow(UITableViewCell *cell, NSDictionary *r, BOOL last, UIColor *accent,
                    UIImageView *photo, UITextField *username,
                    void (^submit)(NSDictionary *, NSString *)) {
  NSString *kind = r[@"kind"];
  if ([kind isEqual:@"staffUser"]) {
    TSFillStaffUser(cell, r, accent, photo);
    return;
  }
  BOOL first = [kind isEqual:@"staffDetail"];
  // Clip adjoining borders so reusable cells form one continuous card.
  UIView *clip = [UIView new], *card = [UIView new];
  clip.clipsToBounds = YES;
  clip.userInteractionEnabled = NO;
  TSFill(clip, cell.contentView, UIEdgeInsetsZero);
  TSFill(card, clip, UIEdgeInsetsMake(first ? 24 : -2, 20, last ? 8 : -2, 20));
  card.backgroundColor = [UIColor colorWithDynamicProvider:^UIColor *(UITraitCollection *traits) {
    return traits.userInterfaceStyle == UIUserInterfaceStyleLight ? UIColor.whiteColor
                                                                  : TSColor(0x222328);
  }];
  TSRound(card, 18);
  card.layer.maskedCorners = (first ? kCALayerMinXMinYCorner | kCALayerMaxXMinYCorner : 0) |
                             (last ? kCALayerMinXMaxYCorner | kCALayerMaxXMaxYCorner : 0);
  card.layer.borderWidth = 1;
  card.layer.borderColor = TSBorder().CGColor;
  UIStackView *line = TSStack(NO, 8);
  TSFill(line, cell.contentView, UIEdgeInsetsMake(first ? 40 : 4, 37, (last ? 20 : 0) + 4, 37));
  if (first) {
    UIStackView *labels = TSStack(YES, 2);
    labels.distribution = UIStackViewDistributionEqualCentering;
    line.alignment = UIStackViewAlignmentTop;
    UILabel *title = TSLabel(r[@"title"], 18, 650, TSText());
    title.accessibilityTraits = UIAccessibilityTraitHeader;
    [labels addArrangedSubview:title];
    [labels addArrangedSubview:TSLabel(r[@"sub"], 13, 500, TSMuted())];
    [line addArrangedSubview:labels];
  } else if (username) {
    [line addArrangedSubview:username];
    UIButton *rename = TSStaffButton([r[@"controls"] firstObject], username, submit);
    [rename setContentHuggingPriority:UILayoutPriorityRequired
                              forAxis:UILayoutConstraintAxisHorizontal];
    TSWidth(rename, MAX(90, ceil([rename sizeThatFits:CGSizeMake(CGFLOAT_MAX, 44)].width) + 12));
    [line addArrangedSubview:rename];
  } else if ([kind isEqual:@"staffButtons"]) {
    line.distribution = UIStackViewDistributionFillEqually;
    for (NSDictionary *control in r[@"controls"])
      [line addArrangedSubview:TSStaffButton(control, nil, submit)];
    if (line.arrangedSubviews.count == 1) [line addArrangedSubview:[UIView new]];
  } else if ([kind isEqual:@"staffSong"]) {
    line.alignment = UIStackViewAlignmentCenter;
    line.layoutMarginsRelativeArrangement = YES;
    line.directionalLayoutMargins = NSDirectionalEdgeInsetsMake(0, 8, 0, 8);
    UIImageView *play = [[UIImageView alloc] initWithImage:TSIcon(@"play-outline", 16)];
    play.tintColor = TSMuted();
    TSWidth(play, 16);
    [line addArrangedSubview:play];
    UIStackView *labels = TSStack(YES, 1);
    [labels addArrangedSubview:TSLabel(r[@"title"], 15, 650, TSText())];
    [labels addArrangedSubview:TSLabel(r[@"sub"], 13, 500, TSMuted())];
    [line addArrangedSubview:labels];
    cell.isAccessibilityElement = YES;
    cell.accessibilityLabel = [NSString stringWithFormat:@"Preview %@, %@", r[@"title"], r[@"sub"]];
    cell.accessibilityTraits = UIAccessibilityTraitButton;
  } else {
    BOOL songs = [kind isEqual:@"staffSongs"];
    line.alignment = songs ? UIStackViewAlignmentBottom : UIStackViewAlignmentCenter;
    UILabel *text = TSLabel(songs ? [r[@"title"] uppercaseString] : r[@"title"], songs ? 11 : 13,
                            songs ? 650 : 500, TSMuted());
    text.numberOfLines = 2;
    if (songs) text.accessibilityTraits = UIAccessibilityTraitHeader;
    [line addArrangedSubview:text];
  }
}
