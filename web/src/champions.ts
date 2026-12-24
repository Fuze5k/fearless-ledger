// Names a coach may type. The match data only has champions somebody picked or banned, a real draft can have any other.
// The list is Riot Data Dragon 16.24.1; names from a newer version are added when the app loads the icons.

export const CHAMPIONS: string[] = [
  'Aatrox', 'Ahri', 'Akali', 'Akshan', 'Alistar', 'Ambessa', 'Amumu', 'Anivia', 'Annie', 'Aphelios', 'Ashe',
  'Aurelion Sol', 'Aurora', 'Azir', 'Bard', "Bel'Veth", 'Blitzcrank', 'Brand', 'Braum', 'Briar', 'Caitlyn', 'Camille',
  'Cassiopeia', "Cho'Gath", 'Corki', 'Darius', 'Diana', 'Dr. Mundo', 'Draven', 'Ekko', 'Elise', 'Evelynn', 'Ezreal',
  'Fiddlesticks', 'Fiora', 'Fizz', 'Galio', 'Gangplank', 'Garen', 'Gnar', 'Gragas', 'Graves', 'Gwen', 'Hecarim',
  'Heimerdinger', 'Hwei', 'Illaoi', 'Irelia', 'Ivern', 'Janna', 'Jarvan IV', 'Jax', 'Jayce', 'Jhin', 'Jinx',
  "K'Sante", "Kai'Sa", 'Kalista', 'Karma', 'Karthus', 'Kassadin', 'Katarina', 'Kayle', 'Kayn', 'Kennen', "Kha'Zix",
  'Kindred', 'Kled', "Kog'Maw", 'LeBlanc', 'Lee Sin', 'Leona', 'Lillia', 'Lissandra', 'Locke', 'Lucian', 'Lulu',
  'Lux', 'Malphite', 'Malzahar', 'Maokai', 'Master Yi', 'Mel', 'Milio', 'Miss Fortune', 'Mordekaiser', 'Morgana',
  'Naafiri', 'Nami', 'Nasus', 'Nautilus', 'Neeko', 'Nidalee', 'Nilah', 'Nocturne', 'Nunu & Willump', 'Olaf',
  'Orianna', 'Ornn', 'Pantheon', 'Poppy', 'Pyke', 'Qiyana', 'Quinn', 'Rakan', 'Rammus', "Rek'Sai", 'Rell',
  'Renata Glasc', 'Renekton', 'Rengar', 'Riven', 'Rumble', 'Ryze', 'Samira', 'Sejuani', 'Senna', 'Seraphine', 'Sett',
  'Shaco', 'Shen', 'Shyvana', 'Singed', 'Sion', 'Sivir', 'Skarner', 'Smolder', 'Sona', 'Soraka', 'Swain', 'Sylas',
  'Syndra', 'Tahm Kench', 'Taliyah', 'Talon', 'Taric', 'Teemo', 'Thresh', 'Tristana', 'Trundle', 'Tryndamere',
  'Twisted Fate', 'Twitch', 'Udyr', 'Urgot', 'Varus', 'Vayne', 'Veigar', "Vel'Koz", 'Vex', 'Vi', 'Viego', 'Viktor',
  'Vladimir', 'Volibear', 'Warwick', 'Wukong', 'Xayah', 'Xerath', 'Xin Zhao', 'Yasuo', 'Yone', 'Yorick', 'Yunara',
  'Yuumi', 'Zaahen', 'Zac', 'Zed', 'Zeri', 'Ziggs', 'Zilean', 'Zoe', 'Zyra',
]

/** "Kai'Sa", "kaisa" and "KAI SA" are the same champion. */
export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/** Short names people use in drafts, where the beginning of the official name is not enough. Written as `norm` gives them. */
export const SHORT_NAMES = new Map([
  ['asol', 'Aurelion Sol'], ['mundo', 'Dr. Mundo'], ['gp', 'Gangplank'], ['j4', 'Jarvan IV'], ['jarvan4', 'Jarvan IV'],
  ['k6', "Kha'Zix"], ['lb', 'LeBlanc'], ['yi', 'Master Yi'], ['mf', 'Miss Fortune'], ['willump', 'Nunu & Willump'],
  ['glasc', 'Renata Glasc'], ['tk', 'Tahm Kench'], ['tf', 'Twisted Fate'], ['ww', 'Warwick'], ['monkeyking', 'Wukong'],
  ['wk', 'Wukong'], ['xz', 'Xin Zhao'],
])

/** All known names, once each. The first spelling wins, so the names of the match data go first. */
export function championNames(...lists: Iterable<string>[]): string[] {
  const byNorm = new Map<string, string>()
  for (const list of lists) for (const name of list) if (!byNorm.has(norm(name))) byNorm.set(norm(name), name)
  return [...byNorm.values()].sort((a, b) => a.localeCompare(b))
}

/** The champions the text may stand for: a short name means one, everything else the names that start like this. */
function fitting(text: string, names: string[]): string[] {
  const typed = norm(text)
  if (!typed) return []
  const short = SHORT_NAMES.has(typed) && names.find((c) => norm(c) === norm(SHORT_NAMES.get(typed) ?? ''))
  return short ? [short] : names.filter((c) => norm(c).startsWith(typed))
}

/** The official name for what was typed: capitals and apostrophes do not matter, a short name or a unique beginning is enough. */
export function findChampion(text: string, names: string[]): string | null {
  const found = fitting(text, names)
  return found.find((c) => norm(c) === norm(text)) ?? (found.length === 1 ? found[0] : null)
}

/** The name is complete: no other champion's name goes on from here ("Vi" may still become "Viktor"). */
export function isComplete(text: string, names: string[]): boolean {
  const found = fitting(text, names)
  return found.length === 1 && (norm(found[0]) === norm(text) || SHORT_NAMES.has(norm(text)))
}

/** Why a typed name was not taken. */
export function nameProblem(text: string, names: string[]): string {
  const found = fitting(text, names)
  return found.length > 1 ? `"${text}" fits ${found.length} champions: ${found.slice(0, 3).join(', ')}${found.length > 3 ? ', ...' : ''}` : `"${text}" is not a champion name`
}
