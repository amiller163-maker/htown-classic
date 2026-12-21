// ============= TRIPS =============
// Every trip is self-contained: players, rounds, betting rules and where its
// data lives in the database. Add a new trip by adding an entry here.

// Shared course data so repeat rounds stay in sync.
// Streamsong: official 2026 scorecards (streamsongresort.com). The 2026 cards changed the
// men's handicap index on Red / Blue / Black — older cards and GolfPass are out of date.
// comboForwardHoles: for a combo tee 'Back/Forward', the hole numbers played from the forward tee.
export const COURSES = {
  red: {
    name: 'Streamsong Red',
    pars: [4, 5, 4, 4, 4, 3, 5, 3, 4, 4, 4, 4, 5, 3, 4, 3, 4, 5],
    handicapIndex: [7, 15, 1, 9, 5, 11, 3, 13, 17, 10, 8, 4, 18, 16, 2, 14, 6, 12],
    yardages: {
      Green: [447, 555, 404, 330, 453, 185, 527, 147, 312, 486, 423, 500, 535, 181, 474, 208, 403, 540],
      Black: [417, 508, 391, 312, 344, 143, 521, 119, 271, 431, 408, 472, 508, 166, 453, 184, 384, 505],
      Silver: [410, 461, 340, 290, 328, 128, 502, 111, 257, 385, 397, 450, 451, 150, 402, 160, 343, 443],
      Gold: [358, 371, 252, 271, 240, 112, 396, 98, 215, 278, 275, 340, 427, 111, 291, 103, 317, 406],
    },
    comboForwardHoles: {
      'Black/Silver': [1, 2, 7, 9, 10, 12, 13, 15, 16],
      'Silver/Gold': [1, 2, 7, 9, 10, 12, 13, 15, 16],
    },
  },
  blue: {
    name: 'Streamsong Blue',
    pars: [4, 5, 4, 4, 3, 4, 3, 4, 5, 3, 4, 4, 4, 5, 4, 3, 5, 4],
    handicapIndex: [11, 7, 3, 1, 15, 17, 5, 9, 13, 16, 8, 2, 18, 14, 6, 10, 12, 4],
    yardages: {
      Green: [338, 554, 418, 442, 157, 345, 203, 454, 575, 187, 487, 408, 312, 545, 446, 237, 690, 478],
      Black: [330, 530, 370, 417, 121, 317, 188, 414, 541, 161, 454, 390, 293, 510, 398, 215, 590, 453],
      Silver: [330, 516, 359, 369, 115, 295, 176, 338, 510, 129, 427, 351, 279, 489, 357, 188, 525, 439],
      Gold: [289, 459, 339, 325, 102, 267, 97, 308, 453, 103, 386, 317, 247, 452, 341, 165, 498, 364],
    },
    comboForwardHoles: {
      'Black/Silver': [3, 4, 7, 8, 9, 11, 16, 17, 18],
      'Silver/Gold': [3, 4, 7, 8, 9, 11, 16, 17, 18],
    },
  },
  black: {
    name: 'Streamsong Black',
    pars: [5, 4, 4, 5, 3, 4, 3, 4, 4, 5, 4, 5, 4, 4, 3, 4, 3, 5],
    handicapIndex: [13, 11, 3, 1, 9, 17, 15, 5, 7, 12, 4, 10, 6, 16, 18, 2, 8, 14],
    yardages: {
      Green: [573, 361, 480, 601, 211, 342, 178, 427, 450, 548, 463, 571, 430, 298, 133, 463, 205, 586],
      Black: [508, 326, 423, 581, 177, 321, 158, 408, 408, 524, 395, 531, 409, 286, 131, 442, 189, 530],
      Silver: [466, 309, 394, 550, 158, 299, 135, 377, 360, 502, 378, 510, 368, 261, 110, 400, 154, 495],
      Gold: [420, 276, 306, 450, 135, 252, 103, 357, 317, 434, 320, 404, 308, 242, 78, 323, 124, 431],
    },
    comboForwardHoles: {
      'Black/Silver': [3, 4, 5, 7, 9, 11, 13, 16, 18],
      'Silver/Gold': [3, 4, 5, 7, 9, 11, 13, 16, 18],
    },
  },
  bonevalley: {
    name: 'Bone Valley',
    pars: [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5],
    handicapIndex: [5, 7, 13, 9, 1, 17, 15, 3, 11, 6, 12, 18, 2, 14, 16, 10, 4, 8],
    yardages: {
      Green: [410, 445, 200, 585, 450, 355, 190, 495, 580, 415, 380, 150, 475, 520, 345, 205, 405, 585],
      Black: [390, 410, 185, 540, 420, 315, 165, 440, 545, 390, 350, 135, 445, 470, 305, 185, 365, 545],
      Silver: [350, 375, 145, 500, 395, 290, 145, 405, 530, 365, 320, 120, 420, 440, 280, 155, 340, 500],
      Gold: [290, 310, 100, 410, 300, 225, 130, 350, 410, 305, 225, 90, 365, 390, 200, 105, 240, 410],
    },
    comboForwardHoles: {
      'Black/Silver': [1, 2, 5, 6, 8, 10, 13, 16],
      // Per the scorecard (confirmed by Frosty): Gold on the same 8 holes as the Black/Silver split
      'Silver/Gold': [1, 2, 5, 6, 8, 10, 13, 16],
    },
  },
};

