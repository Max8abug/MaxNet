/* MaxNet for old Macs: Mac OS X 10.6 Snow Leopard and later, on 64-bit Intel.
   The pages are the site's own, made for old browsers (artifacts/photo-desktop/public/legacy).
   This adds what such a Mac can't do: a modern secure connection (bridge.c) and notifications. */
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#import <IOKit/pwr_mgt/IOPMLib.h>
#include "bridge.h"

#define HOST "moonbat.ddns.net"
#define NOTE_WIDTH 380.0
#define NOTE_HEIGHT 92.0

static NSColor *green(CGFloat bright, CGFloat alpha) {
    return [NSColor colorWithCalibratedRed:0.24 * bright green:bright blue:0.43 * bright alpha:alpha];
}

/* ---- a notification ----------------------------------------------------- */

@interface Note : NSPanel { NSString *link; }
@property (copy) NSString *link;
@end
@implementation Note
@synthesize link;
- (void)dealloc { [link release]; [super dealloc]; }
@end

@interface NoteView : NSView { NSString *title, *body; id target; }
- (id)initWithTitle:(NSString *)aTitle body:(NSString *)aBody target:(id)aTarget;
@end
@implementation NoteView
- (id)initWithTitle:(NSString *)aTitle body:(NSString *)aBody target:(id)aTarget {
    if ((self = [super initWithFrame:NSMakeRect(0, 0, NOTE_WIDTH, NOTE_HEIGHT)])) { title = [aTitle copy]; body = [aBody copy]; target = aTarget; }
    return self;
}
- (void)dealloc { [title release]; [body release]; [super dealloc]; }
- (BOOL)acceptsFirstMouse:(NSEvent *)event { return YES; }
- (NSRect)closeBox { return NSMakeRect(NOTE_WIDTH - 30, NOTE_HEIGHT - 30, 22, 22); }
- (void)drawRect:(NSRect)dirty {
    NSMutableParagraphStyle *oneLine = [[[NSMutableParagraphStyle alloc] init] autorelease];
    [oneLine setLineBreakMode:NSLineBreakByTruncatingTail];
    NSDictionary *big = [NSDictionary dictionaryWithObjectsAndKeys:[NSFont boldSystemFontOfSize:15], NSFontAttributeName,
        green(1, 1), NSForegroundColorAttributeName, oneLine, NSParagraphStyleAttributeName, nil];
    NSDictionary *small = [NSDictionary dictionaryWithObjectsAndKeys:[NSFont systemFontOfSize:13], NSFontAttributeName,
        green(0.8, 1), NSForegroundColorAttributeName, nil];
    CGFloat y;
    [[NSColor colorWithCalibratedRed:0.01 green:0.07 blue:0.03 alpha:0.96] set];
    NSRectFill([self bounds]);
    [green(1, 0.05) set];
    for (y = 0; y < NOTE_HEIGHT; y += 3) NSRectFillUsingOperation(NSMakeRect(0, y, NOTE_WIDTH, 1), NSCompositeSourceOver);
    [green(0.75, 1) set];
    NSFrameRectWithWidth([self bounds], 2);
    [title drawInRect:NSMakeRect(16, NOTE_HEIGHT - 34, NOTE_WIDTH - 54, 22) withAttributes:big];
    [body drawWithRect:NSMakeRect(16, 12, NOTE_WIDTH - 32, NOTE_HEIGHT - 50)
        options:NSStringDrawingUsesLineFragmentOrigin | NSStringDrawingTruncatesLastVisibleLine attributes:small];
    [@"x" drawInRect:NSOffsetRect([self closeBox], 7, 2) withAttributes:big];
}
- (void)mouseUp:(NSEvent *)event {
    NSPoint at = [self convertPoint:[event locationInWindow] fromView:nil];
    [target performSelector:NSPointInRect(at, [self closeBox]) ? @selector(closeNote:) : @selector(openNote:) withObject:[self window]];
}
@end

/* ---- the window --------------------------------------------------------- */

@interface MainWindow : NSWindow
@end
@implementation MainWindow
/* Without a title bar, as in full screen, a window otherwise can't be typed in. */
- (BOOL)canBecomeKeyWindow { return YES; }
- (BOOL)canBecomeMainWindow { return YES; }
@end

