// Filing a product into the AS Store's own categories from its title — for
// shops whose pages say nothing about category (961souq.com: no breadcrumb, no
// product type, no JSON-LD category) or say it in their own vocabulary.
//
// Pure and tested (test/catalog-categories.test.js). Every target below is a
// category that already exists in the store, by the exact name its slug comes
// from, so a classified product lands in the admin's category (with its image)
// rather than creating a near-duplicate — plus one department, Home &
// Lifestyle, for what the store had no home for: appliances, personal care,
// toys, smart home, e-mobility. Where pacmax.me (the first source) has a clear
// convention — monitors under PC Components, networking under Components &
// Storage, printers under Peripherals — it is followed, so the same kind of
// product lands in the same place whichever shop it came from.
//
// How a title is read:
//   1. Normalised: lower case, accents and punctuation gone ("USB-C" = "usb c").
//   2. The part before "for …" is what the thing IS ("Case for iPhone 16",
//      "Controller for PS5"); the rest is what it fits. The rules run on that
//      head first, then on the whole title.
//   3. First matching rule wins. The order is the design: accessories before
//      the devices they name ("iPhone 16 case" is a case), a phone before its
//      "12GB RAM", a headset before the console it is branded for, a health
//      monitor before a computer monitor.
//   4. Nothing matched: the brand's usual department, else null — the caller
//      decides what an unfiled product does (see sync-catalog.mjs).

const AV = 'Audio & Video'
const CG = 'Computers & Gear'
const GC = 'Gaming & Consoles'
const MA = 'Mobiles & Accessories'
const HL = 'Home & Lifestyle'

export const TARGETS = {
  cameras: [AV, 'Cameras'],
  audio: [AV, 'Headsets and Microphones'],
  speakers: [AV, 'Speakers'],
  streaming: [AV, 'Streaming Devices'],
  av: [AV],
  computers: [CG],
  accessories: [CG, 'Accessories (new)'],
  desktops: [CG, 'All Desktops'],
  storage: [CG, 'Computer Components & Storage'],
  laptops: [CG, 'Laptops'],
  components: [CG, 'PC Components (new)'],
  peripherals: [CG, 'Peripherals'],
  projectors: [CG, 'Projectors'],
  servers: [CG, 'Servers and Workstations'],
  consoleAcc: [GC, 'Console Accessories'],
  consoles: [GC, 'Consoles'],
  gaming: [GC, 'Gaming'],
  titles: [GC, 'Titles'],
  mobileAcc: [MA],
  adapters: [MA, 'Adapters'],
  charging: [MA, 'Chargers & Cables'],
  phones: [MA, 'Phones & Tablets'],
  wearable: [MA, 'Wearable'],
  home: [HL],
  appliances: [HL, 'Home Appliances'],
  personalCare: [HL, 'Personal Care & Beauty'],
  toys: [HL, 'Toys & Hobbies'],
  smartHome: [HL, 'Smart Home & Lighting'],
  mobility: [HL, 'E-Mobility'],
}

export function normalizeTitle(raw) {
  return (
    ' ' +
    String(raw ?? '')
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim() +
    ' '
  )
}

const PLATFORM = '(?:ps ?[345]|playstation ?[345]?|xbox(?: series [xs]| one| 360)?|nintendo switch(?: 2| oled| lite)?|switch 2|switch)'