const BIG_CEDAR_ROUNDS = [
  {
    id: 'cliffhangers',
    name: 'Cliffhangers',
    day: 'Thursday 2PM',
    holes: 18,
    type: 'cliffhangers',
    tees: { Frosty: 'Back', Herby: 'Back', Carlos: 'Back' },
    strokes: { Frosty: 0, Herby: 0, Carlos: 0 },
    pars: [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3],
    handicapIndex: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
    yardages: {
      Back: [65, 83, 115, 157, 77, 94, 97, 117, 116, 102, 72, 142, 136, 155, 125, 90, 91, 76],
    },
  },
  {
    id: 'buffalo_fri',
    name: 'Buffalo Ridge',
    day: 'Friday 7AM',
    holes: 18,
    type: 'standard',
    tees: { Frosty: 'Black/Blue', Herby: 'Black/Blue', Carlos: 'Blue/White' },
    strokes: { Frosty: 0, Herby: 7.5, Carlos: 4 },
    pars: [5, 4, 4, 3, 4, 4, 3, 5, 3, 4, 3, 4, 4, 5, 4, 4, 3, 5],
    handicapIndex: [5, 1, 9, 17, 7, 13, 11, 3, 15, 12, 18, 4, 8, 2, 14, 10, 16, 6],
    forwardTeeHoles: [2, 4, 5, 7, 8, 12, 13, 14, 16, 18],
    yardages: {
      Black: [578, 471, 405, 195, 449, 353, 245, 524, 198, 377, 158, 477, 462, 615, 366, 425, 165, 573],
      Blue:  [547, 458, 385, 177, 418, 328, 224, 505, 179, 356, 148, 454, 435, 576, 348, 379, 151, 548],
      White: [497, 390, 333, 139, 369, 294, 195, 456, 143, 318, 122, 418, 401, 537, 309, 326, 124, 510],
    },
  },
  {
    id: 'ozarks_fri',
    name: 'Ozarks National',
    day: 'Friday 1:20PM',
    holes: 18,
    type: 'standard',
    tees: { Frosty: 'Black/Blue', Herby: 'Black/Blue', Carlos: 'Blue/White' },
    strokes: { Frosty: 0, Herby: 7, Carlos: 3.5 },
    pars: [5, 3, 4, 4, 4, 3, 5, 3, 5, 4, 5, 3, 4, 4, 4, 4, 3, 4],
    handicapIndex: [8, 18, 14, 2, 10, 12, 6, 16, 4, 13, 9, 11, 3, 5, 15, 1, 17, 7],
    forwardTeeHoles: [2, 4, 6, 9, 10, 12, 13, 14, 18],
    yardages: {
      Black: [517, 167, 345, 446, 352, 216, 543, 178, 597, 469, 531, 254, 480, 450, 407, 481, 144, 459],
      Blue:  [495, 157, 322, 433, 306, 186, 513, 153, 549, 399, 516, 213, 462, 440, 379, 428, 134, 425],
      White: [449, 129, 286, 388, 248, 166, 442, 134, 516, 391, 501, 175, 442, 410, 331, 380, 114, 401],
    },
  },
  {
    id: 'ozarks_sat',
    name: 'Ozarks National',
    day: 'Saturday 7:40AM',
    holes: 18,
    type: 'standard',
    tees: { Frosty: 'Black/Blue', Herby: 'Blue/White', Carlos: 'Blue/White' },
    strokes: { Frosty: 0, Herby: 3.5, Carlos: 3.5 },
    pars: [5, 3, 4, 4, 4, 3, 5, 3, 5, 4, 5, 3, 4, 4, 4, 4, 3, 4],
    handicapIndex: [8, 18, 14, 2, 10, 12, 6, 16, 4, 13, 9, 11, 3, 5, 15, 1, 17, 7],
    forwardTeeHoles: [2, 4, 6, 9, 10, 12, 13, 14, 18],
    yardages: {
      Black: [517, 167, 345, 446, 352, 216, 543, 178, 597, 469, 531, 254, 480, 450, 407, 481, 144, 459],
      Blue:  [495, 157, 322, 433, 306, 186, 513, 153, 549, 399, 516, 213, 462, 440, 379, 428, 134, 425],
      White: [449, 129, 286, 388, 248, 166, 442, 134, 516, 391, 501, 175, 442, 410, 331, 380, 114, 401],
    },
  },
  {
    id: 'buffalo_sat',
    name: 'Buffalo Ridge',
    day: 'Saturday 2:20PM',
    holes: 18,
    type: 'standard',
    tees: { Frosty: 'Black/Blue', Herby: 'Blue/White', Carlos: 'Blue/White' },
    strokes: { Frosty: 0, Herby: 4, Carlos: 4 },
    pars: [5, 4, 4, 3, 4, 4, 3, 5, 3, 4, 3, 4, 4, 5, 4, 4, 3, 5],
    handicapIndex: [5, 1, 9, 17, 7, 13, 11, 3, 15, 12, 18, 4, 8, 2, 14, 10, 16, 6],
    forwardTeeHoles: [2, 4, 5, 7, 8, 12, 13, 14, 16, 18],
    yardages: {
      Black: [578, 471, 405, 195, 449, 353, 245, 524, 198, 377, 158, 477, 462, 615, 366, 425, 165, 573],
      Blue:  [547, 458, 385, 177, 418, 328, 224, 505, 179, 356, 148, 454, 435, 576, 348, 379, 151, 548],
      White: [497, 390, 333, 139, 369, 294, 195, 456, 143, 318, 122, 418, 401, 537, 309, 326, 124, 510],
    },
  },
  {
    id: 'paynes',
    name: 'Paynes Valley',
    day: 'Sunday 8AM',
    holes: 18,
    has19thHole: true,
    type: 'standard',
    tees: { Frosty: 'Blue', Herby: 'White', Carlos: 'White' },
    strokes: { Frosty: 0, Herby: 2, Carlos: 2 },
    pars: [4, 3, 4, 5, 3, 4, 4, 5, 4, 3, 4, 4, 5, 4, 4, 3, 4, 5],
    handicapIndex: [3, 7, 17, 11, 9, 13, 15, 5, 1, 16, 12, 18, 2, 10, 4, 14, 8, 6],
    yardages: {
      Blue:  [452, 237, 304, 521, 169, 433, 350, 545, 405, 161, 405, 322, 566, 396, 418, 204, 458, 530],
      White: [393, 197, 278, 484, 142, 405, 315, 455, 372, 140, 374, 282, 493, 353, 376, 171, 424, 479],
    },
  },
];