@interface App : NSObject <NSApplicationDelegate, NSWindowDelegate> {
    MainWindow *window;
    WebView *web;
    NSMutableArray *notes;
    NSRect before;
    IOPMAssertionID awake;
    BOOL full, showingProblem;
    int port;
}
- (void)load;
- (void)notify:(NSString *)title body:(NSString *)body link:(NSString *)link;
@end

@implementation App

- (NSString *)address { return [NSString stringWithFormat:@"http://127.0.0.1:%d", port]; }
- (NSUserDefaults *)saved { return [NSUserDefaults standardUserDefaults]; }

/* ---- menus ---- */

- (NSMenuItem *)add:(NSString *)title to:(NSMenu *)menu action:(SEL)action key:(NSString *)key {
    return [menu addItemWithTitle:title action:action keyEquivalent:key];
}
- (NSMenu *)menu:(NSString *)title in:(NSMenu *)bar {
    NSMenuItem *item = [bar addItemWithTitle:title action:NULL keyEquivalent:@""];
    NSMenu *menu = [[[NSMenu alloc] initWithTitle:title] autorelease];
    [bar setSubmenu:menu forItem:item];
    return menu;
}
- (void)makeMenus {
    NSMenu *bar = [[[NSMenu alloc] initWithTitle:@""] autorelease], *menu;
    menu = [self menu:@"MaxNet" in:bar];
    [self add:@"About MaxNet" to:menu action:@selector(orderFrontStandardAboutPanel:) key:@""];
    [menu addItem:[NSMenuItem separatorItem]];
    [self add:@"Hide MaxNet" to:menu action:@selector(hide:) key:@"h"];
    [[self add:@"Hide Others" to:menu action:@selector(hideOtherApplications:) key:@"h"] setKeyEquivalentModifierMask:NSCommandKeyMask | NSAlternateKeyMask];
    [self add:@"Show All" to:menu action:@selector(unhideAllApplications:) key:@""];
    [menu addItem:[NSMenuItem separatorItem]];
    [self add:@"Quit MaxNet" to:menu action:@selector(terminate:) key:@"q"];
    menu = [self menu:@"Edit" in:bar];
    [self add:@"Undo" to:menu action:@selector(undo:) key:@"z"];
    [self add:@"Redo" to:menu action:@selector(redo:) key:@"Z"];
    [menu addItem:[NSMenuItem separatorItem]];
    [self add:@"Cut" to:menu action:@selector(cut:) key:@"x"];
    [self add:@"Copy" to:menu action:@selector(copy:) key:@"c"];
    [self add:@"Paste" to:menu action:@selector(paste:) key:@"v"];
    [self add:@"Select All" to:menu action:@selector(selectAll:) key:@"a"];
    menu = [self menu:@"View" in:bar];
    [self add:@"Reload" to:menu action:@selector(reload:) key:@"r"];
    [menu addItem:[NSMenuItem separatorItem]];
    [self add:@"Bigger" to:menu action:@selector(bigger:) key:@"+"];
    [self add:@"Smaller" to:menu action:@selector(smaller:) key:@"-"];
    [menu addItem:[NSMenuItem separatorItem]];
    [self add:@"Full Screen" to:menu action:@selector(toggleFull:) key:@"f"];
    [self add:@"Keep the Screen On" to:menu action:@selector(toggleAwake:) key:@""];
    [self add:@"Notification Sound" to:menu action:@selector(toggleSound:) key:@""];
    [self add:@"Try a Notification" to:menu action:@selector(tryNote:) key:@""];
    menu = [self menu:@"Window" in:bar];
    [self add:@"Minimize" to:menu action:@selector(performMiniaturize:) key:@"m"];
    [self add:@"Close" to:menu action:@selector(performClose:) key:@"w"];
    [self add:@"MaxNet" to:menu action:@selector(showWindow:) key:@"0"];
    [NSApp setMainMenu:bar];
}
- (BOOL)validateMenuItem:(NSMenuItem *)item {
    SEL action = [item action];
    if (action == @selector(toggleFull:)) [item setState:full];
    if (action == @selector(toggleAwake:)) [item setState:awake != 0];
    if (action == @selector(toggleSound:)) [item setState:![[self saved] boolForKey:@"quiet"]];
    return YES;
}