// [id, pattern, target] — order is the whole design; see the header.
export const RULES = [
  // ---- games ----------------------------------------------------------------
  // "<title> for PS5" only ever reaches the whole-title pass (the head stops at
  // "for"), so an accessory "for PS5" has already been read by its head noun.
  ['game-for-platform', `\\bfor ${PLATFORM}\\b(?! (?:console|controller))`, 'titles'],
  ['game-platform-first', '^ (?:ps ?[45]|xbox one|xbox series x) (?!(?:console|slim|pro|digital|controller|dualsense|dualshock|camera|vr|headset|portal|stand|charging|charger|cover|case|disc|edge|remote|media|hd camera|storage|ssd|s|x|wireless|kinect|elite|play and charge|\\d+ ?(?:gb|tb))\\b)', 'titles'],
  ['game-codes', '\\b(?:gift card|psn card|playstation (?:plus|network) card|xbox (?:live|game pass)|game pass|digital code|game code|nintendo eshop)\\b', 'titles'],
  // "LEGO Star Wars: The Skywalker Saga PS5" is a video game, not a set.
  ['game-lego', '\\blego\\b.*\\b(?:ps ?[45]|playstation|xbox|nintendo switch|switch)\\b', 'titles'],
  // The shop says so itself: "… | 961 Beauty".
  ['beauty-tag', '\\b961 beauty\\b', 'personalCare'],
  // (Makers of nothing but home and beauty goods are settled before these
  // rules run — see LIFESTYLE_BRANDS in classifyProduct.)
  // Fashion and travel bags, and anything for a scooter, before "bag" and
  // "backpack" read as laptop gear.
  ['fashion', '\\b(?:clutch(?: bag)?|handbags?|tote(?: bag)?|crossbody|purse|luggage|suitcase|duffel|rolling bag|sunglass(?:es)?|perfume)\\b', 'home'],
  ['mobility-early', '\\b(?:e ?scooters?|escooter|kickscooter|e ?kickscooter|hoverboard)\\b', 'mobility'],

  // ---- toys, before anything a set is a model OF ------------------------------
  ['lego', '\\b(?:lego|mould king|building (?:toys?|blocks?|bricks?|set|kit)|brick set)\\b', 'toys'],
  ['toys', '\\b(?:toys?|plush|dolls?|puzzles?|board game|card game|rc (?:car|truck|drone|plane|boat|helicopter|stunt)|remote control (?:car|truck|toy|stunt)|robot toy|diecast|die cast|scale model|1 ?(?:18|24|43|64) scale|hot wheels|bburago|burago|poker|chess|fidget|slime)\\b', 'toys'],

  // ---- around consoles --------------------------------------------------------
  ['audio-mixers', '\\b(?:audio (?:mixer|interface)|mixing console|rodecaster|podcast|midi|maschine|dj|launchpad|keystation|synthesi[sz]er|synth|boya)\\b', 'audio'],
  ['console-acc', '\\b(?:(?<!(?:touch|fan|midi|rgb|led|lighting|smart|dj|motor|temperature|speed|light) )controllers?|dualsense|dualshock|joy ?cons?|gamepads?|game ?pad|steering wheel|racing wheel|arcade stick|fight ?stick|thumb ?grips?)\\b', 'consoleAcc'],
  ['console-gear', '\\b(?:ps ?[45]|playstation ?[45]|xbox|nintendo switch|switch (?:2|oled|lite)|steam deck|rog ally|legion go|meta quest|quest [23]s?)\\b.*\\b(?:case|cover|stand|dock|grip|skin|bag|cooling|fan|protector|carrying|travel|faceplate|vertical|thumb|headset holder|remote)\\b', 'consoleAcc'],

  // ---- what phones, tablets, watches and laptops wear ---------------------------
  ['protectors', '\\b(?:screen protectors?|tempered glass|protector|privacy (?:screen|glass|filter)|lens protector|camera protector|glass protector|hydrogel)\\b', 'mobileAcc'],
  ['laptop-bags', '\\b(?:(?:laptop|macbook|notebook)\\b.*\\b(?:sleeve|case|bag|cover|backpack|shell)|(?:sleeve|bag|backpack|briefcase)\\b.*\\b(?:laptop|macbook|notebook))\\b', 'accessories'],
  ['pc-case', '\\b(?:atx|matx|m atx|itx|mid tower|full tower|pc case|computer case|gaming case|chassis)\\b', 'components'],
  ['drive-enclosure', '\\b(?:hdd enclosure|ssd enclosure|drive enclosure|nvme enclosure|m 2 enclosure|hdd case|ssd case|hard drive case|drive case)\\b', 'storage'],
  ['camera-bags', '\\b(?:camera|lens|dslr|gopro|drone)\\b.*\\b(?:bag|case|backpack|strap)\\b', 'cameras'],
  ['earbud-cases', '\\b(?:airpods|buds|earbuds?)\\b.*\\b(?:case|cover|skin|strap|hook)s?\\b', 'mobileAcc'],
  // A bare "strap" is only a watch strap next to a watch ("Instax … Hand Strap" is a camera).
  ['watch-straps', '\\b(?:watch (?:band|strap)s?|smartwatch (?:band|strap)|sport (?:band|loop)|solo loop|braided loop|milanese|link bracelet|magnetic link)\\b|\\b(?:bands?|straps?)\\b(?=.*\\b(?:watch\\w*|garmin|fitbit|whoop|galaxy fit|mi band|amazfit|\\d+ ?mm)\\b)', 'wearable'],
  ['watch-cases', '\\b(?:watch\\w*|smartwatch)\\b.*\\b(?:case|cover|bumper|protector)\\b', 'wearable'],
  ['bags', '\\b(?:backpacks?|bags?|tote|briefcase|luggage|suitcase|duffel|crossbody|pouch|tech organi[sz]er|cable organi[sz]er)\\b', 'accessories'],
  ['cases', '\\b(?:case|cases|cover|covers|folio|bumper|shell|skin(?! ?care)|wallet case)\\b', 'mobileAcc'],

  // ---- power -----------------------------------------------------------------
  ['power-banks', '\\b(?:power ?banks?|portable (?:charger|battery)|power station|magnetic battery|battery pack|solar generator)\\b', 'charging'],
  ['chargers', '\\b(?:chargers?|charging (?:station|stand|dock|pad|hub|cable|kit|brick)|wireless charging|fast charging|magsafe (?:charger|charging)|gan|power adapter|wall plug|power delivery|qi2?|car adapter)\\b', 'charging'],
  ['tech-cables', '\\b(?:hdmi|displayport|dp|vga|dvi|ethernet|lan|cat ?[5678]e?|network|patch|sata|thunderbolt)\\b.*\\bcables?\\b', 'computers'],
  ['cables', '\\b(?:cables?|cords?|lightning to|usb c to usb c|usb a to|aux|xlr)\\b', 'charging'],

  // ---- sound (a headset branded for a console is still a headset) --------------
  ['audio-stands', '\\b(?:headset|headphones?) (?:holder|stand|hanger|hook|mount)\\b', 'accessories'],
  ['headphones-mics', '\\b(?:(?<!vr )headsets?|headphones?|headpones|earphones?|earbuds?|ear ?buds|earpods|airpods|in ear|over ear|on ear|open ear|openrun|shokz|tws|neckband|bone conduction|microphones?|mics?|lavalier|shotgun mic|windscreen|wind ?muff|deadcat|dead ?mouse|boom ?pole|pop filter|shock mount|voice recorder|dictaphone|freebuds|freeclip|galaxy buds|pixel buds|buds \\d|buds (?:pro|live|fe|core|se)|beats (?:studio|solo|fit|flex)|powerbeats|arctis|soundcore (?:liberty|life|space|aerofit|sport|p\\d|r\\d)|jabra (?:evolve|elite|engage)|wireless mic)\\b', 'audio'],

  // ---- consoles ----------------------------------------------------------------
  ['consoles', '\\b(?:playstation (?:5|4|portal)|ps5 (?:console|slim|pro|digital)|ps4 (?:console|slim|pro)|xbox series [xs]|xbox one (?:s|x) console|nintendo switch(?: 2| oled| lite)?|switch 2 (?:console|bundle)|steam deck|rog ally|legion go|meta quest|quest 3s?|vr headset|psvr|handheld (?:console|gaming)|retro (?:console|handheld)|game console|gaming console|consoles?|arcade (?:machine|cabinet)|pocket player)\\b', 'consoles'],

  // ---- the IT room — before "switch", "band" and "port" mean anything else --------
  ['security-cams', '\\b(?:security|surveillance|ip|cctv|ptz|dome|bullet|outdoor|indoor|wi ?fi|poe) cam(?:era)?s?\\b', 'cameras'],
  ['networking', '\\b(?:routers?|access points?|hotspot|mobile wi ?fi|ip pbx|pbx|ip phone|sip phone|voip|dect|cordless phone|landline|grandstream|yealink|mesh (?:wi ?fi|system|router|network|node)|wi ?fi mesh|range extender|wi ?fi (?:extender|repeater|system|adapter|card|antenna)|repeater|poe|ethernet switch|network switch|managed switch|unmanaged switch|gigabit (?:switch|ethernet)|(?:4g|5g|lte) (?:router|modem|cpe|mifi|hotspot)|mifi|modem|antenna|powerline|firewall|mikrotik|ubiquiti|unifi|archer|deco|omada|tenda|cudy|sfp|transceiver|patch panel|network cabinet|server rack|wall mount rack|nvr|network adapter|usb wifi|wireless adapter)\\b|^(?!.*\\b(?:hdmi|kvm|nintendo|joy ?con|keyboard)\\b)(?=.*\\b(?:port|ports|gigabit|poe|managed|sfp|ethernet|huawei|cisco|tp link|d link|netgear|aruba|ruijie|zyxel|mikrotik)\\b)(?=.*\\bswitch(?:es)?\\b)', 'storage'],
  ['ups', '\\b(?:ups|uninterruptible|online ups|line interactive|voltage stabili[sz]er|voltage regulator|avr)\\b', 'storage'],
  ['power-strips', '\\b(?:surge protector|power strip|extension (?:socket|lead|cord|cable)|power socket|multi plug|wall socket)\\b', 'accessories'],
  ['pos', '\\b(?:pos|receipt printer|barcode (?:scanner|reader|printer)|cash drawer|label printer|thermal printer|label maker)\\b', 'peripherals'],
  ['servers', '\\b(?:servers?|poweredge|proliant|thinksystem|xeon|rack mount server|tower server)\\b', 'servers'],
  ['nas', '\\b(?:nas|diskstation|network attached storage|synology|qnap)\\b', 'storage'],

  // ---- desk furniture and connectors, before the computers they fit --------------
  ['laptop-acc', '\\b(?:laptop|notebook|macbook)\\b.*\\b(?:stand|riser|holder|cooler|cooling (?:pad|stand|fan)|table|desk|lock|battery|charger|adapter|skin|keyboard cover|docking|dock|hub|tray)\\b|\\b(?:stand|riser|cooling pad|cooler) for (?:laptop|notebook|macbook)\\b', 'accessories'],
  ['smart-hubs', '\\b(?:(?:aqara|tapo|sonoff|switchbot|zigbee|smart home|camera|matter|echo) hub|smart home control|control panel)\\b', 'smartHome'],
  ['drives-tb', '\\b\\d+ ?tb\\b(?=.*\\b(?:backup|back up|expansion|external|portable|drive|hdd|ssd)\\b)', 'storage'],
  ['docks-hubs', '\\b(?:docking station|dock|usb (?:c )?hub|multiport|port replicator|hub|thunderbolt (?:station|dock))\\b', 'accessories'],
  ['adapters', '\\b(?:adapters?|adaptors?|dongles?|converters?|splitters?|otg|kvm|hdmi (?:switch|splitter|switcher))\\b', 'adapters'],

  // ---- input, output, print ---------------------------------------------------
  ['keyboards-mice', '\\b(?:keyboards?|keycaps?|mouse|mice|mouse ?pad|mouse mat|desk mat|numpad|trackpad|trackball|keyboard and mouse|combo|mx (?:keys|master|anywhere|mechanical)|keychron|stream ?deck)\\b', 'peripherals'],
  ['webcams-conf', '\\b(?:webcam|web cam|conference (?:cam|camera|system)|video ?bar|rally|meetup|speakerphone|presenter|room kit|tap (?:ip|scheduler))\\b', 'peripherals'],
  ['print-draw', '\\b(?:printers?|scanners?|scanjet|label(?:ling)? tape|tze|ink|toner|cartridges?|laserjet|deskjet|officejet|ink tank|ecotank|smart tank|pixma|maxify|i sensys|mfc|dcp|photocopier|laminator|shredder|drawing tablet|pen tablet|graphics? tablet|wacom|xp pen|huion|joystick|flight stick)\\b', 'peripherals'],
  ['projectors', '\\b(?:projectors?|projection screen|projector screen)\\b', 'projectors'],

  // ---- speakers and TV boxes (a speaker with a "microSD" slot is a speaker) -------------
  ['speakers', '\\b(?:speakers?|loudspeakers?|soundbar|sound bar|sound system|pa system|studio monitors?|subwoofer|home theat(?:er|re)|homepod|echo (?:dot|pop|spot|show|studio)|smart speaker|boombox|party ?box|partylight|amplifier|turntable|record player|karaoke|hi ?fi|av receiver|soundcore (?:flare|motion|boom|select|rave)|jabra speak|speak2)\\b', 'speakers'],
  ['streaming', '\\b(?:tv box|tv stick|android box|streaming (?:stick|device|player|box|media)|fire tv|firestick|roku|chromecast|apple tv|google tv|media player|mi box|shield tv|iptv)\\b', 'streaming'],

  // ---- computers -----------------------------------------------------------------
  ['health', '\\b(?:blood pressure|heart rate monitor|glucose|oximeter|thermometer|baby monitor|bathroom scale|body (?:fat )?scale|smart scale|weighing scale)\\b', 'personalCare'],
  ['monitors', '\\b(?:(?<!studio )monitors?|portable display|gaming display)\\b', 'components'],
  ['desktop-lines', '\\b(?:desktop (?:pc|computer)|gaming (?:pc|desktop)|branded desktop|all in one (?:pc|desktop|computer)|aio (?:pc|desktop)|mini pc|imac|mac mini|mac studio|nuc|tower pc|pc tower|desktop workstation|tower workstation|thin client|optiplex|thinkcentre|prodesk|elitedesk|veriton|pro tower|desktop tower|omen (?:25l|35l|45l)|legion tower)\\b', 'desktops'],
  ['laptop-lines', '\\b(?:laptops?|notebooks?|macbook(?: air| pro)?|chromebook|ultrabook|thinkpad|ideapad|thinkbook|vivobook|zenbook|expertbook|studiobook|yoga (?:slim|pro|book|\\d)|inspiron|latitude|vostro|precision \\d|xps \\d+|alienware (?:m|x)\\d+|elitebook|probook|zbook|pavilion (?:x360|plus|aero|laptop)|envy x360|spectre|omnibook|victus|omen (?:transcend|max)|rog (?:strix|zephyrus|flow)|tuf (?:gaming )?[af]\\d+|legion (?:pro|slim|\\d)|loq|predator helios|helios neo|nitro (?:v|5|lite|16)|aspire|swift (?:go|edge|\\d)|galaxy book\\d*|surface (?:laptop|pro|go|book)|matebook|redmibook|gigabyte (?:aero|aorus|g\\d|a1[68]|gaming a)|aorus \\d+|msi (?:katana|cyborg|thin|modern|prestige|stealth|raider|titan|vector|crosshair|pulse|sword|bravo|alpha|venture|summit|creator)|razer blade|dynabook|lifebook)\\b', 'laptops'],

  // ---- phones, tablets, watches (before a phone's "12GB RAM" reads as a part) ------
  ['tools', '\\b(?:screwdrivers?|drills?|soldering|multimeter|tool ?kit|tool set|precision (?:screwdriver|tool)|wrench|pliers)\\b', 'home'],
  ['phone-mounts', '\\b(?:(?:smart)?phone (?:holder|mount|stand|grip|ring|clamp)|(?:floor|desk|desktop|car|vent) (?:stand|holder|mount)\\b(?=.*\\b(?:phone|tablet|ipad|iphone)\\b)|carplay|android auto|car (?:mount|holder|phone)|magsafe (?:mount|holder|stand|ring|wallet)|ring (?:holder|stand)|selfie stick|popsocket|phone grip|tablet (?:stand|holder)|ipad stand|stylus|apple pencil|s pen|slim pen|surface pen|digital pen|pencil)\\b', 'mobileAcc'],
  ['wearables', '\\b(?:smart ?watch(?:es)?|watch ?(?:series|ultra|se|gt|fit|d)|apple watch|galaxy watch\\d*|galaxy fit\\d*|pixel watch\\d*|(?:xiaomi|huawei|honor|redmi|realme|oppo|samsung|google|nothing|cmf|haylou|qcy|kieslect|mibro) watch\\w*|amazfit|garmin\\b(?=.*\\b(?:fenix|f nix|forerunner|venu|vivoactive|instinct|epix|enduro|lily|vivomove|vivosmart|approach|marq|quatix|tactix|descent|bounce|cirqa)\\b)|fenix|forerunner|fitbit|whoop|fitness tracker|activity tracker|smart band|mi band|smart (?:bracelet|ring|glasses)|wearable ring|ar glasses|ray ban meta|xreal|viture|oura|ultrahuman|ring air|galaxy ring|kids watch|gps watch)\\b', 'wearable'],
  ['phones-tablets', '\\b(?:fire (?:hd|max)|iphone ?\\d+|iphone (?:se|air|pro)|galaxy (?:s|a|z|m|note) ?\\d+|galaxy [samz]\\d+|galaxy z (?:fold|flip)\\d*|z (?:fold|flip) ?\\d|pixel \\d+|redmi (?:note )?\\d+|redmi a\\d|poco [a-z]?\\d|xiaomi \\d+|honor (?:\\d+|magic|x\\d)|huawei (?:nova|pura|mate|p\\d)|oppo (?:reno|find|a\\d)|vivo (?:v|y|x)\\d|realme|oneplus|nothing phone|tecno (?:spark|camon|pova|phantom)|infinix|nokia|motorola|moto (?:g|e|edge)|alcatel|smartphones?|mobile phones?|cell phones?|feature phone|ipad|galaxy tab|tab s\\d|tab a\\d|redmi pad|xiaomi pad|matepad|lenovo tab|idea ?tab|kindle|e ?readers?|tablets?)\\b', 'phones'],

  // A computer's spec sheet — a CPU, memory and a drive — whether or not the
  // title says "laptop" ("HP 15 fd0, Core i5, 8GB, 512GB SSD").
  ['spec-sheet', '\\b(?:core (?:i[3579]|ultra \\d|[357])|ryzen (?:ai )?[3579]|snapdragon x|apple m[1-5]|m[1-5] (?:chip|pro|max)|celeron|pentium|athlon)\\b(?=.*\\b\\d+ ?gb\\b)(?=.*\\b(?:ssd|hdd|emmc|\\d+ ?tb)\\b)', 'laptops'],

  // ---- health, then what sits inside a computer -------------------------------------
  // Gaming chairs and desks sit with pacmax's other desk gear.
  ['furniture', '\\b(?:chairs?|desks?|sofas?)\\b(?! (?:lamp|fan|mat|organi[sz]er|light|mount|clamp|stand|shelf|pad|charger|calculator|organi[sz]er))', 'accessories'],
  ['components', '\\b(?:cpus?|processors?|graphics cards?|gpu|geforce|radeon|(?:rtx|gtx) ?\\d{4}\\w*|rx ?\\d{4}\\w*|motherboards?|mainboard|ram|g?ddr[3-7]|memory (?:module|kit)|so ?dimm|dimm|psu|power supply|case fans?|pc fans?|cpu cooler|liquid cool(?:er|ing)|coreliquid|kraken|liquid freezer|aio (?:liquid|cooler|water)|water cool(?:er|ing)|radiator|thermal (?:paste|pad|grease)|heatsink|fan hub|pwm|argb fans?|rgb fans?|\\d+ ?(?:mm|cm) fans?|riser cable|capture (?:card|box)|\\d{3,4} ?w (?:gold|bronze|platinum|titanium)|80 plus|sound card|pcie (?:card|adapter)|cooling fan)\\b|^(?=.*\\b(?:argb|rgb|led|\\d+ ?mm|\\d+ ?cm|\\d+ ?rpm|pwm|case|cpu)\\b)(?=.*\\bfans?\\b)(?!.*\\b(?:tower|oscillating|pedestal|ceiling|desk|stand|neck|handheld|portable)\\b)', 'components'],
  ['storage', '\\b(?:ssds?|nvme|m ?2 (?:ssd|2280|nvme)|hdds?|hard (?:drives?|disks?)|external (?:drive|ssd|hdd)|portable (?:drive|ssd|hdd)|flash (?:drive|disk)|usb (?:flash|stick|drive)|pen ?drive|thumb drive|memory cards?|micro ?sd\\w*|sd cards?|sd(?:xc|hc)\\w*|cfexpress|cfast|readers?|enclosure|barracuda|ironwolf|skyhawk|exos|sata|datatraveler)\\b', 'storage'],

  // ---- personal care -----------------------------------------------------------------
  ['personal-care', '\\b(?:hair (?:dryer|straightener|curler|styler|clipper|trimmer|brush|removal|cutter)|straighteners?|curling|curlers?|airwrap|supersonic|shavers?|shaving|razors?|trimmers?|groomer|grooming|multigroom|epilators?|ipl|clippers?|beard|toothbrush|water flosser|oral|dental|irrigator|teeth whitening|massagers?|massage|facial|face (?:mask|brush|cleansing)|skin ?care|serum|moisturi[sz]\\w*|lotion|body (?:wash|spray|cream|butter|lotion|brush|mist|oil|exfoliator)|shampoo|conditioner|perfume|eau de|fragrance|deodorant|antiperspirant|makeup|lipstick|lip (?:pigment|gloss|balm|tint|stick|oil)|mascara|eyeshadow|eyeliner|concealer|blush|cleanser|cleansing|balm|exfoliat\\w*|sunscreen|spf|kojic|retinol|niacinamide|nails?|manicure|pedicure|sephora|bath (?:and )?body|cosmetics?|beauty|heat(?:ing|ed)? (?:pad|cushion)|light therapy|breast pump|bidet|vanity mirror|hair|baby)\\b', 'personalCare'],

  // ---- the rest of sound and picture -----------------------------------------------------
  ['smart-home', '\\b(?:smart (?:plug|bulb|light|switch|lock|socket|home|hub|sensor|doorbell|curtain|remote|lamp|lighting)|govee|philips hue|hue|led strip|light strip|strip lights?|light bars?|lightstrip|neon (?:rope|light|strip)|rgbic|backlight|night light|desk lamp|lamps?|bulbs?|door lock|zigbee|sonoff|switchbot|tapo|aqara|yeelight|wyze|camping light|flashlight|torch|(?:door|window|motion|water leak|leak|temperature|humidity|smoke|gas) sensors?|solar panel|nanoleaf)\\b', 'smartHome'],
  ['tvs', '\\b(?:smart tv|television|qled|oled tv|led tv|neo qled|crystal uhd|\\d{2} ?(?:inch|in)? (?:4k |8k )?(?:uhd |qled |oled |smart )?tv|tv (?:mount|bracket|wall mount|stand))\\b', 'av'],
  ['av-links', '\\b(?:hdmi (?:transmitter|extender)|wireless hdmi|transmitter|receivers?)\\b', 'av'],
  ['cameras', '\\b(?:cameras?|cam|camcorder|dslr|mirrorless|action cam|gopro|insta360|osmo|dji (?:pocket|action|mini|air|mavic|avata|neo|flip|rs|mic)|drones?|instax|polaroid|dash ?cam|lens|lenses|tripods?|ring light|softbox|photography|vlogging|shooting grip|camera grip|gimbals?|stabili[sz]er|cctv|dvr|surveillance|doorbell|floodlight|spotlight|hidden camera)\\b', 'cameras'],

  // ---- home & lifestyle ----------------------------------------------------------------
  // A "vacuum tumbler" is a flask, not a vacuum cleaner.
  ['drinkware', '\\b(?:(?:vacuum |thermal |insulated |travel )?(?:tumblers?|flasks?|mugs?|water bottles?|thermos|cups?))\\b', 'home'],
  ['appliances','\\b(?:vacuums?|robot vacuum|mops?|air purifiers?|purifiers?|humidifiers?|dehumidifiers?|air coolers?|fan heater|heaters?|tower fan|desk fan|stand fan|pedestal fan|ceiling fan|air conditioner|blenders?|juicers?|stand mixer|hand mixer|mixer|food processor|choppers?|air fryers?|fryers?|ovens?|microwave|toasters?|kettles?|coffee (?:maker|machine|grinder)|espresso|nespresso|grinders?|waffle maker|sandwich maker|grills?|cookers?|steam (?:station|iron)|irons?|garment steamer|steamers?|sewing machine|dishwasher|washing machine|refrigerator|fridge|freezer|water dispenser|ice maker|popcorn|bread maker|kitchen|cookware|knives|knife|air duster|dust buster|cleaner|fans?)\\b', 'appliances'],
  ['mobility', '\\b(?:scooters?|e ?kickscooter|kickscooter|e ?scooters?|escooter|ninebot|segway|hoverboard|e ?bike|electric bike|unicycle|go ?kart|skateboard)\\b', 'mobility'],
  ['appliances-more', '\\b(?:fireplace|fountain|mosquito|zapper|swatter|candy floss|cotton candy|biscuit maker|raclette|white noise|bean to cup|beverage cooler|wine cooler|lint remover)\\b', 'appliances'],
  ['home-goods', '\\b(?:tool ?kit|tool set|screwdriver|drill|soldering|multimeter|camping|outdoor|bicycle|bike|treadmill|dumbbells?|yoga|resistance band|jump rope|kettlebell|exercise|gym|fitness|water bottle|tumbler|mugs?|thermos|flask|lunch box|cooler box|food storage|containers?|capsules|arabica|diffuser|aroma|bakhour|incense|cushion|pillow|mirror|umbrella|walkie talkie|two way radio|calculators?|tire|tyre|inflator|jump starter|pressure wash\\w*|car wash|car care|roadside|sprayer)\\b', 'home'],

  // ---- last resorts: the word gives the department, not the shelf -----------------------
  // A game named after its platform ("Company of Heroes 3 Launch Edition PS5"),
  // late so that a "… Headset PS5" has been read as a headset first.
  ['game-platform-last', ' (?:ps ?[45]) $', 'titles'],
  ['trackers', '\\b(?:(?:bluetooth|item|key|smart|device|gps) trackers?|finder|find (?:it|my)|airtag)\\b', 'mobileAcc'],
  ['displays', '\\b(?:interactive (?:display|flat panel|whiteboard)|smart ?board|digital signage)\\b', 'av'],
  ['watches', '\\bwatch(?:es)?\\b', 'wearable'],
  ['generic-desktop', '\\b(?:desktops?|all in one)\\b', 'desktops'],
  ['generic-gaming', '\\bgaming\\b', 'gaming'],
  ['generic-mobile', '\\b(?:magsafe|iphone|galaxy|airtag|holders?|mounts?)\\b', 'mobileAcc'],
  ['generic-stand', '\\b(?:stands?|batter(?:y|ies))\\b', 'accessories'],
]