// Nicknames rotate in wherever a name shows (every few minutes, the same on every phone)
export const NICKNAMES = {
  Herby: ['MOTH', 'Daddy Aron'],
  Marshall: ['Lance', 'Deebs', 'Peaky'],
};

export const TRIPS = [
  {
    id: 'bigcedar_2026',
    status: 'past', // past | current | upcoming
    name: 'Big Cedar Lodge',
    annual: '3rd Annual',
    title: 'The 3rd Annual Herbtown Classic',
    dates: 'Spring 2026',
    logo: '/herbtown_logo.png',
    dbPrefix: '', // original trip lives at the database root
    players: ['Frosty', 'Herby', 'Carlos'],
    // Trip costs that were logged as side bets on Payne's #18 (hotel/green fees, Payne's green fees,
    // rental car). They still settle in the ledger as expenses but don't count as golf money.
    costBets: ['1777228496958', '1777228037921', '1777228610250'],
    rules: {
      matchFormat: '2v1', // solo vs team, solo rotates every 6 holes
      matchPointValue: 4,
      strokeFormat: 'place', // $70 / $0 / -$70 per round
      snakeValue: 3,
      ctpValue: 5, // par 3s, per hole per player
      cliffCtpValue: 3, // Cliffhangers par-3 course, every hole
      predictionValue: 20,
    },
    wrap: {
      line: '6 rounds · 3 courses · 1 gator',
      signoff: 'See you in 2027, gents.',
    },
    rounds: BIG_CEDAR_ROUNDS,
  },
  {
    id: 'streamsong_2027',
    status: 'current',
    name: 'Streamsong',
    annual: 'Bonus Trip',
    title: 'Herbtown Bonus Trip · Streamsong',
    dates: 'March 24–27, 2027',
    startDate: '2027-03-24', // Wednesday — round days count from here
    utcOffset: '-04:00', // Eastern Daylight Time in late March
    tz: 'America/New_York',
    coords: { lat: 27.6556, lon: -81.9512 }, // Streamsong Resort, for the tee-time forecast
    // Herby swears his 4 iron goes 220. Every one gets logged.
    brag: { player: 'Herby', club: '4 iron', claim: 220, quote: 'Bro, my NY 4 iron goes 220 though.', gifAt: 210, gif: '/herby-210.gif', shameUnder: 160 },
    // Partners who win a hole together. Thursday: Frosty + Herby and Carlos + Limp Dick get
    // their photos. Friday: Herby + Limp Dick get the cart clip, Frosty + Carlos their photos.
    // Wednesday and Saturday: Herby + Carlos get their photos.
    duos: [
      { players: ['Herby', 'Marshall'], video: '/herby-ld-win.mp4', icon: '💋' },
      { players: ['Frosty', 'Herby'], photos: ['/frosty-herby-1.jpg', '/frosty-herby-2.jpg'], icon: '🤙', title: 'THE BOYS', color: '#e0c060' },
      { players: ['Carlos', 'Marshall'], photos: ['/carlos-ld-1.jpg', '/carlos-ld-2.jpg', '/carlos-ld-3.jpg', '/carlos-ld-4.jpg'], icon: '🍻', title: 'TAG TEAM', color: '#70b0e0' },
      { players: ['Frosty', 'Carlos'], photos: ['/frosty-carlos-1.jpg', '/frosty-carlos-2.jpg', '/frosty-carlos-3.jpg', '/frosty-carlos-4.jpg'], icon: '🦜', title: 'PARROT HEADS', color: '#60c090' },
      { players: ['Herby', 'Carlos'], photos: ['/herby-carlos-1.jpg', '/herby-carlos-2.jpg', '/herby-carlos-3.jpg'], icon: '🎾', title: 'GAME SET MATCH', color: '#d0e060' },
    ],
    // Herby's swing-and-miss plays on his double bogeys (or worse) and any 4 iron under 160
    shame: { Herby: { video: '/herby-whiff.mp4', overPar: 2 } },
    // Hype photos pop up on birdies, closest-to-the-pin leads and hole sweeps (one at random).
    // Limp Dick's also come out for a real par.
    hype: {
      Frosty: { photos: ['/frosty-hype.jpg'] },
      Marshall: { photos: ['/ld-hype-1.jpg', '/ld-hype-2.jpg', '/ld-hype-3.jpg', '/ld-hype-4.jpg', '/ld-hype-5.jpg'], parIsGood: true },
    },
    gatorOU: { value: 5, defaultLine: 3.5 }, // per-round over/under on gator sightings, $ per opposing pick
    calcutta: { payouts: [0.7, 0.3], increment: 10 },
    expenseManager: 'Frosty', // logs hotels, meals, etc. — settled in the ledger's final payout // pot split for owners of 1st / 2nd in trip money
    logo: '/streamsong_2027_logo.png', // badge with transparent background
    dbPrefix: 'trips/streamsong_2027',
    players: ['Frosty', 'Herby', 'Carlos', 'Marshall'],
    pledge: 'Marshall',
    // When the brothers blackball him: the original three, on the beach
    pledgeFail: { photo: '/sorry-marsh.jpg', title: 'SORRY MARSH', sub: "It's just these 3.", wire: "Sorry Marsh, it's just these 3" },
    // Graded every hole: ✓ / ✗ per item, rolled up into his report card
    pledgeCriteria: [
      { id: 'pace', icon: '🏃', label: 'Kept pace of play' },
      { id: 'pickup', icon: '🫳', label: 'Picked up when he should have' },
      { id: 'swing', icon: '⏱', label: 'Swung inside the shot clock' },
      { id: 'etiquette', icon: '🎩', label: 'Proper etiquette' },
      { id: 'attitude', icon: '🤐', label: 'No bitching or excuses' },
    ],
    // What the standings / ledger call people (data keeps the real name)
    leaderboardNames: { Marshall: 'Limp Dick' },
    // Every hole: everyone else can take the over/under on Marshall's gross double bogey
    marshOU: { player: 'Marshall', overPar: 2, value: 5 },
    // Shot clock for Marshall's pre-swing routine
    swingTimer: { player: 'Marshall', limit: 30 },
    rules: {
      matchFormat: '2v2', // fixed partners each round
      matchScoring: 'lowHigh', // 2 points a hole: team low net vs low net, team high net vs high net
      matchPointValue: 4, // TBD — not in Brad's sheet yet
      strokeFormat: 'nassau', // individual net: front / back / overall, per person
      nassau: { front: 25, back: 25, overall: 40 },
      snakeValue: 3,
      ctpValue: 3, // par 3s, per hole per player
      predictionValue: 20,
    },
    wrap: {
      line: '6 rounds · 4 courses · 1 pledge',
      signoff: 'See you at Cabot, gents.',
    },
    rounds: [], // filled in below once course data is defined
  },
];