/* ---- starting ---- */

- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    char problem[200] = "";
    const char *host = HOST, *site_port = "443", *roots = [[[NSBundle mainBundle] pathForResource:@"roots" ofType:@"pem"] fileSystemRepresentation];
    NSRect screen = [[NSScreen mainScreen] visibleFrame];
#ifdef MAXNET_TEST
    host = "localhost"; site_port = getenv("MAXNET_PORT"); roots = getenv("MAXNET_ROOTS");
#endif
    notes = [[NSMutableArray alloc] init];
    [self makeMenus];
    port = roots ? bridge_start(host, site_port, roots, problem, sizeof problem) : 0;
    if (!port) {
        NSRunAlertPanel(@"MaxNet can't start", @"%@", @"Quit", nil, nil, problem[0] ? [NSString stringWithUTF8String:problem] : @"Part of the app is missing. Copy it to this Mac again.");
        [NSApp terminate:nil];
        return;
    }
    window = [[MainWindow alloc] initWithContentRect:NSInsetRect(screen, screen.size.width * 0.08, screen.size.height * 0.08)
        styleMask:NSTitledWindowMask | NSClosableWindowMask | NSMiniaturizableWindowMask | NSResizableWindowMask backing:NSBackingStoreBuffered defer:NO];
    [window setReleasedWhenClosed:NO];
    [window setTitle:@"MaxNet"];
    [window setMinSize:NSMakeSize(820, 520)];
    [window setDelegate:self];
    [window setFrameAutosaveName:@"main"];
    web = [[WebView alloc] initWithFrame:[[window contentView] bounds] frameName:nil groupName:nil];
    [web setAutoresizingMask:NSViewWidthSizable | NSViewHeightSizable];
    [web setApplicationNameForUserAgent:@"MaxNetMac/" MAXNET_VERSION];
    [web setFrameLoadDelegate:self];
    [web setPolicyDelegate:self];
    [web setUIDelegate:self];
    [[web preferences] setJavaScriptCanOpenWindowsAutomatically:NO];
    [[web preferences] setPlugInsEnabled:NO];
    [[web preferences] setJavaEnabled:NO];
    [[web preferences] setCacheModel:WebCacheModelDocumentBrowser];
    if ([[self saved] floatForKey:@"size"] > 0) [web setTextSizeMultiplier:[[self saved] floatForKey:@"size"]];
    [[window contentView] addSubview:web];
    [window makeKeyAndOrderFront:nil];
    [NSApp activateIgnoringOtherApps:YES];
    if ([[self saved] boolForKey:@"awake"]) [self performSelector:@selector(toggleAwake:) withObject:nil];
    if ([[self saved] boolForKey:@"full"]) [self performSelector:@selector(toggleFull:) withObject:nil];
    [self load];
#ifdef MAXNET_TEST
    [NSTimer scheduledTimerWithTimeInterval:0.3 target:self selector:@selector(testStep) userInfo:nil repeats:YES];
#endif
}
/* Closing the window leaves the app looking for news; its Dock icon brings the window back. */
- (BOOL)windowShouldClose:(id)sender { if (full) [self performSelector:@selector(toggleFull:) withObject:nil]; [window orderOut:nil]; return NO; }
- (void)showWindow:(id)sender { [NSApp activateIgnoringOtherApps:YES]; [window makeKeyAndOrderFront:nil]; }
- (BOOL)applicationShouldHandleReopen:(NSApplication *)app hasVisibleWindows:(BOOL)visible { [self showWindow:nil]; return NO; }

/* ---- the page ---- */

- (void)load {
    [NSObject cancelPreviousPerformRequestsWithTarget:self selector:@selector(load) object:nil];
    [web setMainFrameURL:[[self address] stringByAppendingString:@"/legacy/index.html"]];
}
- (void)reload:(id)sender { [self load]; }