// Brands that make only home, beauty and toy goods. Not Philips (monitors),
// not Xiaomi (phones) — only their lifestyle lines by name.
export const LIFESTYLE_BRANDS = [
  'beper', 'remington', 'babyliss', 'beurer', 'braun', 'rowenta', 'tefal', 'moulinex', 'kenwood',
  'kitchenaid', 'ninja', 'russell hobbs', 'sephora', 'bath (?:and )?body works', 'huda beauty', 'nars',
  'clinique', 'laneige', 'dr althea', 'dr melaxin', 'innovagoods', 'nutricook', 'lepresso', 'dreame',
  'shark', 'dyson', 'xiaomi mijia', 'mijia', 'porodo lifestyle', 'sol de janeiro', 'ivismile', 'bomidi',
  'foreo', 'geske',
].join('|')

const COMPILED = RULES.map(([id, src, target]) => {
  if (!TARGETS[target]) throw new Error(`catalogCategories: rule ${id} targets unknown ${target}`)
  return { id, re: new RegExp(src), target, generic: id.startsWith('generic-') }
})
const LIFESTYLE_BRAND_RE = new RegExp(`^(?:${LIFESTYLE_BRANDS})$`)
const LIFESTYLE_TITLE_RE = new RegExp(`^ (?:${LIFESTYLE_BRANDS})\\b`)
const LIFESTYLE_RULES = COMPILED.filter((r) => TARGETS[r.target][0] === HL)
const VIDEO_GAME_RE = /\b(?:ps ?[45]|xbox|nintendo switch)\b/
{
  const ids = COMPILED.map((r) => r.id)
  const dup = ids.find((id, i) => ids.indexOf(id) !== i)
  if (dup) throw new Error(`catalogCategories: rule ${dup} is defined twice`)
}