// ============= STREAMSONG 2027 =============
// Rounds, partners, tees and strokes from Brad's "Annual Golf Trip" sheet (2027 Mini tab).
// Course data lives in COURSES (pars, stroke index, yardages, combo-tee hole splits).
const ssRound = (id, courseKey, day, teams, tees, strokes) => ({
  id,
  name: COURSES[courseKey]?.name || courseKey,
  course: courseKey,
  day,
  holes: 18,
  type: 'standard',
  teams, // 2v2 partners for the whole round
  tees,
  strokes,
  ...COURSES[courseKey],
});

const T = (Frosty, Herby, Carlos, Marshall) => ({ Frosty, Herby, Carlos, Marshall });

const streamsong = TRIPS.find((t) => t.id === 'streamsong_2027');
streamsong.rounds = [
  ssRound('ss_bv_wed', 'bonevalley', 'Wednesday 2:38PM',
    [['Frosty', 'Marshall'], ['Carlos', 'Herby']],
    T('Black', 'Black/Silver', 'Black/Silver', 'Silver/Gold'), T(0, 5, 4, 14)),
  ssRound('ss_red_thu', 'red', 'Thursday 8:00AM',
    [['Frosty', 'Herby'], ['Carlos', 'Marshall']],
    T('Black', 'Black/Silver', 'Black/Silver', 'Silver/Gold'), T(0, 5, 5, 15)),
  ssRound('ss_black_thu', 'black', 'Thursday 2:13PM',
    [['Frosty', 'Herby'], ['Carlos', 'Marshall']],
    T('Black', 'Silver', 'Silver', 'Silver/Gold'), T(0, 5, 3, 16)),
  ssRound('ss_bv_fri', 'bonevalley', 'Friday 8:08AM',
    [['Frosty', 'Carlos'], ['Herby', 'Marshall']],
    T('Black', 'Black/Silver', 'Black/Silver', 'Silver/Gold'), T(0, 5, 4, 14)),
  ssRound('ss_blue_fri', 'blue', 'Friday 1:45PM',
    [['Frosty', 'Carlos'], ['Herby', 'Marshall']],
    T('Black', 'Silver', 'Silver', 'Gold'), T(0, 5, 3, 16)),
  ssRound('ss_red_sat', 'red', 'Saturday 7:50AM',
    [['Frosty', 'Marshall'], ['Carlos', 'Herby']],
    T('Black', 'Black/Silver', 'Black/Silver', 'Silver/Gold'), T(0, 5, 5, 15)),
];

