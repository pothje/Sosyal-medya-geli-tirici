import { buildVoiceDirectiveBlock, type ProjectVoiceProfile } from './studioVoiceProfile';

export type PuzzleHookTypeId = 'gradient' | 'landscape' | 'kid_friendly' | 'botanical_wooden' | 'pet_portrait' | 'challenge';
export type HookLanguage = 'en' | 'tr';
export type HookChannel = 'TikTok' | 'Pinterest' | 'TikTok & Pinterest';

export interface PuzzleHookTypeMeta {
  id: PuzzleHookTypeId;
  label: string;
  trLabel: string;
  shortHint: string;
  defaultProductEn: string;
  defaultProductTr: string;
}

export interface GeneratedHookItem {
  id: string;
  index: number;
  channel: HookChannel;
  angle: string;
  headline: string;
  visualCue: string;
  puzzleType: PuzzleHookTypeId;
  language: HookLanguage;
}

export interface GeneratePuzzleHooksInput {
  puzzleType: PuzzleHookTypeId;
  productTitle?: string | null;
  customFocus?: string | null;
  language?: HookLanguage;
  variationIndex?: number;
  voiceProfile?: ProjectVoiceProfile | null;
}

export interface GeneratePuzzleHooksResult {
  puzzleType: PuzzleHookTypeId;
  language: HookLanguage;
  resolvedProduct: string;
  variationIndex: number;
  variationCount: number;
  hooks: [GeneratedHookItem, GeneratedHookItem, GeneratedHookItem];
}

export const PUZZLE_HOOK_TYPES: readonly PuzzleHookTypeMeta[] = [
  { id: 'gradient', label: 'Gradient', trLabel: 'Renk Geçişli', shortHint: 'Color-flow & mindful calm', defaultProductEn: 'gradient puzzle', defaultProductTr: 'renk geçişli puzzle' },
  { id: 'landscape', label: 'Landscape', trLabel: 'Manzara', shortHint: 'Scenic art & frame-worthy views', defaultProductEn: 'landscape puzzle', defaultProductTr: 'manzara puzzle' },
  { id: 'kid_friendly', label: 'Kid-Friendly', trLabel: 'Çocuk Dostu', shortHint: 'Screen-free family play', defaultProductEn: 'wooden kids puzzle', defaultProductTr: 'ahşap çocuk puzzle' },
  { id: 'botanical_wooden', label: 'Botanical Wood', trLabel: 'Botanik Ahşap', shortHint: 'Laser-cut heirloom craft', defaultProductEn: 'botanical wooden puzzle', defaultProductTr: 'botanik ahşap puzzle' },
  { id: 'pet_portrait', label: 'Custom Portrait', trLabel: 'Özel Portre', shortHint: 'Personalized keepsake gift', defaultProductEn: 'custom pet puzzle', defaultProductTr: 'kişiye özel portre puzzle' },
  { id: 'challenge', label: 'Challenge', trLabel: 'Zor Seri', shortHint: 'Impossible edge & odd-piece cuts', defaultProductEn: 'impossible wooden puzzle', defaultProductTr: 'zor seviye ahşap puzzle' },
];

type HookRow = [HookChannel, string, string, string, string, string, string];
type HookPackTuple = [HookRow, HookRow, HookRow];

