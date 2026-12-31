# Leading mobile app library / collection screen patterns (phone, 2025–2026)

Research date: 2026-11-13. Evidence labels used on every finding:

- **[Official]** = vendor help page, release notes or blog. **[Press]** = tech press. **[Third-party]** = guide/blog/wiki. **[Anecdotal]** = forum/community posts.
- **(fetched)** = I read the page itself. **(snippet)** = I only saw the search-result extract; wording and date are less certain and should be re-checked before being quoted in a final report.
- Each finding carries the source's publication/update date where one was visible. "n.d." = no date visible.

Important overall caveat: official help pages document *how to create/sort collections* well, but almost never document *what a single tap on an item does* or *how popups are dismissed*. Those behaviours are mostly unsourced here and are listed under Gaps rather than asserted from memory.

## 1. How are collections/shelves presented, and how does each app cope with dozens of them (search, sort, filter, pin, recents)?

### Takeaway
No sourced app relies on one long horizontal row as the only way to reach a collection. The recurring pattern is a short row of *type* filter chips (Spotify, YouTube Music) or a dedicated Collections/Shelves/Tags list screen (Apple Books, Kobo, Play Books, Libby, Audible, Pinterest, Google Photos), backed by sort options and a small capped "pinned" area (Spotify 4 pins, Apple Music 6 pins, Google Photos Pinned carousel) for the few collections people actually use.

### Cited Findings