- (void)problem:(NSString *)text {
    NSString *page = [NSString stringWithFormat:@"<html><body style='background:#020a04;color:#5cf287;font:bold 18px Monaco,monospace;text-align:center;padding-top:20%%'>"
        "<p style='font-size:34px'>NO SIGNAL</p><p style='width:620px;margin:20px auto;line-height:1.5'>%@</p><p style='color:#3a9c57'>Trying again by itself. Command-R tries now.</p></body></html>",
        [[[text stringByReplacingOccurrencesOfString:@"&" withString:@"&amp;"] stringByReplacingOccurrencesOfString:@"<" withString:@"&lt;"] description]];
    showingProblem = YES;
    [[web mainFrame] loadHTMLString:page baseURL:nil];
    [NSObject cancelPreviousPerformRequestsWithTarget:self selector:@selector(load) object:nil];
    [self performSelector:@selector(load) withObject:nil afterDelay:20];
}
- (void)webView:(WebView *)view didFinishLoadForFrame:(WebFrame *)frame {
    NSURLResponse *response = [[frame dataSource] response];
    if (frame != [web mainFrame]) return;
    if (showingProblem) { showingProblem = NO; return; }
    if ([response isKindOfClass:[NSHTTPURLResponse class]] && [(NSHTTPURLResponse *) response statusCode] >= 400) {
        NSString *text = [[[NSString alloc] initWithData:[[frame dataSource] data] encoding:NSUTF8StringEncoding] autorelease];
        BOOL ours = [[response MIMEType] isEqualToString:@"text/plain"] && [text length] < 400;
        [self problem:ours ? text : @"MaxNet is having trouble right now."];
    }
}
- (void)webView:(WebView *)view didFailProvisionalLoadWithError:(NSError *)error forFrame:(WebFrame *)frame {
    if (frame == [web mainFrame] && [error code] != NSURLErrorCancelled && [error code] != 102) [self problem:[error localizedDescription]];
}
- (void)webView:(WebView *)view didFailLoadWithError:(NSError *)error forFrame:(WebFrame *)frame {
    [self webView:view didFailProvisionalLoadWithError:error forFrame:frame];
}

- (void)openOutside:(NSURL *)url {
    NSString *kind = [[url scheme] lowercaseString];
    if ([kind isEqualToString:@"http"] || [kind isEqualToString:@"https"] || [kind isEqualToString:@"mailto"]) [[NSWorkspace sharedWorkspace] openURL:url];
}
- (void)webView:(WebView *)view decidePolicyForNavigationAction:(NSDictionary *)action request:(NSURLRequest *)request frame:(WebFrame *)frame
        decisionListener:(id <WebPolicyDecisionListener>)listener {
    NSString *to = [[request URL] absoluteString];
    if ([to hasPrefix:[[self address] stringByAppendingString:@"/"]] || [to hasPrefix:@"about:"] || [to hasPrefix:@"applewebdata:"]) { [listener use]; return; }
    [listener ignore];
    [self openOutside:[request URL]];
}
- (void)webView:(WebView *)view decidePolicyForNewWindowAction:(NSDictionary *)action request:(NSURLRequest *)request newFrameName:(NSString *)name
        decisionListener:(id <WebPolicyDecisionListener>)listener {
    [listener ignore];
    [self openOutside:[request URL]];
}
- (void)webView:(WebView *)view runJavaScriptAlertPanelWithMessage:(NSString *)message initiatedByFrame:(WebFrame *)frame {
    NSRunAlertPanel(@"MaxNet", @"%@", @"OK", nil, nil, message);
}
- (BOOL)webView:(WebView *)view runJavaScriptConfirmPanelWithMessage:(NSString *)message initiatedByFrame:(WebFrame *)frame {
    return NSRunAlertPanel(@"MaxNet", @"%@", @"OK", @"Cancel", nil, message) == NSAlertDefaultReturn;
}

/* ---- what the page can ask for: window.MaxNetApp ---- */

- (void)webView:(WebView *)view didClearWindowObject:(WebScriptObject *)page forFrame:(WebFrame *)frame {
    if (frame == [web mainFrame]) [page setValue:self forKey:@"MaxNetApp"];
}
+ (NSString *)webScriptNameForSelector:(SEL)action {
    if (action == @selector(notify:body:link:)) return @"notify";
    if (action == @selector(badge:)) return @"badge";
    return nil;
}
+ (BOOL)isSelectorExcludedFromWebScript:(SEL)action { return [self webScriptNameForSelector:action] == nil; }
+ (BOOL)isKeyExcludedFromWebScript:(const char *)name { return YES; }