const HOOK_LIBRARY: Record<PuzzleHookTypeId, readonly HookPackTuple[]> = {
  gradient: [
    [
      ['TikTok', 'ASMR Reset', 'Akşam Sakinliği', 'I swapped 45 minutes of doomscrolling for this {p}—wait for that last shade to click in.', 'Akşam telefon kaydırmayı bırakıp şu {p} başına oturdum; son renk geçişi oturunca gelen his bambaşka.', 'Top-down close-up sliding a single warm coral piece into a matte color arc.', 'Üst açıdan son pastel ton parçasının yerine oturduğu temiz tık sesiyle aç.'],
      ['Pinterest', 'Aesthetic Save', 'Kaydedilesi Görsel', 'The {p} that doubles as minimalist wall art once you finish the final row', 'Bitirdiğinde kutuya kaldırmaya kıyamayacağın, tablo gibi duran {p} fikri', 'Vertical sunlit tabletop flatlay showing finished gradient next to a ceramic mug.', 'Gün ışığında masada tamamlanmış renk geçişli yüzeyi dikey kadrajda göster.'],
      ['TikTok & Pinterest', 'Color Test', 'Renk Gözü Testi', 'Think you have good color vision? Try sorting this {p} without peeking at the box once.', 'Renk tonlarını iyi ayırırım diyorsan, kutuya hiç bakmadan bu {p} kenarlarını dizmeyi dene.', 'Quick split-screen: scattered palette pile to clean color-sorted trays in 2 seconds.', 'Dağınık parçaların 2 saniyede renk tonlarına göre ayrıldığı hızlı geçişle başla.'],
    ],
    [
      ['TikTok', 'POV Routine', 'POV Rutin', 'POV: Rainy Sunday, lofi on low, and a {p} that actually quiets your brain.', 'Yağmurlu pazar, kahve yanında ve kafanı gerçekten boşaltan bir {p} masası.', 'Window rain bokeh panning slowly down to hands sorting teal-to-amber pieces.', 'Pencere ışığından masadaki renk geçişli parçalara yumuşak kamera inişi.'],
      ['Pinterest', 'Gift Idea', 'Hediye Rehberi', 'Screen-free gift for design lovers: why everyone is framing this {p}', 'Tasarım sevenlere ekransız hediye: bu {p} neden doğrudan çerçeveleniyor?', 'Clean Pin graphic showing puzzle-to-oak-frame transformation in two stacked frames.', 'Masadaki halinden meşe çerçeveli duvar haline iki kareli sade kolaj.'],
      ['TikTok & Pinterest', 'Oddly Satisfying', 'Tatmin Edici', 'No picture to follow, just pure color flow—the weirdly calming {p} I keep leaving on my table.', 'Takip edecek desen yok, sadece ton geçişi var: masadan kaldıramadığım o {p}.', 'Macro slow-motion wave ripple pressing three interlocking gradient pieces flush.', 'Üç parçanın art arda pürüzsüzce birleştiği makro yakın çekim.'],
    ],
    [
      ['TikTok', 'Hot Take', 'Dürüst Gözlem', 'Unpopular opinion: a {p} is harder—and way more addictive—than any 1,000-piece photo puzzle.', 'Dürüst olayım: bu {p}, klasik 1000 parçalık fotoğraf puzzle’lardan hem daha zor hem daha keyifli.', 'Hold two nearly identical peach-toned pieces side by side under warm lamp light.', 'Birbirine çok yakın iki tonlu parçayı sıcak masa lambasında yan yana tut.'],
      ['Pinterest', 'Cozy Evening', 'Akşam Köşesi', 'Cozy night-in idea: wind down with a tactile {p} and zero notifications', 'Bildirimleri kapatıp akşamı yavaşlatmak için masaya kurmalık {p} köşesi', 'Warm golden-hour desk corner with tea, linen mat, and half-built color gradient.', 'Keten örtü, fincan ve yarı tamamlanmış renk geçişiyle sakin akşam kadrajı.'],
      ['TikTok & Pinterest', 'Time-Lapse', 'Zaman Atlamalı', 'Watching a {p} go from total color chaos to a seamless sunrise in 12 seconds.', 'Karışık bir yığından kusursuz gün doğumu tonlarına: 12 saniyede {p} yapımı.', 'Locked overhead tripod timelapse synced to crisp wooden click audio.', 'Sabit üst açı tripod çekimiyle baştan sona akıcı hızlandırılmış kurulum.'],
    ],
  ],
  landscape: [
    [
      ['TikTok', 'Escape Hook', 'Kaçış Hissi', 'Can’t book a cabin weekend right now, so I built this {p} piece by piece on my dining table.', 'Hafta sonu doğaya kaçamayınca mutfak masasında tek seferde şu {p} tablosunu kurdum.', 'Tight shot on pine-ridge pieces snapping together, pulling back to reveal the full valley.', 'Ağaç ve dağ detaylarından geriye doğru açılıp tüm manzarayı gösteren çekim.'],
      ['Pinterest', 'Decor Payoff', 'Dekorasyon Fikri', 'How a handmade {p} turns a quiet weekend into gallery-ready cabin wall art', 'Sakin bir hafta sonu uğraşından duvar tablosuna dönüşen el yapımı {p}', 'Vertical before/after pin: open kraft box on top, framed scenic vista on bottom.', 'Üstte açık kutu ve parçalar, altta duvarda asılı bitmiş manzara karesi.'],
      ['TikTok & Pinterest', 'Hidden Detail', 'Gizli Detay', 'Wait until you spot the tiny hidden shapes carved inside this {p} skyline.', 'Bu {p} gökyüzünün içine gizlenmiş özel kesim figürleri fark edince şaşıracaksın.', 'Lift a silhouette whimsy piece (bird or pine tree) out of the finished horizon.', 'Tamamlanmış gökyüzünden kuş veya çam figürlü tek bir parçayı parmakla kaldır.'],
    ],
    [
      ['TikTok', 'Slow Living', 'Yavaş Yaşam', 'Three nights, zero TV, and one {p}—honestly the best my living room has felt all month.', 'Üç akşam televizyonu hiç açmadık, sadece bu {p} başındaydık; evin havası değişti.', 'Warm evening lamp lighting across the wooden table as two hands fit the final sunset piece.', 'Sıcak abajur ışığında iki kişinin son gün batımı parçasını yerleştirdiği an.'],
      ['Pinterest', 'Travel Lover Gift', 'Gezgin Hediyesi', 'Thoughtful gift for hikers and travel lovers: this heirloom {p} hits different', 'Doğa ve seyahat sevenlere sıradan olmayan hediye: el kesimi {p}', 'Styled beside a vintage compass, travel journal, and kraft gift twine.', 'Not defteri, sıcak kahve ve keten ip sargılı kutusuyla yan yana kompozisyon.'],
      ['TikTok & Pinterest', 'Texture Reveal', 'Doku Yakın Çekim', 'Zoom in on the brushwork—you can’t even tell this {p} isn’t an oil painting from three feet away.', 'Yakından bakınca doku o kadar net ki, iki adım geriden bunun bir {p} olduğu anlaşılmıyor.', 'Slow macro glide at 15-degree angle catching matte pigment grain and laser seam lines.', '15 derece eğik makro kamera ile mat boya dokusu ve ince kesim çizgilerini gez.'],
    ],
    [
      ['TikTok', 'Final Piece', 'Son Parça Anı', 'That 3-second silence right before the last sky piece drops into this {p}.', 'Bu {p} tablosunda son gökyüzü parçasını koymadan önceki o 3 saniyelik sessizlik.', 'Real ambient room audio, soft wood snap, slow zoom out over full landscape.', 'Doğal oda sesi, net ahşap tık sesi ve ardından tam manzaraya yavaş geri çekilme.'],
      ['Pinterest', 'Weekend Ritual', 'Hafta Sonu Ritüeli', 'Sunday morning ritual: pour coffee, clear the table, and start a scenic {p}', 'Pazar sabahı ritüeli: kahveni al, masayı boşalt ve bu {p} ile güne başla', 'Morning window light stripes across wood grain and newly sorted horizon pieces.', 'Sabah güneşinin ahşap masaya düştüğü açıda yeni ayrılmış kenar parçaları.'],
      ['TikTok & Pinterest', 'Honest Craft', 'Usta Dokunuşu', 'Why thick wooden pieces make a {p} feel nothing like flimsy cardboard boxes.', 'Kalın ahşap kesim bir {p} eline geldiğinde ince karton yapbozlardan neden tamamen farklı duruyor?', 'Side-by-side thickness tap test showing solid wood piece standing upright on edge.', 'Kalın ahşap parçanın dik durabildiği yan profil ve masaya bırakış sesi.'],
    ],
  ],
  kid_friendly: [
    [
      ['TikTok', 'Parent Win', 'Ebeveyn Kurtarıcısı', '40 minutes of quiet, zero tablets—this chunky {p} actually held my kid’s attention.', 'Tabletsiz tam 40 dakika sakin odaklanma: bu kalın parçalı {p} gerçekten işe yaradı.', 'Natural living-room floor shot of little hands confidently matching big rounded pieces.', 'Oyun halısında minik ellerin yuvarlatılmış kalın parçaları kolayca birleştirdiği an.'],
      ['Pinterest', 'Screen-Free Play', 'Ekransız Oyun', 'Screen-free Montessori play idea: a durable {p} built for tiny hands and repeat builds', 'Ekransız Montessori oyun fikri: küçük ellere göre tasarlanmış dayanıklı {p}', 'Bright daylight nursery rug flatlay highlighting smooth rounded edges and easy-grip size.', 'Aydınlık gün ışığında pürüzsüz köşeleri ve kavranabilir kalınlığı gösteren üst çekim.'],
      ['TikTok & Pinterest', 'Durability Proof', 'Sağlamlık Testi', 'Cardboard puzzles bend on day two—here’s why we switched to a thick {p} that survives toddler energy.', 'Karton parçalar ikinci günde bükülüyor; çocuk enerjisine dayanan kalın {p} farkı burada.', 'Quick drop-and-stack demo showing solid wood pieces staying crisp with zero peeling.', 'Parçaların üst üste bırakıldığı ve hiç eğilmediğini gösteren hızlı el testi.'],
    ],
    [
      ['TikTok', 'Family Night', 'Aile Akşamı', 'Our new Friday night rule: phones in the drawer, everyone around this {p}.', 'Yeni cuma akşamı kuralımız: telefonlar çekmeceye, herkes bu {p} etrafına.', 'Warm overhead shot of parent and child hands reaching in to place animal-shaped pieces.', 'Ebeveyn ve çocuğun aynı anda figürlü parçaları yerleştirdiği sıcak üst açı çekim.'],
      ['Pinterest', 'Birthday Gift', 'Doğum Günü Hediyesi', 'The plastic-free birthday gift parents actually thank you for: a keepsake {p}', 'Ebeveynlerin gerçekten sevindiği plastiksiz doğum günü hediyesi: kalıcı bir {p}', 'Tidy cotton drawstring pouch and wooden puzzle pieces on a warm beechwood play table.', 'Bez kese içinde düzenli saklanan ahşap parçaların oyun masasında sade sunumu.'],
      ['TikTok & Pinterest', 'Hidden Shapes', 'Eğlenceli Figürler', 'Every piece in this {p} is shaped like a real animal—watch how fast kids start naming them.', 'Bu {p} içindeki her parça ayrı bir figür şeklinde; çocuklar isimlerini sayarken bırakmıyor.', 'Line up 4 playful cutout shapes on the table before dropping them into their matching slots.', '4 farklı hayvan figürlü parçayı sırayla gösterip yerlerine oturtarak aç.'],
    ],
    [
      ['TikTok', 'Real Morning', 'Sabah Rutini', 'How I actually drink my coffee hot in the morning: set out this {p} on the play table.', 'Sabah kahvemi sıcak içebilmenin yolu: oyun masasına bu {p} kutusunu bırakmak oldu.', 'Steaming mug in foreground, child happily fitting bright puzzle pieces softly in background.', 'Ön planda sıcak kahve fincanı, arka planda keyifle parça birleştiren çocuk.'],
      ['Pinterest', 'Learning Payoff', 'Gelişim Katkısı', 'Fine motor skills without worksheets: why tactile {p} sets work so well for ages 4–8', 'Çalışma kağıdı olmadan ince motor gelişimi: 4–8 yaş için dokunsal {p} önerisi', 'Clean overhead shot showing chunky piece grip scale next to a child’s hand.', 'Çocuğun eliyle parça kalınlığını net gösteren aydınlık üst açı fotoğraf.'],
      ['TikTok & Pinterest', 'Zero-Mess Storage', 'Dağınıklık Yok', 'A kids toy that cleans up in 10 seconds and looks good on the shelf? Meet this {p}.', '10 saniyede toplanıp rafta da şık duran çocuk oyunu: kendi kutusundaki bu {p}.', 'Sweep pieces smoothly into the wooden box and slide the lid shut with a crisp tap.', 'Parçaların ahşap kutuya toplanıp kapağının tek harekette kapandığı temiz çekim.'],
    ],
  ],
  botanical_wooden: [
    [
      ['TikTok', 'Craft Reveal', 'Zanaat Detayı', 'Look at the shape of each piece—this {p} hides tiny leaves, owls, and moths inside the wood.', 'Parçaların kesimine yakından bak: bu {p} içinde minik yapraklar, baykuşlar ve güveler gizli.', 'Macro focus pull lifting a laser-cut owl whimsy piece out of botanical birch wood.', 'Huş ağacı yüzeyden lazer kesim baykuş parçasını cımbızsız parmak ucuyla kaldır.'],
      ['Pinterest', 'Heirloom Gift', 'Özel Hediye', 'For the person who already has everything: a hand-finished {p} they’ll keep forever', '“Ne alsam?” dediğin kişiye yıllarca saklayacağı el işçiliği {p} hediyesi', 'Warm walnut desk flatlay with wooden box, dried eucalyptus sprig, and golden side-light.', 'Ceviz masa, ahşap kutu ve gün batımı yan ışığıyla sade hediye sunumu.'],
      ['TikTok & Pinterest', 'ASMR Wood Click', 'Ahşap Tık Sesi', 'Turn the sound up—5mm birch wood clicking together in this {p} hits way better than cardboard.', 'Sesi biraz aç: 5 mm huş ağacı parçaların bu {p} üstünde çıkardığı tık sesi kartona hiç benzemiyor.', 'Close-mic audio capture of 4 solid wooden botanical pieces snapping flush in sequence.', 'Yakın mikrofonla 4 kalın ahşap parçanın arka arkaya yerine oturuş sesi.'],
    ],
    [
      ['TikTok', 'Unboxing Moment', 'Kutu Açılışı', 'The moment you open the wooden box and smell real birch wood—here’s this {p} up close.', 'Ahşap kutuyu açtığın an gelen o taze huş kokusu: bu {p} yakından böyle duruyor.', 'Slide open the keepsake lid and pour sculpted botanical pieces onto a linen cloth.', 'Ahşap kutu kapağını kaydırıp keten örtüye dökülen figürlü parçaları çek.'],
      ['Pinterest', 'Botanical Aesthetic', 'Botanik Estetik', 'Cottagecore table centerpiece: a {p} that looks like pressed botanical art', 'Kurutulmuş bitki tablosu gibi duran, masaya sıcaklık katan {p}', 'Overhead golden-hour Pin with pressed botanicals, warm brass scissors, and finished puzzle.', 'Sıcak gün batımı ışığında bitkisel illüstrasyonlu tamamlanmış üst açı kare.'],
      ['TikTok & Pinterest', 'Anniversary Idea', 'Yıldönümü Fikri', 'Date night at home that doesn’t end in scrolling: pour two drinks and build this {p}.', 'Evde ekran başında bitmeyen akşam planı: iki içecek koyup şu {p} başına geçmek.', 'Two pairs of hands working from opposite edges under warm evening table lamp.', 'İki kişinin masanın iki ucundan aynı anda parçaları birleştirdiği akşam sahnesi.'],
    ],
    [
      ['TikTok', 'No Straight Edges', 'Düz Kenar Yok', 'Try finding the corner pieces first… spoiler: this {p} doesn’t play by normal puzzle rules.', 'Önce köşe parçalarını ayırayım diyorsan sürpriz var: bu {p} klasik kurallarla oynamıyor.', 'Show organic scalloped outer border pieces fanning across dark walnut wood.', 'Düz çizgi yerine organik kıvrımlı dış kenar parçalarını masaya yayarak göster.'],
      ['Pinterest', 'Slow Gift Guide', 'Anlamlı Hediye', 'Meaningful handmade gift idea for moms, plant lovers, and quiet-evening fans: {p}', 'Anneye, bitki sevenlere ve sakin akşam tutkunlarına el yapımı hediye: {p}', 'Vertical sunlit portrait showing gift box open next to finished botanical centerpiece.', 'Hediye kutusu ve tamamlanmış botanik desenin bir arada durduğu dikey kare.'],
      ['TikTok & Pinterest', 'Real Detail', 'Gerçek Detay', 'Why laser-cut birch pieces lock together tight enough to lift the whole {p} off the table.', 'Lazer kesim ahşap parçalar o kadar sıkı oturuyor ki, bu {p} bittiğinde tek parça kalkabiliyor.', 'Gentle edge-lift demo showing precision fit with zero loose cardboard wobble.', 'Tamamlanmış köşeden hafifçe kaldırıp kesim hassasiyetini gösteren yakın çekim.'],
    ],
  ],
  pet_portrait: [
    [
      ['TikTok', 'Reaction Hook', 'Tepki Anı', 'I turned my friend’s dog into a {p}—wait until they realize whose ears they just assembled.', 'Arkadaşımın köpeğini {p} yaptırdım; hangi kulakları birleştirdiğini fark ettiği an paha biçilmez.', 'Start on half-built furry ears, cut quickly to the real pet sitting beside the table.', 'Yarı tamamlanmış kulak parçalarından hemen masanın yanındaki gerçek evcil hayvana kes.'],
      ['Pinterest', 'Personal Gift', 'Kişisel Hediye', 'The most personal pet-lover gift on Etsy: turning one phone photo into a wooden {p}', 'Tek bir telefon fotoğrafından ömürlük hediyeye: ahşap kesimli {p}', 'Side-by-side Pin: phone camera roll photo on left, laser-cut wooden portrait puzzle on right.', 'Solda telefon fotoğrafı, sağda ahşap kesim portre puzzle yan yana gösterim.'],
      ['TikTok & Pinterest', 'Hidden Paw Pieces', 'Pati Parçaları', 'Look closely at this {p}—even the individual pieces are cut into tiny paws and bones.', 'Bu {p} detayına yakından bak: içindeki parçalar bile minik pati ve kemik şeklinde kesilmiş.', 'Lift a paw-shaped wooden piece out of the portrait center under warm raking light.', 'Portrenin ortasından pati şeklindeki ahşap parçayı yavaşça kaldırarak göster.'],
    ],
    [
      ['TikTok', 'Keepsake Story', 'Anı Hediyesi', 'When a regular framed photo doesn’t feel like enough, a {p} makes the memory interactive.', 'Sıradan bir çerçeve az geldiğinde, o anıyı parça parça kurduran bir {p} bambaşka duruyor.', 'Slow hands placing the final eye/nose highlight piece on a custom portrait.', 'Portredeki son yüz detayını yerleştiren sakin yakın el çekimi.'],
      ['Pinterest', 'Gift Save', 'Hediye Listesi', 'Save this for their birthday: a keepsake {p} made straight from your favorite photo', 'Doğum günü için kaydet: en sevdiğin fotoğraftan hazırlanan {p}', 'Clean neutral tabletop flatlay with kraft ribbon box and custom portrait preview.', 'Keten kurdeleli kutusu ve tamamlanmış portreyle sade üst açı çekim.'],
      ['TikTok & Pinterest', 'Before & After', 'Öncesi / Sonrası', 'From camera-roll snapshot to heirloom tabletop keepsake: watching this {p} come together.', 'Telefon galerisindeki o kareden el yapımı masalık anıya: bu {p} böyle hayat buluyor.', 'Quick match-cut from printed photo card to matching finished wooden puzzle.', 'Fotoğraf kartından aynı açıdaki bitmiş ahşap puzzle’a hızlı eşleşen kesme.'],
    ],
    [
      ['TikTok', 'Pet Owner Humor', 'Samimi Esprili', 'Tell me you’re obsessed with your cat without telling me—I’ll go first with this {p}.', 'Evdeki patiliye ne kadar düşkün olduğunu söylemeden göster: ben bu {p} ile başlıyorum.', 'Pan from finished portrait straight up to the unimpressed cat sitting on the box lid.', 'Bitmiş portreden kutu kapağının üstünde oturan kediye yumuşak kamera kaydırması.'],
      ['Pinterest', 'Holiday Prep', 'Özel Gün Fikri', 'One-of-a-kind anniversary or holiday gift: why a wooden {p} beats another mug', 'Kupa ve standart hediyeler yerine gerçekten hatırlanacak fikir: ahşap kesim {p}', 'Warm festive-neutral vignette showing engraved box lid and portrait detail.', 'İsim kazımalı kutu kapağı ve net baskılı portre detayı.'],
      ['TikTok & Pinterest', 'Color & Wood', 'Baskı Kalitesi', 'No glossy glare, no peeling paper—UV-printed straight onto wood so this {p} lasts for years.', 'Parlama yok, kalkan kağıt yok: doğrudan ahşaba baskılı bu {p} yıllarca ilk günkü gibi kalıyor.', 'Tilt finished puzzle gently toward window light showing matte UV wood finish.', 'Pencere ışığında mat ahşap baskı yüzeyini hafifçe eğerek göster.'],
    ],
  ],
  challenge: [
    [
      ['TikTok', 'Dare Hook', 'Meydan Okuma', 'Every edge piece is a lie—would you survive this {p} without giving up on night one?', 'Kenar parçalarının hiçbiri düz değil: ilk akşamdan pes etmeden bu {p} biter mi dersin?', 'Show 5 wildly irregular geometric pieces failing to form a straight border.', 'Düz kenar oluşturmayan 5 farklı karmaşık parçayı üst açıdan göster.'],
      ['Pinterest', 'Puzzle Pro Gift', 'Usta Seviye Hediye', 'Gift for the friend who finishes 1,000-piece puzzles in one sitting: this {p}', '1000 parçayı tek oturuşta bitiren arkadaşı bile durduracak hediye: bu {p}', 'Moody dark tabletop lighting emphasizing intricate labyrinth-like interlocking cuts.', 'Koyu ahşap masada labirent gibi kesim çizgilerini öne çıkaran yan ışık çekimi.'],
      ['TikTok & Pinterest', 'Progress Log', 'Süreç Günlüğü', 'Hour 1 vs. Hour 4 on this {p}—the moment the hidden pattern finally clicks in your head.', 'Bu {p} başında 1. saat ve 4. saat farkı: gizli mantığı çözdüğün an her şey akmaya başlıyor.', 'Quick two-beat time stamp jump from scattered clusters to interlocking core.', 'Dağınık kümelerden birleşen merkez desene iki adımlı hızlı süreç geçişi.'],
    ],
    [
      ['TikTok', 'Brain Teaser', 'Zihin Egzersizi', 'Zero picture reference, false corners, and wild cuts—this {p} humbled our whole house.', 'Referans görsel yok, sahte köşeler var: bu {p} tüm evin özgüvenini sıfırladı.', 'Close-up rotating a deceptive corner-shaped piece that actually belongs in the center.', 'Köşe sanılan ama aslında merkeze ait olan aldatıcı parçayı elinde çevir.'],
      ['Pinterest', 'Game Night', 'Oyun Gecesi', 'Next-level game night challenge: team up against an irregular-cut {p}', 'Klasik kutu oyunlarına ara: ekipçe başına oturmalık {p} gecesi', 'Overhead flatlay of sleek wooden puzzle box, timer, and intricate loose pieces.', 'Ahşap kutu, zamanlayıcı ve karmaşık parçaların düzenli üst açı kompozisyonu.'],
      ['TikTok & Pinterest', 'Precision ASMR', 'Hassas Kesim', 'It took 20 minutes just to find this one fit—and the click on this {p} was worth every second.', 'Tek bir parçayı bulmak 20 dakika sürdü ama bu {p} üzerinde yerine oturduğu an her şeye değdi.', 'Tight macro shot sliding an odd geometric key piece cleanly into place.', 'Asimetrik kilit parçasının boşluğa tam oturduğu net makro çekim.'],
    ],
    [
      ['TikTok', 'Duels & Bets', 'İddia Kancası', 'Send this to someone who says puzzles are too easy—hand them this {p} and start a timer.', '“Puzzle çok kolay” diyen arkadaşına gönder: eline şu {p} kutusunu ver ve kronometreyi başlat.', 'Tap a stopwatch next to the spilled intricate puzzle pieces on frame one.', 'İlk karede dağınık parçaların yanında kronometreyi başlatarak gir.'],
      ['Pinterest', 'Collector Piece', 'Koleksiyonluk', 'Collector-grade {p}: precision laser-cut geometry built for serious puzzlers', 'Koleksiyonluk {p}: gerçek yapboz tutkunları için hassas geometrik kesim', 'Crisp raking light highlighting fractal cut lines across dark-toned wood.', 'Koyu ahşap üstünde geometrik lazer kesim çizgilerini vurgulayan raking ışık.'],
      ['TikTok & Pinterest', 'Satisfying Payoff', 'Büyük Final', 'No glue needed—watch this finished {p} hold together after three days of pure stubbornness.', 'Yapıştırıcı bile gerekmiyor: üç günlük inadın sonunda tamamlanan bu {p} taş gibi duruyor.', 'Pick up the completed challenge puzzle softly from both sides to reveal clean interlock.', 'İki yanından tutup bütün halinde duran bitmiş puzzle’ı hafifçe kaldır.'],
    ],
  ],
};