// ============= CABOT 2027 (upcoming) =============
// Tee times are tentative, from the "2027 Cabot Cape Breton" tab of Brad's sheet.
TRIPS.push({
  id: 'cabot_2027',
  status: 'upcoming',
  name: 'Cabot Cape Breton',
  annual: '4th Annual',
  title: 'The 4th Annual Herbtown Classic · Cabot Cape Breton',
  dates: 'June 3–6, 2027',
  location: 'Inverness, Nova Scotia',
  logo: '/herbtown_2027_logo.png',
  dbPrefix: 'trips/cabot_2027',
  players: ['Frosty', 'Herby', 'Carlos'],
  rules: {},
  rounds: [],
  schedule: [
    { day: 'Wed June 2', items: ['Arrive · Airbnb still needs booking', 'Optional: Links at Penn Hills (20 min from airport)'] },
    { day: 'Thu June 3', items: ['8:24 AM · Cabot Links', '2:12 PM · Cabot Cliffs'] },
    { day: 'Fri June 4', items: ['7:20 AM · Cabot Links', '1:24 PM · Cabot Cliffs', '6:48 PM · The Nest'] },
    { day: 'Sat June 5', items: ['7:00 AM · Cabot Cliffs', '12:48 PM · Cabot Links', '6:36 PM · Cliffs front 9?'] },
    { day: 'Sun June 6', items: ['Cliffs time on the sheet is marked "need to cancel"'] },
  ],
  notes: [
    'Caddies about $150 per player per round · pull carts free',
    'Food stops from the airport: Bistro 22 (burgers) or Frank & Gino\'s (Italian)',
    'Roster: core three, plus Marshall if he survives the pledge',
  ],
});

export const DEFAULT_TRIP_ID = 'streamsong_2027';