**Spotify — Your Library**
- 2021 redesign introduced "Dynamic Filters" to narrow Your Library to album, artist, playlist or podcast, plus grid view and improved search. [Press, 2021-04-29, snippet] — [MacRumors](https://www.macrumors.com/2021/04/29/spotify-updated-your-library-filters-grid-view/)
- Filters sit at the top of the list; sort options change list order; the Playlists filter has a "Custom order" option matching desktop/web order. [Anecdotal/community summary of the feature, 2021, snippet] — [Spotify Community: New Your Library view](https://community.spotify.com/t5/Your-Library/New-Your-Library-view-iOS-amp-Android/td-p/5196161)
- Pinning: tap-and-hold (or swipe right) on any Library item offers "pin"; playlists, folders, artists, albums and podcasts can be pinned; limit is 4 pinned items; a playlist inside a folder cannot be pinned (pin the folder instead). [Anecdotal/community, 2021, snippet — may be outdated] — [Spotify Community](https://community.spotify.com/t5/Your-Library/New-Your-Library-view-iOS-amp-Android/td-p/5196161)
- Sort order is remembered per filter since app version 8.6.64 (Oct 2021). [Anecdotal/community, 2021, snippet] — [Spotify Community](https://community.spotify.com/t5/Your-Library/New-Your-Library-view-iOS-amp-Android/td-p/5196161)
- Users have repeatedly asked to pin a default filter (e.g. always open on Playlists); no evidence found that Spotify shipped it. [Anecdotal, n.d., snippet] — [Spotify Community Live Idea](https://community.spotify.com:443/t5/Live-Ideas/Mobile-Your-Library-Pin-a-filter-type-to-make-it-the-default/idc-p/5426516)
- Spotify's current support article on Your Library says you can "search in your collection" and "choose a filter at the top" but gives no mobile detail on sort, grid/list, pinning or long-press. [Official, n.d., fetched] — [Spotify Support](https://support.spotify.com/us/article/your-library/)

**YouTube Music — Library tab**
- Library redesign (wide rollout Jan 2023, Android phones and iOS): first element is a "View my" switcher (Library / Downloads / Uploads / Device files) opened as a sheet, also reachable by double-tapping the Library tab in the bottom bar; below it a row of filter chips (Playlists, Songs, Albums, Artists); selecting a chip adds a secondary "Downloaded" chip (Artists gets "Subscriptions"); a sort dropdown offers Recent activity / Recently added / Recently played, plus A–Z / Z–A once filtered. [Press, 2023-01-10, fetched — older version; no 2025–26 coverage found] — [9to5Google](https://9to5google.com/2023/01/10/youtube-music-library-redesign-final/)

**Apple Music (iOS 26)**
- iOS 26 added pins at the top of the Library tab: long-press a song/album/artist/playlist and choose Pin; up to six pins; long-pressing a pin lets you set its tap action (Go to Album / Play / Shuffle) or Unpin. [Press, 2025, snippet] — [MacRumors how-to](https://www.macrumors.com/how-to/use-ios-new-music-pins-feature/); [RouteNote](https://routenote.com/blog/apple-music-guide-how-to-pin-your-favourite-music-to-your-library-in-ios-26/)
- iOS 26 added playlist folders on iPhone: long-press a playlist → "Move to…" → pick folder from "All Playlists" → red "Move" button. Folders previously existed on Mac/iTunes. [Press, 2025-08-08, fetched] — [MacRumors](https://www.macrumors.com/how-to/ios-use-folders-manage-apple-music-playlists/)

**Netflix**
- Netflix is not a user-collection UI; "My List" was folded into a "My Netflix" hub with Continue Watching, My List and Remind Me. [Press, c. 2025, snippet — the exact article behind this extract was not individually verified] — [Tom's Guide](https://tomsguide.com/entertainment/netflix/netflix-is-making-a-massive-design-change-for-the-first-time-in-years)
- 2025–26 mobile changes centre on a vertical swipeable "Clips" feed (tested from May 2025); a further mobile redesign was announced on the Q4 earnings call on 2026-01-20 for launch later in 2026. [Press, 2026-01-20, fetched] — [TechCrunch](https://techcrunch.com/2026/01/20/netflix-to-redesign-its-app-as-it-competes-with-social-platforms-for-daily-engagement)

**Amazon Kindle app**
- Collections are a filter/view of the Library rather than a tab row: "tap All Items or the currently selected filter, then Collections". [Official site but a customer Q&A answer, device-focused, n.d., snippet — may not match the current phone app] — [Amazon Q&A](https://us.amazon.com/ask/questions/Tx1QSWUND6W1PR0/)
- Third-party guides give conflicting menu paths for the phone app (hamburger menu → Collections; or Library → View → Collections; or Sort → Collections). [Third-party, various dates incl. ~2013–2023, snippet] — [Nerdschalk](https://nerdschalk.com/4-ways-to-create-a-collection-on-kindle/); [PCWorld](https://www.pcworld.com/article/3538389/how-to-organize-your-kindle-library.html)
- Collections sync across Kindle apps and devices. [Press, 2020-04-20, fetched] — [PCWorld](https://www.pcworld.com/article/3538389/how-to-organize-your-kindle-library.html)

**Apple Books**
- Collections are a separate list reached from the Library tab: "tap Library, tap Collections, then tap New Collection". [Official, n.d., snippet; the page body would not load on fetch] — [Apple Support HT201478](https://support.apple.com/kb/HT201478)
- Library sort lives under a More button: choose sort order, and grid or list view; older guides list Recent / Title / Author / Manually (manual uses drag and drop). [Official, snippet; iOS 12–16 era guides] — [Apple Support HT201478](https://support.apple.com/kb/HT201478); [iPhone User Guide iOS 16](https://support.apple.com/bn-in/guide/iphone/organize-books-iphab219b91/16.0/ios/16.0)
- The app auto-generates special collections (Want to Read, Finished) on top of user collections; this structure dates from the iOS 12 redesign (2018). [Press, 2018, snippet] — [MacStories](https://www.macstories.net/?p=55420)

**Libby**
- Five-button footer navigation: Search, Library, Menu, Shelf, Tags. Shelf holds loans, holds and magazines across all libraries plus a borrowing timeline and notices; Tags is its own top-level destination listing every tag and its titles. [Official, last updated 2026-08-21, fetched] — [Libby Help: Navigating the app](https://help.libbyapp.com/6011.htm)
- Loans, Holds, Tags and Timeline each have their own sort and filter (e.g. Loans by "due next", Holds by "expected next", filter by library card); a filter can be *pinned* so Libby remembers it on the next visit, and a pinned tag filter (e.g. "available now") applies to all tags until removed. [Third-party library blog reporting the 2022 update, 2022-09-30, snippet] — [eiNetwork](https://backstage.einetwork.net/2022/09/30/libby-updates-sort-and-filter-loans-holds-tags-and-timeline-activities/); [Official, snippet] — [Libby Help 6154](https://help.libbyapp.com/6154.htm)
- A title can be in many tags at once; Libby keeps an automatic "smart tag" of everything ever borrowed; tags can be exported (table / CSV / JSON) from the tag's Actions menu. [Official blog, 2025-04-29, fetched] — [Libby Life](https://www.libbylife.com/2025-04-29-tidy-your-tech-6-pro-tips-to-organize-your-reading-list-in-the-libby-app)

**Kobo Books app (iOS)**
- Collections live under the **More** tab at the bottom → Collections; they also appear in the Library and sync to Kobo devices. [Official, page footer © 2025, fetched] — [Kobo Help iOS](https://help.kobo.com/hc/en-us/articles/360017865173-Organize-your-eBooks-and-audiobooks-on-your-Kobo-Books-app-for-iOS)
- A collection can be added to the Home screen on iOS (separate help article; not read). [Official, n.d., title only] — [Kobo Help](https://help.kobo.com/hc/en-us/articles/360017865193-Add-a-collection-to-your-Home-screen-on-iOS)

**Google Play Books (Android)**
- Shelves are a section inside the Library tab: Library → Shelves. [Official, n.d., fetched] — [Google Play Help](https://support.google.com/googleplay/answer/9402600)

**Goodreads app**
- Shelves are listed by scrolling down the My Books tab; on Android the list is capped and a "See All" link shows the rest. Some users report not all shelves being available in the mobile app. [Third-party/anecdotal, n.d., snippet — low confidence, exact source page not verified] — [Everyday Reading](https://everyday-reading.com/how-to-delete-a-shelf-on-goodreads/); [Goodreads blog (Android app relaunch)](https://www.goodreads.com/blog/show/1307-introducing-the-all-new-faster-goodreads-android-app-includes-rereads)

**StoryGraph**
- Uses custom *tags* rather than shelves; you can search and filter by tag; Goodreads custom shelves import as tags. [Official App Store listing, n.d., snippet] — [App Store](https://apps.apple.com/us/app/-/id1570489264)

**Audible**
- Collections are now called "Lists", reached via Library → Lists; on Android each list has a 3-dot menu. [Official, n.d., snippet; page redirected and was not re-fetched] — [Audible Help](https://www.audible.com/help/article/manage-collections)
- Audible published a newsroom piece titled "Audible's New App Library Makes Organizing Collections Easy" (not read; date unknown). [Official, title only] — [Audible Newsroom](https://audible.com/about/newsroom/audibles-new-app-library-makes-organizing-collections-easy)

**Clash Royale** — see section 4.

**Marvel Snap**
- Decks are picked from a "Deck Selection Carousel" on the Main screen; since the 2026-01-06 patch the carousel previews each deck's contents, where previously "players had to enter Deck Editing via Collection to get a reminder of the contents of their decks". [Official, 2026-01-06, fetched] — [Marvel Snap patch notes](https://marvelsnap.com/?p=91750)
- A Nov 2022 patch note says decks scroll properly in full screen "if you have more than 5 decks" (PC-specific). [Official, 2022-11, snippet] — [Marvel Snap patch notes archive](https://marvelsnap.com/author/seconddinnermolly/page/28)

**Hearthstone**
- Deck slot cap history: 9 → 18 (unlock all classes) → reported 27. Current mobile UI not sourced. [Press/anecdotal, old, snippet] — [Escapist](https://www.escapistmagazine.com/hearthstones-latest-patch-finally-adds-more-deckslots/); [Blizzard forum](https://eu.forums.blizzard.com/en/hearthstone/t/more-deck-slots-finally-deck-size-limit/5013)

**Pokémon TCG Pocket**
- Deck count was capped at 15, forcing players to delete a deck to try a new one; players asked for more. An anniversary update reportedly raised the cap (20 per low-quality sites; Beebom headline confirms an increase but the number was not visible). [Press, 2025, snippet] — [OpenCritic](https://opencritic.com/news/13275/pokemon-tcg-pocket-players-want-more-deck-slots); [Beebom](https://beebom.com/pokemon-tcg-pocket-increases-deck-limit-and-level-cap-changes-in-latest-update)

**Pinterest**
- Boards are a grid on the profile (Boards / Saved tab). An arrows icon above the boards opens sort: "Oldest saved", "Custom", "Recently saved"; custom order is set by tap-and-hold on a board → reorder icon → drag and drop → Done. [Official, n.d., fetched] — [Pinterest Help](https://help.pinterest.com/article/organize-your-boards)

**Google Photos**
- Aug 2024: the Library tab was replaced by "Collections"; Albums became a folder you open first, with "All / Shared with me / My albums" options inside. [Press, 2024-08-08, snippet] — [9to5Google](https://9to5google.com/2024/08/08/google-photos-library-collections-redesign/)
- Oct 2026 (Photos 7.97 Android / 7.98 iOS, "now widely rolling out"): Collections opens with a user-editable **Pinned** section (default Favorites, Screenshots, Trash; removable), followed by horizontal carousels (On this device, Albums, People & pets, Wardrobe, Places, Documents) each with a top-right "View all" that opens the full grid/list; sections can be hidden and reordered via a "Reorder" button at the bottom. Stated focus: customization. [Press, 2026-10-26, fetched] — [9to5Google](https://9to5google.com/2026/10/26/google-photos-collections-redesign/)

**Instagram Saved**
- Saved is reached via profile → menu → Saved and shows collections; every saved post is also always in "All posts". [Third-party, c. 2025, snippet] — [ContextBolt guide](https://contextbolt.com/blog/instagram-saved-posts/)

### Inferences
- The horizontal row in the reference apps is used for a *small fixed set of types or pinned items*, while the unbounded set of user collections goes into a vertical list/grid with sort. A horizontally scrolling row of every shelf (the web app's current design) has no sourced equivalent among the reading/media apps reviewed.
- "Pin a few, list the rest" appears three times independently with a hard cap (Spotify 4, Apple Music 6, Google Photos Pinned), suggesting a capped pinned strip plus a "View all" list is the mainstream answer to "many collections".
- Remembered state reduces the need to hunt: Libby pinned filters, Spotify per-filter sort memory.
- Deck games cope by *capping* the number of decks (Clash Royale 10 as of 2021, Pokémon Pocket 15, Hearthstone 9/18/27) rather than by offering search; a book library with unlimited shelves cannot borrow that solution.

### Gaps
- Notion and Apple Notes folders: not researched (ran out of search budget); no findings.
- Apple Books on iOS 26: no source found describing any library/collections redesign; could not confirm whether one exists. Apple's user-guide pages would not render their body text.
- Kindle phone app: no current (2025–26) official page found for the mobile Library filter/sort/collections layout; third-party guides conflict.
- Search-within-collections: only Spotify (search in library) and StoryGraph (search by tag) were sourced; unknown for the others.
- Marvel Snap, Hearthstone, Pokémon TCG Pocket: the actual layout of the deck list on phones (grid vs list, scrolling direction) could not be sourced.
- Goodreads and Audible findings are snippet-level only.

## 2. Where is the "create new collection/shelf/playlist/deck" control?

### Takeaway
In every sourced app the create control is at a fixed, always-visible position — a "+" in the top bar (Apple Music, Instagram, Google Photos), a "New/Create/Add" entry at the head of the collections screen or in its actions menu (Apple Books, Play Books, Kobo, Audible, Libby), or a FAB (YouTube Music) — never at the far end of a scrolling row. Spotify's attempt to promote Create to a bottom-bar tab is the cautionary case: it drew sustained complaints about accidental taps.

### Cited Findings
- **Spotify**: c. May 2025 Spotify added a Create button in the bottom-right of the mobile nav bar (the slot Your Library used to occupy), offering playlist, Blend and AI playlist creation. [Press, 2025, snippet; article returned 403 on fetch] — [Android Authority](https://www.androidauthority.com/spotify-new-features-free-premium-3555475); [Gizchina, 2025-05-08](https://www.gizchina.com/2025/05/08/spotifys-rolling-out-a-fresh-batch-of-app-tweaks/amp)
- **Spotify**: the original complaint notes Library *already* had its own create option before the nav-bar button was added. [Anecdotal, n.d., fetched] — [Spotify Community idea](https://community.spotify.com/t5/Implemented-Ideas/Mobile-Get-rid-of-Create-button-on-mobile-navigation-bar/idi-p/6453037)
- **YouTube Music**: a floating action button on the Library tab defaults to "new playlist"; it changes to "Shuffle all" when a filter chip is active. [Press, 2023-01-10, fetched; chip-dependent behaviour from Android Central snippet] — [9to5Google](https://9to5google.com/2023/01/10/youtube-music-library-redesign-final/); [Android Central](https://androidcentral.com/apps-software/youtube-music-library-tab-redesign)
- **Apple Music (iOS 26)**: "+" icon at the top of Library → Playlists; it now opens a popup menu that includes "New Folder…". One guide notes that before iOS 26 tapping "+" immediately created a new playlist. [Press, 2025-08-08, fetched; the "previously" remark is snippet-level from another guide] — [MacRumors](https://www.macrumors.com/how-to/ios-use-folders-manage-apple-music-playlists/); [RouteNote](https://routenote.com/blog/apple-music-create-playlist-folders/)
- **Apple Books**: "New Collection" inside the Collections list (Library → Collections → New Collection → name → Done). [Official, snippet] — [Apple Support HT201478](https://support.apple.com/kb/HT201478)
- **Google Play Books (Android)**: Library → Shelves → "Create New"; tap the title to name it; Done. [Official, n.d., fetched] — [Google Play Help](https://support.google.com/googleplay/answer/9402600). In 2021 this was described as a centred "Create new" FAB at the bottom of the screen. [Press, 2021-07-14, snippet — may have changed] — [9to5Google](https://9to5google.com/2021/07/14/google-play-books-shelves/)
- **Kobo (iOS)**: More tab → Collections → "Add Collection" → name → tap "+" beside each cover (a checkmark replaces it) → Done. [Official, © 2025, fetched] — [Kobo Help](https://help.kobo.com/hc/en-us/articles/360017865173-Organize-your-eBooks-and-audiobooks-on-your-Kobo-Books-app-for-iOS)
- **Libby**: Tags → Actions → New Tag; or implicitly, by tapping the tag icon on any title. [Official blog, 2025-04-29, fetched] — [Libby Life](https://www.libbylife.com/2025-04-29-tidy-your-tech-6-pro-tips-to-organize-your-reading-list-in-the-libby-app)
- **Audible**: Library → Lists → "New List" → name + optional description → Create. [Official, n.d., snippet] — [Audible Help](https://www.audible.com/help/article/manage-collections)
- **Kindle**: guides variously describe a "+" in the top-right of the Collections view, "Create a new collection" in the View menu, or a three-dot menu → "Create a Collection". On Windows the official wording is "+ New Collection" under Collections. [Third-party, mixed dates, snippet; Official for Windows only] — [Nerdschalk](https://nerdschalk.com/4-ways-to-create-a-collection-on-kindle/); [Amazon Help (Windows)](https://www.amazon.com/gp/help/customer/display.html?nodeId=TXpfiRPZetcKUYZPub)
- **Goodreads**: "+ Create a new shelf" at the shelves list within My Books. [Third-party, n.d., snippet — low confidence] — [Everyday Reading](https://everyday-reading.com/how-to-delete-a-shelf-on-goodreads/)
- **Pinterest**: a plus button on the profile → "Board" → name → Create. [Official, n.d., snippet] — [Pinterest Create](https://create.pinterest.com/product-features/how-to-create-boards/)
- **Google Photos**: a "+" / "Create new" control in the top bar holds album creation; it stayed there even after a separate Create tab was added in 2025. [Press, 2024-08-08 and 2025-08-13, snippet; sources differ on the exact label] — [9to5Google 2024](https://9to5google.com/2024/08/08/google-photos-library-collections-redesign/); [9to5Google 2025](https://9to5google.com/2025/08/13/google-photos-create-tab/)
- **Instagram**: "+" in the top-right of the Saved screen → name → pick posts; alternatively create one at the moment of saving ("New collection" from the save control on a post). The top-right plus is consistent from the 2017 launch through 2025-era guides. [Press, 2017, snippet] — [TechCrunch](https://techcrunch.com/?p=1477360); [Official blog](https://about.instagram.com/blog/announcements/introducing-new-ways-to-organize-your-saved-posts); [Official help (collaborative collections)](https://help.instagram.com/iphone-app/3129045784070725)

### Inferences
- Two create entry points recur together: (a) a fixed button on the collections screen and (b) "create new" offered inline at the moment of adding an item (Instagram save sheet, Libby tag icon, Kindle/Play Books "add to" pickers). The web app's end-of-row button provides neither.
- Top-right "+" is the most common single location among the sourced apps (Apple Music, Instagram, Google Photos, some Kindle versions).
- Promoting Create into primary navigation is risky: Spotify's users objected mainly because it displaced a high-frequency target, not because creating was unwanted.

### Gaps
- Clash Royale, Marvel Snap, Hearthstone, Pokémon TCG Pocket: where the "new deck" control sits could not be sourced (Clash Royale has fixed slots, so there may be no "create" control at all — unconfirmed).
- Spotify: whether the Library header "+" still coexists with the nav-bar Create button in late 2026 was not confirmed.
- Notion / Apple Notes: not researched.

## 3. What does a single tap on an item do, and how are secondary actions reached? Is any action UI modal?

### Takeaway
Where it is documented, secondary actions are reached by long-press (Kindle, Play Books, Apple Music, Spotify, Pinterest, Marvel Snap) or a per-item ⋯ / 3-dot button (Kindle, Audible, Apple Books), leaving single tap for the primary action. Clash Royale is the outlier in using tap to raise an action popup. Direct evidence for what single tap does in most apps was not available in official documentation.

### Cited Findings
- **Kindle (Android, 2020)**: long-press a book → a toolbar slides down from the top showing Share, "+" and a three-dot icon (a selection mode rather than a popup over the item); "+" opens a window of collections with checkboxes → Done. [Press, 2020-04-20, fetched — older version] — [PCWorld](https://www.pcworld.com/article/3538389/how-to-organize-your-kindle-library.html)
- **Kindle**: a three-dot menu icon on a book cover in library view also offers "Add to Collection". [Third-party, n.d., snippet] — [Nerdschalk](https://nerdschalk.com/4-ways-to-create-a-collection-on-kindle/)
- **Google Play Books (Android)**: press-and-hold a book enters multi-select (you can then select more books) with "Add to shelf"; inside a shelf, press-and-hold → "Remove from this shelf". [Official, n.d., fetched] — [Google Play Help](https://support.google.com/googleplay/answer/9402600)
- **Apple Books**: reordering uses press-and-hold then drag (Manual sort); collections are deleted by swipe-left → Delete; "Add to Collection" is offered from a book's menu/details. [Official, iOS 16 guide, snippet] — [iPhone User Guide](https://support.apple.com/bn-in/guide/iphone/organize-books-iphab219b91/16.0/ios/16.0); [Apple Support HT201478](https://support.apple.com/kb/HT201478)
- **Libby**: each title carries a visible tag icon for the tagging action; opening a borrowed title leads to a title page with a "reading journey" section above the summary. [Official blog, 2025-04-29, fetched] — [Libby Life](https://www.libbylife.com/2025-04-29-tidy-your-tech-6-pro-tips-to-organize-your-reading-list-in-the-libby-app)
- **Spotify**: tap-and-hold, or swipe right, on a Library row exposes pin. [Anecdotal/community, 2021, snippet] — [Spotify Community](https://community.spotify.com/t5/Your-Library/New-Your-Library-view-iOS-amp-Android/td-p/5196161)
- **Apple Music (iOS 26)**: long-press opens the context menu (Pin, Move to…); uniquely, the *tap action of a pinned item is user-configurable* (Go to Album / Play / Shuffle). [Press, 2025, fetched + snippet] — [MacRumors folders](https://www.macrumors.com/how-to/ios-use-folders-manage-apple-music-playlists/); [MacRumors pins](https://www.macrumors.com/how-to/use-ios-new-music-pins-feature/)
- **Netflix**: in the vertical Clips feed, users "tap to watch the full title, save it to My List or share". [Press, 2025, snippet] — [Seeking Alpha](https://seekingalpha.com/news/4443150-netflix-redesigns-tv-homepage-testing-vertical-feed-on-smartphone)
- **Audible (Android)**: a 3-dot menu per list. [Official, n.d., snippet] — [Audible Help](https://www.audible.com/help/article/manage-collections)
- **Pinterest**: tap-and-hold a board for the reorder action. [Official, n.d., fetched] — [Pinterest Help](https://help.pinterest.com/article/organize-your-boards)
- **Marvel Snap**: long-press (right-click on PC) opens the Deck Management UI; an April 2025 patch note records this being restored after breaking. [Official, 2025-04, snippet; which April patch not verified] — [Marvel Snap patch notes](https://marvelsnap.com/?p=2539)
- **Marvel Snap**: viewing a card in the collection opens a card view with an upgrade button along the right side. [Third-party, c. 2022, snippet] — [Shacknews](https://shacknews.com/article/132794/unlock-new-cards-marvel-snap)
- **Clash Royale**: tapping a collection card raises a "Use" control: "tap the card you want to add to your deck, hit 'Use', and then tap the card you want to remove"; cards can also be dragged and dropped to rearrange. [Third-party, published May 2026, fetched] — [ludo.guide](https://www.ludo.guide/guide/clash-royale/battle-deck)

### Inferences
- The sourced reading and media apps reserve tap for the primary action and place everything else behind long-press or a visible ⋯ button; none is documented as showing a blocking popover on single tap. This supports moving the web app's Info/Read choice off the tap gesture (I could not, however, source the positive statement "tap opens the book directly" for Kindle/Apple Books/Kobo — see Gaps).
- Clash Royale's tap → Use flow exists because tap has no natural primary action in a deck editor (a card cannot be "opened"); a book can be, so the pattern does not transfer cleanly.
- Long-press frequently enters a *multi-select mode* (Kindle, Play Books) instead of a one-item menu, which also solves bulk "add to shelf".

### Gaps
- Single-tap behaviour was not documented in any official source for Kindle, Apple Books, Kobo, Play Books, Goodreads, StoryGraph, Audible, Spotify, YouTube Music, Netflix title cards, Hearthstone or Pokémon TCG Pocket. Not asserted here.
- Whether any of these action UIs are modal, and how each is dismissed (tap-outside, swipe-down, X), could not be sourced.
- Mobbin / PageFlows / Game UI Database were not consulted (screenshots there would settle most of the above; they are largely login-gated and were outside the search budget).

## 4. Clash Royale specifically: deck tabs/slots and the card tap popup (Info / Use)

### Takeaway
Sourced facts are limited: Clash Royale has had 10 deck slots since June 2021, the December 2023 update moved deck slots and the card collection under a main "Decks" tab, and adding a card is tap → "Use" → tap the card to replace. The exact row/paging behaviour of the deck slots, the "Info" button, and how the popup is dismissed could not be confirmed from any source, and no complaints or redesigns specifically about the tap popup were found.

### Cited Findings
- "You now have a total of 10 deck slots available!" (listed as "5 more deck slots" under quality of life, i.e. 5 → 10). [Official, 2021-06-04, fetched] — [Supercell release notes](https://supercell.com/en/games/clashroyale/blog/release-notes/summer-update-is-here-2)
- December 2023 "Tower Troops" update redesigned the Collection UI: deck slots and card collection sit under a main Decks tab where you pick a deck slot; Tower Troops sit outside the 8 main card slots; switching deck slots / pasting decks was described as about as quick as before. [Third-party, 2023-12, snippet; page returned 403 on fetch] — [RoyaleAPI](https://royaleapi.com/blog/2023-december-update?lang=en)
- From the Battle Deck tab you can toggle between Battle Decks and Duel Decks (a separate deck set). [Official, 2022, snippet] — [Supercell mid-March update](https://supercell.com/en/games/clashroyale/blog/news/mid-march-update)
- 2026: special deck slots reduced from 4 to 3 (Evolution, Hero, Wild), unlocking along Trophy Road. This concerns slots *within* a deck, not the number of decks. [Official, 2026, snippet] — [Supercell: Upcoming changes](https://supercell.com/en/games/clashroyale/blog/news/upcoming-changes-to-clash-royale/)
- Card swap flow: "tap the card you want to add to your deck, hit 'Use', and then tap the card you want to remove"; drag-and-drop rearranging also works. [Third-party, May 2026, fetched] — [ludo.guide](https://www.ludo.guide/guide/clash-royale/battle-deck)
- A targeted search for player complaints about accidental taps on the card popup returned nothing relevant. [Search result, 2026-11-13] — [query results incl. r/ClashRoyale feed](https://reddit.rtrace.io/r/ClashRoyale)

### Inferences
- With a hard cap of 10 decks, Clash Royale's deck selector never has to solve "find one among dozens" and has no "add deck" button to place — both problems the web app has are consequences of copying a fixed-slot design into an unbounded-shelf context.
- "Use" is a two-step, mode-entering action (pick incoming card, then pick outgoing card). The popup is a deliberate confirmation step for a destructive swap, which differs in purpose from an Info/Read chooser.

### Gaps
- Exact deck-slot presentation (numbered tabs, 5-per-page paging, swipe behaviour, whether the row scrolls) — not found in any accessible source; the Fandom wiki page returned HTTP 402.
- Existence, labels and layout of the "Info" button (and Upgrade), whether the popup blocks scrolling, and how it is dismissed (tap elsewhere / tap again) — not sourced.
- Whether the 10-slot count is still current in 2026 — not confirmed (the only official figure is from 2021).
- No documented player complaints or Supercell redesign rationale about the tap popup were found; absence of evidence here reflects a shallow search, not a confirmed absence.

## 5. Redesigns 2024–2026 that changed these patterns, stated reasons, and user complaints

### Takeaway
The clearest documented lessons are Spotify's bottom-bar Create button (heavy backlash over accidental taps and a displaced Library tab), Google Photos' move to a customizable, pin-first Collections tab, Apple Music's iOS 26 pins and folders, and Marvel Snap surfacing deck contents in its carousel so players need not open the editor to tell decks apart.

### Cited Findings
- **Spotify Create button (2025)**: users report hitting Create by mistake ("1 million times"), call it "very disruptive", and say the relocated Library is "very difficult to hit" while walking, running or driving; several ask for Library back on the right. Staff reply: "We're always testing improvements and new features…" and note not everyone sees the same UI. [Anecdotal + staff comment, n.d. (screenshot filename suggests ~Oct 2024 for first test), fetched] — [Spotify Community idea](https://community.spotify.com/t5/Implemented-Ideas/Mobile-Get-rid-of-Create-button-on-mobile-navigation-bar/idi-p/6453037)
- **Spotify**: the idea is marked "Implemented" and a later staff post reportedly points to steps to hide/show the Create button [snippet] — [Spotify Community, later comment](https://community.spotify.com/t5/Implemented-Ideas/Mobile-Get-rid-of-Create-button-on-mobile-navigation-bar/idc-p/7003874/highlight/true); the first page of the same thread, as fetched, contains no such setting — treat the hide option as unverified.
- **Google Photos (2024 → 2026)**: Collections replaced Library in Aug 2024 after backlash to a 2022 Library redesign; a June 2025 album-view redesign added a floating toolbar (share / add photos / edit) in Photos 7.30 on Android; the Oct 2026 redesign adds Pinned + reorderable/hideable carousels, "focused on customization". [Press, snippet for 2024/2025, fetched for 2026] — [9to5Google 2024-08-08](https://9to5google.com/2024/08/08/google-photos-library-collections-redesign/); [9to5Google 2025-06-02](https://9to5google.com/2025/06/02/google-photos-albums-redesign/); [9to5Google 2026-10-26](https://9to5google.com/2026/10/26/google-photos-collections-redesign/)
- **Apple Music (iOS 26, 2025)**: pins (max six, configurable tap action) and playlist folders on iPhone; "+" became a menu. [Press, 2025-08-08, fetched] — [MacRumors](https://www.macrumors.com/how-to/ios-use-folders-manage-apple-music-playlists/); [9to5Mac, 2025-06-09, snippet](https://9to5mac.com/2025/06/09/apple-music-just-added-my-most-wished-for-feature-in-ios-26/)
- **Apple Photos (iOS 26)**: returned to a tab bar separating Library from Collections after the iOS 18 single-page layout drew complaints; collections can be expanded/collapsed. Not a target app, but a relevant reversal. [Press, 2025, snippet] — [BGR](https://bgr.com/tech/ios-26-fixes-an-issue-with-the-iphone-photos-app-that-was-driving-people-crazy)
- **Marvel Snap (2026-01-06)**: deck carousel now previews contents; stated reason: it "should help make picking a deck easier and faster!". [Official, fetched] — [Marvel Snap patch notes](https://marvelsnap.com/?p=91750)
- **Pokémon TCG Pocket (2025)**: deck cap raised after player requests. [Press, snippet] — [Beebom](https://beebom.com/pokemon-tcg-pocket-increases-deck-limit-and-level-cap-changes-in-latest-update)
- **Netflix (2025–2026)**: vertical Clips feed tested from May 2025; fuller mobile redesign announced 2026-01-20 to "better serve the expansion of our business over the decade to come" (Greg Peters). [Press, fetched] — [TechCrunch](https://techcrunch.com/2026/01/20/netflix-to-redesign-its-app-as-it-competes-with-social-platforms-for-daily-engagement). Subscribers were reported as "bracing" for the change. [Press headline, snippet] — [TechRadar](https://www.techradar.com/streaming/netflix/netflix-says-a-big-mobile-app-redesign-is-coming-and-subscribers-are-bracing-themselves-for-another-ui-nightmare)
- **Libby**: one Reddit user (Apr 2025) wanted a way to hide already-tagged books while browsing; no built-in option identified. [Anecdotal, 2025-04-18, snippet] — [r/LibbyApp mirror](https://redlib.cypherpunktools.com/r/LibbyApp/comments/1k295cq/its_really_annoying_when)

### Inferences
- The strongest accidental-tap evidence found concerns a *navigation* control placed where muscle memory expected something else (Spotify), not an item popup. It still supports the general principle that high-frequency scroll/tap zones should not trigger interruptive UI.
- Recent redesigns trend toward user-controlled prominence (pin, reorder, hide) rather than a fixed ordering of collections.
- Showing a collection's contents in the selector itself (Marvel Snap) is an explicit fix for "which deck is which", directly relevant to hard-to-identify shelf tabs.

### Gaps
- No design case studies or official design-blog posts (spotify.design, Supercell) were found explaining the rationale for filter chips or tap popups.
- No dated redesign information found for Kindle, Apple Books, Kobo, Play Books, Goodreads, StoryGraph, Audible, Hearthstone, Pinterest or Instagram Saved in 2024–2026.
- No documented complaints about accidental item-popups while scrolling were found for any app.
- The Verge could not be searched (domain blocked to the search tool); Android Authority and RoyaleAPI pages returned 403.