const TYPE_MATCHERS: Record<PuzzleHookTypeId, RegExp> = {
  gradient: /(gradient|ombre|renk)/i,
  landscape: /(landscape|mountain|manzara)/i,
  kid_friendly: /(kid|child|çocuk|cocuk)/i,
  pet_portrait: /(pet|dog|cat|portrait|portre)/i,
  challenge: /(impossible|challenge|zor)/i,
  botanical_wooden: /(botanical|wood|wooden|ahşap)/i,
};

export const getPuzzleHookTypeMeta = (id: PuzzleHookTypeId): PuzzleHookTypeMeta =>
  PUZZLE_HOOK_TYPES.find((t) => t.id === id) ?? PUZZLE_HOOK_TYPES[0];

export function inferPuzzleHookTypeFromProject(projectTitle?: string | null, concept?: string | null): PuzzleHookTypeId {
  const s = `${projectTitle ?? ''} ${concept ?? ''}`.toLowerCase();
  if (!s.trim()) return 'gradient';
  if (/(gradient|ombre|rainbow|color flow|renk geç|pastel)/i.test(s)) return 'gradient';
  if (/(kid|child|toddler|montessori|çocuk|cocuk|bebek)/i.test(s)) return 'kid_friendly';
  if (/(pet|dog|cat|portrait|köpek|kedi|portre|kişiye özel)/i.test(s)) return 'pet_portrait';
  if (/(landscape|mountain|sunset|forest|ocean|manzara|dağ|doğa)/i.test(s)) return 'landscape';
  if (/(impossible|clear|hard|challenge|fractal|zor|şeffaf)/i.test(s)) return 'challenge';
  if (/(botanical|floral|wood|wooden|ahşap|botanik|lazer)/i.test(s)) return 'botanical_wooden';
  return 'gradient';
}