static NSString *words(id given, NSUInteger most) {
    NSString *text = [given isKindOfClass:[NSString class]] ? given : @"";
    if ([text length] <= most) return text;
    return [text substringWithRange:[text rangeOfComposedCharacterSequencesForRange:NSMakeRange(0, most)]];
}
- (void)badge:(id)count {
    int many = [count respondsToSelector:@selector(intValue)] ? [count intValue] : 0;
    [[NSApp dockTile] setBadgeLabel:many > 0 ? [NSString stringWithFormat:@"%d", many] : nil];
}

/* ---- notifications ---- */

- (void)place {
    NSRect screen = full ? [[window screen] frame] : [[[NSScreen screens] objectAtIndex:0] visibleFrame];
    NSUInteger i;
    for (i = 0; i < [notes count]; i++)
        [[notes objectAtIndex:i] setFrameOrigin:NSMakePoint(NSMaxX(screen) - NOTE_WIDTH - 16, NSMaxY(screen) - (i + 1) * (NOTE_HEIGHT + 12))];
}
- (void)notify:(id)title body:(id)body link:(id)link {
    Note *note = [[[Note alloc] initWithContentRect:NSMakeRect(0, 0, NOTE_WIDTH, NOTE_HEIGHT)
        styleMask:NSBorderlessWindowMask | NSNonactivatingPanelMask backing:NSBackingStoreBuffered defer:NO] autorelease];
    [note setReleasedWhenClosed:NO];
    [note setLink:words(link, 400)];
    [note setLevel:NSStatusWindowLevel];
    [note setHidesOnDeactivate:NO];
    [note setCollectionBehavior:NSWindowCollectionBehaviorCanJoinAllSpaces];
    [note setOpaque:NO];
    [note setBackgroundColor:[NSColor clearColor]];
    [note setHasShadow:YES];
    [note setContentView:[[[NoteView alloc] initWithTitle:words(title, 120) body:words(body, 300) target:self] autorelease]];
    while ([notes count] >= 5) [self performSelector:@selector(closeNote:) withObject:[notes objectAtIndex:0]];
    [notes addObject:note];
    [self place];
    [note orderFrontRegardless];
    if (![[self saved] boolForKey:@"quiet"]) [[NSSound soundNamed:@"Glass"] play];
    if (![NSApp isActive]) [NSApp requestUserAttention:NSInformationalRequest];
    [self performSelector:@selector(closeNote:) withObject:note afterDelay:12];
#ifdef MAXNET_TEST
    NSLog(@"NOTE %@ | %@ | %@", title, body, link);
#endif
}
- (void)closeNote:(Note *)note {
    [[note retain] autorelease];
    [NSObject cancelPreviousPerformRequestsWithTarget:self selector:@selector(closeNote:) object:note];
    if ([notes indexOfObjectIdenticalTo:note] == NSNotFound) return;
    [note orderOut:nil];
    [notes removeObjectIdenticalTo:note];
    [self place];
}
- (void)openNote:(Note *)note {
    NSString *link = [[[note link] copy] autorelease];
    [self closeNote:note];
    [self showWindow:nil];
    if ([link length]) [[web windowScriptObject] callWebScriptMethod:@"openLink" withArguments:[NSArray arrayWithObject:link]];
}

/* ---- View menu ---- */

