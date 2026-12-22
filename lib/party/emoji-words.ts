// The emoji on Emoji Telephone's phone keyboard, each with the everyday words that should find it:
// the phone searches them, and the server draws a phrase from them when a player's phone falls
// asleep. The first word is what the emoji mostly means, and ranks highest. Pure data and
// functions, so it's safe on both sides.

export type EmojiGroup = { label: string; icon: string; emojis: string[] };

/** label, icon, words that match the whole group, then "emoji word word…" entries. */
const RAW: [label: string, icon: string, tags: string, entries: string][] = [
  ['Faces', '😀', 'face faces feeling emotion', `
😀 happy grin smile|😂 laugh laughing crying funny lol joke tears|🤣 laughing rofl hilarious laugh funny|😊 smile happy blush pleased shy|😍 love heart eyes crush gorgeous|🥰 loved love adore hearts|😘 kiss kissing blow|😎 cool sunglasses awesome|🤓 nerd geek glasses smart|🧐 monocle fancy inspect curious posh|🤔 thinking think wonder hmm confused|🤨 suspicious doubt eyebrow really|😐 neutral meh blank awkward|🙄 eyeroll bored annoyed whatever|😏 smirk smug flirt sly|😴 sleep sleeping tired asleep nap snore|🤤 drool hungry yummy delicious|😷 mask sick ill virus covid flu|🤒 fever sick ill thermometer|🤢 nauseous sick gross disgusting queasy|🤮 vomit puke sick throw|🥵 hot sweating heat overheated|🥶 cold freezing frozen chilly|🥴 drunk dizzy woozy tipsy|😵 dizzy dead knocked faint|🤯 mind blown shocked explode amazed|🤠 cowboy western yeehaw rodeo|🥳 party celebrate birthday celebration|😕 confused unsure disappointed lost|😟 worried worry concerned nervous|😮 surprised wow gasp surprise|😲 astonished shocked amazed|😳 embarrassed flushed awkward blush|🥺 pleading begging please puppy beg|😢 sad cry tear upset unhappy|😭 crying sobbing sad cry bawling|😱 scream scared terrified fear horror afraid screaming|😤 frustrated huff proud determined|😡 angry mad rage furious|🤬 swearing swear curse angry rude|😈 evil devil naughty mischief demon|💀 skull dead death die skeleton|☠️ poison death pirate skull danger|💩 poop poo crap toilet|🤡 clown fool circus silly|👹 ogre monster demon beast|👻 ghost haunted spooky haunting|👽 alien aliens ufo space extraterrestrial|🤖 robot machine android bot ai|🎃 pumpkin halloween lantern october|😺 happy cat kitty|🙈 monkey shy hide blind embarrassed|🙉 monkey deaf hear ignore|🙊 monkey secret oops mute`],
  ['People', '🧑', 'person people human', `
👶 baby infant newborn child|🧒 child kid young|👦 boy son kid|👧 girl daughter kid|🧑 person human someone adult|👨 man dad guy father husband boss|👩 woman mom lady mother wife|🧓 old elder senior|👴 grandpa old grandfather man|👵 grandma old grandmother granny woman|👮 police cop officer arrest|🕵️ detective spy investigate mystery|💂 guard soldier london palace|👷 builder construction worker|🤴 prince king royal|👸 princess queen royal|👰 bride wedding marry dress|🤵 groom wedding tuxedo waiter|🎅 santa christmas claus|🦸 superhero hero super|🦹 villain supervillain bad|🧙 wizard magic witch gandalf merlin|🧚 fairy wings tinkerbell|🧛 vampire dracula blood|🧜 mermaid merman sea|🧞 genie wish lamp|🧟 zombie undead|👨‍🍳 chef cook cooking kitchen|👩‍⚕️ doctor nurse medical medicine|👨‍🚀 astronaut space nasa|👩‍🚒 firefighter fire fireman|👨‍🎤 singer rockstar rock rapper star|👩‍🏫 teacher school lesson class|👨‍🌾 farmer farm|💃 dance dancing dancer woman tango|🕺 dance dancing disco man|🏃 run running runner race hurry chase late|🚶 walk walking walker stroll|🧘 yoga meditate calm zen|🏋️ gym weights lifting workout strong|🤸 gymnast cartwheel flip|🏊 swim swimming swimmer|🚴 cycling cyclist bike|👫 couple date pair boyfriend girlfriend|👪 family parents kids|💑 couple love romance relationship|🙋 hand raise question volunteer hi|🤷 shrug dunno unknown whatever|🙏 pray please thanks praying hope|👋 wave hello bye goodbye hi hail|👍 good yes thumbs like ok liking|👎 bad no thumbs dislike boo|👏 clap applause bravo|🙌 hooray praise celebrate hands winning|💪 strong muscle power gym bicep|🦵 leg kick knee|👀 eyes look see watch looking|👂 ear hear listen|👃 nose smell sniff|👄 mouth lips kiss talk|🧠 brain smart think mind clever|🦷 tooth teeth dentist|👣 footprints feet walk steps follow bigfoot|🧌 troll ogre shrek bigfoot monster|👽 alien aliens ufo space`],
  ['Animals', '🐶', 'animal animals creature pet zoo', `
🐶 dog puppy pet dogs|🐱 cat kitten pet kitty|🐭 mouse rat|🐹 hamster pet guinea|🐰 rabbit bunny easter|🦊 fox sly|🐻 bear grizzly teddy|🐼 panda bear china|🐨 koala australia|🐯 tiger|🦁 lion king jungle|🐮 cow milk moo|🐷 pig oink pork|🐸 frog toad ribbit|🐵 monkey ape chimp|🐔 chicken hen cluck|🐧 penguin antarctica tuxedo|🐦 bird tweet|🦆 duck quack|🦅 eagle bird america|🦉 owl wise night|🦇 bat vampire batman|🐺 wolf howl werewolf|🐗 boar pig wild|🐴 horse pony|🦄 unicorn magical horse|🐝 bee honey buzz sting|🐛 bug caterpillar worm insect|🦋 butterfly wings|🐌 snail slow slug|🐞 ladybug beetle bug|🐜 ant insect|🕷️ spider web|🦂 scorpion sting|🐢 turtle tortoise slow|🐍 snake python|🦎 lizard gecko reptile|🦖 dinosaur trex rex jurassic|🦕 dinosaur brontosaurus longneck|🐙 octopus tentacles|🦑 squid tentacles|🦐 shrimp prawn|🦀 crab pinch|🐡 blowfish puffer fish|🐠 fish tropical nemo|🐟 fish fishing|🐬 dolphin flipper|🐳 whale spout|🦈 shark jaws bite|🐊 crocodile alligator croc|🐅 tiger cat stripes|🦓 zebra stripes|🦍 gorilla kong ape bigfoot|🐘 elephant trunk|🦛 hippo|🦒 giraffe tall neck|🐪 camel desert hump|🦘 kangaroo australia jump hop|🐑 sheep wool lamb|🐐 goat|🦌 deer reindeer bambi moose|🐕 dog walk puppy|🐈 cat kitty|🐓 rooster chicken|🦃 turkey thanksgiving|🦚 peacock feathers|🦜 parrot bird pirate|🦢 swan bird elegant|🐁 mouse rat|🐿️ squirrel chipmunk nut|🦔 hedgehog spiky|🦝 raccoon trash bandit|🪿 goose geese honk|🐄 cow cattle farm|🦭 seal|🦫 beaver dam|🦬 bison buffalo|🦤 dodo extinct`],
  ['Nature', '🌳', 'nature outside plant weather', `
🌵 cactus desert prickly|🎄 christmas tree xmas|🌲 tree pine forest woods|🌳 tree park forest|🌴 palm tree tropical island vacation|🌱 plant seedling grow sprout|🌿 herb leaf plant|☘️ clover irish shamrock|🍀 lucky luck clover irish|🍁 maple leaf canada autumn fall|🍂 leaves autumn fall|🍄 mushroom fungus toadstool|🌷 tulip flower spring|🌹 rose flower romance valentine|🥀 dead flower wilted dying|🌺 flower hawaii hibiscus|🌸 blossom cherry flower spring|🌼 daisy flower|🌻 sunflower flower|🌞 sun sunny morning day|🌝 moon full|🌚 moon dark creepy|🌙 moon night crescent sleep evening|⭐ star favorite|🌟 star glowing shine|✨ sparkles magic shiny clean stars|⚡ lightning electric power zap fast shock|☄️ comet meteor asteroid|💥 explosion boom bang crash explode|🔥 fire hot burning burn flame lit|🌪️ tornado storm twister|🌈 rainbow pride colors|☀️ sun sunny summer hot day|⛅ cloudy sun cloud|☁️ cloud cloudy sky|🌧️ rain rainy|⛈️ storm thunder thunderstorm|🌩️ lightning storm thunder|❄️ snow cold winter snowflake frozen ice freeze|☃️ snowman snow winter|⛄ snowman winter frosty|🌬️ wind blow blowing windy|💨 fast wind fart speeding dash gas air|💧 drop water drip|💦 sweat splash water wet|🌊 wave ocean sea surf water tsunami|🌍 earth world globe planet|🪐 planet saturn space|🌋 volcano lava erupt|🏔️ mountain snow climb everest|🏝️ island beach tropical vacation|🏜️ desert sand dry|🌑 dark moon night black darkness`],
  ['Food', '🍔', 'food eat eating meal hungry lunch dinner', `
🍏 apple green fruit|🍎 apple red fruit teacher|🍐 pear fruit|🍊 orange tangerine fruit|🍋 lemon sour fruit|🍌 banana fruit|🍉 watermelon melon fruit summer|🍇 grapes wine fruit|🍓 strawberry fruit berry|🍒 cherry cherries fruit|🍑 peach butt fruit|🥭 mango fruit|🍍 pineapple fruit|🥥 coconut fruit|🥝 kiwi fruit|🍅 tomato ketchup|🍆 eggplant aubergine|🥑 avocado guacamole|🥦 broccoli vegetable|🥕 carrot vegetable|🌽 corn vegetable|🌶️ spicy pepper chili hot|🥒 cucumber pickle|🥔 potato|🧅 onion|🧄 garlic|🥐 croissant france pastry breakfast|🥖 bread baguette france|🍞 bread toast loaf toaster|🥨 pretzel|🧀 cheese|🥚 egg eggs|🍳 cooking fried egg breakfast cook pan|🥞 pancakes breakfast|🧇 waffle breakfast|🥓 bacon breakfast|🍗 chicken drumstick meat|🍖 meat bone ribs|🌭 hotdog sausage|🍔 burger hamburger mcdonalds|🍟 fries chips french|🍕 pizza|🥪 sandwich lunch|🌮 taco mexican tacos|🌯 burrito wrap mexican|🥗 salad healthy diet|🍝 spaghetti pasta italian|🍜 noodles ramen soup|🍲 stew soup pot dinner|🍣 sushi japan fish|🍤 shrimp tempura|🍙 rice japan|🍚 rice bowl|🥟 dumpling|🍦 icecream cream cone ice|🍩 donut doughnut|🍪 cookie biscuit|🎂 birthday cake|🍰 cake dessert slice|🧁 cupcake muffin|🍫 chocolate candy|🍬 candy sweet|🍭 lollipop candy sweet|🍿 popcorn movie cinema|☕ coffee tea cafe morning|🍵 tea green|🥤 soda drink straw cup|🍺 beer pub drink|🍷 wine drink|🍸 cocktail martini bar drink|🍾 champagne celebrate|🥛 milk glass|🧂 salt salty|🧈 butter|🫖 teapot tea`],
  ['Places', '🚗', 'place travel transport vehicle building', `
🚗 car drive driving auto parking uber|🚕 taxi cab uber hail|🚙 car suv jeep|🚌 bus school|🚎 trolley bus|🏎️ race racing car fast formula speeding|🚓 police car cop ticket|🚑 ambulance hospital emergency|🚒 fire truck firetruck|🚚 truck delivery moving|🚜 tractor farm|🛵 scooter moped|🏍️ motorcycle motorbike biker|🚲 bike bicycle cycle|🛴 scooter kick|🚂 train steam engine|🚆 train railway|🚇 subway metro underground|🚁 helicopter chopper|✈️ plane airplane flight fly travel vacation|🛩️ plane jet small|🚀 rocket space launch moon|🛸 ufo alien abduction spaceship abducting saucer|⛵ sailboat boat sail|🚤 speedboat boat|🛳️ ship cruise titanic|⚓ anchor ship navy|🚦 traffic light stop|🗺️ map treasure world|🗽 liberty york america statue|🗼 tower eiffel paris|🏰 castle medieval disney|🏯 castle japan|🏟️ stadium arena sports|🎡 ferris wheel fair|🎢 rollercoaster coaster theme|🎠 carousel merry horse|⛲ fountain|⛺ tent camping camp|🏠 house home|🏡 house garden home yard|🏢 office building work job|🏥 hospital sick doctor|🏦 bank money|🏨 hotel stay|🏫 school class|⛪ church|🕌 mosque|🏛️ museum government court mayor politics|🌆 city sunset skyline|🌃 city night|🌉 bridge night|🏖️ beach sand holiday vacation umbrella|🏕️ camping campsite tent|🛤️ railway tracks|🗻 mountain fuji|🅿️ parking lot park|🗳️ vote election ballot mayor president|💒 wedding chapel marry|🏗️ construction crane building`],
  ['Fun', '⚽', 'fun sport sports game hobby music', `
⚽ soccer football ball|🏀 basketball ball|🏈 football american nfl|⚾ baseball ball|🎾 tennis ball|🏐 volleyball ball|🏉 rugby ball|🎱 pool billiards|🏓 pingpong table tennis|🏸 badminton|🏒 hockey ice|⛳ golf hole|🏹 bow arrow archery|🎣 fishing fish catch hook|🥊 boxing fight fighting punch battle|🥋 karate judo martial|⛸️ skating ice skate|🎿 ski skiing|🛷 sled sledge|🏂 snowboard snowboarding|🏆 trophy winning win winner champion|🥇 gold medal first winner winning|🎖️ medal military hero|🎪 circus tent|🎭 theater drama acting mask|🎨 art paint painting artist|🎬 movie film action director|🎤 microphone sing karaoke rap singing|🎧 headphones music dj listen|🎼 music score song|🎹 piano keyboard|🥁 drum drums|🎷 saxophone jazz|🎺 trumpet|🎸 guitar rock band|🎻 violin|🎲 dice gamble luck board|♟️ chess pawn|🎯 target bullseye darts aim|🎳 bowling|🎮 videogame gaming controller game|🕹️ joystick arcade|🧩 puzzle jigsaw piece|🎰 casino slot gambling vegas|🎁 gift present birthday|🎈 balloon birthday|🎉 party celebrate confetti tada|🎊 confetti party|🎀 bow ribbon|🎆 fireworks|🎇 sparkler fireworks|🧨 dynamite firecracker|🎟️ ticket admission|🃏 cards joker poker playing|🎫 ticket concert ticket`],
  ['Things', '💡', 'thing object stuff', `
⌚ watch time|📱 phone mobile text cell iphone|💻 laptop computer internet|⌨️ keyboard type|🖥️ computer desktop screen|🖨️ printer print|💾 save disk floppy|📷 camera photo picture|📸 photo camera selfie flash|📹 video camera record|🎥 movie camera film|📺 tv television|📻 radio|⏰ alarm clock wake waking late time|⌛ hourglass time wait waiting|📡 satellite antenna signal wifi|🔋 battery power charge|🔌 plug electric|💡 idea light bulb|🔦 flashlight torch|🕯️ candle|💸 money spend expensive rent bill|💵 money cash dollar rent|💰 money rich bag|💳 credit card pay shopping|💎 diamond gem jewel|⚖️ justice law scales judge|🔧 wrench fix tool|🔨 hammer build tool|🛠️ tools fix repair|⛏️ pickaxe mine dig|🔩 bolt screw|⚙️ gear settings machine|🧲 magnet attract|🔫 gun water shoot|💣 bomb explode|🔪 knife cut kill stab|🗡️ sword dagger|⚔️ swords battle fight war fighting|🛡️ shield protect|🔮 crystal future fortune|💊 pill medicine drug|💉 needle vaccine injection syringe|🩹 bandage hurt|🧬 dna science|🔬 microscope science lab|🔭 telescope stars|🧹 broom sweep witch clean|🧻 toilet paper|🚽 toilet bathroom|🛁 bath bathtub|🧼 soap wash clean|🔑 key unlock|🗝️ key old secret|🚪 door open exit|🛏️ bed sleep bedroom|🛋️ couch sofa|🪑 chair seat sit|🧸 teddy bear toy|🖼️ picture painting frame|🛒 shopping cart supermarket|👓 glasses nerd|🕶️ sunglasses cool|👔 tie shirt boss work|👕 shirt tshirt|👖 pants jeans|🧣 scarf|🧤 gloves|🧥 coat jacket|👗 dress|👙 bikini swimsuit|👠 heels shoe|👟 sneaker shoe run|👑 crown king queen royal|🎩 hat magician tophat|🎓 graduation university graduate|💄 lipstick makeup|💍 ring wedding engaged marry diamond proposal|💼 briefcase work business job|🎒 backpack school bag|☂️ umbrella rain|📚 books library study|📖 book read story|✏️ pencil write|✂️ scissors cut|📌 pin|📎 paperclip clip|🔒 lock locked secret stuck|📦 box package delivery|✉️ letter mail email envelope|📝 note write paper list|🗑️ trash garbage bin|🪥 toothbrush teeth brush|📶 wifi signal internet bars|🕒 clock three time oclock|🧯 extinguisher fire|🪤 trap mouse|🛸 ufo spaceship`],
  ['Symbols', '❤️', 'symbol sign', `
❤️ love heart red|🧡 heart orange|💛 heart yellow|💚 heart green|💙 heart blue|💜 heart purple|🖤 heart black|🤍 heart white|💔 heartbreak broken breakup sad|❣️ heart exclamation|💕 hearts love falling|💯 hundred perfect score|💢 anger angry|💬 talk chat speech message say arguing|💭 thought think dream|💤 sleep snore zzz tired|🔔 bell ring notification|🎵 music song note|➕ plus add more|➖ minus less subtract|✖️ multiply times|➗ divide|❓ question what why|❗ important exclamation|‼️ exclamation shout|⁉️ what surprise question|⚠️ warning danger careful|🚫 no forbidden banned not never|⛔ stop entry no|❌ wrong no x cross not|⭕ circle right|✅ yes correct done check|✔️ check tick yes right|♻️ recycle reuse|⚛️ atom science|☮️ peace hippie|☯️ balance yin yang|🆗 ok okay|🆒 cool|🆕 new|🆘 help sos emergency|🔝 top best|🔙 back return|🔜 soon next|🔄 repeat again swap|➡️ right next then|⬅️ left before|⬆️ up|⬇️ down|↩️ return back|🔀 shuffle mix random|🔁 repeat loop again|▶️ play start|⏸️ pause|⏩ fast forward|⏪ rewind past|🔊 loud volume noise|🔇 mute quiet silent|💲 dollar price money|🏁 finish race end|🚩 flag red warning|🏳️ surrender white flag|🏴 flag black|🏳️‍🌈 pride rainbow gay|🏴‍☠️ pirate pirates ship|0️⃣ zero none|1️⃣ one first single|2️⃣ two second pair|3️⃣ three third|4️⃣ four|5️⃣ five|6️⃣ six|7️⃣ seven|8️⃣ eight|9️⃣ nine|🔟 ten|#️⃣ number hashtag`],
];