export function resolveHookProductLabel(params: {
  puzzleType: PuzzleHookTypeId;
  language: HookLanguage;
  productTitle?: string | null;
  customFocus?: string | null;
}): string {
  const { puzzleType, language, productTitle, customFocus } = params;
  const meta = getPuzzleHookTypeMeta(puzzleType);
  const customClean = (customFocus ?? '').replace(/\s+/g, ' ').trim();
  if (customClean.length >= 2) return customClean.slice(0, 64);

  const cleaned = ((productTitle ?? '').trim().split(/[|—–/•]/)[0] ?? '').replace(/\s+/g, ' ').trim();
  if (cleaned && TYPE_MATCHERS[puzzleType].test(cleaned) && cleaned.length >= 4 && cleaned.length <= 48) {
    return cleaned.toLowerCase();
  }
  return language === 'tr' ? meta.defaultProductTr : meta.defaultProductEn;
}

export function generatePuzzleHooks(input: GeneratePuzzleHooksInput): GeneratePuzzleHooksResult {
  const puzzleType: PuzzleHookTypeId = PUZZLE_HOOK_TYPES.some((t) => t.id === input.puzzleType) ? input.puzzleType : 'gradient';
  const language: HookLanguage = input.language === 'tr' ? 'tr' : 'en';
  const packs = HOOK_LIBRARY[puzzleType];
  const variationCount = packs.length;
  const variationIndex = (((input.variationIndex ?? 0) % variationCount) + variationCount) % variationCount;
  const resolvedProduct = resolveHookProductLabel({ puzzleType, language, productTitle: input.productTitle, customFocus: input.customFocus });

  const hooks = packs[variationIndex].map(([channel, angleEn, angleTr, enTpl, trTpl, cueEn, cueTr], idx): GeneratedHookItem => ({
    id: `${puzzleType}-${language}-v${variationIndex}-${idx}`,
    index: idx + 1,
    channel,
    angle: language === 'tr' ? angleTr : angleEn,
    headline: (language === 'tr' ? trTpl : enTpl).replace(/\{p\}/g, resolvedProduct),
    visualCue: language === 'tr' ? cueTr : cueEn,
    puzzleType,
    language,
  })) as [GeneratedHookItem, GeneratedHookItem, GeneratedHookItem];

  return { puzzleType, language, resolvedProduct, variationIndex, variationCount, hooks };
}