- (void)tryNote:(id)sender { [self notify:@"Notifications work" body:@"New messages, mentions, invitations and news from MaxNet show up here." link:@""]; }
- (void)toggleSound:(id)sender { [[self saved] setBool:![[self saved] boolForKey:@"quiet"] forKey:@"quiet"]; }
- (void)resize:(float)by {
    float size = [web textSizeMultiplier] * by;
    if (size < 0.6 || size > 3) return;
    [web setTextSizeMultiplier:size];
    [[self saved] setFloat:size forKey:@"size"];
}
- (void)bigger:(id)sender { [self resize:1.15]; }
- (void)smaller:(id)sender { [self resize:1 / 1.15]; }
- (void)toggleAwake:(id)sender {
    if (awake) { IOPMAssertionRelease(awake); awake = 0; }
    else if (IOPMAssertionCreateWithName(kIOPMAssertionTypeNoDisplaySleep, kIOPMAssertionLevelOn, CFSTR("MaxNet keeps the screen on"), &awake) != kIOReturnSuccess) awake = 0;
    [[self saved] setBool:awake != 0 forKey:@"awake"];
}
- (void)toggleFull:(id)sender {
    full = !full;
    if (full) {
        before = [window frame];
        [window setFrameAutosaveName:@""];
        [NSApp setPresentationOptions:NSApplicationPresentationAutoHideDock | NSApplicationPresentationAutoHideMenuBar];
        [window setStyleMask:NSBorderlessWindowMask];
        [window setFrame:[[window screen] ? [window screen] : [NSScreen mainScreen] frame] display:YES];
    } else {
        [NSApp setPresentationOptions:NSApplicationPresentationDefault];
        [window setStyleMask:NSTitledWindowMask | NSClosableWindowMask | NSMiniaturizableWindowMask | NSResizableWindowMask];
        [window setTitle:@"MaxNet"];
        [window setFrame:before display:YES];
        [window setFrameAutosaveName:@"main"];
    }
    [web setFrame:[[window contentView] bounds]];
    [window makeKeyAndOrderFront:nil];
    [window makeFirstResponder:web];
    [[self saved] setBool:full forKey:@"full"];
    [self place];
}

#ifdef MAXNET_TEST
/* Runs what the test leaves in a folder, and leaves the outcome there (test/app.mjs). */
- (void)picture:(NSView *)view name:(NSString *)name {
    NSBitmapImageRep *image = [view bitmapImageRepForCachingDisplayInRect:[view bounds]];
    [view cacheDisplayInRect:[view bounds] toBitmapImageRep:image];
    [[image representationUsingType:NSPNGFileType properties:[NSDictionary dictionary]] writeToFile:name atomically:YES];
}
- (void)testStep {
    NSString *folder = [NSString stringWithUTF8String:getenv("MAXNET_TEST_DIR")], *file = [folder stringByAppendingPathComponent:@"step"];
    NSString *step = [NSString stringWithContentsOfFile:file encoding:NSUTF8StringEncoding error:NULL], *said = @"";
    if (!step) return;
    [[NSFileManager defaultManager] removeItemAtPath:file error:NULL];
    if ([step hasPrefix:@"js:"]) said = [web stringByEvaluatingJavaScriptFromString:[step substringFromIndex:3]];
    if ([step hasPrefix:@"picture:"]) [self picture:web name:[step substringFromIndex:8]];
    if ([step hasPrefix:@"note:"] && [notes count]) [self picture:[[notes lastObject] contentView] name:[step substringFromIndex:5]];
    if ([step isEqualToString:@"open"] && [notes count]) [self openNote:[notes lastObject]];
    if ([step isEqualToString:@"full"]) { [self toggleFull:nil]; said = NSStringFromSize([web frame].size); }
    if ([step isEqualToString:@"awake"]) { [self toggleAwake:nil]; said = awake ? @"on" : @"off"; }
    if ([step isEqualToString:@"close"]) { [window performClose:nil]; said = [window isVisible] ? @"open" : @"closed"; }
    if ([step isEqualToString:@"badge"]) said = [[NSApp dockTile] badgeLabel];
    if ([step isEqualToString:@"count"]) said = [NSString stringWithFormat:@"%lu", (unsigned long) [notes count]];
    [(said ? said : @"") writeToFile:[folder stringByAppendingPathComponent:@"said"] atomically:YES encoding:NSUTF8StringEncoding error:NULL];
}
#endif
@end

int main(int count, const char **given) {
    NSAutoreleasePool *pool = [[NSAutoreleasePool alloc] init];
    [NSApplication sharedApplication];
#ifdef MAXNET_TEST
    [NSApp setActivationPolicy:NSApplicationActivationPolicyRegular];
#endif
    [NSApp setDelegate:[[App alloc] init]];
    [NSApp run];
    [pool drain];
    return 0;
}