// A brand's usual department, for titles no rule reads. Department level on
// purpose: the brand says where to look, not which shelf.
const BRAND_DEPT = [
  [/^(?:green ?lion|porodo|powerology|anker|baseus|ugreen|hoco|promate|belkin|torras|pitaka|araree|uniq|karl lagerfeld|spigen|esr|otterbox|blupebble|momax|mophie|zagg|case mate|nillkin)$/, 'mobileAcc'],
  [/^(?:logitech|razer|corsair|hyperx|steelseries|fantech|cougar|redragon|rapoo|mars gaming|glorious|asus|msi|gigabyte|lenovo|dell|hp|acer|intel|amd|nvidia|kingston|thermaltake|cooler master|nzxt|lian li|deepcool|be quiet|xpg|adata|tp link|d link|mikrotik|ubiquiti|tenda|j5create|case logic|brother|epson|canon)$/, 'computers'],
  [/^(?:beper|philips|dyson|shark|kenwood|remington|beurer|braun|babyliss|rowenta|tefal|moulinex|delonghi|de longhi|kitchenaid|ninja|sencor|black and decker|russell hobbs|bath and body works|sephora)$/, 'home'],
  [/^(?:lego|mould king|hot wheels|bburago)$/, 'toys'],
  [/^(?:sony|bose|jbl|marshall|rode|sennheiser|audio technica|harman kardon|bang and olufsen|soundcore)$/, 'av'],
  [/^(?:nintendo|playstation|xbox|backbone|8bitdo)$/, 'consoleAcc'],
]