export const isValidPuzzleHookType = (value: unknown): value is PuzzleHookTypeId =>
  typeof value === 'string' && PUZZLE_HOOK_TYPES.some((t) => t.id === value);

export function buildAiHookSystemInstruction(params: { language: HookLanguage; voiceProfile?: ProjectVoiceProfile | null }): string {
  const langRule = params.language === 'tr'
    ? 'Tüm kanca başlıklarını (headline), açıları (angle) ve görsel ipuçlarını (visualCue) doğal, gündelik, klişesiz Türkçe yaz.'
    : 'Write all 3 hook headlines, angles, and opening visual cues in natural, everyday, zero-cliché English tailored for Pinterest & TikTok shoppers.';
  return [
    buildVoiceDirectiveBlock(params.voiceProfile), '',
    'Sen Pinterest ve TikTok için ürün odaklı, yüksek kaydetme ve izlenme getiren viral açılış kancaları yazan bir içerik yönetmenisin.',
    'Tam 3 benzersiz kanca üret: 1. kanca TikTok, 2. kanca Pinterest, 3. kanca TikTok & Pinterest için olsun.',
    'Her kanca 1–2 cümlelik akıcı, somut, merak uyandıran ve reklam kokmayan bir başlık olmalı.',
    langRule, 'Yalnızca istenen JSON şemasında yanıt ver.',
  ].join('\n');
}

