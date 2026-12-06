#import <UIKit/UIKit.h>
#import "ShareInbox.h"

@interface ShareViewController : UIViewController
@property(nonatomic, strong) UILabel *titleLabel;
@property(nonatomic, strong) UILabel *detail;
@property(nonatomic, strong) UIButton *done;
@end

@implementation ShareViewController
- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = UIColor.systemBackgroundColor;
    self.preferredContentSize = CGSizeMake(400, 245);
    self.titleLabel = [UILabel new];
    self.titleLabel.font = [UIFont preferredFontForTextStyle:UIFontTextStyleTitle2];
    self.titleLabel.text = @"Reading shared link…";
    self.detail = [UILabel new];
    self.detail.font = [UIFont preferredFontForTextStyle:UIFontTextStyleBody];
    self.detail.textColor = UIColor.secondaryLabelColor;
    for (UILabel *label in @[self.titleLabel, self.detail]) {
        label.numberOfLines = 0;
        label.adjustsFontForContentSizeCategory = YES;
    }
    self.done = [UIButton buttonWithType:UIButtonTypeSystem];
    self.done.configuration = UIButtonConfiguration.filledButtonConfiguration;
    [self.done setTitle:@"Done" forState:UIControlStateNormal];
    [self.done addTarget:self action:@selector(close:) forControlEvents:UIControlEventTouchUpInside];
    self.done.hidden = YES;
    UIStackView *stack = [[UIStackView alloc] initWithArrangedSubviews:@[self.titleLabel,self.detail,self.done]];
    stack.axis = UILayoutConstraintAxisVertical;
    stack.spacing = 12;
    stack.translatesAutoresizingMaskIntoConstraints = NO;
    [self.view addSubview:stack];
    UILayoutGuide *safe = self.view.safeAreaLayoutGuide;
    [NSLayoutConstraint activateConstraints:@[
        [stack.leadingAnchor constraintEqualToAnchor:safe.leadingAnchor constant:24],
        [stack.trailingAnchor constraintEqualToAnchor:safe.trailingAnchor constant:-24],
        [stack.centerYAnchor constraintEqualToAnchor:safe.centerYAnchor],
        [self.done.heightAnchor constraintGreaterThanOrEqualToConstant:44]
    ]];
    NSMutableArray *offers = [NSMutableArray array];
    NSString *fallback = nil;
    for (NSExtensionItem *item in self.extensionContext.inputItems) {
        if (!fallback) fallback = TikSongSharedLink(item.attributedContentText.string);
        for (NSItemProvider *provider in item.attachments) {
            for (NSString *kind in @[@"public.url", @"public.plain-text", @"public.text"])
                if ([provider hasItemConformingToTypeIdentifier:kind]) [offers addObject:@[provider, kind]];
        }
    }
    if (fallback) [self save:fallback];
    else [self read:offers index:0];
}
- (void)read:(NSArray *)offers index:(NSUInteger)i {
    if (i >= offers.count) { [self finish:@"No TikTok link found" detail:@"Share a video or photo link from TikTok to import its sound."]; return; }
    NSArray *offer = offers[i];
    [offer[0] loadItemForTypeIdentifier:offer[1] options:nil completionHandler:^(id value, NSError *error) {
        NSString *text = nil;
        if ([value isKindOfClass:NSURL.class]) text = [value absoluteString];
        if ([value isKindOfClass:NSString.class]) text = value;
        if ([value isKindOfClass:NSData.class] && [value length] <= 65536) text = [[NSString alloc] initWithData:value encoding:NSUTF8StringEncoding];
        NSString *url = TikSongSharedLink(text);
        dispatch_async(dispatch_get_main_queue(), ^{ if (url) [self save:url]; else [self read:offers index:i + 1]; });
    }];
}
- (void)save:(NSString *)url {
    NSURL *directory = TikSongShareDirectory();
    NSString *filename = [NSString stringWithFormat:@"%013lld-%@.link", (long long)(NSDate.date.timeIntervalSince1970 * 1000), NSUUID.UUID.UUIDString];
    if (directory && [url writeToURL:[directory URLByAppendingPathComponent:filename] atomically:YES encoding:NSUTF8StringEncoding error:nil])
        [self finish:@"Link ready in TikSong" detail:@"Open TikSong to preview the sound and add it to Saved."];
    else [self finish:@"Couldn’t keep this link" detail:@"Open TikSong and paste the link in Import. Your installation needs the TikSong app group for sharing."];
}
- (void)finish:(NSString *)title detail:(NSString *)message {
    self.titleLabel.text = title;
    self.detail.text = message;
    self.done.hidden = NO;
    UIAccessibilityPostNotification(UIAccessibilityAnnouncementNotification, title);
}
- (void)close:(id)sender { [self.extensionContext completeRequestReturningItems:@[] completionHandler:nil]; }
@end
