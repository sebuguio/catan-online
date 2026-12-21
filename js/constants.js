// Constantes globales del juego Catán Online (Base + Navegantes + Ciudades y Caballeros)

export const PLAYER_COLORS = [
  { id: 'red', name: 'Rojo', hex: '#ef4444', dark: '#991b1b' },
  { id: 'blue', name: 'Azul', hex: '#3b82f6', dark: '#1e40af' },
  { id: 'orange', name: 'Naranja', hex: '#f97316', dark: '#9a3412' },
  { id: 'white', name: 'Marfil', hex: '#e2e8f0', dark: '#475569' },
  { id: 'green', name: 'Verde', hex: '#22c55e', dark: '#166534' },
  { id: 'purple', name: 'Púrpura', hex: '#a855f7', dark: '#6b21a8' },
];

export const RESOURCES = ['wood', 'brick', 'sheep', 'wheat', 'ore'];
export const COMMODITIES = ['paper', 'cloth', 'coin'];
export const ALL_GOODS = [...RESOURCES, ...COMMODITIES];

export const GOOD_META = {
  wood:  { name: 'Madera',  short: 'Mad', icon: '🌲', color: '#2d6a4f', isCommodity: false },
  brick: { name: 'Ladrillo',short: 'Lad', icon: '🧱', color: '#b55436', isCommodity: false },
  sheep: { name: 'Lana',    short: 'Lan', icon: '🐑', color: '#8ac926', isCommodity: false },
  wheat: { name: 'Trigo',   short: 'Tri', icon: '🌾', color: '#eab308', isCommodity: false },
  ore:   { name: 'Mineral', short: 'Min', icon: '⛰️', color: '#64748b', isCommodity: false },
  paper: { name: 'Papel',   short: 'Pap', icon: '📜', color: '#4ade80', isCommodity: true },
  cloth: { name: 'Tela',    short: 'Tel', icon: '🧵', color: '#60a5fa', isCommodity: true },
  coin:  { name: 'Moneda',  short: 'Mon', icon: '🪙', color: '#facc15', isCommodity: true },
};

export const TERRAIN_META = {
  forest:   { name: 'Bosque',   resource: 'wood',  commodity: 'paper', fill: '#2d6a4f', stroke: '#1b4332', icon: '🌲' },
  hills:    { name: 'Colinas',  resource: 'brick', commodity: null,    fill: '#b55436', stroke: '#7c2d12', icon: '🧱' },
  pasture:  { name: 'Pastos',   resource: 'sheep', commodity: 'cloth', fill: '#7cb518', stroke: '#4d7c0f', icon: '🐑' },
  fields:   { name: 'Cultivos', resource: 'wheat', commodity: null,    fill: '#eab308', stroke: '#a16207', icon: '🌾' },
  mountains:{ name: 'Montaña',  resource: 'ore',   commodity: 'coin',  fill: '#64748b', stroke: '#334155', icon: '⛰️' },
  desert:   { name: 'Desierto', resource: null,    commodity: null,    fill: '#d6b278', stroke: '#a17a43', icon: '🏜️' },
  gold:     { name: 'Río de Oro', resource: 'gold',commodity: null,    fill: '#f59e0b', stroke: '#b45309', icon: '✨' },
  ocean:    { name: 'Mar',      resource: null,    commodity: null,    fill: '#1b5d85', stroke: '#124261', icon: '' },
  fog:      { name: 'Niebla',   resource: null,    commodity: null,    fill: '#334155', stroke: '#1e293b', icon: '❓' },
};

export const COSTS = {
  road:       { wood: 1, brick: 1 },
  ship:       { wood: 1, sheep: 1 },
  settlement: { wood: 1, brick: 1, sheep: 1, wheat: 1 },
  city:       { wheat: 2, ore: 3 },
  wall:       { brick: 2 },
  dev:        { sheep: 1, wheat: 1, ore: 1 },
  knight:     { sheep: 1, ore: 1 },
  activate_knight: { wheat: 1 },
  promote_knight:  { sheep: 1, ore: 1 },
};

export const CK_TRACKS = {
  trade:    { name: 'Comercio', color: '#facc15', commodity: 'coin',  icon: '🪙', specialLvl3: 'Mercado (2:1 mercancías)' },
  politics: { name: 'Política', color: '#60a5fa', commodity: 'cloth', icon: '🛡️', specialLvl3: 'Fortaleza (Caballeros Nv.3)' },
  science:  { name: 'Ciencia',  color: '#4ade80', commodity: 'paper', icon: '📚', specialLvl3: 'Acueducto (Recurso gratis)' },
};