export function buildAiHookUserPrompt(params: {
  puzzleType: PuzzleHookTypeId; language: HookLanguage; productTitle: string;
  concept?: string; customFocus?: string; materialNotes?: string; lightingMood?: string;
}): string {
  const meta = getPuzzleHookTypeMeta(params.puzzleType);
  const resolvedProduct = resolveHookProductLabel(params);
  return [
    `Puzzle Türü: ${meta.label} (${meta.trLabel})`,
    `Hedef Ürün Odağı: ${resolvedProduct}`,
    `Proje Başlığı: ${params.productTitle || '—'}`,
    params.concept ? `Proje Konsepti: ${params.concept}` : '',
    params.materialNotes ? `Ürün Malzemesi: ${params.materialNotes}` : '',
    params.lightingMood ? `Işık / Atmosfer: ${params.lightingMood}` : '',
    `Çıktı Dili: ${params.language === 'tr' ? 'Türkçe' : 'English'}`,
    '', 'Bu ürüne özel, birbirinden tamamen farklı 3 viral Pinterest/TikTok açılış kancası ve her biri için 1 cümlelik ilk kare görsel çekim yönlendirmesi üret.',
  ].filter(Boolean).join('\n');
}

export function normalizeAiHooksResponse(raw: unknown, params: { puzzleType: PuzzleHookTypeId; language: HookLanguage }): GeneratedHookItem[] {
  const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const list = Array.isArray(rec.hooks) ? rec.hooks : [];
  const defaults: HookChannel[] = ['TikTok', 'Pinterest', 'TikTok & Pinterest'];
  const items: GeneratedHookItem[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < list.length && items.length < 3; i += 1) {
    const e = list[i] && typeof list[i] === 'object' ? (list[i] as Record<string, unknown>) : {};
    const headline = String(e.headline ?? '').replace(/^["“”'‘’]+|["“”'‘’]+$/g, '').replace(/\s+/g, ' ').trim().slice(0, 220);
    if (headline.length < 12 || seen.has(headline.toLowerCase())) continue;
    seen.add(headline.toLowerCase());
    const rc = String(e.channel ?? '').trim();
    const channel: HookChannel = rc === 'TikTok' || rc === 'Pinterest' || rc === 'TikTok & Pinterest' ? rc : defaults[items.length] ?? 'TikTok & Pinterest';
    items.push({
      id: `ai-${params.puzzleType}-${params.language}-${Date.now()}-${items.length}`,
      index: items.length + 1,
      channel,
      angle: String(e.angle ?? '').replace(/\s+/g, ' ').trim().slice(0, 36) || (params.language === 'tr' ? 'Özgün Kanca' : 'Fresh Angle'),
      headline,
      visualCue: String(e.visualCue ?? '').replace(/\s+/g, ' ').trim().slice(0, 180) || (params.language === 'tr' ? 'İlk 2 saniyede ürünün en dikkat çekici dokusunu yakın çekimle aç.' : 'Open with a crisp 2-second close-up highlighting the product texture.'),
      puzzleType: params.puzzleType,
      language: params.language,
    });
  }
  return items;
}
