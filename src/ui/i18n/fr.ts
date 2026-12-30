import type { ArchetypeId, ModifierId, SpeciesId, TowerKind, UpgradeTrack } from '../../game/config';
import type { EditResult } from '../../game/world';
import { numberFormats, signed } from './format';

const formats = numberFormats('fr-FR');
const { number, rate, percent, finePercent } = formats;

function plural(count: number, word: string): string {
  return `${count} ${word}${count > 1 ? 's' : ''}`;
}

/** French agrees with the number itself: 1,8 case/s but 2 cases/s. */
function cellsPerSecond(value: number): string {
  return `${rate(value)} case${value >= 2 ? 's' : ''}/s`;
}

export interface AbilityText {
  readonly rule: string;
  readonly tip: string;
  /** The rule in a few words, once the monster is known. */
  readonly reminder: string;
  /** What the wave menu adds to the rule. */
  readonly detail?: string;
}

/** Reference texts: every other language must provide the same entries (see `Texts`). */
export const fr = {
  ...formats,
  privacy: {
    label: 'Confidentialité',
    title: 'Aider à équilibrer le jeu ?',
    intro: 'Avec votre accord, PostHog utilise des cookies pour mesurer votre progression et vos retours en jeu. Vous pouvez jouer sans accepter.',
    more: 'En savoir plus',
    accept: 'Accepter',
    decline: 'Refuser',
    close: 'Fermer',
    enabled: 'Statistiques activées',
    disabled: 'Statistiques désactivées',
    data: 'Detour TD utilise PostHog en Europe pour analyser les visites et ajuster la difficulté. Les données incluent la page visitée, le navigateur, la seed, les tours et leurs améliorations, les achats du Shop, les dégâts, la vitesse de jeu, les résultats des vagues et les moments où vous quittez ou reprenez une partie.',
    storage: 'Des cookies et le stockage local permettent de reconnaître ce navigateur entre les visites. Les statistiques de jeu commencent à la prochaine partie. Aucun enregistrement vidéo de votre session.',
    control: 'Votre choix est conservé dans ce navigateur. Vous pouvez le modifier sous le plateau via « Confidentialité ». Refuser arrête la collecte sans interrompre la partie.',
    policy: 'Politique de confidentialité de PostHog',
  },
  language: 'Langue',

  // Names
  towers: { short: 'Explosion', dual: 'Multishot', long: 'Tir précis', freeze: 'Gel' } as Record<TowerKind, string>,
  upgrades: { damage: 'Dégâts', speed: 'Cadence' } as Record<UpgradeTrack, string>,
  toolTabs: { construction: 'Construction', shop: 'Shop' },
  wall: 'Mur',
  ruin: 'Ruine',
  tower: 'Tour',
  gold: (amount: number | string) => `${amount} or`,
  hpFactor: (factor: number) => `PV ×${rate(factor)}`,

  // Monsters
  species: {
    heavy: { one: 'Lourd', many: 'Lourds' },
    standard: { one: 'Standard', many: 'Standards' },
    fast: { one: 'Rapide', many: 'Rapides' },
    tank: { one: 'Tank', many: 'Tanks' },
    brute: { one: 'Brute', many: 'Brutes' },
    boss: { one: 'Boss', many: 'Boss' },
    charger: { one: 'Charger', many: 'Chargers' },
    blinker: { one: 'Blinker', many: 'Blinkers' },
  } as Record<SpeciesId, { one: string; many: string }>,
  modifiers: { armored: 'blindés', elite: 'élites', swift: 'véloces' } as Record<ModifierId, string>,
  monsterGroup: (species: string, modifiers: readonly string[]) => [species, ...modifiers].join(' '),
  /** How each behavior is explained to the player; a walker needs no explanation. */
  abilities: (blink: { cells: number; cooldownSeconds: number }): Record<Exclude<ArchetypeId, 'walker'>, AbilityText> => ({
    charger: {
      rule: 'Il accélère en ligne droite. Chaque virage lui fait perdre son élan.',
      tip: 'Essayez de le faire tourner devant vos tours.',
      reminder: 'Accélération en ligne droite',
    },
    blinker: {
      rule: `S’il survit à un coup qui le blesse, il se téléporte jusqu’à ${blink.cells} cases plus loin sur le trajet. Recharge de ${number(blink.cooldownSeconds)} s.`,
      tip: 'Couvrez sa zone d’arrivée avec une deuxième tour.',
      reminder: 'Saut après un impact',
      detail: 'Le saut s’arrête à la prochaine balise.',
    },
  }),
  walkSpeed: cellsPerSecond,
  blinkerSpeed: (speed: number) => `marche ${cellsPerSecond(speed)}`,
  chargerSpeed: (from: number, to: number, perCell: number) => `${rate(from)} à ${cellsPerSecond(to)} (+${rate(perCell)} par case en ligne droite)`,
  monsterHp: (hp: number) => `${hp} PV`,
  monsterArmor: (armor: number) => `armure ${armor}`,
  monsterLives: (lives: number) => plural(lives, 'vie'),
  monsterLine: (name: string, stats: string) => `${name} : ${stats}`,
  announcement: (wave: number) => `Annonce de la vague ${wave}`,
  newMonster: 'Nouveau monstre',

  // Feedback
  defaultHint: 'Placez vos murs et vos tours, puis lancez la première vague.',
  editFeedback: {
    locked: 'Construction disponible entre les vagues.',
    bounds: 'Cette case est hors de la carte.',
    terrain: 'Cette case contient une ruine. Utilisez « Démolir une ruine » dans le Shop.',
    'no-rock': 'Choisissez une case avec une ruine.',
    waypoint: 'Le départ, les balises et la sortie doivent rester libres.',
    occupied: 'Il y a déjà une construction sur cette case.',
    empty: 'Il n’y a rien à retirer sur cette case.',
    enemy: 'Un monstre occupe cette case ou s’y dirige.',
    route: 'Cette construction couperait le trajet obligatoire.',
    stranded: 'Cette construction coincerait un monstre déjà en route.',
    gold: 'Vous n’avez pas assez d’or pour cette action.',
    'no-tower': 'Seules les tours peuvent être améliorées.',
    'sold-out': 'Article déjà acheté.',
  } as Record<Exclude<EditResult, 'ok' | 'limit'>, string>,
  /** What a click on the board can be refused for, in a few words shown on the cell itself. */
  refusedCell: {
    terrain: 'Il y a une ruine ici.',
    'no-rock': 'Pas de ruine ici.',
    waypoint: 'Cette case doit rester libre.',
    occupied: 'Case déjà occupée.',
    empty: 'Rien à retirer ici.',
    route: 'Impossible : il doit rester un chemin.',
    gold: 'Pas assez d’or.',
    limit: 'Limite atteinte.',
  },
  takeToolFirst: 'Choisissez d’abord une tour ou un mur.',
  limitReached: (walls: number, towers: number) => `Limite atteinte : ${walls} murs et ${towers} tours au maximum. Déplacez ou retirez une construction, ou augmentez la limite dans le Shop.`,
  seedMissing: 'Saisissez une seed ou tirez-en une au hasard.',
  linkCopied: 'Lien de cette carte copié.',
  linkInAddressBar: 'Le lien est prêt à copier dans la barre d’adresse.',
  upgraded: (track: UpgradeTrack, level: number) => `${track === 'damage' ? 'Dégâts améliorés' : 'Cadence améliorée'} : niveau ${level}.`,
  chooseDestination: 'Choisissez la case de destination. Échap pour annuler.',
  edited: {
    towerMoved: 'Tour déplacée.',
    wallMoved: 'Mur déplacé.',
    towerRemoved: 'Tour retirée.',
    wallRemoved: 'Mur retiré.',
    ruinDemolished: 'Ruine démolie.',
    wallPlaced: 'Mur posé.',
    towerPlaced: 'Tour posée.',
  },
  undone: 'Dernière action annulée.',
  routeChange: (change: number) => `Trajet : ${signed(change)} cases.`,
  cellRouteChange: (change: number) => `${signed(change)} cases`,
  slotBought: (limit: number) => `Emplacement acheté : ${limit} tours au maximum.`,
  packBought: (limit: number) => `Pack acheté : ${limit} murs au maximum.`,
  routeWearBought: (share: number) => `Usure achetée : −${percent(share)} de PV sur ce trajet.`,
  tierStarted: (tier: number, hpFactor: number, reward: number) => `Palier ${tier} : mêmes vagues, PV des monstres ×${rate(hpFactor)}, +${reward} or par vague terminée. Shop réapprovisionné. Préparez la vague 1.`,
  waveLaunched: (wave: number, monsters: number) => `Vague ${wave} lancée. ${monsters} monstres se dirigent vers la première balise.`,
  runRestarted: 'Nouvelle partie au palier 1 : terrain, or, vies et shop restaurés. Préparez la vague 1.',
  waveSummary: (wave: number, kills: number, exits: number, net: number) => `Vague ${wave} : ${plural(kills, 'élimination')}, ${plural(exits, 'sortie')}, ${signed(net)} ${Math.abs(net) > 1 ? 'vies' : 'vie'}.`,
  afterTier: (tier: number) => `Palier ${tier} terminé : continuez au palier ${tier + 1} ou rejouez la même seed.`,
  afterRun: 'Partie terminée. Consultez votre bilan ou rejouez la même seed.',
  afterWave: 'Réorganisez votre défense avant de lancer la suivante.',

  // Tutorial: at most eight or nine words at a time, one sentence per line
  tutorial: {
    label: 'Tutoriel',
    replay: 'Revoir le tutoriel',
    skip: 'Passer',
    progress: (step: number, steps: number) => `Étape ${step} sur ${steps}`,
    watch: (checkpoints: readonly number[]) => `Les monstres passent par ${checkpoints.join(',\u00a0')}, puis sortent.`,
    placeTower: 'Posez une tour ici.',
    placeWall: 'Posez un mur sur leur trajet.',
    elsewhere: (cells: number): string => cells === 1 ? 'Sur la case jaune.' : 'Sur une case jaune.',
    detour: 'Ils font le tour.\nTout bloquer est impossible.',
    launch: 'Lancer',
    killed: (lives: number, times: number) => times === 1 ? `Tué : +${plural(lives, 'vie')}.\nIl revient plus fort.` : `Encore tué : +${plural(lives, 'vie')}.`,
    escaped: (lives: number) => `Sorti : −${plural(lives, 'vie')}.\nÀ\u00a00, c’est perdu.`,
    livesChange: (change: number) => `${signed(change)} ${Math.abs(change) > 1 ? 'vies' : 'vie'}`,
    goal: 'Tuez-en au moins autant qu’il en arrive,\navant qu’ils soient tous sortis.',
    play: 'Jouer',
  },
  /** Shown once each, during the first run. */
  tips: {
    upgrade: (gold: number) => `+${gold} or.\nCliquez sur une tour pour l’améliorer.`,
    // Not “plus de murs”, which also reads “no more walls”.
    shop: (walls: number) => `Shop : ${walls} murs ou 1 tour en plus.`,
    close: 'Fermer le conseil',
  },

  // Top bar
  mapGeneration: 'Génération de la carte',
  randomSeed: 'Seed aléatoire',
  randomSeedShort: 'Aléatoire',
  dailySeed: 'Seed du jour',
  dailySeedShort: 'Du jour',
  copyMapLink: 'Copier le lien de la carte',
  copyMapLinkShort: 'Copier le lien',
  generate: 'Générer',

  // Command bar
  phases: { preparation: 'Préparation', paused: 'En pause', wave: 'Combat', tierCleared: 'Palier terminé', defeat: 'Défaite' },
  tier: 'Palier',
  monsterHpFactor: (factor: number) => `PV des monstres ×${rate(factor)}`,
  hudLives: (_lives: number) => 'vies',
  hudGold: 'or',
  hudWaves: 'vagues',
  hudRemaining: 'restants',
  hudUpcoming: 'à venir',
  combatSpeed: 'Vitesse du combat',
  instantSpeed: 'Instantané : finir la vague tout de suite',
  resume: 'Reprendre',
  pause: 'Mettre en pause',
  continueTier: (tier: number) => `Continuer au palier ${tier}`,
  runOver: 'Partie terminée',
  waveRunning: 'Vague en cours',
  launchWave: (wave: number) => `Lancer la vague ${wave}`,
  wavesDone: 'Vagues terminées',

  // Board
  mapTitle: (width: number, height: number) => `Carte du labyrinthe, ${width} × ${height} cases`,
  gridInstructions: 'Utilisez les flèches pour choisir une case, puis Entrée pour appliquer l’outil sélectionné.',
  gridLabel: 'Grille du labyrinthe',
  mapError: 'La carte ne se charge pas. Actualisez la page.',
  mapLoading: 'Chargement de la carte…',
  route: 'Tracé',
  undo: 'Annuler',
  undoTitle: 'Annuler la dernière action depuis la vague précédente (Ctrl/Cmd+Z)',
  resetTitle: 'Réinitialiser entièrement la partie sur cette seed',
  restart: 'Recommencer',
  replaySeed: 'Rejouer la seed',
  legend: 'Légende',
  legendItems: { spawn: 'Départ', checkpoint: 'Balise', exit: 'Sortie', monster: 'Monstre', elite: 'Élite', boss: 'Boss' },

  // Result panel
  tierReport: (tier: number) => `Bilan du palier ${tier}`,
  finalReport: 'Bilan final',
  tierClearedTitle: (tier: number) => `Palier ${tier} terminé !`,
  completedOverall: (waves: number) => `(${waves} au total)`,
  livesLeft: 'Vies restantes',
  livesBalance: 'Bilan des vies',
  kills: 'Éliminations',
  usefulDamage: 'Dégâts utiles',
  nextTierNote: (tier: number, hpFactor: number, reward: number) => `Au palier ${tier}, les mêmes vagues reviennent avec des PV ×${rate(hpFactor)} et rapportent +${reward} or par vague terminée. Constructions, améliorations, or et vies sont conservés ; le shop est réapprovisionné.`,
  replaySameSeed: 'Rejouer la même seed',

  // Saved run
  savedRun: {
    title: 'Partie sauvegardée',
    wave: 'Vague',
    note: 'Sauvegardée automatiquement dans ce navigateur. Une nouvelle partie la remplacera dès votre première action.',
    resume: 'Reprendre la partie',
    loading: 'Chargement de la partie…',
    newRun: 'Nouvelle partie',
    resumed: 'Partie reprise là où elle s’était arrêtée.',
    resumedPaused: 'Partie reprise en plein combat. Elle est en pause : relancez-la quand vous voulez.',
    refused: 'Sauvegarde incompatible avec les règles actuelles du jeu. Nouvelle partie.',
  },

  // Construction and shop
  construction: 'Construction',
  mazeTools: 'Outils du labyrinthe',
  goldAvailable: 'Or disponible',
  buildHints: {
    tierCleared: 'Palier terminé. Continuez au palier suivant pour construire.',
    ended: 'Partie terminée. Rejouez pour construire.',
    wave: 'Construction et shop disponibles entre les vagues',
    preparation: 'Préparez votre défense avant la vague.',
    savedRun: 'Reprenez la partie ou recommencez.',
  },
  constructionTool: 'Outil de construction',
  selection: 'Sélection',
  escapeKey: 'Échap',
  remove: 'Retirer',
  walls: 'Murs',
  towersCount: 'Tours',
  towerType: 'Type de tour',
  towerSummary: (range: number, damage: number, targets: number | undefined, shotsPerSecond: number) => [
    `${number(range)} cases`,
    plural(damage, 'dégât'),
    ...(targets === undefined ? [] : [plural(targets, 'cible')]),
    `${number(shotsPerSecond)} tir/s`,
  ].join(' · '),
  freezeEffect: (slow: number, seconds: number) => `−${percent(slow)} de vitesse, ${number(seconds)} s · non cumulable`,
  splashEffect: (radius: number) => `Boule de neige : touche tout dans un rayon de ${number(radius)} ${radius < 2 ? 'case' : 'cases'} autour de la cible`,
  blastEffect: 'Touche toutes les cibles à portée',
  toolHelp: (wallRefund: number, towerRefund: number) => `L’outil reste actif après une pose · Échap pour revenir à la sélection. Retirer ou clic droit · Mur +${wallRefund} or · Tour +${towerRefund} or (améliorations non remboursées).`,
  shopItems: 'Articles du shop',
  demolishRuin: 'Démolir une ruine',
  demolishRuinHelp: 'Sans limite · ciblez la ruine sur la carte',
  towerSlot: 'Emplacement de tour',
  towerLimit: 'Tours max',
  soldOut: 'Épuisé jusqu’au prochain palier',
  stock: (left: number, total: number) => `Stock ${left} / ${total} sur ce palier`,
  pickRuin: 'Sélectionnez la ruine à démolir sur la carte.',
  shopHelp: (slots: number, packs: number) => `Shop ouvert entre les vagues. À chaque palier : ${slots} emplacement de tour et ${packs} pack de murs, sans cumul.`,
  wallPack: (walls: number) => `Pack de ${walls} murs`,
  wallLimit: 'Murs max',
  routeWear: 'Usure du trajet',
  routeWearRule: (share: number) => `${finePercent(share)} des PV max par case ajoutée`,
  routeWearEstimate: (share: number) => `Estimation : −${percent(share)} de PV sur ce trajet`,
  routeWearInvite: 'Rallongez le trajet pour user les monstres',
  routeWearActive: (share: number) => `Actif : −${percent(share)} de PV sur ce trajet`,
  bought: 'Acheté',
  routeLength: 'Longueur du trajet',
  cells: 'cases',

  // Tower statistics
  stats: 'Stats',
  statsTitle: 'Statistiques des tours',
  closeStats: 'Fermer les statistiques',
  noTower: 'Aucune tour posée. Choisissez-en une dans le menu Construction.',
  statsCaption: 'Dégâts utiles de chaque tour, de la plus efficace à la moins efficace',
  lastWave: 'Dernière vague',
  waveName: (wave: number) => `Vague ${wave}`,
  waveNameRunning: (wave: number) => `Vague ${wave} (en cours)`,
  cell: 'Case',
  total: 'Total',
  shareOfTotal: 'Part du total',
  allTowers: 'Toutes les tours',
  statsNote: 'Dégâts utiles uniquement : les dégâts en trop sur un monstre éliminé ne comptent pas. Cliquez sur une tour pour l’afficher sur la carte.',

  // Wave menu
  waves: 'Vagues',
  waveReport: (wave: number) => `Bilan de la vague ${wave}`,
  running: 'en cours',
  done: 'terminée',
  exits: 'Sorties',
  livesBalanceShort: 'Bilan vies',
  tierRule: (tier: number, hpFactor: number) => `Palier ${tier} : PV des monstres ×${rate(hpFactor)}, réapparitions comprises.`,
  waveReward: (gold: number) => `+${gold} or par vague terminée, aucune prime d’or par élimination.`,
  waveProgram: 'Programme des vagues',
  closeWaves: 'Fermer',
  livesRule: (lives: number) => `Chaque élimination rend les vies du monstre (${lives} par défaut) et il réapparaît à pleine vie. Chaque monstre qui atteint la sortie coûte autant de vies.`,

  // Inspector
  cancelMove: 'Annuler le déplacement',
  move: 'Déplacer',
  free: 'gratuit',
  sell: 'Vendre',
  wallHelp: 'Bloque le passage sans attaquer.',
  towerDamage: 'Dégâts infligés par cette tour',
  damageNoWave: 'Dégâts, vague',
  damageWave: (wave: number) => `Dégâts, vague ${wave}`,
  damageWaveRunning: (wave: number) => `Dégâts, vague ${wave} (en cours)`,
  damageTotal: 'Dégâts au total',
  shotsPerSecond: 'tir/s',
  range: 'Portée',
  splashRadius: 'Rayon d’explosion',
  targets: 'Cibles',
  allTargets: 'toutes',
  damagePerSecond: 'Dégâts/s',
  perTarget: 'par cible',
  level: (level: number) => `niv. ${level}`,
  upgradeHelp: 'Améliorations possibles pendant les vagues, non remboursées à la vente.',
  closeInspector: 'Fermer l’inspecteur',
  closeHint: 'Fermer (Échap)',
};

export type Texts = typeof fr;
