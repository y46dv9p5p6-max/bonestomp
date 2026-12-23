// Skill tree, Idlecraft style: it grows UP from the bare foot like a vine. You only see what you
// own, the buds you can buy next and "?" bubbles one step beyond; buying one makes the branch grow
// and reveals what comes after. Bought with coins between runs.
import * as IC from './icons.js';
const { ICONS = {}, BRANCH_ICONS = {} } = IC;

export const BRANCHES = {
  gear: { name: 'Footwear', color: '#ffc83d' },
  stamina: { name: 'Stamina', color: '#7ad957' },
  power: { name: 'Power', color: '#ff7a59' },
  greed: { name: 'Greed', color: '#ffd95a' },
  garden: { name: 'Castle', color: '#59c9e8' },
  earth: { name: 'Earth', color: '#d99a5b' },
  hunt: { name: 'Hunter', color: '#c58cff' },
};

// The tree grows UP from the bare foot. x: px from the trunk (left negative), lv: height in
// levels above the root. The footwear line is the trunk; stamina and power fork off right at the
// root, greed and treasure off the sock, hunter and earth off the sandal, then climb toward the sky.
// cost: one number, or one per rank.
export const NODES = [
  // footwear: the trunk
  { id: 'bare', b: 'gear', name: 'Bare foot', desc: 'Where every stomper starts.', cost: 0, x: 0, lv: 0, gear: 'bare' },
  { id: 'sock', b: 'gear', name: 'Cozy sock', desc: '+20% max energy.', cost: 15, x: 4, lv: 1.3, req: 'bare', gear: 'sock' },
  { id: 'sandal', b: 'gear', name: 'Sandal', desc: '+15% stomp area.', cost: 60, x: -6, lv: 2.65, req: 'sock', gear: 'sandal' },
  { id: 'sneaker', b: 'gear', name: 'Sneaker', desc: '+20% stomp speed.', cost: 170, x: 6, lv: 4.15, req: 'sandal', gear: 'sneaker' },
  { id: 'boot', b: 'gear', name: 'Hiking boot', desc: 'Stomps hit twice as hard. Shells crack faster.', cost: 420, x: -5, lv: 5.75, req: 'sneaker', gear: 'boot' },
  { id: 'steel', b: 'gear', name: 'Steel-toe boot', desc: 'Triple damage. Tombstones and explosions can\'t hurt you, and knight armour breaks in one stomp.', cost: 1100, x: 5, lv: 7.45, req: 'boot', gear: 'steel' },
  { id: 'gold', b: 'gear', name: 'Golden boot', desc: '+50% coins from everything.', cost: 3000, x: 0, lv: 9.4, req: 'steel', gear: 'gold' },
  // stamina: low on the left
  { id: 'stretch', b: 'stamina', name: 'Toe stretches', desc: 'The foot tires 7% slower per rank.', cost: [10, 28, 65], x: -150, lv: 0.95, req: 'bare' },
  { id: 'massage', b: 'stamina', name: 'Foot massage', desc: '+10 max energy per rank.', cost: [30, 75, 160], x: -468, lv: 2.0, req: 'stretch' },
  { id: 'pedicure', b: 'stamina', name: 'Pedicure', desc: 'Stubbed toes, stolen gold and explosions hurt half as much.', cost: 110, x: -366, lv: 2.95, req: 'massage' },
  { id: 'nap', b: 'stamina', name: 'Power nap', desc: '+10 energy back after each wave, per rank.', cost: [80, 210], x: -482, lv: 3.2, req: 'massage' },
  { id: 'iron', b: 'stamina', name: 'Iron arches', desc: 'Stomping costs half as much energy.', cost: 600, x: -372, lv: 5.05, req: 'pedicure' },
  { id: 'broth', b: 'stamina', name: 'Bone broth', desc: 'Every stomped enemy gives back 0.6 energy per rank.', cost: [120, 260, 520], x: -470, lv: 4.35, req: 'nap' },
  { id: 'second', b: 'stamina', name: 'Second wind', desc: 'Once per run, get back up with 40% energy.', cost: 320, x: -484, lv: 5.55, req: 'broth' },
  { id: 'icepack', b: 'stamina', name: 'Ice pack', desc: 'Once per wave, when energy drops below 25%, get 20 back.', cost: 700, x: -440, lv: 6.6, req: 'iron' },
  { id: 'mitts', b: 'stamina', name: 'Oven mitts', desc: 'Stomping a glowing Magma Bones no longer burns your foot: it smashes it.', cost: 420, x: -486, lv: 7.7, req: 'icepack', icon: ['ENEMY_ICONS', 'magma'] },
  // power: low on the right
  { id: 'quick', b: 'power', name: 'Quick feet', desc: '+8% stomp speed per rank.', cost: [12, 32, 75], x: 150, lv: 0.95, req: 'bare' },
  { id: 'crush', b: 'power', name: 'Bone crusher', desc: 'Your stomps hit skeletons harder. Rank 1: 2 stomps instead of 3. Rank 2: one stomp. Rank 3: even big elite skeletons go in one.', cost: [60, 220, 520], x: 450, lv: 1.12, req: 'quick' },
  { id: 'heavy', b: 'power', name: 'Heavy heel', desc: '+10% chance per rank to smash a skeleton in one stomp.', cost: [40, 95, 210], x: 545, lv: 2.0, req: 'quick' },
  { id: 'wide', b: 'power', name: 'Big stomp', desc: '+12% stomp area per rank.', cost: [100, 260], x: 450, lv: 2.95, req: 'heavy' },
  { id: 'crit', b: 'power', name: 'Mega stomp', desc: '6% chance per rank for a giant stomp with double area.', cost: [130, 280, 560], x: 545, lv: 3.5, req: 'heavy' },
  { id: 'shock', b: 'power', name: 'Shockwave', desc: 'Stomps scare and slow everything nearby.', cost: 280, x: 450, lv: 4.3, req: 'wide' },
  { id: 'momentum', b: 'power', name: 'Momentum', desc: 'After hitting 2 or more at once, the next stomp comes instantly.', cost: 480, x: 545, lv: 4.95, req: 'crit' },
  { id: 'kick', b: 'power', name: 'Big kick', desc: 'Skeletons you knock back fly 25% farther per rank; at full rank they backflip.', cost: [300, 700, 1500], x: 545, lv: 6.0, req: 'momentum' },
  { id: 'spikes', b: 'power', name: 'Spiked sole', desc: 'Spikes under your shoe. Rank 1: hooks tear loose by themselves and drain less. Rank 2: they rip off at once and hurt the grappler.', cost: [380, 900], x: 450, lv: 6.9, req: 'kick' },
  { id: 'quake', b: 'power', name: 'Earthquake', desc: 'Every 8th stomp shakes the meadow and knocks everything nearby down.', cost: 750, x: 450, lv: 5.75, req: 'shock' },
  { id: 'aftershock', b: 'power', name: 'Aftershock', desc: 'Hitting 3 or more at once sends out a shockwave that knocks down everything around.', cost: 1300, x: 545, lv: 7.0, req: 'quake' },
  // greed: off the sock, climbing on the left
  { id: 'bounty', b: 'greed', name: 'Bounty', desc: '+1 coin per stomped enemy, per rank.', cost: [20, 60, 150], x: -256, lv: 2.15, req: 'sock' },
  { id: 'lucky', b: 'greed', name: 'Lucky coins', desc: '8% chance per rank that an enemy drops triple coins.', cost: [70, 180], x: -268, lv: 3.4, req: 'bounty' },
  { id: 'combo', b: 'greed', name: 'Combo keeper', desc: 'Combos last a second longer and pay up to +10.', cost: 150, x: -254, lv: 4.6, req: 'lucky' },
  { id: 'owl', b: 'greed', name: 'Night owl', desc: 'Coins at night count triple instead of double.', cost: 320, x: -268, lv: 5.8, req: 'combo' },
  { id: 'interest', b: 'greed', name: 'Piggy bank', desc: 'Start each run with a bonus of 10% of your coins (up to 250).', cost: 550, x: -300, lv: 7.0, req: 'owl' },
  { id: 'goldrush', b: 'greed', name: 'Gold rush', desc: 'Golden skeletons (3 stomps each) show up twice as often and pay double.', cost: 900, x: -360, lv: 8.2, req: 'interest' },
  { id: 'hunter', b: 'greed', name: 'Bounty hunter', desc: 'Bounties and combo challenges pay double and give you 5 more seconds.', cost: 1100, x: -380, lv: 9.45, req: 'goldrush', icon: ['EVENT_ICONS', 'gift'] },
  // hunter: off the sandal, hugging the trunk on the left
  { id: 'goggles', b: 'hunt', name: 'Hound collar', desc: 'Bone hounds run 30% slower.', cost: 90, x: -136, lv: 3.6, req: 'sandal', icon: ['ENEMY_ICONS', 'hound'] },
  { id: 'orbs', b: 'hunt', name: 'Lucky charms', desc: 'Power-up bubbles drop twice as often and last 40% longer.', cost: 120, x: -150, lv: 4.75, req: 'goggles', icon: ['POWER_ICONS', 'mega'] },
  { id: 'batnet', b: 'hunt', name: 'Spell breaker', desc: 'Skull mages charge twice as long before they teleport.', cost: 140, x: -134, lv: 5.9, req: 'orbs', icon: ['ENEMY_ICONS', 'mage'] },
  { id: 'whack', b: 'hunt', name: 'Giant slayer', desc: 'Big Bones and bosses take 1 extra damage per stomp.', cost: 220, x: -152, lv: 7.05, req: 'batnet', icon: ['ENEMY_ICONS', 'big'] },
  { id: 'bugspray', b: 'hunt', name: 'Butterfingers', desc: 'Thieves carrying loot run 35% slower.', cost: 380, x: -190, lv: 8.25, req: 'whack', icon: ['ENEMY_ICONS', 'skeleton'] },
  { id: 'trophy', b: 'hunt', name: 'Trophy hunter', desc: 'Bosses drop double coins and give 25 energy back.', cost: 800, x: -200, lv: 9.5, req: 'bugspray' },
  // earth: off the sandal, hugging the trunk on the right
  { id: 'seismic', b: 'earth', name: 'Seismic soles', desc: 'Stomps crack the ground 30% more often per rank.', cost: [60, 160], x: 120, lv: 3.6, req: 'sandal' },
  { id: 'treasure', b: 'earth', name: 'Treasure nose', desc: 'Cracked ground gives up more treasure, and more often.', cost: 180, x: 120, lv: 4.75, req: 'seismic' },
  { id: 'tremor', b: 'earth', name: 'Rough ground', desc: 'Enemies walking over cracked ground are 40% slower.', cost: 260, x: 120, lv: 5.9, req: 'treasure' },
  { id: 'sinkhole', b: 'earth', name: 'Deep holes', desc: 'Sinkholes are bigger and stay open twice as long.', cost: 420, x: 120, lv: 7.05, req: 'tremor' },
  { id: 'volcano', b: 'earth', name: 'Volcano', desc: 'Broken ground can erupt in a lava fountain that fries everything nearby.', cost: 950, x: 190, lv: 8.4, req: 'sinkhole' },
  // treasure defence (key 'garden'): off the sock, climbing on the right
  { id: 'fence', b: 'garden', name: 'Picket fence', desc: 'Bounces 1 skeleton per wave away from your castle, per rank.', cost: [30, 90, 220], x: 240, lv: 2.15, req: 'sock' },
  { id: 'scare', b: 'garden', name: 'Scarecrow', desc: 'Skeletons near your castle walk 30% slower.', cost: 120, x: 240, lv: 3.4, req: 'fence' },
  { id: 'thorns', b: 'garden', name: 'Thorn hedge', desc: 'Skeletons at your castle take 40% longer to bash it, per rank. More time to stomp them!', cost: [160, 380], x: 240, lv: 4.6, req: 'scare' },
  { id: 'sprinkler', b: 'garden', name: 'Sprinkler', desc: 'Every 9 seconds a sprinkler blasts skeletons away from your castle.', cost: 450, x: 240, lv: 5.85, req: 'thorns' },
  { id: 'walls', b: 'garden', name: 'Stone walls', icon: ['CASTLE_ICONS', 'walls'], desc: '+35 castle HP per rank.', cost: [400, 1400], x: 345, lv: 4.0, req: 'scare' },
  { id: 'archers', b: 'garden', name: 'Archer tower', desc: 'Archers on your castle shoot the nearest skeleton. Every arrow counts as a stomp. They shoot faster with each rank.', cost: [260, 600, 1300], x: 345, lv: 5.2, req: 'walls' },
  { id: 'catapult', b: 'garden', name: 'Catapult', desc: 'Every 10 seconds your castle lobs a boulder into the biggest crowd of enemies.', cost: 1600, x: 345, lv: 6.45, req: 'archers' },
  { id: 'gnome', b: 'garden', name: 'Garden gnome', desc: 'A grumpy gnome bonks the skeleton closest to your castle every 6 seconds.', cost: 850, x: 240, lv: 7.15, req: 'sprinkler' },
  // v8h: the tree doubled: every branch grows on above level 10
  { id: 'vigor', b: 'stamina', name: 'Vigor', desc: '+15 max energy per rank.', cost: [500, 1100, 2200], x: -500, lv: 10.3, req: 'mitts', icon: ['ICONS', 'massage'] },
  { id: 'catnap', b: 'stamina', name: 'Cat nap', desc: '+6 energy back after each wave, per rank.', cost: [600, 1400], x: -400, lv: 11.0, req: 'vigor', icon: ['ICONS', 'nap'] },
  { id: 'marrow', b: 'stamina', name: 'Bone marrow', desc: 'Every stomped enemy gives a bit more energy back.', cost: [700, 1600], x: -500, lv: 11.7, req: 'catnap', icon: ['ICONS', 'broth'] },
  { id: 'shakeoff', b: 'stamina', name: 'Slippery sock', desc: 'Grapplers drain half as much, and one shake less throws them off.', cost: 900, x: -400, lv: 12.4, req: 'marrow', icon: ['ENEMY_ICONS', 'grappler'] },
  { id: 'steady', b: 'stamina', name: 'Steady foot', desc: 'Being stunned (slams, bone rain, gongs, meteors) lasts 40% shorter.', cost: 1100, x: -500, lv: 13.1, req: 'shakeoff', icon: ['ENEMY_ICONS', 'tyrant'] },
  { id: 'zen', b: 'stamina', name: 'Zen toes', desc: 'Your foot tires 5% slower per rank.', cost: [1200, 2600, 5000], x: -400, lv: 13.8, req: 'steady', icon: ['ICONS', 'stretch'] },
  { id: 'heartbeat', b: 'stamina', name: 'Heartbeat', desc: 'Heart bubbles give double energy.', cost: 1500, x: -500, lv: 14.5, req: 'zen', icon: ['POWER_ICONS', 'heart'] },
  { id: 'ironlung', b: 'stamina', name: 'Iron lungs', desc: 'Stomping costs 25% less energy.', cost: 2400, x: -400, lv: 15.2, req: 'heartbeat', icon: ['ICONS', 'iron'] },
  { id: 'bounty2', b: 'greed', name: 'Bigger bounty', desc: '+1 coin for every enemy, per rank.', cost: [600, 1300, 2600], x: -300, lv: 10.7, req: 'hunter', icon: ['ICONS', 'bounty'] },
  { id: 'gemsense', b: 'greed', name: 'Gem sense', desc: 'Rare gem skeletons show up twice as often.', cost: 900, x: -200, lv: 11.4, req: 'bounty2', icon: ['ENEMY_ICONS', 'emerald'] },
  { id: 'jeweler', b: 'greed', name: 'Jeweler', desc: 'Gem skeletons pay double.', cost: 1200, x: -300, lv: 12.1, req: 'gemsense', icon: ['ENEMY_ICONS', 'diamond'] },
  { id: 'lucky2', b: 'greed', name: 'Four-leaf clover', desc: '+4% chance per rank that a kill pays triple.', cost: [900, 2000], x: -200, lv: 12.8, req: 'jeweler', icon: ['ICONS', 'lucky'] },
  { id: 'banker', b: 'greed', name: 'Banker', desc: 'Clearing a wave pays double.', cost: 1400, x: -300, lv: 13.5, req: 'lucky2', icon: ['HUD_ICONS', 'coin'] },
  { id: 'tycoon', b: 'greed', name: 'Tycoon', desc: 'All coins +10% per rank.', cost: [1600, 3400, 7000], x: -200, lv: 14.2, req: 'banker', icon: ['ICONS', 'goldrush'] },
  { id: 'bossloot', b: 'greed', name: 'Boss loot', desc: 'Bosses pay 50% more.', cost: 2000, x: -300, lv: 14.9, req: 'tycoon', icon: ['ENEMY_ICONS', 'brute'] },
  { id: 'goldmagnet', b: 'greed', name: 'Gold magnet', desc: 'Golden skeletons show up twice as often.', cost: 2600, x: -200, lv: 15.6, req: 'bossloot', icon: ['EVENT_ICONS', 'golden'] },
  { id: 'tracker', b: 'hunt', name: 'Tracker', desc: 'Shadow skeletons are easier to see.', cost: 700, x: -100, lv: 10.6, req: 'trophy', icon: ['ENEMY_ICONS', 'shadow'] },
  { id: 'umbbreak', b: 'hunt', name: 'Umbrella breaker', desc: 'Your first stomp on an open umbrella rips it, and it stays shut.', cost: 900, x: -100, lv: 11.6, req: 'tracker', icon: ['ENEMY_ICONS', 'umbrella'] },
  { id: 'defuse', b: 'hunt', name: 'Wet fuse', desc: 'Rockets take twice as long to light up.', cost: 1000, x: -100, lv: 12.6, req: 'umbbreak', icon: ['ENEMY_ICONS', 'rocket'] },
  { id: 'rubber', b: 'hunt', name: 'Rubber sole', desc: 'The shrink ray only shrinks your foot for half as long.', cost: 1200, x: -100, lv: 13.6, req: 'defuse', icon: ['ENEMY_ICONS', 'shrinker'] },
  { id: 'antimag', b: 'hunt', name: 'Anti-magnet', desc: 'Lodestones can no longer push your foot away.', cost: 1400, x: -100, lv: 14.6, req: 'rubber', icon: ['ENEMY_ICONS', 'lodestone'] },
  { id: 'hookbane', b: 'hunt', name: 'Hook cutter', desc: 'Grappler hooks miss 40% of the time.', cost: 1700, x: -100, lv: 15.6, req: 'antimag', icon: ['ENEMY_ICONS', 'grappler'] },
  { id: 'ghostnet', b: 'hunt', name: 'Ghost net', desc: 'You can stomp Ghost Bones even while they are see-through.', cost: 2200, x: -100, lv: 16.6, req: 'hookbane', icon: ['ENEMY_ICONS', 'spook'] },
  { id: 'seismic2', b: 'earth', name: 'Fault lines', desc: 'Even more stomps crack the ground (+30% per rank).', cost: [700, 1500], x: 100, lv: 9.8, req: 'volcano', icon: ['ICONS', 'seismic'] },
  { id: 'bigquake', b: 'earth', name: 'Big quake', desc: 'The Earthquake comes every 6th stomp instead of every 8th.', cost: 1200, x: 100, lv: 10.8, req: 'seismic2', icon: ['ICONS', 'quake'] },
  { id: 'meteorsafe', b: 'earth', name: 'Meteor tamer', desc: 'Meteors never fall right on your foot, and their blast is bigger.', cost: 1300, x: 100, lv: 11.8, req: 'bigquake', icon: ['ICONS', 'volcano'] },
  { id: 'stonefist', b: 'earth', name: 'Heavy fist', desc: 'The Tyrant’s fist lies on the ground longer after a slam.', cost: 1600, x: 100, lv: 12.8, req: 'meteorsafe', icon: ['ENEMY_ICONS', 'tyrant'] },
  { id: 'flipcoins', b: 'earth', name: 'Flip bonus', desc: 'Every island flip pays a pile of coins.', cost: 1800, x: 100, lv: 13.8, req: 'stonefist', icon: ['ICONS', 'tremor'] },
  { id: 'devil', b: 'earth', name: 'Dust devil', desc: 'Each stomp has a 12% chance to whirl up a dust devil that throws skeletons back.', cost: 2200, x: 100, lv: 14.8, req: 'flipcoins', icon: ['ICONS', 'aftershock'] },
  { id: 'tremorlord', b: 'earth', name: 'Tremor lord', desc: 'During Tremors the ground shakes twice as often.', cost: 2600, x: 100, lv: 15.8, req: 'devil', icon: ['ICONS', 'sinkhole'] },
  { id: 'walls2', b: 'garden', name: 'Thick walls', desc: '+25 castle HP per rank.', cost: [700, 1500, 3000], x: 200, lv: 10.3, req: 'gnome', icon: ['CASTLE_ICONS', 'walls'] },
  { id: 'sharp', b: 'garden', name: 'Sharpshooters', desc: 'The archer tower shoots 30% faster.', cost: 1100, x: 300, lv: 11.0, req: 'walls2', icon: ['ICONS', 'archers'] },
  { id: 'moat', b: 'garden', name: 'Moat', desc: 'Skeletons wade slower (−30%) close to the castle.', cost: 1300, x: 200, lv: 11.7, req: 'sharp', icon: ['CASTLE_ICONS', 'castle'] },
  { id: 'stoneskin', b: 'garden', name: 'Stone skin', desc: 'The castle takes 15% less damage per rank.', cost: [1500, 3200], x: 300, lv: 12.4, req: 'moat', icon: ['CASTLE_ICONS', 'walls'] },
  { id: 'boulders', b: 'garden', name: 'Big boulders', desc: 'The catapult throws every 7 seconds instead of 10.', cost: 1600, x: 200, lv: 13.1, req: 'stoneskin', icon: ['ICONS', 'catapult'] },
  { id: 'spikyfence', b: 'garden', name: 'Spiky fence', desc: 'The picket fence also hurts the skeletons it bounces.', cost: 1800, x: 300, lv: 13.8, req: 'boulders', icon: ['ICONS', 'fence'] },
  { id: 'warbanner', b: 'garden', name: 'War banner', desc: 'Skeletons take 20% longer per rank to wind up a bash.', cost: [2000, 4200], x: 200, lv: 14.5, req: 'spikyfence', icon: ['ICONS', 'thorns'] },
  { id: 'beacon', b: 'garden', name: 'Beacon', desc: 'Every 12 seconds the castle blasts back skeletons bashing it.', cost: 3000, x: 300, lv: 15.2, req: 'warbanner', icon: ['CASTLE_ICONS', 'castle'] },
  { id: 'quick2', b: 'power', name: 'Lightning feet', desc: 'Stomps 6% faster per rank.', cost: [800, 1700, 3400], x: 400, lv: 10.3, req: 'aftershock', icon: ['ICONS', 'quick'] },
  { id: 'wide2', b: 'power', name: 'Big foot', desc: 'Stomps 8% wider per rank.', cost: [900, 1900, 3800], x: 500, lv: 11.0, req: 'quick2', icon: ['ICONS', 'wide'] },
  { id: 'crit2', b: 'power', name: 'Sharp crits', desc: '+4% critical stomp chance per rank.', cost: [1000, 2200], x: 400, lv: 11.7, req: 'wide2', icon: ['ICONS', 'crit'] },
  { id: 'heavy2', b: 'power', name: 'Pile driver', desc: '+6% chance per rank to smash an enemy in one stomp.', cost: [1100, 2400], x: 500, lv: 12.4, req: 'crit2', icon: ['ICONS', 'heavy'] },
  { id: 'zapplus', b: 'power', name: 'Thunder sole', desc: 'Thunder Stomps last 3 seconds longer.', cost: 1300, x: 400, lv: 13.1, req: 'heavy2', icon: ['POWER_ICONS', 'zap'] },
  { id: 'bossbane', b: 'power', name: 'Giant slayer', desc: 'Stomps do +1 damage to bosses.', cost: 1800, x: 500, lv: 13.8, req: 'zapplus', icon: ['ENEMY_ICONS', 'king'] },
  { id: 'charger', b: 'power', name: 'Super charger', desc: 'The SUPER meter fills 25% faster per rank.', cost: [1500, 3200], x: 400, lv: 14.5, req: 'bossbane', icon: ['ICONS', 'quake'] },
  { id: 'crater2', b: 'power', name: 'Crater maker', desc: 'Super Stomps are 30% bigger.', cost: 2600, x: 500, lv: 15.2, req: 'charger', icon: ['ICONS', 'sinkhole'] },
  { id: 'crystal', b: 'gear', name: 'Crystal sole', desc: 'A sole of solid crystal: stomps 10% wider and +1 damage to bosses.', cost: 6000, x: 0, lv: 11.4, req: 'gold', icon: ['ENEMY_ICONS', 'diamond'] },
  { id: 'cosmic', b: 'gear', name: 'Cosmic sole', desc: 'Star-stuff: stomps 10% faster and all coins +10%.', cost: 12000, x: 0, lv: 13.6, req: 'crystal', icon: ['POWER_ICONS', 'mega'] },
];
// v6 economy: progress has to be earned. Every price is 1.6x (rounded to a friendly number).
const COST_MULT = 1.6;
const friendly = c => (c < 50 ? Math.round(c * COST_MULT) : c < 500 ? Math.round(c * COST_MULT / 5) * 5 : Math.round(c * COST_MULT / 10) * 10);
for (const n of NODES) n.cost = Array.isArray(n.cost) ? n.cost.map(friendly) : friendly(n.cost);
const BY_ID = Object.fromEntries(NODES.map(n => [n.id, n]));
export const maxRank = n => Array.isArray(n.cost) ? n.cost.length : 1;
export const costOf = (n, rank) => Array.isArray(n.cost) ? n.cost[rank] : n.cost;
export const GEAR_ORDER = ['bare', 'sock', 'sandal', 'sneaker', 'boot', 'steel', 'gold'];