// Where the accessories of a device live, for "… for <device>" titles.
const ACCESSORY_OF = {
  phones: 'mobileAcc',
  laptops: 'accessories',
  desktops: 'accessories',
  components: 'accessories',
  consoles: 'consoleAcc',
  av: 'av',
  streaming: 'streaming',
}

function firstRule(text) {
  for (const r of COMPILED) if (r.re.test(text)) return r
  return null
}

/**
 * The store category a product belongs in, from its title (and brand).
 * Returns { path: [department, subcategory?], rule } or null.
 */
export function classifyProduct({ name, brand } = {}) {
  // What is NOT in the box says nothing about what is ("Surface Pro …,
  // Adapter Not included" is a laptop).
  const full = normalizeTitle(name)
    .replace(/ (?:power )?(?:adapters?|chargers?|cables?|pens?|keyboards?|stands?|cases?|controllers?) (?:not included|sold separately|excluded) /g, ' ')
    .replace(/ (?:no|without) (?:power )?(?:adapter|charger|cable|pen|keyboard|stand|case|controller)s? /g, ' ')
  if (full.trim() === '') return null

  // Makers of nothing but home and beauty goods (by brand field or the title's
  // first words): whatever the words say — "Beper skin scrubber" is not a
  // phone skin, a "Porodo Lifestyle … fan" is not a PC fan — it is a lifestyle
  // product, on the lifestyle shelf its words point to. A video game is the
  // one exception ("LEGO … PS5").
  if ((LIFESTYLE_BRAND_RE.test(normalizeTitle(brand).trim()) || LIFESTYLE_TITLE_RE.test(full)) && !VIDEO_GAME_RE.test(full)) {
    const hit = LIFESTYLE_RULES.find((r) => r.re.test(full))
    return { path: TARGETS[hit ? hit.target : 'home'], rule: hit ? `lifestyle:${hit.id}` : 'lifestyle-brand' }
  }

  // What the thing IS comes first: before what comes in the box ("PS5 Slim
  // with 2 Controllers", "AirPods Max with Smart Case", pacmax's "w/"), and
  // before what it fits ("Case for iPhone 16").
  const forAt = full.search(/ (?:for|compatible with|fits|designed for) /)
  const beforeFor = forAt > 0 ? full.slice(0, forAt + 1) : full
  const withAt = beforeFor.search(/ (?:with|w|including|includes) /)
  const core = withAt > 0 ? beforeFor.slice(0, withAt + 1) : beforeFor

  let fallback = null
  for (const text of new Set([core, beforeFor])) {
    const hit = firstRule(text)
    if (hit && !hit.generic) return { path: TARGETS[hit.target], rule: hit.id }
    fallback ||= hit
  }
  // The name said nothing; what it fits does — but as that device's
  // ACCESSORY shelf: something "for iPhone 17" is not an iPhone.
  if (forAt > 0) {
    const hit = firstRule(full)
    if (hit && !hit.generic) {
      const target = hit.target === 'titles' ? 'titles' : ACCESSORY_OF[hit.target] || hit.target
      return { path: TARGETS[target], rule: `${hit.id}>for` }
    }
  }
  if (fallback) return { path: TARGETS[fallback.target], rule: fallback.id }

  const b = normalizeTitle(brand).trim()
  for (const [re, target] of BRAND_DEPT) {
    if (b && re.test(b)) return { path: TARGETS[target], rule: `brand:${b}` }
  }
  return null
}

// Every category path the classifier can produce, departments first — what the
// store needs to exist for its output to land somewhere.
export function classifierCategories() {
  const seen = new Map()
  for (const path of Object.values(TARGETS)) {
    const key = path.join(' > ')
    if (!seen.has(key)) seen.set(key, path)
  }
  return [...seen.values()]
}