type Entry = { emoji: string; words: string[]; stems: string[]; tags: string[] };

const ENTRIES: Entry[][] = RAW.map(([, , tags, entries]) => entries.trim().split('|').map((e) => {
  const [emoji, ...words] = e.trim().split(' ');
  return { emoji, words, stems: words.map(stemWord), tags: tags.split(' ') };
}));

/** The keyboard's tabs. */
export const EMOJI_GROUPS: EmojiGroup[] = RAW.map(([label, icon], i) => ({ label, icon, emojis: ENTRIES[i].map((e) => e.emoji) }));

/** Every emoji once, with its words from every group it's in. */
const INDEX: Entry[] = (() => {
  const byEmoji = new Map<string, Entry>();
  for (const e of ENTRIES.flat()) {
    const had = byEmoji.get(e.emoji);
    if (!had) { byEmoji.set(e.emoji, { ...e }); continue; }
    had.words = [...new Set([...had.words, ...e.words])];
    had.stems = had.words.map(stemWord);
  }
  return [...byEmoji.values()];
})();

function undouble(w: string) {
  return /([b-df-hj-km-np-rtv-y])\1$/.test(w) ? w.slice(0, -1) : w;
}

/** A rough stem, so word forms match: runs/running → run, liked/liking/like → lik, parties → party. */
export function stemWord(word: string): string {
  if (word.length <= 3 || /^\d+$/.test(word)) return word;
  let w = word;
  if (w.endsWith('ies') && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (w.endsWith('ing') && w.length >= 6) w = undouble(w.slice(0, -3));
  else if (w.endsWith('eed')) { /* speed, need: not a past tense */ }
  else if (w.endsWith('ed') && w.length >= 5) w = undouble(w.slice(0, -2));
  else if (/(ss|x|z|ch|sh)es$/.test(w)) w = w.slice(0, -2);
  else if (w.endsWith('s') && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
  if (w.length > 3 && w.endsWith('e')) w = w.slice(0, -1);
  return w;
}

const plain = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[’']/g, '');

/** How well one typed word finds an emoji: lower is better, null when it doesn't. */
function rank(entry: Entry, typed: string, stem: string): number | null {
  let best: number | null = null;
  const take = (n: number) => { if (best === null || n < best) best = n; };
  entry.words.forEach((w, i) => {
    if (w === typed) take(i);
    else if (entry.stems[i] === stem) take(i + 0.5);
    else if (w.startsWith(typed)) take(20 + i);
  });
  // "food" and "animal" find the whole tab, after anything that says so itself.
  if (entry.tags.includes(typed)) take(40);
  return best;
}

/** Emoji for the words typed, best first. All the words must fit; if none do, any of them. */
export function searchEmoji(query: string, limit = 48): string[] {
  const typed = plain(query).split(/[^a-z0-9]+/).filter(Boolean);
  if (!typed.length) return [];
  const stems = typed.map(stemWord);
  const all: [number, string][] = [];
  const any: [number, string][] = [];
  for (const entry of INDEX) {
    const ranks = typed.map((t, i) => rank(entry, t, stems[i]));
    const found = ranks.filter((r): r is number => r !== null);
    if (!found.length) continue;
    if (found.length === typed.length) all.push([found.reduce((a, b) => a + b, 0), entry.emoji]);
    else any.push([Math.min(...found), entry.emoji]);
  }
  // Array.sort is stable, so equal matches keep the keyboard's own order.
  return (all.length ? all : any).sort((a, b) => a[0] - b[0]).slice(0, limit).map(([, e]) => e);
}

const SKIP = new Set(['a', 'an', 'the', 'of', 'to', 'in', 'on', 'at', 'and', 'or', 'for', 'with', 'is', 'are', 'my', 'your', 'his', 'her', 'their', 'it', 'its', 'be', 'by', 'from', 'up', 'as', 'into', 'who', 'that', 'this', 'own', 'off', 'while', 'over', 'i', 'you']);

/**
 * The house's own drawing of a phrase, for a player whose phone fell asleep: the best emoji for
 * each word it knows, in order. Never empty.
 */
export function drawPhrase(phrase: string, max = 6): string {
  const out: string[] = [];
  for (const word of plain(phrase).split(/[^a-z0-9]+/)) {
    if (!word || SKIP.has(word)) continue;
    const stem = stemWord(word);
    let best: [number, string] | null = null;
    for (const entry of INDEX) {
      // The word itself beats another form of it: "winning" is a trophy, not wine.
      const exact = entry.words.indexOf(word);
      const form = entry.stems.indexOf(stem);
      const score = exact >= 0 ? exact : form >= 0 ? form + 3 : -1;
      if (score >= 0 && (!best || score < best[0])) best = [score, entry.emoji];
    }
    if (best && !out.includes(best[1])) out.push(best[1]);
    if (out.length >= max) break;
  }
  return out.length ? out.join('') : '🤷❓';
}