export const EVENT_DIE_FACES = [
  { id: 'barbarian', icon: '🏴‍☠️', label: 'Bárbaros' },
  { id: 'barbarian', icon: '🏴‍☠️', label: 'Bárbaros' },
  { id: 'barbarian', icon: '🏴‍☠️', label: 'Bárbaros' },
  { id: 'trade',     icon: '🪙', label: 'Comercio' },
  { id: 'politics',  icon: '🛡️', label: 'Política' },
  { id: 'science',   icon: '📚', label: 'Ciencia' },
];

export const BASE_DEV_DECK_SPEC = [
  { type: 'knight_card', name: 'Caballero', count: 14, desc: 'Mueve al ladrón o pirata y roba 1 carta.' },
  { type: 'vp_card',     name: 'Punto de Victoria', count: 5, desc: '+1 Punto de Victoria secreto.' },
  { type: 'road_build',  name: 'Construcción de Caminos', count: 2, desc: 'Construye 2 carreteras (o barcos) gratis.' },
  { type: 'year_plenty', name: 'Año de Abundancia', count: 2, desc: 'Recibe 2 recursos cualesquiera de la banca.' },
  { type: 'monopoly',    name: 'Monopolio', count: 2, desc: 'Elige un recurso y roba todas las cartas de los demás.' },
];

export const CK_PROGRESS_DECK_SPEC = {
  trade: [
    { id: 'trade_monopoly', name: 'Monopolio Comercial', count: 2, desc: 'Roba 1 mercancía de un tipo elegido a cada rival.' },
    { id: 'resource_monopoly', name: 'Monopolio de Recursos', count: 4, desc: 'Roba hasta 2 cartas de un recurso a cada rival.' },
    { id: 'master_merchant', name: 'Mercader Maestro', count: 2, desc: 'Elige un rival con más PV y roba hasta 2 cartas.' },
    { id: 'commercial_harbor', name: 'Puerto Comercial', count: 2, desc: 'Recibe 2 mercancías cualesquiera de la banca.' },
    { id: 'merchant_fleet', name: 'Flota Mercante', count: 2, desc: 'Intercambia 1 recurso a cambio de 2 distintos.' },
  ],
  politics: [
    { id: 'bishop', name: 'Obispo', count: 2, desc: 'Mueve el ladrón/pirata y roba 1 carta a cada rival adyacente.' },
    { id: 'constitution', name: 'Constitución (+1 PV)', count: 1, vp: 1, auto: true, desc: '+1 Punto de Victoria inmediato.' },
    { id: 'diplomat', name: 'Diplómata', count: 2, desc: 'Retira una carretera o barco abierto enemigo del tablero.' },
    { id: 'saboteur', name: 'Saboteador', count: 2, desc: 'Rivales con ≥ tus PV descartan la mitad de sus cartas.' },
    { id: 'spy', name: 'Espía', count: 3, desc: 'Roba 1 carta de progreso aleatoria de otro jugador.' },
    { id: 'warlord', name: 'Señor de la Guerra', count: 2, desc: 'Activa gratis todos tus caballeros.' },
  ],
  science: [
    { id: 'crane', name: 'Grúa', count: 2, desc: 'Tu próxima mejora de ciudad cuesta 1 mercancía menos.' },
    { id: 'engineer', name: 'Ingeniero', count: 1, desc: 'Construye 1 muralla de ciudad gratis (elige ciudad).' },
    { id: 'irrigation', name: 'Irrigación', count: 2, desc: 'Recibe 2 trigos por cada hexágono de cultivo con asentamiento.' },
    { id: 'mining', name: 'Minería', count: 2, desc: 'Recibe 2 minerales por cada montaña con asentamiento.' },
    { id: 'medicine', name: 'Medicina', count: 2, desc: 'Recibe 2 trigos y 1 mineral gratis para tu próxima ciudad.' },
    { id: 'printer', name: 'Imprenta (+1 PV)', count: 1, vp: 1, auto: true, desc: '+1 Punto de Victoria inmediato.' },
    { id: 'road_building_ck', name: 'Ingeniería Vial', count: 2, desc: 'Construye 2 carreteras o barcos gratis.' },
    { id: 'smith', name: 'Herrero', count: 2, desc: 'Promueve gratis hasta 2 de tus caballeros.' },
  ],
};

export const HEX_SIZE = 52;
export const SQRT3 = Math.sqrt(3);