// owned: { id: rank }. Old saves stored an array of ids.
export function normalizeOwned(o) {
  const out = { bare: 1 };
  if (Array.isArray(o)) o.forEach(id => { if (BY_ID[id]) out[id] = 1; });
  else if (o && typeof o === 'object') for (const [id, r] of Object.entries(o)) if (BY_ID[id] && Number.isFinite(r) && r > 0) out[id] = Math.min(maxRank(BY_ID[id]), r | 0);
  return out;
}

// Turn the owned nodes into numbers the game uses.
export function stats(owned) {
  const r = id => owned[id] | 0, has = id => r(id) > 0;
  return {
    gear: [...GEAR_ORDER].reverse().find(has) || 'bare',
    energy: 34 * (has('sock') ? 1.2 : 1) + 10 * r('massage') + 15 * r('vigor'),   // v8c: a bit more to start with (v7: 28)
    lives: 3 + r('walls'),
    castleHp: 100 + 35 * r('walls') + 25 * r('walls2'),   // v8h: the castle has HP now
    windup: 1 + 0.4 * r('thorns') + 0.2 * r('warbanner'),
    drain: (1 - 0.07 * r('stretch')) * (1 - 0.05 * r('zen')),
    stompCost: (has('iron') ? 0.25 : 0.5) * (has('ironlung') ? 0.75 : 1),
    radius: 0.6 * (has('sandal') ? 1.15 : 1) * (1 + 0.12 * r('wide')) * (1 + 0.08 * r('wide2')) * (has('crystal') ? 1.1 : 1),
    rate: 1.35 * (has('sneaker') ? 1.2 : 1) * (1 + 0.08 * r('quick')) * (1 + 0.06 * r('quick2')) * (has('cosmic') ? 1.1 : 1),
    damage: has('steel') ? 3 : has('boot') ? 2 : 1,
    oneShot: 0.1 * r('heavy') + 0.06 * r('heavy2'),
    crush: r('crush'),
    crit: 0.06 * r('crit') + 0.04 * r('crit2'),
    shock: has('shock'),
    momentum: has('momentum'),
    knock: 1 + 0.25 * r('kick'),
    spikes: r('spikes'),   // v8h   // v8h: Big kick
    quake: has('quake'),
    waveHeal: 7 + 10 * r('nap') + 6 * r('catnap'),
    secondWind: has('second'),
    killHeal: 0.6 * r('broth') + 0.3 * r('marrow'),
    armored: has('steel'),
    hurtMult: has('pedicure') ? 0.5 : 1,
    bounty: r('bounty') + r('bounty2'),
    lucky: 0.08 * r('lucky') + 0.04 * r('lucky2'),
    comboWindow: has('combo') ? 3.2 : 2.2,
    comboCap: has('combo') ? 10 : 6,
    nightMult: has('owl') ? 3 : 2,
    interest: has('interest'),
    coinMult: (has('gold') ? 1.5 : 1) * (1 + 0.1 * r('tycoon')) * (has('cosmic') ? 1.1 : 1),
    fence: r('fence'),
    scare: has('scare'),
    crossMult: 1 - 0.3 * r('thorns'),
    sprinkler: has('sprinkler'),
    gnome: has('gnome'),
    archers: r('archers'),
    catapult: has('catapult'),
    icepack: has('icepack'),
    aftershock: has('aftershock'),
    goldrush: has('goldrush'),
    mitts: has('mitts'), hunter: has('hunter'),
    goggles: has('goggles'),
    batnet: has('batnet'),
    whack: has('whack'),
    blast: 1,
    blastBounty: 0,
    slowLoot: has('bugspray'),

    trophy: has('trophy'),
    orbs: has('orbs'),
    crackRate: 1 + 0.3 * r('seismic') + 0.3 * r('seismic2'),
    treasure: has('treasure'),
    tremor: has('tremor'),
    deepHoles: has('sinkhole'),
    volcano: has('volcano'),
    // v8h: the doubled tree
    gripRes: has('shakeoff'), stunMult: has('steady') ? 0.6 : 1, heartMult: has('heartbeat') ? 2 : 1,
    gemRate: has('gemsense') ? 2 : 1, gemMult: has('jeweler') ? 2 : 1, waveBonus: has('banker') ? 2 : 1, bossCoins: has('bossloot') ? 1.5 : 1, goldRate: has('goldmagnet') ? 2 : 1,
    tracker: has('tracker'), umbBreak: has('umbbreak'), defuse: has('defuse'), rubber: has('rubber'), antiMag: has('antimag'), hookMiss: has('hookbane') ? 0.4 : 0, ghostNet: has('ghostnet'),
    quakeN: has('bigquake') ? 6 : 8, meteorSafe: has('meteorsafe'), fistTime: has('stonefist') ? 0.7 : 0, flipCoins: has('flipcoins'), devil: has('devil') ? 0.12 : 0, tremorLord: has('tremorlord'),
    archerRate: has('sharp') ? 1.3 : 1, moat: has('moat'), castleArmor: 1 - 0.15 * r('stoneskin'), rockT: has('boulders') ? 7 : 10, fenceHit: has('spikyfence'), beacon: has('beacon'),
    zapPlus: has('zapplus') ? 3 : 0, bossDmg: r('bossbane') + (has('crystal') ? 1 : 0), superGain: 1 + 0.25 * r('charger'), superSize: has('crater2') ? 1.3 : 1,
  };
}


// ---------------------------------------------------------------- drawing
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const LV = 108, PAD_B = 104, PAD_T = 160, W = 1040, XS = 0.9;
const f1 = v => Math.round(v * 10) / 10;
const iconOf = n => ICONS[n.id] || (n.icon && IC[n.icon[0]]?.[n.icon[1]]) || '';
const COIN = '<svg viewBox="0 0 20 20"><use href="#i-coin"/></svg>';
const CONFETTI = ['#ffc83d', '#fff', '#ff7a9c', '#7ad957', '#59c9e8', '#c58cff', '#ffe98a'];
const memo = new WeakMap();

// who is visible: owned, the buds you can buy next ('front'), and '?' bubbles one step beyond
function visibility(owned) {
  const vis = {};
  for (const n of NODES) if (owned[n.id]) vis[n.id] = 'own';
  for (const n of NODES) if (!vis[n.id] && n.req && vis[n.req] === 'own') vis[n.id] = 'front';
  for (const n of NODES) if (!vis[n.id] && n.req && vis[n.req] === 'front') vis[n.id] = 'mys';
  // old saves may own a node whose (moved) parent is not owned: show its ancestors as bubbles
  for (const n of NODES) if (vis[n.id] === 'own') for (let p = BY_ID[n.req]; p && !vis[p.id]; p = BY_ID[p.req]) vis[p.id] = 'mys';
  return vis;
}
// a stem from parent to child that leaves the parent upward and bends into the child
function stem(p, c) {
  const dx = c[0] - p[0], dy = p[1] - c[1];
  const c1 = [p[0] + dx * 0.18, p[1] - dy * 0.72], c2 = [c[0] - dx * 0.12, c[1] + dy * 0.58];
  const at = t => { const u = 1 - t; return [u * u * u * p[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * c[0], u * u * u * p[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * c[1]]; };
  const tan = t => { const u = 1 - t; return [3 * u * u * (c1[0] - p[0]) + 6 * u * t * (c2[0] - c1[0]) + 3 * t * t * (c[0] - c2[0]), 3 * u * u * (c1[1] - p[1]) + 6 * u * t * (c2[1] - c1[1]) + 3 * t * t * (c[1] - c2[1])]; };
  return { d: `M${f1(p[0])} ${f1(p[1])}C${f1(c1[0])} ${f1(c1[1])} ${f1(c2[0])} ${f1(c2[1])} ${f1(c[0])} ${f1(c[1])}`, at, tan };
}
const LEAF = 'M0 0C3-6 10-8 17-3C11 2 5 3 0 0Z';
function leaves(s, seed, delay) {
  return [0.36, 0.66].map((t, i) => {
    const [x, y] = s.at(t), [tx, ty] = s.tan(t), side = (i + seed) % 2 ? 1 : -1;
    const a = Math.atan2(ty, tx) * 180 / Math.PI + side * 62;
    const anim = delay >= 0 ? ` sprout" style="--d:${(delay + 0.12 * i).toFixed(2)}s` : '';
    return `<g transform="translate(${f1(x)} ${f1(y)}) rotate(${f1(a)})"><path class="lf${anim}" d="${LEAF}"/></g>`;
  }).join('');
}

// Draw the tree into `el`. onBuy(id, cost, button) when an affordable bud is clicked; onDeny(button) otherwise.
export function renderTree(el, owned, coins, onBuy, onDeny) {
  const prev = memo.get(el);
  const opening = !prev || !el.offsetParent; // the panel is still hidden: the tree is being opened
  const vis = visibility(owned);
  const shown = NODES.filter(n => vis[n.id]);
  const top = Math.max(...shown.map(n => n.lv * LV));
  const H = Math.ceil(top + PAD_T + PAD_B);
  const P = n => [n.x * XS, H - PAD_B - n.lv * LV];
  const rank = id => owned[id] | 0;
  const was = id => (!opening && prev.vis[id]) || '';
  const bought = opening ? [] : shown.filter(n => rank(n.id) > (prev.owned[n.id] | 0));
  const fresh = opening ? [] : shown.filter(n => vis[n.id] === 'front' && was(n.id) !== 'front' && was(n.id) !== 'own');
  const freshMys = opening ? [] : shown.filter(n => vis[n.id] === 'mys' && !was(n.id));

  // stems
  const links = { mys: '', open: '', on: '', trunk: '', leaf: '' };
  const link = {};
  let seed = 0;
  for (const n of shown) {
    const p = BY_ID[n.req];
    if (!p || !vis[p.id]) continue;
    const cls = vis[n.id] === 'own' && vis[p.id] === 'own' ? (n.gear ? 'trunk' : 'on') : vis[n.id] === 'front' && vis[p.id] === 'own' ? 'open' : 'mys';
    link[n.id] = cls;
    const before = opening ? cls : prev.link[n.id] || '';
    const grow = !opening && before !== cls && cls !== 'mys';
    const delay = cls === 'open' ? 0.32 + 0.1 * Math.max(0, fresh.indexOf(n)) : 0;
    const s = stem(P(p), P(n));
    const g = grow ? ` grow" style="--d:${delay.toFixed(2)}s;--c:${BRANCHES[n.b].color}` : `" style="--c:${BRANCHES[n.b].color}`;
    if (cls === 'mys') {
      const fade = !opening && !before ? ` fadein" style="--d:${(0.85 + 0.08 * Math.max(0, freshMys.indexOf(n))).toFixed(2)}s` : '';
      links.mys += `<path class="m${fade}" d="${s.d}"/>`;
    } else links[cls] += `<path class="o${g}" pathLength="1" d="${s.d}"/><path class="i${g}" pathLength="1" d="${s.d}"/>`;
    if (cls === 'on') links.leaf += leaves(s, seed++, grow ? 0.3 : -1);
  }

  // the meadow mound the foot grows out of, with a few tufts and flowers
  const gy = H - PAD_B;
  const tufts = [-470, -330, -205, -95, 88, 214, 352, 488].map((x, i) => {
    const y = H - 20 - (Math.abs(x) < 240 ? 34 - Math.abs(x) / 9 : 6) - (i % 3) * 3;
    return `<path class="tuft" d="M${x - 8} ${f1(y)}q4-14 6-2q2-17 5 0q4-12 6 2z"/>` + (i % 2 ? `<circle class="flw f${i % 4}" cx="${x + 13}" cy="${f1(y - 3)}" r="4.5"/>` : '');
  }).join('');
  const ground = `<defs><linearGradient id="tgrass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8ee8c6"/><stop offset="1" stop-color="#4cb59d"/></linearGradient></defs>
    <path class="hill2" d="M${-W / 2} ${H}V${H - 40}Q${-W / 4} ${H - 74} 0 ${gy + 30}Q${W / 4} ${H - 74} ${W / 2} ${H - 40}V${H}Z"/>
    <path class="hill" d="M${-W / 2} ${H}V${H - 22}Q${-W / 3} ${H - 40} -160 ${gy + 56}Q0 ${gy + 16} 160 ${gy + 56}Q${W / 3} ${H - 40} ${W / 2} ${H - 22}V${H}Z"/>${tufts}`;

  // nodes
  const nodes = shown.map(n => {
    const [x, y] = P(n), v = vis[n.id], c = BRANCHES[n.b].color;
    const style = `left:${x}px;top:${f1(y)}px;--c:${c}`;
    if (v === 'mys') {
      const i = freshMys.indexOf(n);
      return `<span class="node mys${i >= 0 ? ' reveal' : ''}" data-id="${n.id}" style="${style};--d:${(0.85 + 0.08 * i).toFixed(2)}s;--bob:${(-(Math.abs(n.x) % 9) / 3).toFixed(2)}s"><i class="bud">?</i></span>`;
    }
    const r = rank(n.id), max = maxRank(n), full = r >= max;
    const cost = full ? 0 : costOf(n, r);
    const can = !full && coins >= cost;
    const cls = ['node', v === 'own' ? 'own' : 'front', full ? 'have' : can ? 'can' : 'poor', n.gear ? 'gear' : '', r && !full ? 'part' : '', n.id === 'bare' ? 'root' : ''];
    const fi = fresh.indexOf(n);
    if (fi >= 0) cls.push('reveal');
    if (bought.includes(n)) cls.push('pop');
    // v8: a visible rank bar (2/3) under every upgrade that can be bought more than once
    const pips = max > 1 ? `<i class="rk${full ? ' max' : ''}"><i class="rbar">${Array.from({ length: max }, (_, i) => `<u class="${i < r ? 'f' : ''}"></u>`).join('')}</i><i class="rtxt">${full ? 'MAX' : `${r}/${max}`}</i></i>` : '';
    const price = full ? '' : `<span class="price">${COIN}${cost.toLocaleString()}</span>`;
    return `<button type="button" class="${cls.filter(Boolean).join(' ')}" data-id="${n.id}" style="${style};--d:${(0.42 + 0.12 * fi).toFixed(2)}s"
      aria-label="${esc(n.name)}. ${esc(n.desc)}${full ? ' Owned.' : ` Costs ${cost} coins.`}"><i class="bud"><i class="ico">${iconOf(n)}</i></i><b class="nm">${esc(n.name)}</b>${pips}${price}</button>`;
  }).join('');

  // v8: progress per category: upgrades bought / all upgrades in it, bar = ranks bought / all ranks
  const bp = document.getElementById('bprog');
  if (bp) bp.innerHTML = Object.entries(BRANCHES).map(([k, B]) => {
    const ns = NODES.filter(n => n.b === k && n.id !== 'bare');
    if (!ns.length) return '';
    const got = ns.filter(n => rank(n.id) > 0).length, rk = ns.reduce((a, n) => a + Math.min(rank(n.id), maxRank(n)), 0), all = ns.reduce((a, n) => a + maxRank(n), 0);
    return `<span class="bp${got === ns.length && rk === all ? ' done' : ''}" style="--c:${B.color}" title="${esc(B.name)}: ${got} of ${ns.length} upgrades, ${rk} of ${all} ranks"><b>${esc(B.name)}</b><i><u style="width:${(rk / all * 100).toFixed(1)}%"></u></i><em>${got}/${ns.length}</em></span>`;
  }).join('');
  // keep the scroll position and keyboard focus across the redraw
  const focusId = el.contains(document.activeElement) ? document.activeElement.dataset?.id : null;
  const st0 = el.scrollTop, sl0 = el.scrollLeft;
  el.innerHTML = `<div class="treeinner" style="height:${H}px"><div class="tsky"></div><div class="tlayer" style="height:${H}px">
    <svg class="links" aria-hidden="true" width="${W}" height="${H}" viewBox="${-W / 2} 0 ${W} ${H}" style="left:${-W / 2}px">${ground}
      <g class="lmys">${links.mys}</g><g class="lopen">${links.open}</g><g class="ltrunk">${links.trunk}</g><g class="lon">${links.on}</g><g class="lleaf">${links.leaf}</g></svg>
    ${nodes}<div class="tfx"></div></div></div>`;
  if (focusId) el.querySelector(`[data-id="${focusId}"]`)?.focus({ preventScroll: true });

  const inner = el.firstElementChild, fx = inner.querySelector('.tfx');
  // scroll-space position of a node (the content can be taller than H when the box is taller)
  const spot = n => { const [x, y] = P(n); return [inner.offsetWidth / 2 + x, inner.offsetHeight - H + y]; };
  if (opening) {
    requestAnimationFrame(() => {
      // open on the frontier: the scroll position that shows the most buyable buds, nearest the root
      const ys = shown.filter(n => vis[n.id] === 'front').map(n => spot(n)[1]), ch = el.clientHeight;
      let best = el.scrollHeight, most = -1;
      for (const y of ys) {
        const t = Math.max(0, y - 90), k = ys.filter(v => v >= t + 40 && v <= t + ch - 60).length;
        if (k > most || (k === most && t > best)) { most = k; best = t; }
      }
      el.scrollTop = ys.length ? best : el.scrollHeight;
      el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
      memo.get(el).inner = inner.offsetHeight;
    });
  } else {
    el.scrollTop = st0 + (inner.offsetHeight - (prev.inner || inner.offsetHeight));
    el.scrollLeft = sl0;
  }
  memo.set(el, { vis, owned: { ...owned }, link, inner: inner.offsetHeight });

  // juice: burst, confetti and a little toast on the bought bud, then pan up to the new buds
  for (const n of bought) {
    const [x, y] = P(n), c = BRANCHES[n.b].color;
    let h = `<i class="ring" style="left:${x}px;top:${y}px;--c:${c}"></i><i class="ring r2" style="left:${x}px;top:${y}px;--c:${c}"></i>`;
    for (let i = 0; i < 28; i++) {
      const a = Math.random() * Math.PI * 2, d = 50 + Math.random() * 95;
      const k = i % 4 === 0 ? c : CONFETTI[i % CONFETTI.length];
      h += `<i class="cf${i % 3 ? '' : ' dot'}" style="left:${x}px;top:${y}px;--k:${k};--dx:${f1(Math.cos(a) * d)}px;--dy:${f1(Math.sin(a) * d * 0.8 - 30)}px;--r:${(Math.random() * 720 - 360) | 0}deg;--t:${(0.8 + Math.random() * 0.5).toFixed(2)}s"></i>`;
    }
    for (let i = 0; i < 6; i++) h += `<i class="spk" style="left:${(x + Math.random() * 100 - 50) | 0}px;top:${(y + Math.random() * 70 - 50) | 0}px;--d:${(0.08 + i * 0.08).toFixed(2)}s">✦</i>`;
    const r = rank(n.id), max = maxRank(n);
    h += `<b class="toast" style="left:${x}px;top:${y - 50}px">${max > 1 && r < max ? `Rank ${r}!` : fresh.length ? 'It grows!' : 'Unlocked!'}</b>`;
    fx.insertAdjacentHTML('beforeend', h);
  }
  if (bought.length) setTimeout(() => fx.replaceChildren(), 1700);
  if (fresh.length || freshMys.length) {
    const tgt = [...bought, ...fresh, ...freshMys].map(spot);
    setTimeout(() => {
      if (!el.isConnected) return;
      const ys = tgt.map(t => t[1]), xs = tgt.map(t => t[0]);
      const yTop = Math.min(...ys) - 70, yBot = Math.max(...ys) + 90;
      let top = el.scrollTop;
      if (yTop < top) top = yTop; else if (yBot > top + el.clientHeight) top = yBot - el.clientHeight;
      const xm = (Math.min(...xs) + Math.max(...xs)) / 2;
      let left = el.scrollLeft;
      if (xm < left + 80 || xm > left + el.clientWidth - 80) left = xm - el.clientWidth / 2;
      el.scrollTo({ top, left, behavior: 'smooth' });
    }, 380);
  }

  // info line, buying and drag-to-pan
  const info = el.parentElement.querySelector('.nodeinfo');
  const describe = n => {
    if (!info) return;
    if (vis[n.id] === 'mys') { info.innerHTML = `<b>???</b> Something new grows here. Buy the bud below it to find out.`; return; }
    const r = rank(n.id), max = maxRank(n);
    const rk = max > 1 ? ` (rank ${r}/${max})` : '';
    const price = r >= max ? '' : ` Next: ${costOf(n, r).toLocaleString()} coins.`;
    info.innerHTML = `<b style="color:color-mix(in srgb,${BRANCHES[n.b].color} 60%,#2d4620)">${esc(n.name)}</b>${rk}: ${esc(n.desc)}${esc(price)}`;
  };
  const hit = e => e.target.closest?.('.node');
  el.onpointerover = e => { const b = hit(e); if (b) describe(BY_ID[b.dataset.id]); };
  el.onfocusin = e => { const b = hit(e); if (b) describe(BY_ID[b.dataset.id]); };
  let dragged = false;
  el.onpointerdown = e => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const d = { x: e.clientX, y: e.clientY, l: el.scrollLeft, t: el.scrollTop };
    dragged = false;
    const move = ev => {
      const dx = ev.clientX - d.x, dy = ev.clientY - d.y;
      if (!dragged && Math.hypot(dx, dy) < 6) return;
      dragged = true; el.classList.add('drag');
      el.scrollLeft = d.l - dx; el.scrollTop = d.t - dy;
    };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); el.classList.remove('drag'); setTimeout(() => { dragged = false; }, 0); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  };
  el.onclick = e => {
    if (dragged) return;
    const b = hit(e);
    if (!b) return;
    const n = BY_ID[b.dataset.id];
    describe(n);
    if (b.classList.contains('mys')) return;
    if (b.classList.contains('can')) onBuy(n.id, costOf(n, rank(n.id)), b);
    else if (b.classList.contains('poor')) { onDeny?.(b); b.classList.remove('nope'); void b.offsetWidth; b.classList.add('nope'); }
  };
}
